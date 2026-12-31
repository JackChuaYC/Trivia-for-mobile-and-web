# Roulette Wheel & Motion Specification

## Wheel visual design
- The wheel is the visual centerpiece: thick outer ink ring, alternating vivid wedges, crisp dark radial dividers, large central hub, and a **stationary triangular pointer** at 12 o'clock.
- Use SVG wedges (`path` arcs) so geometry remains accurate at any segment count. Use an SVG `viewBox` and preserve aspect ratio. Keep text upright or rotate intelligently; for narrow wedges, use short labels or number + accessible legend outside the wheel.
- Avoid adjacent wedges with insufficient contrast. Cycle a curated palette; use ink or white text based on actual fill contrast. Segment selection must be distinguishable beyond color alone.
- Provide an accessible textual list of possible outcomes when wedge labels cannot be read on a small screen.
- Add decorative concentric circles, small dots/lights, or geometric ticks sparingly; never obscure the pointer.

## Geometry and result integrity
- For N equally sized wedges, `wedgeAngle = 360 / N`. Align segment centers with pointer geometry, not wedge boundaries.
- Choose one coordinate convention for SVG paths, CSS rotation, and pointer position. Test first/last wedge and wrap-around at 0/360 degrees.
- Derive target rotation from the **authoritative selected segment index**, plus whole rotations. Animate the wheel only; keep the pointer fixed.
- Store the logical outcome separately from the animation angle. On reconnect, render the correct outcome and stable resting rotation without replaying a spin unexpectedly.
- If wedges have unequal weights, render angular widths from those weights and compute the winning wedge's actual center angle. Do not visually imply equal odds when logic differs.

## State machine
| State | Wheel | Stage | Allowed actions |
|---|---|---|---|
| Lobby | still, inviting | players join | host setup; players join |
| Ready | gentle nonessential emphasis | current contestant highlighted | host spin if permitted |
| Spinning | fast-to-slow continuous rotation | anticipation label; no result | disable duplicate spins |
| Settling | final slow ticks | tension and pointer focus | no spin |
| Revealed | wheel stopped on selected wedge | bold result plaque | next-step actions |
| Next round | resting wheel or reset | contestant transition | host advances |

## Motion choreography
1. **Anticipation** (~250–500ms): stage dims slightly, title shifts, pointer accent appears. Do not delay input response.
2. **Spin** (~3–5s as a configurable presentation default): strong initial acceleration, multiple full turns, smooth deceleration. Respect actual game timing and synchronization.
3. **Settle** (~300–600ms): pointer tick/visual pulse, no false result change.
4. **Reveal** (~300–700ms): result plaque scales/enters with a playful overshoot; contestant panel responds; optional original confetti for special outcomes only.
5. **Recovery**: make next actions obvious and avoid trapping users behind animation.

## Accessibility and robustness
- `prefers-reduced-motion`: skip long rotation; show a brief fade/instant transition to the selected outcome. The result must remain fully available as text.
- Use `aria-live="polite"` on a **single stable result node**, updating only when final result is confirmed. Avoid announcing angle changes or every tick.
- Do not play audio automatically without an appropriate user gesture and mute controls. Audio must be optional and original/rights-cleared.
- Account for background tabs, late joiners, slow devices, and interrupted animations: authoritative state always wins.
- Verify animations do not cause layout shifts; animate `transform` and `opacity` where possible.
- Do not confuse roulette-style random selection with wagering: avoid stakes, betting language, or casino motifs.
