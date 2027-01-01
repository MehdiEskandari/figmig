---
name: design-with-figmig
description: Inspect the active Figmig file, page, and selected layer before reviewing or changing a design. Use for Figmig UI reviews, design-system application, visual parity work, component changes, inspector fixes, and prompts that refer to the current canvas or selection.
---

# Design With Figmig

Use the `figmig` MCP tools for current canvas context, rendered evidence, and bounded canvas edits. Use normal Codex host tools for repository work. The MCP write surface accepts structured operations only and never arbitrary JavaScript.

## Workflow

1. Call `figmig_get_context` before design-specific work. Keep the returned selection id as the write precondition. If the user changes selection during the task, call it again.
2. If context is unavailable, ask the user to open Figmig and start `npm run start:agents` only when current-canvas context is required. Continue code-only work when it is not required.
3. Call `figmig_capture_evidence` before every canvas task. Inspect the actual rendered image for hierarchy, clipping, overflow, overlap, spacing, typography, contrast, consistency, and fidelity to the request.
4. Classify the request:
   - For review, explanation, or diagnosis, inspect and report without editing.
   - For a canvas edit, call `figmig_apply_operations` with the current selection id and only the minimum bounded operations needed.
   - For repository/UI implementation, use Codex filesystem and browser tools instead of pretending a canvas operation changed code.
5. After every canvas edit, inspect the JPEG returned by `figmig_apply_operations`. Compare before and after against the prompt and any reference evidence. If a visible issue remains, apply a focused repair and inspect the next returned JPEG. Stop after two repair passes and report any unresolved issue honestly.
6. Treat broad redesign prompts as structural work: improve layout hierarchy and relationships, not only color, radius, or typography. Preserve Fill/Hug/Fixed Auto Layout intent rather than relying on numeric patches alone.
7. Preserve unrelated worktree changes. Do not publish, deploy, purchase, or perform external writes without explicit authorization.
8. For visual parity, ground claims in live/reference evidence when available. Do not invent exact measurements from a layer name or screenshot description.
9. Re-read context and capture final evidence after implementation when the task depends on the active selection.

## Tool boundaries

- Use `figmig_get_context` to read the latest viewer context.
- Use `figmig_capture_evidence` for a bounded, rendered selection image before and after work.
- Use `figmig_apply_operations` only for allowlisted, history-backed operations against the current selection id.
- Use `figmig_get_capabilities` when the available integration surface is unclear.
- Use Codex filesystem, terminal, browser, and validation tools for actual implementation.
- Never pass executable code, shell commands, or JavaScript through canvas operations.
- Do not claim a change passed visual QA unless you inspected the returned final image.

## Handoff

Lead with the outcome. Include changed files, validation performed, material caveats, and the next action only when one remains.
