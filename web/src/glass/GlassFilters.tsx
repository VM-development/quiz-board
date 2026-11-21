import type { GlassVariant } from '@quiz/shared'

/** Fraction of the surface that bends at the edges, and how far (in bounding-box units), per variant. */
const LENS: Record<GlassVariant, { edge: number; scale: number }> = {
  tile: { edge: 0.18, scale: 0.035 },
  card: { edge: 0.1, scale: 0.04 },
  pill: { edge: 0.3, scale: 0.05 },
  button: { edge: 0.3, scale: 0.06 },
  panel: { edge: 0.08, scale: 0.03 },
}

/**
 * Displacement map: red encodes x, green encodes y, and 50% grey (128,128) means "no shift". The edges push the
 * backdrop outward-in, like the rim of a lens, and the flat centre leaves the backdrop untouched.
 */
function lensMap(edge: number): string {
  const e = edge.toFixed(3)
  const f = (1 - edge).toFixed(3)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200" preserveAspectRatio="none">` +
    `<defs>` +
    `<linearGradient id="x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="${e}" stop-color="#800000"/><stop offset="${f}" stop-color="#800000"/><stop offset="1" stop-color="#000000"/></linearGradient>` +
    `<linearGradient id="y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#00ff00"/><stop offset="${e}" stop-color="#008000"/><stop offset="${f}" stop-color="#008000"/><stop offset="1" stop-color="#000000"/></linearGradient>` +
    `</defs>` +
    `<rect width="200" height="200" fill="url(#x)"/><rect width="200" height="200" fill="url(#y)" style="mix-blend-mode:screen"/>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/**
 * The lens filters referenced by tier-3 CSS (`backdrop-filter: url(#lens-card) …`). They must be in the DOM before
 * the tier is enabled, or Chromium renders the surface transparent (spec §9.3): GlassProvider mounts this first.
 */
export function GlassFilters() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <defs>
        {(Object.keys(LENS) as GlassVariant[]).map((v) => (
          <filter
            key={v}
            id={`lens-${v}`}
            x="0"
            y="0"
            width="1"
            height="1"
            filterUnits="objectBoundingBox"
            primitiveUnits="objectBoundingBox"
            colorInterpolationFilters="sRGB"
          >
            <feImage href={lensMap(LENS[v].edge)} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={LENS[v].scale} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        ))}
      </defs>
    </svg>
  )
}
