import type { CSSProperties } from 'react'
import type { Palette } from '@quiz/shared'

/** The living content layer behind the glass: five soft colour fields drifting slowly (spec §9.1). */
export function MeshBackground({ palette }: { palette: Palette }) {
  return (
    <div className="mesh" aria-hidden="true">
      {palette.colors.map((c, i) => (
        <span key={i} className={`blob b${i}`} style={{ '--c': c } as CSSProperties} />
      ))}
    </div>
  )
}
