import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from 'react'
import { onColorText, type GlassVariant } from '@quiz/shared'

type GlassProps = HTMLAttributes<HTMLElement> & {
  variant: GlassVariant
  /** Hero surfaces get tier-3 refraction; everything else stays frosted (performance budget, spec §9.3). */
  hero?: boolean
  /** Player colour: player-owned surfaces are tinted with it. */
  tint?: string
  /** Squishes on press. */
  pressable?: boolean
  as?: 'div' | 'section' | 'header' | 'figure' | 'li' | 'span' | 'button' | 'form' | 'main' | 'ul'
  type?: 'button' | 'submit'
  disabled?: boolean
  children?: ReactNode
}

/** One glass surface (spec §9.3). The tier is chosen globally by GlassProvider; styling lives in glass.css. */
export function Glass({ variant, hero, tint, pressable, as, className, style, children, ...rest }: GlassProps) {
  const Tag = (as ?? 'div') as ElementType
  return (
    <Tag
      {...rest}
      className={`glass glass--${variant}${className ? ` ${className}` : ''}`}
      data-hero={hero ? '' : undefined}
      data-pressable={pressable ? '' : undefined}
      data-tinted={tint ? '' : undefined}
      style={tint ? ({ ...style, '--player': tint, '--player-text': onColorText(tint) } as CSSProperties) : style}
    >
      {children}
    </Tag>
  )
}
