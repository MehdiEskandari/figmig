//! Document metadata + ACL types. Document content (Yrs subdocs, updates,
//! snapshots) lives in figma-crdt and is not modeled here.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

/// Per-document role layered on top of workspace membership.
///
/// `Ord` ranks Owner > Editor > Commenter > Viewer.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum DocRole {
    Viewer,
    Commenter,
    Editor,
    Owner,
}

#[derive(Debug, Error)]
#[error("unknown document role: {0}")]
pub struct UnknownDocRole(pub String);

impl DocRole {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Viewer => "viewer",
            Self::Commenter => "commenter",
            Self::Editor => "editor",
            Self::Owner => "owner",
        }
    }
}

impl std::str::FromStr for DocRole {
    type Err = UnknownDocRole;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "viewer" => Ok(Self::Viewer),
            "commenter" => Ok(Self::Commenter),
            "editor" => Ok(Self::Editor),
            "owner" => Ok(Self::Owner),
            other => Err(UnknownDocRole(other.to_owned())),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AclPrincipalType {
    User,
}

#[derive(Debug, Error)]
#[error("unknown ACL principal type: {0}")]
pub struct UnknownPrincipalType(pub String);

impl AclPrincipalType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
        }
    }
}

impl std::str::FromStr for AclPrincipalType {
    type Err = UnknownPrincipalType;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "user" => Ok(Self::User),
            other => Err(UnknownPrincipalType(other.to_owned())),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Document {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub owner_user_id: Uuid,
    pub schema_version: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DocumentAcl {
    pub workspace_id: Uuid,
    pub document_id: Uuid,
    pub principal_type: AclPrincipalType,
    pub principal_id: Uuid,
    pub role: DocRole,
    pub added_at: DateTime<Utc>,
}

/// Effective per-document role for a user.
///
/// Precedence (highest wins):
///   1. **Doc owner** — `owner_user_id == user_id` → always `Owner`.
///   2. **Document ACL** — explicit per-doc grant overrides any workspace
///      default, including downgrades (e.g. a workspace `admin` with
///      `acl_role = Viewer` on a sensitive doc is effectively `Viewer`).
///   3. **Workspace role** — mapped to a doc role when no ACL entry exists.
///   4. None — user has no access.
pub fn effective_doc_role(
    workspace_role: Option<crate::tenancy::WorkspaceRole>,
    acl_role: Option<DocRole>,
    is_owner: bool,
) -> Option<DocRole> {
    if is_owner {
        return Some(DocRole::Owner);
    }
    if let Some(acl) = acl_role {
        return Some(acl);
    }
    workspace_role.map(workspace_role_to_doc_role)
}

pub fn workspace_role_to_doc_role(role: crate::tenancy::WorkspaceRole) -> DocRole {
    use crate::tenancy::WorkspaceRole;
    match role {
        WorkspaceRole::Owner | WorkspaceRole::Admin => DocRole::Owner,
        WorkspaceRole::Editor => DocRole::Editor,
        WorkspaceRole::Viewer => DocRole::Viewer,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tenancy::WorkspaceRole;

    #[test]
    fn doc_role_order_owner_is_highest() {
        assert!(DocRole::Owner > DocRole::Editor);
        assert!(DocRole::Editor > DocRole::Commenter);
        assert!(DocRole::Commenter > DocRole::Viewer);
    }

    #[test]
    fn owner_user_always_owns_doc() {
        let r = effective_doc_role(None, None, true);
        assert_eq!(r, Some(DocRole::Owner));
    }

    #[test]
    fn workspace_admin_maps_to_doc_owner() {
        let r = effective_doc_role(Some(WorkspaceRole::Admin), None, false);
        assert_eq!(r, Some(DocRole::Owner));
    }

    #[test]
    fn acl_overrides_workspace_role_upward() {
        let r = effective_doc_role(Some(WorkspaceRole::Viewer), Some(DocRole::Editor), false);
        assert_eq!(r, Some(DocRole::Editor));
    }

    #[test]
    fn acl_overrides_workspace_role_downward() {
        // Per spec: doc owner > ACL > workspace role.
        // A workspace admin with an ACL of Viewer is effectively Viewer here.
        let r = effective_doc_role(Some(WorkspaceRole::Admin), Some(DocRole::Viewer), false);
        assert_eq!(r, Some(DocRole::Viewer));
    }

    #[test]
    fn no_acl_falls_back_to_workspace_role() {
        let r = effective_doc_role(Some(WorkspaceRole::Editor), None, false);
        assert_eq!(r, Some(DocRole::Editor));
    }

    #[test]
    fn no_access_returns_none() {
        let r = effective_doc_role(None, None, false);
        assert_eq!(r, None);
    }
}
