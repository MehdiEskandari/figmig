---
id: specs-index
type: index
surface: Product specifications
owners:
  - docs/specs/README.md
  - docs/README.md
tags:
  - specs
  - acceptance
  - agents
status: active
last_verified: 2026-07-13
---

# Product Specifications

There is no trusted repo-wide feature matrix at present.

The previous matrix was retired because it mixed planned behavior, old Figma probes, deleted owner files, and unverified implementation percentages. Use current source and tests as the product truth.

## Before Adding a Spec

Create a focused specification only when a feature needs a durable cross-session contract. It must include:

- exact scope and non-goals
- current owner files that exist
- user-visible behavior
- data and permission invariants
- failure and reset lifecycle
- validation commands
- live Figma evidence requirements when parity is claimed
- `last_verified` date

## Where to Start

- architecture and ownership: `docs/architecture/`
- engineering method: `docs/workflows/`
- validation: `docs/operations/testing-and-validation.md`
- known uncertainty: `docs/backlog/revalidation.md`

Do not recreate broad percentage-based coverage tables without an executable generator and a defined measurement model.
