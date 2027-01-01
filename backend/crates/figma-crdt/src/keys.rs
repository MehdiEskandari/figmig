//! S3 / R2 / MinIO object key builders.
//!
//! The realtime pod and the rollup worker both go through these helpers so
//! the layout stays in sync with `ARCHITECTURE §10.2`.

use uuid::Uuid;

const SEQ_WIDTH: usize = 20;

fn fmt_seq(seq: i64) -> String {
    format!("{seq:0SEQ_WIDTH$}")
}

pub fn page_prefix(workspace_id: Uuid, document_id: Uuid, page_id: &str) -> String {
    format!("workspaces/{workspace_id}/documents/{document_id}/pages/{page_id}")
}

pub fn snapshot_key(workspace_id: Uuid, document_id: Uuid, page_id: &str, seq: i64) -> String {
    format!(
        "{}/snapshots/{}.zst",
        page_prefix(workspace_id, document_id, page_id),
        fmt_seq(seq)
    )
}

pub fn snapshot_prefix(workspace_id: Uuid, document_id: Uuid, page_id: &str) -> String {
    format!(
        "{}/snapshots/",
        page_prefix(workspace_id, document_id, page_id)
    )
}

pub fn rollup_key(workspace_id: Uuid, document_id: Uuid, page_id: &str, seq: i64) -> String {
    format!(
        "{}/updates/{}.zst",
        page_prefix(workspace_id, document_id, page_id),
        fmt_seq(seq)
    )
}

pub fn rollup_prefix(workspace_id: Uuid, document_id: Uuid, page_id: &str) -> String {
    format!(
        "{}/updates/",
        page_prefix(workspace_id, document_id, page_id)
    )
}

/// Extract the seq number from a snapshot or rollup key. Returns `None`
/// for keys not following the `<prefix>/<20-digit>.zst` convention.
pub fn parse_seq_from_key(key: &str) -> Option<i64> {
    let stem = key.rsplit('/').next()?.strip_suffix(".zst")?;
    if stem.len() != SEQ_WIDTH || !stem.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    stem.parse::<i64>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ws() -> Uuid {
        Uuid::parse_str("00000000-0000-0000-0000-000000000001").unwrap()
    }
    fn doc() -> Uuid {
        Uuid::parse_str("00000000-0000-0000-0000-000000000002").unwrap()
    }

    #[test]
    fn snapshot_key_uses_20_digit_padding() {
        let key = snapshot_key(ws(), doc(), "page-1", 7);
        assert!(key.ends_with("/snapshots/00000000000000000007.zst"));
    }

    #[test]
    fn rollup_key_uses_20_digit_padding() {
        let key = rollup_key(ws(), doc(), "page-1", 12345);
        assert!(key.ends_with("/updates/00000000000000012345.zst"));
    }

    #[test]
    fn parse_seq_handles_valid_keys() {
        let key = snapshot_key(ws(), doc(), "page-1", 42);
        assert_eq!(parse_seq_from_key(&key), Some(42));
    }

    #[test]
    fn parse_seq_rejects_non_seq_keys() {
        assert_eq!(parse_seq_from_key("foo/bar/baz.zst"), None);
        assert_eq!(parse_seq_from_key("foo/snapshots/abc.zst"), None);
        assert_eq!(
            parse_seq_from_key("foo/snapshots/00000000000000000007.bin"),
            None
        );
    }

    #[test]
    fn keys_share_a_page_prefix() {
        let snap = snapshot_key(ws(), doc(), "page-1", 1);
        let roll = rollup_key(ws(), doc(), "page-1", 2);
        let prefix = page_prefix(ws(), doc(), "page-1");
        assert!(snap.starts_with(&prefix));
        assert!(roll.starts_with(&prefix));
    }
}
