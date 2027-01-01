//! Workspace plan tiers + their hard limits.
//!
//! Plans live in `workspaces.plan` as opaque strings (M13.20 ships
//! the column + a PATCH allowlist). M14.10 turns that label into
//! actual gates: each tier has a `PlanLimits` describing how many
//! active documents, members, and projects a workspace can hold.
//! `i32::MAX` represents "unlimited" — paid tiers don't get
//! special-case handling, just a high enough cap to be unreachable
//! in any realistic deployment.
//!
//! Free-tier caps are deliberately generous so a demo workspace
//! doesn't hit them by accident: 10 docs / 3 members / 5 projects.

#[derive(Debug, Clone, Copy)]
pub struct PlanLimits {
    pub max_active_documents: i32,
    pub max_workspace_members: i32,
    pub max_projects: i32,
}

impl PlanLimits {
    pub const UNLIMITED: PlanLimits = PlanLimits {
        max_active_documents: i32::MAX,
        max_workspace_members: i32::MAX,
        max_projects: i32::MAX,
    };

    /// Lookup by raw plan tag (case-insensitive, trimmed). Unknown
    /// values fall back to free — failing closed when an operator
    /// flips a workspace to a tier the binary doesn't know about
    /// is safer than accidentally granting unlimited access.
    pub fn for_plan(plan: &str) -> Self {
        match plan.trim().to_ascii_lowercase().as_str() {
            "free" => PlanLimits {
                max_active_documents: 10,
                max_workspace_members: 3,
                max_projects: 5,
            },
            "starter" => PlanLimits {
                max_active_documents: 25,
                max_workspace_members: 5,
                max_projects: 10,
            },
            "pro" | "professional" => PlanLimits {
                max_active_documents: 200,
                max_workspace_members: 25,
                max_projects: 100,
            },
            "team" | "org" | "organization" | "enterprise" => PlanLimits::UNLIMITED,
            _ => PlanLimits {
                max_active_documents: 10,
                max_workspace_members: 3,
                max_projects: 5,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_caps() {
        let l = PlanLimits::for_plan("free");
        assert_eq!(l.max_active_documents, 10);
        assert_eq!(l.max_workspace_members, 3);
        assert_eq!(l.max_projects, 5);
    }

    #[test]
    fn enterprise_is_unlimited() {
        let l = PlanLimits::for_plan("enterprise");
        assert_eq!(l.max_active_documents, i32::MAX);
        assert_eq!(l.max_workspace_members, i32::MAX);
        assert_eq!(l.max_projects, i32::MAX);
    }

    #[test]
    fn unknown_plan_falls_back_to_free() {
        let l = PlanLimits::for_plan("mystery-tier");
        let free = PlanLimits::for_plan("free");
        assert_eq!(l.max_active_documents, free.max_active_documents);
    }

    #[test]
    fn whitespace_and_case_normalized() {
        let l = PlanLimits::for_plan("  PRO  ");
        assert_eq!(l.max_active_documents, 200);
    }
}
