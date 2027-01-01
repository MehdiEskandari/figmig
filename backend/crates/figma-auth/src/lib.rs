//! Authentication primitives:
//! - `password`: Argon2id hashing with OWASP-2026 parameters.
//! - `jwt`: RS256 access-token issuer + verifier.
//! - `session`: Redis-backed refresh-session store (opaque tokens, SHA-256 hashed).

pub mod jwt;
pub mod password;
pub mod session;

pub use jwt::{Claims, JwtIssuer, JwtVerifier, RealtimeClaims};
pub use password::Argon2idHasher;
pub use session::{NewSession, RedisSessionStore};
