import { forwardRef, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode } from 'react'
import { onColorText, type GlassVariant } from '@quiz/shared'

type GlassProps = HTMLAttributes<HTMLElement> & {
  variant: GlassVariant
  /** Hero surfaces get tier-3 refraction; everything else stays frosted (performance budget, spec §9.3). */
  hero?: boolean
  /** Player colour: player-owned surfaces are tinted with it. */
  tint?: string
  /** Squishes on press. */
  pressable?: boolean
  /** How loud a button is. One `primary` per screen; `good`/`bad` only for judging; `quiet` and `danger` for rare actions. */
  level?: 'primary' | 'good' | 'bad' | 'quiet' | 'danger'
  /** `big`: the main action of a screen. */
  size?: 'big'
  as?: 'div' | 'section' | 'header' | 'figure' | 'li' | 'span' | 'button' | 'form' | 'main' | 'ul' | 'ol' | 'article' | 'p'
  type?: 'button' | 'submit'
  disabled?: boolean
  children?: ReactNode
}

/** One glass surface (spec §9.3). The tier is chosen globally by GlassProvider; styling lives in glass.css. */
export const Glass = forwardRef<HTMLElement, GlassProps>(function Glass(
  { variant, hero, tint, pressable, level, size, as, className, style, children, ...rest },
  ref,
) {
  const Tag = (as ?? 'div') as ElementType
  return (
    <Tag
      {...(as === 'button' ? { type: 'button' } : null)}
      {...rest}
      ref={ref}
      className={`glass glass--${variant}${className ? ` ${className}` : ''}`}
      data-hero={hero ? '' : undefined}
      data-pressable={pressable ? '' : undefined}
      data-tinted={tint ? '' : undefined}
      data-level={level}
      data-size={size}
      style={tint ? ({ ...style, '--player': tint, '--player-text': onColorText(tint) } as CSSProperties) : style}
    >
      {children}
    </Tag>
  )
})
