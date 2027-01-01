//! S3 / R2 / MinIO client helpers.
//!
//! All three implement the same API; we drive them via `aws-sdk-s3`.
//! - AWS S3: leave `S3_ENDPOINT` unset, use the real region.
//! - Cloudflare R2: set `S3_ENDPOINT` to `https://<account>.r2.cloudflarestorage.com`.
//! - MinIO (local dev): set `S3_ENDPOINT=http://127.0.0.1:9000`,
//!   `S3_FORCE_PATH_STYLE=true`.

use std::time::Duration;

use anyhow::Context;
use aws_config::BehaviorVersion;
use aws_sdk_s3::config::{Builder, Credentials, Region};
use aws_sdk_s3::error::SdkError;
use aws_sdk_s3::operation::create_bucket::CreateBucketError;
use aws_sdk_s3::operation::head_bucket::HeadBucketError;
use aws_sdk_s3::presigning::PresigningConfig;
use aws_sdk_s3::primitives::ByteStream;
use aws_sdk_s3::Client;
use url::Url;

pub type S3Client = Client;

#[derive(Debug, Clone)]
pub struct S3Config {
    pub endpoint: Option<String>,
    pub region: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub force_path_style: bool,
    pub bucket_docs: String,
    pub bucket_exports: String,
    pub bucket_imports: String,
}

impl S3Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let endpoint = std::env::var("S3_ENDPOINT").ok();
        let region = std::env::var("S3_REGION").unwrap_or_else(|_| "us-east-1".into());
        let access_key_id =
            std::env::var("AWS_ACCESS_KEY_ID").context("AWS_ACCESS_KEY_ID must be set")?;
        let secret_access_key =
            std::env::var("AWS_SECRET_ACCESS_KEY").context("AWS_SECRET_ACCESS_KEY must be set")?;
        let force_path_style = std::env::var("S3_FORCE_PATH_STYLE")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"));
        let bucket_docs = std::env::var("S3_BUCKET_DOCS").unwrap_or_else(|_| "figma-docs".into());
        let bucket_exports =
            std::env::var("S3_BUCKET_EXPORTS").unwrap_or_else(|_| "figma-exports".into());
        let bucket_imports =
            std::env::var("S3_BUCKET_IMPORTS").unwrap_or_else(|_| "figma-imports".into());
        Ok(Self {
            endpoint,
            region,
            access_key_id,
            secret_access_key,
            force_path_style,
            bucket_docs,
            bucket_exports,
            bucket_imports,
        })
    }
}

pub fn connect(cfg: &S3Config) -> S3Client {
    let creds = Credentials::new(
        cfg.access_key_id.clone(),
        cfg.secret_access_key.clone(),
        None,
        None,
        "figma-static",
    );
    let mut builder = Builder::new()
        .behavior_version(BehaviorVersion::latest())
        .region(Region::new(cfg.region.clone()))
        .credentials_provider(creds);
    if let Some(endpoint) = &cfg.endpoint {
        builder = builder
            .endpoint_url(endpoint)
            .force_path_style(cfg.force_path_style);
    }
    tracing::info!(
        endpoint = cfg.endpoint.as_deref().unwrap_or("(aws)"),
        bucket = %cfg.bucket_docs,
        "connecting S3 client"
    );
    Client::from_conf(builder.build())
}

/// Idempotent: create the bucket if it does not already exist. Concurrent
/// callers race-safe — `BucketAlreadyOwnedByYou` and `BucketAlreadyExists`
/// from create_bucket are treated as success.
pub async fn ensure_bucket(client: &S3Client, bucket: &str) -> anyhow::Result<()> {
    match client.head_bucket().bucket(bucket).send().await {
        Ok(_) => return Ok(()),
        Err(SdkError::ServiceError(err)) if matches!(err.err(), HeadBucketError::NotFound(_)) => {}
        Err(other) => return Err(anyhow::Error::new(other).context("head_bucket")),
    }
    match client.create_bucket().bucket(bucket).send().await {
        Ok(_) => {
            tracing::info!(%bucket, "created S3 bucket");
            Ok(())
        }
        Err(SdkError::ServiceError(err))
            if matches!(
                err.err(),
                CreateBucketError::BucketAlreadyOwnedByYou(_)
                    | CreateBucketError::BucketAlreadyExists(_)
            ) =>
        {
            Ok(())
        }
        Err(other) => Err(anyhow::Error::new(other).context("create_bucket")),
    }
}

