//! RS256 access-token issuer and verifier.
//!
//! Refresh tokens are NOT JWTs — they live in Redis as opaque random bytes
//! (see `session.rs`). Only short-lived access tokens are JWTs.

use anyhow::Context;
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Claims {
    /// User UUID.
    pub sub: String,
    pub iss: String,
    pub aud: String,
    pub exp: i64,
    pub iat: i64,
    /// Unique per token — bookkeeping for revocation lists if we add them.
    pub jti: String,
    /// Session UUID — links access token to its issuing refresh session.
    pub sid: String,
}

/// Claims for the short-lived (90 s) realtime-scoped token. Audience is
/// "realtime"; the realtime pod verifies and joins the doc room.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RealtimeClaims {
    pub sub: String,
    pub iss: String,
    pub aud: String,
    pub exp: i64,
    pub iat: i64,
    pub jti: String,
    /// Document UUID this token authorizes.
    pub doc: String,
    /// Workspace UUID (for tenant isolation on the realtime side).
    pub ws: String,
    /// Effective document role at session-mint time. The realtime
    /// service uses this capability claim to reject CRDT writes from
    /// viewer/commenter sessions without a database lookup on every
    /// frame. Older rolling-deploy tokens default to viewer, which is
    /// the safe failure mode.
    #[serde(default = "default_realtime_role")]
    pub role: String,
    /// Workspace/user authorization generation at mint time. The realtime
    /// service compares this with Redis during AUTH so a token minted before
    /// a membership change cannot connect after the live fanout has passed.
    #[serde(default)]
    pub authz_epoch: u64,
    /// Optional authorization subject distinct from the visible participant
    /// identity in `sub`. Anonymous public-link tabs each get a unique `sub`
    /// for cursors/admission while sharing the link token id here, allowing a
    /// single epoch bump to revoke every tab opened through that link.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authz_sub: Option<String>,
    /// Optional absolute expiry of the underlying grant. Normal account
    /// sessions omit this because their authorization is durable and guarded
    /// by epochs; expiring public links set it so an already-open socket is
    /// fenced when the link itself expires.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grant_exp: Option<i64>,
    /// Realtime node id the API selected for this session. The realtime
    /// pod rejects AUTH when this does not match its own `node_id` —
    /// prevents a foreign-routed client from accidentally pinning a doc
    /// to the wrong node.
    pub node: String,
}

impl RealtimeClaims {
    pub fn authorization_subject(&self) -> &str {
        self.authz_sub.as_deref().unwrap_or(&self.sub)
    }
}

fn default_realtime_role() -> String {
    "viewer".to_owned()
}

#[derive(Clone)]
pub struct JwtIssuer {
    encoding_key: EncodingKey,
    issuer: String,
    audience: String,
    ttl: Duration,
}

impl JwtIssuer {
    pub fn from_pem(
        private_pem: &[u8],
        issuer: impl Into<String>,
        audience: impl Into<String>,
        ttl: Duration,
    ) -> anyhow::Result<Self> {
        let encoding_key =
            EncodingKey::from_rsa_pem(private_pem).context("parse RSA private key PEM")?;
        Ok(Self {
            encoding_key,
            issuer: issuer.into(),
            audience: audience.into(),
            ttl,
        })
    }

    pub fn issue(&self, user_id: Uuid, session_id: Uuid) -> anyhow::Result<String> {
        let now = Utc::now();
        let claims = Claims {
            sub: user_id.to_string(),
            iss: self.issuer.clone(),
            aud: self.audience.clone(),
            iat: now.timestamp(),
            exp: (now + self.ttl).timestamp(),
            jti: Uuid::new_v4().to_string(),
            sid: session_id.to_string(),
        };
        encode(&Header::new(Algorithm::RS256), &claims, &self.encoding_key).context("encode JWT")
    }

    pub fn ttl(&self) -> Duration {
        self.ttl
    }

