# Screen Patterns and UX Contracts

## Shared screen language
Use the same color tokens, thick outlines, geometric motifs, oversized type, and original branding across all Roulette routes. Keep the **wheel as the hero** wherever it appears. Avoid forcing Jackpardy's deep-indigo glass cards onto Roulette views.

## Player join (phone)
- Bright, stage-like welcome; large original Roulette wordmark or graphic title; clear room-code entry.
- One dominant join CTA, 44px+ inputs/buttons, safe-area padding, offline/connection feedback.
- No host-only details; no copyrighted Game Changer logo or exact show title treatment.

## Player lobby (phone)
- Playful roster nameplates, clear own-name and turn status, strong waiting-state copy.
- Wheel may appear as a compact decorative preview only if it does not imply an active spin.
- Keep room code and connection state readable, not buried in tiny badges.

## Player active round (phone)
- Prioritize current action and outcome. If player can trigger a spin, place one large `SPIN` button in thumb reach and disable it after acceptance.
- If only host can spin, show an unambiguous `HOST IS SPINNING` / `WAITING FOR HOST` state rather than a misleading button.
- Present final result as large readable text, not color-only wheel position.

## Host console (desktop)
- Separate **production controls** from **stage preview**. Preview should match projector output; controls should not be visible on public stage.
- Show active contestant, round state, wheel outcomes, spin action, next-round action, and connection health.
- Use confirmation only for irreversible actions. Lock spin/advance controls while a transition is pending; show pending and error states.
- Maintain keyboard operability and clear host-only access boundaries.

## Stage / projector (16:9)
- Full-bleed vibrant graphic background; oversized original title plaque; central wheel; contestant nameplates on sides or bottom.
- Maintain safe margins (~4–6%); avoid tiny text. Design for viewing across a room.
- During reveal, use a large result banner, winner highlight, and brief stage response; preserve legibility after animation ends.
- Do not display host controls, secrets, debug labels, or browser-like admin UI.

## Wheel overlay / reveal
- Fixed pointer and visually unambiguous winning wedge.
- If a result contains a long phrase, show a short wedge label plus full outcome in a separate high-contrast result plaque.
- Special results may use more energetic geometry, but all outcomes should share consistent reveal mechanics.

## QA scenarios
Test 6, 8, 12, and 16 wedges; very long labels; no players; one player; slow socket response; simultaneous button presses; disconnect during spin; reconnect after reveal; reduced motion; keyboard-only; small mobile viewport; and projector at 16:9. Verify stage and host agree on final outcome.