/// Idempotent: install a public-read bucket policy scoped to the
/// `prefix/*` keyspace. Used by the API on startup to make
/// `avatars/*` (and later other user-visible blobs) reachable
/// from a plain `<img src>` without a signed URL round-trip.
/// MinIO + AWS S3 both accept this exact policy JSON.
pub async fn allow_public_read_prefix(
    client: &S3Client,
    bucket: &str,
    prefix: &str,
) -> anyhow::Result<()> {
    let policy = format!(
        r#"{{"Version":"2012-10-17","Statement":[{{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::{bucket}/{prefix}/*"}}]}}"#
    );
    client
        .put_bucket_policy()
        .bucket(bucket)
        .policy(policy)
        .send()
        .await
        .with_context(|| format!("put_bucket_policy on s3://{bucket}/{prefix}/*"))?;
    Ok(())
}

pub async fn put_object(
    client: &S3Client,
    bucket: &str,
    key: &str,
    body: Vec<u8>,
) -> anyhow::Result<()> {
    client
        .put_object()
        .bucket(bucket)
        .key(key)
        .body(ByteStream::from(body))
        .send()
        .await
        .with_context(|| format!("put s3://{bucket}/{key}"))?;
    Ok(())
}

pub async fn get_object(client: &S3Client, bucket: &str, key: &str) -> anyhow::Result<Vec<u8>> {
    let resp = client
        .get_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await
        .with_context(|| format!("get s3://{bucket}/{key}"))?;
    let bytes = resp
        .body
        .collect()
        .await
        .context("collect s3 body")?
        .into_bytes();
    Ok(bytes.to_vec())
}

pub async fn list_objects(
    client: &S3Client,
    bucket: &str,
    prefix: &str,
) -> anyhow::Result<Vec<String>> {
    let mut keys = Vec::new();
    let mut continuation: Option<String> = None;
    loop {
        let mut req = client.list_objects_v2().bucket(bucket).prefix(prefix);
        if let Some(token) = continuation.take() {
            req = req.continuation_token(token);
        }
        let resp = req
            .send()
            .await
            .with_context(|| format!("list s3://{bucket}/{prefix}*"))?;
        for obj in resp.contents() {
            if let Some(k) = obj.key() {
                keys.push(k.to_owned());
            }
        }
        if resp.is_truncated().unwrap_or(false) {
            continuation = resp.next_continuation_token().map(str::to_owned);
            if continuation.is_none() {
                break;
            }
        } else {
            break;
        }
    }
    Ok(keys)
}

/// Mint a pre-signed `GET` URL for `s3://{bucket}/{key}` that's
/// usable from a browser without AWS creds.
///
/// `expires_in` is clamped by AWS to a maximum of 7 days; the
/// worker uses 1h by default (long enough for a UI poll loop to
/// hand the user the link, short enough that leaked URLs expire
/// quickly).
///
/// Works against AWS S3, R2, and MinIO — the underlying SigV4
/// signature is the same. For MinIO with `S3_FORCE_PATH_STYLE`,
/// the returned URL uses the path-style host, matching how
/// `put_object` writes the same key.
pub async fn presign_get_url(
    client: &S3Client,
    bucket: &str,
    key: &str,
    expires_in: Duration,
) -> anyhow::Result<String> {
    let cfg = PresigningConfig::expires_in(expires_in)
        .with_context(|| format!("PresigningConfig::expires_in({})", expires_in.as_secs()))?;
    let req = client
        .get_object()
        .bucket(bucket)
        .key(key)
        .presigned(cfg)
        .await
        .with_context(|| format!("presign s3://{bucket}/{key}"))?;
    let signed_url = req.uri().to_owned();
    let public_base = std::env::var("S3_PUBLIC_BASE")
        .ok()
        .filter(|value| !value.trim().is_empty());
    rewrite_presigned_url_for_public_proxy(&signed_url, public_base.as_deref())
}

