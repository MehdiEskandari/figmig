# Agent design methods

Last research review: 2026-07-22

The Agents panel `Method` setting is a versioned design-direction contract. It
does not treat a single inspiration shot as a template. Each method combines
recurring principles from multiple collections, explicit anti-patterns, and a
controlled library of three visual references per external method. Each entry
has a stable ID, attribution, and an `enabled` flag so a future manager can let
users keep or remove individual references. Professional & Fast randomly
selects exactly one enabled image per task and passes it to the model as vision
context.

Downloaded images live in the ignored local cache at
`.figmig-cache/design-references/`; they are reused instead of fetched on every
turn. The repository stores only attribution, source URLs, research notes, and
constraints. This is inference-time visual evidence, not model training or a
copied Dribbble corpus. Use only owned or appropriately licensed images if a
future distributable offline dataset is added.

## Methods and evidence

| Method | Primary evidence | Intended use |
| --- | --- | --- |
| Adaptive | [Design inspiration](https://dribbble.com/tags/design-inspiration), [modern web](https://dribbble.com/tags/modern-web-design), [mobile app design](https://dribbble.com/tags/mobile-app-design) | Select the direction from product, audience, density, and tone. |
| Modern | [Modern web design](https://dribbble.com/tags/modern-web-design), [modern website](https://dribbble.com/tags/modern-website), [modern app](https://dribbble.com/tags/modern-app) | Contemporary product and marketing surfaces with modular hierarchy. |
| Minimal | [Minimal](https://dribbble.com/tags/minimal), [minimal app](https://dribbble.com/tags/minimal-app), [minimal editorial](https://dribbble.com/search/minimal%20editorial%20design) | Quiet, precise, content-first interfaces. |
| Editorial | [Editorial website](https://dribbble.com/tags/editorial-website), [editorial design](https://dribbble.com/tags/editorial-design), [editorial web design](https://dribbble.com/tags/editorial-web-design) | Narrative, typography-led, grid-aware compositions. |
| Premium | [Luxury website](https://dribbble.com/tags/luxury-website), [luxury landing page](https://dribbble.com/tags/luxury-landing-page), [premium website](https://dribbble.com/tags/premium-website) | Refined high-value presentation with restrained material cues. |
| Bold | [Bold website](https://dribbble.com/tags/bold-website), [neo-brutalism](https://dribbble.com/tags/neo-brutalism), [brutalism](https://dribbble.com/tags/brutalism) | Expressive, high-contrast work with one dominant compositional gesture. |
| Product / Enterprise | [Enterprise dashboard](https://dribbble.com/tags/enterprise-dashboard), [dashboard design](https://dribbble.com/tags/dashboard-design), [mobile UX](https://dribbble.com/tags/mobile-ux) | Task-first applications, data-heavy workflows, and scalable systems. |
| Based on this design | Current Figmig sibling pages, with [design inspiration](https://dribbble.com/tags/design-inspiration) as secondary comparison | Extend the file's repeated typography, color, spacing, radius, and component language. |

## Evidence protocol

1. Use at least two independent collections or examples before adding a method
   rule. Record the source and the observation, not only an aesthetic label.
2. Separate observed patterns from product requirements. Dribbble evidence may
   suggest composition, hierarchy, type, surface, or art direction, but it
   cannot override usability, accessibility, content, or responsive behavior.
3. Never ask the model to copy a shot. It must synthesize recurring principles
   and preserve the user's content, brand, and design system.
4. Keep the library bounded to three curated references per external method and
   attach exactly one randomly selected enabled image per task. A failed image
   download must degrade to the text research contract, not fail design.
5. Every generated result still passes deterministic layout checks and the
   rendered JPEG visual-review and repair loop.
6. Update method guidance through
   `apps/viewer_app/viewer-app/agent-design-methods.js`, add or revise tests,
   and record the research date here.
7. Run `npm run sync:agent-design-references` to prefill the local cache. Set
   `FIGMIG_DESIGN_REFERENCE_ID` for a deterministic selection during review, or
   `FIGMIG_DESIGN_REFERENCES_DISABLED=1` to run with text evidence only.

## Current-file exploration

`Based on this design` adds a bounded summary of up to 16 pages. Each page can
contribute top-level frame geometry, repeated colors, font families, corner
radii, spacing values, and short text samples. The model must inspect this
evidence before planning. `Based on this design` has no external image library:
the current file is its visual evidence and external references may not replace
its coherent repeated design language.
