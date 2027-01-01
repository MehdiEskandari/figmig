//! Snapshot trigger policy — env-loaded so the realtime room manager
//! and the worker share the same thresholds without code changes.

use std::time::Duration;

const DEFAULT_OP_THRESHOLD: u32 = 500;
const DEFAULT_TIME_THRESHOLD_SEC: u64 = 300;
const DEFAULT_BYTES_THRESHOLD: u64 = 80 * 1024 * 1024;

#[derive(Debug, Clone, Copy)]
pub struct SnapshotPolicy {
    pub op_threshold: u32,
    pub time_threshold: Duration,
    pub bytes_threshold: u64,
}

impl Default for SnapshotPolicy {
    fn default() -> Self {
        Self {
            op_threshold: DEFAULT_OP_THRESHOLD,
            time_threshold: Duration::from_secs(DEFAULT_TIME_THRESHOLD_SEC),
            bytes_threshold: DEFAULT_BYTES_THRESHOLD,
        }
    }
}

impl SnapshotPolicy {
    pub fn from_env() -> Self {
        let op_threshold = parse_u32("SNAPSHOT_OP_THRESHOLD", DEFAULT_OP_THRESHOLD);
        let time_threshold = Duration::from_secs(parse_u64(
            "SNAPSHOT_TIME_THRESHOLD_SEC",
            DEFAULT_TIME_THRESHOLD_SEC,
        ));
        let bytes_threshold = parse_u64("SNAPSHOT_BYTES_THRESHOLD", DEFAULT_BYTES_THRESHOLD);
        Self {
            op_threshold,
            time_threshold,
            bytes_threshold,
        }
    }

    /// Returns true iff at least one of the three triggers fires.
    /// Pure-quiet docs (zero ops since last snapshot) never trigger via
    /// the time threshold.
    pub fn should_snapshot(
        &self,
        ops_since_snapshot: u32,
        time_since_snapshot: Duration,
        live_bytes: u64,
    ) -> bool {
        if ops_since_snapshot >= self.op_threshold {
            return true;
        }
        if ops_since_snapshot > 0 && time_since_snapshot >= self.time_threshold {
            return true;
        }
        if live_bytes >= self.bytes_threshold {
            return true;
        }
        false
    }
}

fn parse_u32(key: &str, default: u32) -> u32 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

fn parse_u64(key: &str, default: u64) -> u64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> SnapshotPolicy {
        SnapshotPolicy {
            op_threshold: 500,
            time_threshold: Duration::from_secs(300),
            bytes_threshold: 80 * 1024 * 1024,
        }
    }

    #[test]
    fn ops_threshold_fires() {
        assert!(policy().should_snapshot(500, Duration::ZERO, 0));
        assert!(!policy().should_snapshot(499, Duration::ZERO, 0));
    }

    #[test]
    fn time_threshold_requires_some_activity() {
        // 0 ops in 1h — quiet doc, don't compact.
        assert!(!policy().should_snapshot(0, Duration::from_secs(3600), 0));
        // 1 op + 5 min — fire.
        assert!(policy().should_snapshot(1, Duration::from_secs(300), 0));
    }

    #[test]
    fn bytes_threshold_fires_regardless_of_activity() {
        assert!(policy().should_snapshot(0, Duration::ZERO, 80 * 1024 * 1024));
    }

    #[test]
    fn defaults_are_documented_constants() {
        let p = SnapshotPolicy::default();
        assert_eq!(p.op_threshold, 500);
        assert_eq!(p.time_threshold, Duration::from_secs(300));
        assert_eq!(p.bytes_threshold, 80 * 1024 * 1024);
    }
}
