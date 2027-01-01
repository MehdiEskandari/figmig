//! Scoped deployment settings for auth integration tests only.
//!
//! Each test binary has its own environment. Within a binary, serialize every
//! fixture user so the enabled-signup case cannot race a closed/default case.
//! SMTP is always loopback and deliberately rejects delivery: these tests
//! cover signup/validation/rate limits, not external mailbox acceptance.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use tokio::io::AsyncWriteExt;
use tokio::net::TcpListener;
use tokio::sync::{Mutex, MutexGuard};
use tokio::task::JoinHandle;

static ENVIRONMENT_LOCK: Mutex<()> = Mutex::const_new(());

pub struct AuthFixture {
    previous: Vec<(&'static str, Option<std::ffi::OsString>)>,
    smtp_task: Option<JoinHandle<()>>,
    smtp_attempts: Arc<AtomicUsize>,
    _lock: MutexGuard<'static, ()>,
}

impl AuthFixture {
    pub async fn closed_signup() -> Self {
        Self::new(false).await
    }

    pub async fn enabled_signup() -> Self {
        Self::new(true).await
    }

    async fn new(signup_enabled: bool) -> Self {
        let lock = ENVIRONMENT_LOCK.lock().await;
        let mut fixture = Self {
            previous: Vec::new(),
            smtp_task: None,
            smtp_attempts: Arc::new(AtomicUsize::new(0)),
            _lock: lock,
        };
        fixture.set(
            "PUBLIC_SIGNUP_ENABLED",
            if signup_enabled { "true" } else { "false" },
        );
        fixture.set(
            "EMAIL_VERIFICATION_ENABLED",
            if signup_enabled { "true" } else { "false" },
        );
        fixture.set(
            "EMAIL_PROVIDER",
            if signup_enabled { "smtp" } else { "log" },
        );
        fixture.set("FIGMA_EXTERNAL_BASE_URL", "http://127.0.0.1:8123");
        fixture.set("DEV_RETURN_RESET_TOKEN", "true");

        if signup_enabled {
            let listener = TcpListener::bind("127.0.0.1:0")
                .await
                .expect("loopback SMTP fixture");
            let port = listener.local_addr().expect("SMTP address").port();
            fixture.set("SMTP_HOST", "localhost");
            fixture.set("SMTP_CONNECT_HOST", "127.0.0.1");
            fixture.set("SMTP_PORT", &port.to_string());
            fixture.set("SMTP_USER", "fixture");
            fixture.set("SMTP_PASSWORD", "fixture-only");
            fixture.set("SMTP_FROM", "fixture@example.test");
            fixture.set("SMTP_SECURITY", "starttls");
            fixture.set("SMTP_CONNECT_ATTEMPTS", "1");
            fixture.set("SMTP_TIMEOUT_MS", "1000");
            // Keep an inherited envelope override from changing the fixture.
            fixture.set("SMTP_RETURN_PATH", "fixture@example.test");
            let attempts = Arc::clone(&fixture.smtp_attempts);
            fixture.smtp_task = Some(tokio::spawn(async move {
                while let Ok((mut stream, _)) = listener.accept().await {
                    attempts.fetch_add(1, Ordering::SeqCst);
                    // Reject at greeting, before credentials or mail content.
                    let _ = stream
                        .write_all(b"421 Fixture delivery unavailable\r\n")
                        .await;
                }
            }));
        }
        fixture
    }

    fn set(&mut self, key: &'static str, value: &str) {
        self.previous.push((key, std::env::var_os(key)));
        std::env::set_var(key, value);
    }

    pub fn smtp_attempts(&self) -> usize {
        self.smtp_attempts.load(Ordering::SeqCst)
    }
}

impl Drop for AuthFixture {
    fn drop(&mut self) {
        if let Some(task) = self.smtp_task.take() {
            task.abort();
        }
        for (key, value) in self.previous.iter().rev() {
            match value {
                Some(value) => std::env::set_var(key, value),
                None => std::env::remove_var(key),
            }
        }
    }
}
