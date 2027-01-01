//! Converter-manifest wire contract shared by import, export, and tooling.

use std::collections::HashSet;

use serde_json::Value;

pub const MANIFEST_SCHEMA_VERSION: u64 = 1;
/// Per-manifest technical ceiling shared by API import and converter/export
/// fetches. This is deliberately not a per-user or aggregate storage quota.
pub const MAX_MANIFEST_BYTES: usize = 1024 * 1024 * 1024;

pub const fn manifest_exceeds_size_limit(length: u64) -> bool {
    length > MAX_MANIFEST_BYTES as u64
}

pub fn parse_and_validate_manifest(input: &str) -> Result<Value, String> {
    let value: Value = serde_json::from_str(input)
        .map_err(|error| format!("manifest is not valid JSON: {error}"))?;
    validate_manifest_value(&value)?;
    Ok(value)
}

pub fn validate_manifest_value(value: &Value) -> Result<(), String> {
    let root = value.as_object().ok_or_else(|| {
        format!(
            "manifest root must be a JSON object, found {}",
            json_type_name(value)
        )
    })?;
    let version = root
        .get("schemaVersion")
        .or_else(|| root.get("manifestVersion"))
        .ok_or_else(|| {
            "manifest missing required field `schemaVersion` (or legacy `manifestVersion`)"
                .to_owned()
        })?;
    let version = version.as_u64().ok_or_else(|| {
        format!(
            "manifest field `schemaVersion` must be a positive integer, found {}",
            json_type_name(version)
        )
    })?;
    if version != MANIFEST_SCHEMA_VERSION {
        return Err(format!(
            "manifest field `schemaVersion` must equal {MANIFEST_SCHEMA_VERSION}, found {version}"
        ));
    }

    let pages = root
        .get("pages")
        .ok_or_else(|| "manifest missing required field `pages`".to_owned())?
        .as_array()
        .ok_or_else(|| "manifest field `pages` must be an array".to_owned())?;
    let mut page_ids = HashSet::new();
    let mut every_page_has_nodes = !pages.is_empty();
    for (index, page) in pages.iter().enumerate() {
        let page = page.as_object().ok_or_else(|| {
            format!(
                "manifest field `pages[{index}]` must be an object, found {}",
                json_type_name(page)
            )
        })?;
        if let Some(id) = page.get("id") {
            let id = id
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    format!("manifest field `pages[{index}].id` must be a non-empty string")
                })?;
            if !page_ids.insert(id.to_owned()) {
                return Err(format!("manifest contains duplicate page id `{id}`"));
            }
        }
        if let Some(top_level_ids) = page.get("topLevelIds") {
            let top_level_ids = top_level_ids.as_array().ok_or_else(|| {
                format!("manifest field `pages[{index}].topLevelIds` must be an array")
            })?;
            if top_level_ids.iter().any(|value| !value.is_string()) {
                return Err(format!(
                    "manifest field `pages[{index}].topLevelIds` must contain only strings"
                ));
            }
        }
        every_page_has_nodes &= page.get("nodes").is_some_and(Value::is_array);
    }

    let top_level_nodes = root.get("nodes").and_then(Value::as_array);
    if top_level_nodes.is_none() && !every_page_has_nodes {
        return Err(
            "manifest must contain a top-level `nodes` array or a `nodes` array on every page"
                .to_owned(),
        );
    }
    if let Some(nodes) = top_level_nodes {
        let mut node_ids = HashSet::new();
        for (index, node) in nodes.iter().enumerate() {
            let node = node.as_object().ok_or_else(|| {
                format!(
                    "manifest field `nodes[{index}]` must be an object, found {}",
                    json_type_name(node)
                )
            })?;
            if let Some(id) = node.get("id") {
                let id = id
                    .as_str()
                    .filter(|value| !value.is_empty())
                    .ok_or_else(|| {
                        format!("manifest field `nodes[{index}].id` must be a non-empty string")
                    })?;
                if !node_ids.insert(id.to_owned()) {
                    return Err(format!("manifest contains duplicate node id `{id}`"));
                }
            }
        }
    }

    let image_map = root
        .get("imageMap")
        .ok_or_else(|| "manifest missing required field `imageMap`".to_owned())?
        .as_object()
        .ok_or_else(|| "manifest field `imageMap` must be an object".to_owned())?;
    if image_map.values().any(|value| !value.is_string()) {
        return Err("manifest field `imageMap` values must be strings".to_owned());
    }

    if let Some(tree) = root.get("tree") {
        if !(tree.is_object() || tree.is_null()) {
            return Err(format!(
                "manifest field `tree` must be an object or null, found {}",
                json_type_name(tree)
            ));
        }
    }
    Ok(())
}

fn json_type_name(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_current_converter_layout() {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p", "topLevelIds":["n"]}],
            "nodes": [{"id":"n", "pageId":"p", "type":"FRAME"}],
            "imageMap": {"hash":"https://assets.example/hash.png"}
        });
        assert!(validate_manifest_value(&manifest).is_ok());
    }

    #[test]
    fn accepts_legacy_page_owned_nodes() {
        let manifest = serde_json::json!({
            "manifestVersion": 1,
            "pages": [{"id":"p", "nodes":[]}],
            "imageMap": {}
        });
        assert!(validate_manifest_value(&manifest).is_ok());
    }

    #[test]
    fn rejects_duplicate_node_ids() {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p"}],
            "nodes": [{"id":"n"},{"id":"n"}],
            "imageMap": {}
        });
        assert!(validate_manifest_value(&manifest)
            .unwrap_err()
            .contains("duplicate node id"));
    }

    #[test]
    fn manifest_size_limit_accepts_one_gibibyte_and_rejects_the_next_byte() {
        assert_eq!(MAX_MANIFEST_BYTES, 1_073_741_824);
        assert!(!manifest_exceeds_size_limit(MAX_MANIFEST_BYTES as u64));
        assert!(manifest_exceeds_size_limit(MAX_MANIFEST_BYTES as u64 + 1));
    }
}