/// Replace only the public origin/prefix of a presigned URL while preserving
/// its exact object path and SigV4 query. The edge proxy removes the public
/// prefix and restores the internal S3 Host header before forwarding, so the
/// canonical request seen by MinIO remains the one the SDK signed.
fn rewrite_presigned_url_for_public_proxy(
    signed_url: &str,
    public_base: Option<&str>,
) -> anyhow::Result<String> {
    let Some(public_base) = public_base.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(signed_url.to_owned());
    };
    let signed = Url::parse(signed_url).context("parse SDK-presigned S3 URL")?;
    if !matches!(signed.scheme(), "http" | "https")
        || signed.host_str().is_none()
        || signed.fragment().is_some()
    {
        anyhow::bail!("SDK-presigned S3 URL is not a fragment-free HTTP(S) URL");
    }

    let public = Url::parse(public_base).context("parse S3_PUBLIC_BASE")?;
    if !matches!(public.scheme(), "http" | "https")
        || public.host_str().is_none()
        || !public.username().is_empty()
        || public.password().is_some()
        || public.query().is_some()
        || public.fragment().is_some()
    {
        anyhow::bail!(
            "S3_PUBLIC_BASE must be an absolute HTTP(S) URL without credentials, query, or fragment"
        );
    }

    let mut rewritten = public_base.trim_end_matches('/').to_owned();
    rewritten.push_str(signed.path());
    if let Some(query) = signed.query() {
        rewritten.push('?');
        rewritten.push_str(query);
    }
    Ok(rewritten)
}

#[cfg(test)]
mod presign_public_proxy_tests {
    use super::rewrite_presigned_url_for_public_proxy;

    #[test]
    fn keeps_sdk_url_when_public_base_is_unset() {
        let signed = "http://minio:9000/figmig-assets/assets/doc/file.png?X-Amz-Signature=abc";
        assert_eq!(
            rewrite_presigned_url_for_public_proxy(signed, None).unwrap(),
            signed,
        );
    }

    #[test]
    fn rewrites_origin_and_prefix_without_changing_signed_path_or_query() {
        let signed = "http://minio:9000/figmig-assets/assets/doc/a%20b.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-SignedHeaders=host&X-Amz-Signature=a%2Bb";
        assert_eq!(
            rewrite_presigned_url_for_public_proxy(
                signed,
                Some("https://figmig.example/storage/"),
            )
            .unwrap(),
            "https://figmig.example/storage/figmig-assets/assets/doc/a%20b.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-SignedHeaders=host&X-Amz-Signature=a%2Bb",
        );
    }

    #[test]
    fn rejects_ambiguous_public_base_urls() {
        let signed = "http://minio:9000/bucket/key?X-Amz-Signature=abc";
        for public_base in [
            "javascript:alert(1)",
            "https://user:pass@figmig.example/storage",
            "https://figmig.example/storage?next=evil",
            "https://figmig.example/storage#fragment",
        ] {
            assert!(
                rewrite_presigned_url_for_public_proxy(signed, Some(public_base)).is_err(),
                "accepted {public_base}",
            );
        }
    }
}

pub async fn delete_objects(
    client: &S3Client,
    bucket: &str,
    keys: &[String],
) -> anyhow::Result<()> {
    for key in keys {
        client
            .delete_object()
            .bucket(bucket)
            .key(key)
            .send()
            .await
            .with_context(|| format!("delete s3://{bucket}/{key}"))?;
    }
    Ok(())
}
