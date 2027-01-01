import { useMemo } from "react";

/**
 * RuLEEtte wheel — SVG wedges for crisp geometry at any segment count.
 *
 * Geometry convention (single, consistent — per wheel-and-motion.md):
 *  - Wedge i spans angles [i*wedge, (i+1)*wedge), measured CLOCKWISE from the TOP
 *    (12 o'clock), where the fixed pointer sits.
 *  - A wedge's CENTER is at (i + 0.5) * wedge from the top.
 *  - To bring wedge i under the pointer, rotate the wheel so that center aligns to
 *    0deg at the top: rotation = -(i + 0.5) * wedge  (+ whole turns for the spin).
 *
 * The wheel element rotates; the pointer is a separate fixed element (not here).
 * The SELECTED index is authoritative (passed in); this component only renders +
 * computes the resting rotation. The animation (duration/turns) is applied by the
 * parent via the `rotation` prop so the server-decided result drives it.
 */

export interface WheelSegment {
  id: string;
  label: string;
  /** fill color (already contrast-checked by the caller/palette). */
  color: string;
  /** text color for the label. */
  ink?: string;
}

/** SVG coordinates for a point on a circle, angle measured clockwise from top. */
function pointOnCircle(cx: number, cy: number, r: number, angleDeg: number) {
  // Clockwise from top (12 o'clock): top is -90deg in standard math orientation.
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

/**
 * Resting rotation (degrees) that puts wedge `index` under the pointer.
 * `pointerAngle` is where the fixed pointer sits, measured clockwise from the top
 * (0 = 12 o'clock, 90 = 3 o'clock). For the horizontal stage the wheel is clipped on
 * the left and the pointer is at 3 o'clock, so pass pointerAngle = 90.
 */
export function rotationForIndex(index: number, count: number, pointerAngle = 0): number {
  const wedge = 360 / count;
  const center = (index + 0.5) * wedge; // wedge center, clockwise from top
  // Rotate so the wedge center lands on the pointer angle.
  return pointerAngle - center;
}

export function RouletteWheel({
  segments,
  rotation,
  reducedMotion = false,
  size = 100,
}: {
  segments: WheelSegment[];
  /** Total rotation to apply (incl. whole turns for a spin). */
  rotation: number;
  reducedMotion?: boolean;
  /** SVG viewBox size (unitless); the element is sized by CSS. */
  size?: number;
}) {
  const n = Math.max(segments.length, 1);
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 2; // leave room for the outer ink ring stroke
  const wedge = 360 / n;

  const paths = useMemo(() => {
    return segments.map((seg, i) => {
      const start = i * wedge;
      const end = (i + 1) * wedge;
      const p1 = pointOnCircle(cx, cy, r, start);
      const p2 = pointOnCircle(cx, cy, r, end);
      const largeArc = wedge > 180 ? 1 : 0;
      const d = `M ${cx} ${cy} L ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArc} 1 ${p2.x} ${p2.y} Z`;
      // Label placed along the wedge center, partway out from the hub.
      const labelPos = pointOnCircle(cx, cy, r * 0.62, start + wedge / 2);
      const labelAngle = start + wedge / 2; // rotate text to sit radially, upright-ish
      return { seg, d, labelPos, labelAngle };
    });
  }, [segments, wedge, cx, cy, r]);

  return (
    <svg
      className={`roulette-wheel-svg ${reducedMotion ? "reduced" : ""}`}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="RuLEEtte wheel"
      style={{ transform: `rotate(${rotation}deg)` }}
    >
      {/* Outer ink ring */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#2a1a14" strokeWidth={3} />
      {paths.map(({ seg, d, labelPos, labelAngle }) => (
        <g key={seg.id}>
          <path d={d} fill={seg.color} stroke="#2a1a14" strokeWidth={1.2} />
          <text
            x={labelPos.x}
            y={labelPos.y}
            fill={seg.ink ?? "#2a1a14"}
            fontSize={n > 12 ? 3 : 4}
            fontWeight={800}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(${labelAngle} ${labelPos.x} ${labelPos.y})`}
          >
            {seg.label.length > 14 ? seg.label.slice(0, 13) + "…" : seg.label}
          </text>
        </g>
      ))}
    </svg>
  );
}