    /// Issue a realtime-scoped token. The realtime pool verifies with its
    /// own `JwtVerifier` whose audience is set to the caller-supplied
    /// `audience` (typically `"realtime"`). `node` pins the token to a
    /// specific realtime node id — the receiving pod compares it to its
    /// own configured `node_id` and rejects AUTH on mismatch.
    pub fn issue_realtime(
        &self,
        user_id: Uuid,
        doc_id: Uuid,
        workspace_id: Uuid,
        role: &str,
        node: &str,
        audience: &str,
        ttl: Duration,
    ) -> anyhow::Result<String> {
        self.issue_realtime_with_authz_epoch(
            user_id,
            doc_id,
            workspace_id,
            role,
            node,
            audience,
            ttl,
            0,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn issue_realtime_with_authz_epoch(
        &self,
        user_id: Uuid,
        doc_id: Uuid,
        workspace_id: Uuid,
        role: &str,
        node: &str,
        audience: &str,
        ttl: Duration,
        authz_epoch: u64,
    ) -> anyhow::Result<String> {
        self.issue_realtime_with_authorization_subject(
            user_id,
            user_id,
            doc_id,
            workspace_id,
            role,
            node,
            audience,
            ttl,
            authz_epoch,
            None,
        )
    }

    /// Issue a realtime token whose participant identity and authorization
    /// subject differ. This is intentionally narrow: normal users call
    /// `issue_realtime_with_authz_epoch`, while public-share guests use a
    /// per-tab participant id plus the shared token-row id as the revocable
    /// authorization subject.
    #[allow(clippy::too_many_arguments)]
    pub fn issue_realtime_with_authorization_subject(
        &self,
        participant_id: Uuid,
        authorization_subject_id: Uuid,
        doc_id: Uuid,
        workspace_id: Uuid,
        role: &str,
        node: &str,
        audience: &str,
        ttl: Duration,
        authz_epoch: u64,
        grant_expires_at: Option<i64>,
    ) -> anyhow::Result<String> {
        let now = Utc::now();
        let claims = RealtimeClaims {
            sub: participant_id.to_string(),
            iss: self.issuer.clone(),
            aud: audience.to_owned(),
            iat: now.timestamp(),
            exp: (now + ttl).timestamp(),
            jti: Uuid::new_v4().to_string(),
            doc: doc_id.to_string(),
            ws: workspace_id.to_string(),
            role: role.to_owned(),
            authz_epoch,
            authz_sub: (participant_id != authorization_subject_id)
                .then(|| authorization_subject_id.to_string()),
            grant_exp: grant_expires_at,
            node: node.to_owned(),
        };
        encode(&Header::new(Algorithm::RS256), &claims, &self.encoding_key)
            .context("encode realtime JWT")
    }
}

#[derive(Clone)]
pub struct JwtVerifier {
    decoding_key: DecodingKey,
    validation: Validation,
}

impl JwtVerifier {
    pub fn from_pem(
        public_pem: &[u8],
        issuer: impl Into<String>,
        audience: impl Into<String>,
    ) -> anyhow::Result<Self> {
        let decoding_key =
            DecodingKey::from_rsa_pem(public_pem).context("parse RSA public key PEM")?;
        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_audience(&[audience.into()]);
        validation.set_issuer(&[issuer.into()]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        Ok(Self {
            decoding_key,
            validation,
        })
    }

    pub fn verify(&self, token: &str) -> anyhow::Result<Claims> {
        let data =
            decode::<Claims>(token, &self.decoding_key, &self.validation).context("decode JWT")?;
        Ok(data.claims)
    }

    /// Verify a realtime-scoped token. The figma-realtime service builds
    /// its verifier with `audience = "realtime"`; this method decodes the
    /// matching `RealtimeClaims` shape.
    pub fn verify_realtime(&self, token: &str) -> anyhow::Result<RealtimeClaims> {
        let data = decode::<RealtimeClaims>(token, &self.decoding_key, &self.validation)
            .context("decode realtime JWT")?;
        Ok(data.claims)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
    use rsa::{RsaPrivateKey, RsaPublicKey};

    fn generate_test_keypair() -> (Vec<u8>, Vec<u8>) {
        let mut rng = rand::thread_rng();
        let priv_key = RsaPrivateKey::new(&mut rng, 2048).expect("rsa keygen");
        let pub_key = RsaPublicKey::from(&priv_key);
        let priv_pem = priv_key
            .to_pkcs8_pem(LineEnding::LF)
            .expect("encode private key");
        let pub_pem = pub_key
            .to_public_key_pem(LineEnding::LF)
            .expect("encode public key");
        (priv_pem.as_bytes().to_vec(), pub_pem.into_bytes())
    }

    #[test]
    fn issue_then_verify_roundtrips_claims() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer = JwtIssuer::from_pem(&priv_pem, "test", "figma-api", Duration::minutes(15))
            .expect("build issuer");
        let verifier =
            JwtVerifier::from_pem(&pub_pem, "test", "figma-api").expect("build verifier");

        let user_id = Uuid::new_v4();
        let session_id = Uuid::new_v4();
        let token = issuer.issue(user_id, session_id).expect("issue");
        let claims = verifier.verify(&token).expect("verify");

        assert_eq!(claims.sub, user_id.to_string());
        assert_eq!(claims.sid, session_id.to_string());
        assert_eq!(claims.iss, "test");
        assert_eq!(claims.aud, "figma-api");
    }

    #[test]
    fn realtime_authorization_epoch_roundtrips() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer = JwtIssuer::from_pem(&priv_pem, "test", "figma-api", Duration::minutes(15))
            .expect("build issuer");
        let verifier = JwtVerifier::from_pem(&pub_pem, "test", "realtime").expect("build verifier");
        let user_id = Uuid::new_v4();
        let doc_id = Uuid::new_v4();
        let workspace_id = Uuid::new_v4();
        let token = issuer
            .issue_realtime_with_authz_epoch(
                user_id,
                doc_id,
                workspace_id,
                "editor",
                "node-a",
                "realtime",
                Duration::seconds(90),
                42,
            )
            .expect("issue realtime token");
        let claims = verifier
            .verify_realtime(&token)
            .expect("verify realtime token");

        assert_eq!(claims.authz_epoch, 42);
        assert_eq!(claims.role, "editor");
        assert_eq!(claims.ws, workspace_id.to_string());
        assert_eq!(claims.authorization_subject(), user_id.to_string());
        assert_eq!(claims.grant_exp, None);
    }

    #[test]
    fn realtime_distinct_authorization_subject_and_grant_expiry_roundtrip() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer = JwtIssuer::from_pem(&priv_pem, "test", "figma-api", Duration::minutes(15))
            .expect("build issuer");
        let verifier = JwtVerifier::from_pem(&pub_pem, "test", "realtime").expect("build verifier");
        let guest_id = Uuid::new_v4();
        let share_token_id = Uuid::new_v4();
        let expires_at = Utc::now().timestamp() + 300;
        let token = issuer
            .issue_realtime_with_authorization_subject(
                guest_id,
                share_token_id,
                Uuid::new_v4(),
                Uuid::new_v4(),
                "editor",
                "node-a",
                "realtime",
                Duration::seconds(90),
                7,
                Some(expires_at),
            )
            .expect("issue public realtime token");
        let claims = verifier
            .verify_realtime(&token)
            .expect("verify public realtime token");

        assert_eq!(claims.sub, guest_id.to_string());
        assert_eq!(claims.authorization_subject(), share_token_id.to_string());
        assert_eq!(claims.authz_epoch, 7);
        assert_eq!(claims.grant_exp, Some(expires_at));
    }

    #[test]
    fn verify_rejects_wrong_audience() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer = JwtIssuer::from_pem(&priv_pem, "test", "wrong-aud", Duration::minutes(15))
            .expect("build issuer");
        let verifier =
            JwtVerifier::from_pem(&pub_pem, "test", "figma-api").expect("build verifier");

        let token = issuer.issue(Uuid::new_v4(), Uuid::new_v4()).unwrap();
        assert!(verifier.verify(&token).is_err());
    }

    #[test]
    fn verify_rejects_wrong_issuer() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer =
            JwtIssuer::from_pem(&priv_pem, "wrong-iss", "figma-api", Duration::minutes(15))
                .expect("build issuer");
        let verifier =
            JwtVerifier::from_pem(&pub_pem, "test", "figma-api").expect("build verifier");

        let token = issuer.issue(Uuid::new_v4(), Uuid::new_v4()).unwrap();
        assert!(verifier.verify(&token).is_err());
    }

    #[test]
    fn verify_rejects_tampered_token() {
        let (priv_pem, pub_pem) = generate_test_keypair();
        let issuer = JwtIssuer::from_pem(&priv_pem, "test", "figma-api", Duration::minutes(15))
            .expect("build issuer");
        let verifier =
            JwtVerifier::from_pem(&pub_pem, "test", "figma-api").expect("build verifier");

        let token = issuer.issue(Uuid::new_v4(), Uuid::new_v4()).unwrap();
        let mut tampered = token.clone();
        // Flip a byte in the signature segment.
        let last = tampered.pop().unwrap();
        tampered.push(if last == 'A' { 'B' } else { 'A' });
        assert!(verifier.verify(&tampered).is_err());
    }
}
