---
name: gamechanger-roulette-design
description: Design and implement the Game Changer-inspired Roulette feature in Jackpardy's React/TypeScript web app using plain modern CSS. Use for roulette wheel screens, contestant/mobile interfaces, host controls, stage/projector views, result reveals, transitions, animation, accessibility, or any visual work on the Roulette feature. Preserve a close homage to the colorful, theatrical, geometric visual language of Dropout's Game Changer while using original assets and branding.
---

# Game Changer-Inspired Roulette UI

## Creative brief
Build a **classic Game Changer-inspired television game-show experience**, not a casino, sportsbook, or generic SaaS dashboard. The **roulette wheel is the hero**. Aim for saturated stage colors, strong graphic shapes, thick outlines, punchy display typography, playful asymmetry, bright studio lights, and high-energy but controlled reveals. The result should feel like a close visual homage, with original logo, illustrations, wheel artwork, audio, and copy; do not trace, scrape, or reproduce the show's protected graphics or imply official affiliation.

## Relationship to Jackpardy
- This skill governs **Roulette feature routes and components only**. The existing `modern-ui-design` skill continues to govern Jeopardy/Jackpardy screens.
- Respect `.kiro/steering/project.md` and project architecture. Use React + TypeScript + plain CSS. No Tailwind, MUI, CSS framework, or new dependencies without permission.
- Inspect existing file names and component structure; **do not assume** Roulette components or routes exist.
- Preserve Socket.IO, API, game state, permissions, scoring, and current gameplay. Never leak host-only information to players.
- Prefer scoped `.roulette-*` classes and feature-local CSS variables so the two themes can coexist. Do not replace global `:root` tokens used by Jackpardy.

## Design hierarchy
1. **Wheel first:** largest and clearest object on the stage; fixed pointer, readable segment labels, prominent current selection.
2. **Contestants second:** clear player names, statuses, scores, and turn ownership, legible from a TV.
3. **Controls third:** host commands are obvious but do not compete with the wheel. Mobile players see only their relevant actions.
4. **Stage framing:** geometric blocks, angled panels, concentric circles, punchy border treatments, and theatrical lighting support the game rather than becoming noise.

## Mandatory references
- Read [references/design-system.md](references/design-system.md) before writing Roulette CSS, typography, or layout.
- Read [references/wheel-and-motion.md](references/wheel-and-motion.md) before building the wheel, spin behavior, reveal states, or animation.
- Read [references/screen-patterns.md](references/screen-patterns.md) before implementing a host, player, or TV screen.

## Workflow
1. **Audit:** inspect `client/index.html`, existing styles, app routing, target components, gameplay states, and steering rules. Identify existing wheel logic, if any. Do not overwrite unrelated Jackpardy UI.
2. **Plan states:** document `lobby`, `ready`, `spinning`, `settling`, `revealed`, and `next-round` (adapt to actual game). For each, identify the visible information and permitted actions for host, player, and stage.
3. **Apply scoped tokens:** put the palette, typography, outlines, geometry, spacing, and motion in a Roulette theme wrapper. Use reference recipes, adjusting only when needed for contrast and viewport constraints.
4. **Build the wheel:** prefer SVG for crisp, mathematically accurate wedges, labels, and pointer; use CSS for stage framing and motion. Ensure the selected wedge is determined by game state, not by a visual-only random animation.
5. **Build stage and controls:** create a strong central composition for TV/desktop; create compact, thumb-friendly player views; keep host production controls separated from stage visuals.
6. **Polish:** add anticipation, spin, settle, reveal, and celebration motion with reduced-motion alternatives; avoid looping decorative animations during reading or decision-making.
7. **Verify:** run available build/tests; inspect mobile 375–430px, laptop 1280px, and 16:9 projector/TV 1920×1080. Check contrast, pointer alignment, segment legibility, no accidental page overflow, keyboard navigation, and offline font fallback.

## Non-negotiable rules
- No casino tropes: avoid green felt, poker chips, slot-machine chrome, gambling UI, and money-first gold treatments.
- Avoid Jackpardy's midnight-blue glass-card styling inside Roulette. Use **flat saturated blocks, confident outlines, and graphic depth** instead.
- No nested-card soup, generic dashboard tables as the main experience, or excessive tiny status pills.
- Never let decoration cover wheel labels, pointer, buttons, or contestant names.
- Use `button` for actions, accessible labels for icon-only controls, and visible `:focus-visible` states.
- Respect `prefers-reduced-motion`; announce wheel results via a polite live region without repeating during every frame.
- If a wheel spin is network-authoritative, host/server decides result and all clients animate to the same final segment. Prevent duplicate spin actions.
- Use original artwork and original Roulette branding. Do not use the official Game Changer logo, Dropout wordmark, official music, or copied promotional assets unless the user supplies rights-cleared materials.

## Completion checklist
Report what files changed, which views/states were updated, whether the build passed, and any unverified browser/device checks. Do not claim visual QA without actually viewing the rendered UI.
