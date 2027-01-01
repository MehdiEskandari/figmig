---
id: contributing-documentation
type: guide
surface: Documentation maintenance
owners:
  - docs
tags:
  - docs
  - maintenance
  - agents
status: active
last_verified: 2026-07-14
---

# Documentation Maintenance

## Purpose

The handbook should reduce source-discovery time without becoming a second implementation. Document durable boundaries, ownership, flows, invariants, commands, and uncertainty.

## Document Types

| Location | Content |
| --- | --- |
| `architecture/` | current system structure and ownership |
| `operations/` | executable runbooks |
| `workflows/` | repeatable engineering methods |
| `reference/` | concise route/config/runtime lookup |
| `backlog/` | explicit uncertainty requiring verification |
| `contributing/` | handbook rules |

## Frontmatter

Every canonical Markdown file uses:

```yaml
---
id: unique-kebab-case-id
type: architecture
surface: Human-readable scope
owners:
  - apps/or/backend/path
tags:
  - searchable-tag
status: active
last_verified: YYYY-MM-DD
---
```

Rules:

- `id` is unique.
- owners must exist.
- owners may be directories when the document is intentionally cross-cutting.
- `last_verified` means source was checked, not merely prose was edited.
- do not invent implementation coverage percentages.

Parity Ops percentages are allowed in its generated progress report because
the formula is executable and documented in `docs/operations/parity-ops.md`.
They remain workflow metrics, not product-completeness claims.

Directional product-distance ranges are allowed only in `docs/reference/product-maturity.md`, where they must be labeled as heuristic ranges and backed by a status scorecard. They are not release metrics.

## Capability Claims

Use the status vocabulary from `docs/reference/product-maturity.md`:

- `Operational`
- `Substantial`
- `Partial`
- `Shell`
- `Unavailable`
- `Unverified`

A visible control, route, schema, or test fixture does not prove a complete capability. Trace:

1. the user action
2. the active owner
3. the mutation or query
4. persistence and collaboration behavior
5. reset and failure lifecycle
6. focused validation

When any required layer is absent, use `Partial`, `Shell`, or `Unverified` rather than implying completion.

## Writing Rules

- State what active code does.
- Name the executable authority.
- Separate current behavior from recommendations.
- Mark scaffolding and uncertainty explicitly.
- Prefer route families over copying hundreds of endpoints.
- Prefer call-flow diagrams over large prose blocks.
- Keep commands copyable from the stated working directory.
- Never include secrets, real tokens, private user data, or production identifiers.
- Do not preserve old docs solely to avoid deletion; history belongs in Git.

## Updating After Code Changes

Update docs when a change alters:

- service responsibility
- runtime entrypoint
- route family
- public/browser storage contract
- protocol or manifest schema
- required environment
- development or validation command
- ownership boundary
- durable debugging or parity method

Do not update architecture docs for a local rename that leaves the contract unchanged.

## Verification

Run:

```bash
node scripts/ai-specs.mjs validate
```

Then inspect references:

```bash
rg -n '`(apps|backend|docs)/[^`]+`' docs
```

For each touched command, compare against:

- `package.json`
- `backend/Makefile`
- `start_all.sh`
- owning script `--help` or source

## Review Checklist

- [ ] Source under `apps/` or `backend/` was inspected.
- [ ] Active versus stale/scaffold code is distinguished.
- [ ] Owner paths exist.
- [ ] Commands match current scripts.
- [ ] No unsupported completeness or parity claim was added.
- [ ] UI shells, backend scaffolds, and operational product paths are distinguished.
- [ ] Cross-layer consumers are linked.
- [ ] Uncertainty is added to `docs/backlog/revalidation.md`.
- [ ] `node scripts/ai-specs.mjs validate` passes.
