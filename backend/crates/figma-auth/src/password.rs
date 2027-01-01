//! Argon2id password hashing with fixed parameters (OWASP 2026 recommendation).
//!
//! Parameters are intentionally not env-configurable in M1 — the chosen values
//! give ~50 ms hashing time on a 4 vCPU server. Re-tune in a later milestone
//! if profile data justifies it.

use argon2::password_hash::{
    rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
};
use argon2::{Algorithm, Argon2, Params, Version};

const M_COST_KIB: u32 = 19_456;
const T_COST: u32 = 2;
const P_COST: u32 = 1;

#[derive(Clone)]
pub struct Argon2idHasher {
    inner: Argon2<'static>,
}

impl Default for Argon2idHasher {
    fn default() -> Self {
        let params = Params::new(M_COST_KIB, T_COST, P_COST, None)
            .expect("argon2 params are within library bounds");
        Self {
            inner: Argon2::new(Algorithm::Argon2id, Version::V0x13, params),
        }
    }
}

impl Argon2idHasher {
    pub fn hash(&self, password: &str) -> anyhow::Result<String> {
        let salt = SaltString::generate(&mut OsRng);
        let hashed = self
            .inner
            .hash_password(password.as_bytes(), &salt)
            .map_err(|e| anyhow::anyhow!("argon2 hash failed: {e}"))?;
        Ok(hashed.to_string())
    }

    pub fn verify(&self, password: &str, encoded: &str) -> anyhow::Result<bool> {
        let parsed = PasswordHash::new(encoded)
            .map_err(|e| anyhow::anyhow!("stored password hash is not a valid PHC string: {e}"))?;
        match self.inner.verify_password(password.as_bytes(), &parsed) {
            Ok(()) => Ok(true),
            Err(argon2::password_hash::Error::Password) => Ok(false),
            Err(e) => Err(anyhow::anyhow!("argon2 verify failed: {e}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_then_verify_succeeds() {
        let hasher = Argon2idHasher::default();
        let hashed = hasher.hash("correct horse battery staple").unwrap();
        assert!(hasher
            .verify("correct horse battery staple", &hashed)
            .unwrap());
    }

    #[test]
    fn verify_rejects_wrong_password() {
        let hasher = Argon2idHasher::default();
        let hashed = hasher.hash("good").unwrap();
        assert!(!hasher.verify("bad", &hashed).unwrap());
    }

    #[test]
    fn verify_rejects_malformed_hash() {
        let hasher = Argon2idHasher::default();
        assert!(hasher.verify("anything", "not-a-phc-string").is_err());
    }
}
