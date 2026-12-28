/**
 * The design system's one source of values, picked on the board's `system`
 * project. `canon/DESIGN.md` and the CSS from `@/design/css` are views of it,
 * and only the `design` gate stage compares them.
 */

/** A color role, its purpose, and the value every surface renders it at. */
export interface ColorToken {
  readonly role: string
  readonly intent: string
  readonly value: string
  /**
   * Roles this one is rendered on top of, named rather than spelled so a ground
   * moving carries every reading measured against it. Empty on a ground itself
   * and on a role with no hex value to measure.
   */
  readonly grounds?: readonly string[]
  /**
   * No rendering surface exercises this value yet, so it is a declaration the
   * system has not tested rather than one it has. Rendered as `? verify`.
   */
  readonly verify?: boolean
}

export interface TypeToken {
  readonly role: string
  readonly family: string
  readonly weight: string
  readonly size: string
  readonly lineHeight: string
  /** The `typeScale` step the role takes, read for its tablet and phone sizes. */
  readonly step?: string
  readonly verify?: readonly ('family' | 'weight' | 'size' | 'lineHeight')[]
}

/**
 * One size the system offers, named apart from any role that takes it. A step
 * names its tablet and phone sizes where it shrinks, which `@/design/css` emits
 * under the `TABLET` and `PHONE` queries.
 */
export interface TypeStep {
  readonly step: string
  readonly size: string
  readonly tablet?: string
  readonly phone?: string
}

export interface SpaceToken {
  readonly step: string
  readonly multiplier: string
  readonly value: string
}

export interface BorderToken {
  readonly role: string
  readonly radius: string
  readonly width: string
  readonly when: string
  /** A radius that steps down on smaller screens, as `TypeStep` sizes do. */
  readonly tablet?: string
  readonly phone?: string
  readonly verify?: readonly ('radius' | 'width')[]
}

/**
 * A shadow, a duration, or an easing curve. A shadow role prefixed `light-`
 * stands in for its unprefixed role on a light ground, as a color role does.
 */
export interface EffectToken {
  readonly role: string
  readonly value: string
  readonly when: string
}

/**
 * Every prose slot is a list of one-line rules rather than a string, so a
 * bullet is the unit the renderer emits and the prose budget counts, and a
 * value needing a paragraph of why goes to `canon/context/features/design.md`.
 */
export interface DesignTokens {
  readonly personality: string
  readonly color: readonly ColorToken[]
  readonly colorRules: readonly string[]
  readonly typeScale: readonly TypeStep[]
  readonly typography: readonly TypeToken[]
  readonly typographyRules: readonly string[]
  readonly spacing: readonly SpaceToken[]
  readonly spacingRules: readonly string[]
  readonly borders: readonly BorderToken[]
  readonly bordersRules: readonly string[]
  readonly layout: readonly string[]
  readonly shadows: readonly EffectToken[]
  readonly motion: readonly string[]
  readonly durations: readonly EffectToken[]
  readonly easings: readonly EffectToken[]
  readonly iconography: readonly string[]
}

/** The monospace stack, taken by code, by product-view text, and by the terminal frames a page embeds. */
const MONO = 'Geist Mono Variable, DejaVu Sans Mono, monospace'

/**
 * Stops at two names and a generic so its `web/src/styles/tokens.css` line
 * stays under 80 columns, where oxfmt and `bun run web:tokens` disagree.
 */
const SANS = 'Geist Variable, DejaVu Sans, sans-serif'

const DARK_GROUNDS = ['background', 'surface', 'raised', 'band'] as const
const LIGHT_GROUNDS = [
  'light-background',
  'light-surface',
  'light-raised',
  'light-band',
] as const

/** The day the record was last read whole, rendered into its frontmatter so `canon design regen` and the review point agree. */
export const REVIEWED = '2026-12-28'

export const TOKENS: DesignTokens = {
  personality:
    'An open page: a plain neutral ground, near black in dark, with ink text in Geist and Geist Mono for code, a command, or shell output. Space parts the sections rather than lines. The vermilion pip of the mark is the one accent, and it fills one card.',

  colorRules: [
    "One accent, the mark's pip, and no second color in a structural role. A theme-fixed surface reads the `--color-dark-*` or `--color-light-*` family.",
    'Every text role clears WCAG AA at 4.5:1 against each ground it is drawn on.',
    '`waiting`, `mascot`, `pick`, and `pull-request` belong to the agent list alone. `warning` and `error` exist only in the terminal, as ANSI codes.',
  ],

  color: [
    {
      role: 'background',
      intent: 'page canvas',
      value: '#0d0d0c',
    },
    {
      role: 'surface',
      intent: 'a check card or a command box',
      value: '#2a2a27',
    },
    {
      role: 'raised',
      intent: 'a menu over the page',
      value: '#333330',
    },
    {
      role: 'band',
      intent: 'the selected row in the agent list',
      value: '#373735',
    },
    {
      role: 'border',
      intent: 'the edge around code, and a divider in a menu',
      value: '#3a3a36',
    },
    {
      role: 'edge',
      intent: 'the lines above and below a prompt',
      value: '#5c5c58',
    },
    {
      role: 'text',
      intent: 'headings, code, a control, the current link',
      value: '#f4f4f2',
      grounds: DARK_GROUNDS,
    },
    {
      role: 'text-body',
      intent: 'default body copy',
      value: '#d2d0cb',
      grounds: DARK_GROUNDS,
    },
    {
      role: 'muted',
      intent: 'leads, captions, and links not current',
      value: '#b0aea7',
      grounds: DARK_GROUNDS,
    },
    {
      role: 'accent',
      intent: 'the pip, the refusal card, and a state that needs a look',
      value: '#ff6b42',
      grounds: ['background', 'surface'],
    },
    {
      role: 'on-accent',
      intent: 'text on the refusal card',
      value: '#160803',
      grounds: ['accent'],
    },
    {
      role: 'success',
      intent: 'done, and a string in code',
      value: '#87d787',
      grounds: ['background'],
    },
    {
      role: 'waiting',
      intent: 'the glyph of a session that needs an answer',
      value: '#e5b567',
    },
    {
      role: 'view-text',
      intent: 'names and headings in the agent list',
      value: '#e6e6e4',
      grounds: ['background', 'band'],
    },
    {
      role: 'view-muted',
      intent: 'status lines and times in the agent list',
      value: '#b4b4b0',
      grounds: ['background', 'band'],
    },
    {
      role: 'pick',
      intent: 'the selected name in the agent list and its menu',
      value: '#b1b9f9',
      grounds: ['background', 'band'],
    },
    {
      role: 'pull-request',
      intent: 'a pull request number in the agent list',
      value: '#b99bff',
      grounds: ['background'],
    },
    {
      role: 'mascot',
      intent: 'the robot above the agent list',
      value: '#d97757',
    },
    { role: 'warning', intent: 'terminal cautions', value: 'ANSI 33' },
    { role: 'error', intent: 'terminal failures', value: 'ANSI 31' },
    {
      role: 'light-background',
      intent: 'page canvas on a light ground',
      value: '#fdfdfc',
    },
    {
      role: 'light-surface',
      intent: 'a check card or a command box, on light',
      value: '#f4f4f2',
    },
    {
      role: 'light-raised',
      intent: 'a menu over the page, on light',
      value: '#ffffff',
    },
    {
      role: 'light-band',
      intent: 'the selected row in the agent list, on light',
      value: '#ececea',
    },
    {
      role: 'light-border',
      intent: 'the edge around code, and a divider in a menu, on light',
      value: '#dcdcd8',
    },
    {
      role: 'light-edge',
      intent: 'the lines above and below a prompt, on light',
      value: '#b9b9b4',
    },
    {
      role: 'light-text',
      intent: 'headings, code, a control, the current link, on light',
      value: '#121212',
      grounds: LIGHT_GROUNDS,
    },
    {
      role: 'light-text-body',
      intent: 'default body copy on a light ground',
      value: '#3b3b38',
      grounds: LIGHT_GROUNDS,
    },
    {
      role: 'light-muted',
      intent: 'leads, captions, and links not current, on light',
      value: '#63625e',
      grounds: LIGHT_GROUNDS,
    },
    {
      role: 'light-accent',
      intent:
        'the pip, the refusal card, and a state that needs a look, on light',
      value: '#c2380e',
      grounds: ['light-background', 'light-surface'],
    },
    {
      role: 'light-on-accent',
      intent: 'text on the refusal card, on light',
      value: '#ffffff',
      grounds: ['light-accent'],
    },
    {
      role: 'light-success',
      intent: 'done, and a string in code, on light',
      value: '#37733a',
      grounds: ['light-background'],
    },
    {
      role: 'light-waiting',
      intent: 'the glyph of a session that needs an answer, on light',
      value: '#94670f',
    },
    {
      role: 'light-view-text',
      intent: 'names and headings in the agent list, on light',
      value: '#1c1c1c',
      grounds: ['light-background', 'light-band'],
    },
    {
      role: 'light-view-muted',
      intent: 'status lines and times in the agent list, on light',
      value: '#5c5c58',
      grounds: ['light-background', 'light-band'],
    },
    {
      role: 'light-pick',
      intent: 'the selected name in the agent list and its menu, on light',
      value: '#121212',
      grounds: ['light-background', 'light-band'],
    },
    {
      role: 'light-pull-request',
      intent: 'a pull request number in the agent list, on light',
      value: '#5c5c58',
      grounds: ['light-background'],
    },
    {
      role: 'light-mascot',
      intent: 'the robot above the agent list, on light',
      value: '#c8623f',
    },
  ],

  typographyRules: [
    'Geist for every role except `code`, `sample`, and `view`, which take Geist Mono.',
    'Tracking tightens with size, from `-0.025em` at `note` to `-0.05em` at `verdict`, and stays at none from `intro` down.',
    'Fifteen steps. Drawn sizes within 1px share one unless that moves a line break, and a new size joins the nearest step.',
  ],

  typeScale: [
    { step: 'verdict', size: '8rem', tablet: '5.25rem', phone: '4.75rem' },
    { step: 'hero', size: '4.5rem', tablet: '3.375rem', phone: '2.5rem' },
    { step: 'card', size: '3.75rem', tablet: '2.75rem' },
    { step: 'quote', size: '3.5rem', tablet: '2.625rem', phone: '1.9375rem' },
    { step: 'display', size: '3.125rem', tablet: '2.5rem', phone: '2rem' },
    { step: 'step', size: '3.125rem', tablet: '2.625rem', phone: '1.875rem' },
    { step: 'heading', size: '1.875rem', phone: '1.375rem' },
    { step: 'note', size: '1.75rem', tablet: '2rem', phone: '1.75rem' },
    {
      step: 'intro',
      size: '1.375rem',
      tablet: '1.1875rem',
      phone: '1.0625rem',
    },
    { step: 'lede', size: '1.25rem', tablet: '1.125rem', phone: '1.0625rem' },
    { step: 'detail', size: '1.125rem', phone: '1rem' },
    { step: 'body', size: '1.0625rem', phone: '1rem' },
    { step: 'view', size: '0.9375rem', tablet: '0.875rem', phone: '0.8125rem' },
    { step: 'label', size: '0.875rem' },
    { step: 'small', size: '0.8125rem' },
  ],

  typography: [
    {
      role: 'verdict',
      family: SANS,
      weight: '600',
      size: '8rem',
      lineHeight: '1',
      step: 'verdict',
    },
    {
      role: 'hero',
      family: SANS,
      weight: '600',
      size: '4.5rem',
      lineHeight: '1',
      step: 'hero',
    },
    {
      role: 'card',
      family: SANS,
      weight: '600',
      size: '3.75rem',
      lineHeight: '1',
      step: 'card',
    },
    {
      role: 'quote',
      family: SANS,
      weight: '600',
      size: '3.5rem',
      lineHeight: '1.07',
      step: 'quote',
    },
    {
      role: 'display',
      family: SANS,
      weight: '600',
      size: '3.125rem',
      lineHeight: '1.05',
      step: 'display',
    },
    {
      role: 'step',
      family: SANS,
      weight: '600',
      size: '3.125rem',
      lineHeight: '1.05',
      step: 'step',
    },
    {
      role: 'heading',
      family: SANS,
      weight: '600',
      size: '1.875rem',
      lineHeight: '1.5',
      step: 'heading',
    },
    {
      role: 'note',
      family: SANS,
      weight: '600',
      size: '1.75rem',
      lineHeight: '1.18',
      step: 'note',
    },
    {
      role: 'intro',
      family: SANS,
      weight: '400',
      size: '1.375rem',
      lineHeight: '1.45',
      step: 'intro',
    },
    {
      role: 'lede',
      family: SANS,
      weight: '400',
      size: '1.25rem',
      lineHeight: '1.45',
      step: 'lede',
    },
    {
      role: 'detail',
      family: SANS,
      weight: '400',
      size: '1.125rem',
      lineHeight: '1.5',
      step: 'detail',
    },
    {
      role: 'body',
      family: SANS,
      weight: '400',
      size: '1.0625rem',
      lineHeight: '1.5',
      step: 'body',
    },
    {
      role: 'label',
      family: SANS,
      weight: '500',
      size: '0.875rem',
      lineHeight: '1.5',
      step: 'label',
    },
    {
      role: 'small',
      family: SANS,
      weight: '500',
      size: '0.8125rem',
      lineHeight: '1.5',
      step: 'small',
    },
    {
      role: 'view',
      family: MONO,
      weight: '400',
      size: '0.9375rem',
      lineHeight: '1.47',
      step: 'view',
    },
    {
      role: 'sample',
      family: MONO,
      weight: '400',
      size: '1.125rem',
      lineHeight: '1.9',
      step: 'detail',
    },
    {
      role: 'code',
      family: MONO,
      weight: '400',
      size: '0.9375rem',
      lineHeight: '1.5',
      step: 'view',
    },
  ],

  spacingRules: [
    'Seven steps. `md` sits at 3.5 because a control needs 14 pixels.',
  ],

  spacing: [
    { step: 'xs', multiplier: '1', value: '0.25rem' },
    { step: 'sm', multiplier: '2', value: '0.5rem' },
    { step: 'md', multiplier: '3.5', value: '0.875rem' },
    { step: 'lg', multiplier: '6', value: '1.5rem' },
    { step: 'xl', multiplier: '10', value: '2.5rem' },
    { step: '2xl', multiplier: '16', value: '4rem' },
    { step: '3xl', multiplier: '24', value: '6rem' },
  ],

  bordersRules: [
    'A fill marks a card or a command box, and a 1px `border` marks code. Nothing takes both.',
    'No line parts two sections, two steps, the header, or the footer. The agent list draws two, above and below its prompt.',
    'One shadow drops behind the refusal card on light. A menu takes `popover`.',
  ],

  borders: [
    {
      role: 'card',
      radius: '14px',
      width: 'none',
      when: 'a check card',
    },
    {
      role: 'panel',
      radius: '12px',
      width: '1px',
      when: 'code, a menu, and the install button',
    },
    {
      role: 'field',
      radius: '10px',
      width: 'none',
      when: 'a command box',
    },
    {
      role: 'action',
      radius: '8px',
      width: 'none',
      when: 'a small control and a menu entry',
    },
    {
      role: 'chip',
      radius: '5px',
      width: 'none',
      when: 'the focus ring of a link or a prompt',
    },
    {
      role: 'marker',
      radius: '2px',
      width: 'none',
      when: 'a scrollbar and the status dot, sized at 6px',
    },
  ],

  layout: [
    'Capture widths: 390, 768, 1280 as evidence, and 1536 swept alone. 320 is the reflow floor, checked for sideways scroll and never captured.',
    'Every width query in the generated stylesheets opens a range one of these widths reaches.',
    'Draw widths: 390, 768, 1280, the capture set. Every pick is also checked for sideways scroll at 320.',
  ],

  shadows: [
    {
      role: 'refusal',
      value: '0 0 #0000',
      when: 'the refusal card, which casts none on dark',
    },
    {
      role: 'popover',
      value:
        '0 0 0 1px rgba(255, 255, 255, 0.1), 0 16px 36px -16px rgba(0, 0, 0, 0.7)',
      when: 'a menu over content',
    },
    {
      role: 'light-refusal',
      value: '8px 8px 0 #121212',
      when: 'the refusal card, on light',
    },
    {
      role: 'light-popover',
      value:
        '0 0 0 1px rgba(0, 0, 0, 0.08), 0 16px 36px -16px rgba(0, 0, 0, 0.3)',
      when: 'a menu over content, on light',
    },
  ],

  durations: [
    { role: 'feedback', value: '120ms', when: 'hover, press, and toggle' },
    { role: 'fade', value: '240ms', when: 'a fade in or out' },
    { role: 'move', value: '400ms', when: 'a row moving in the agent list' },
  ],

  easings: [
    {
      role: 'standard',
      value: 'cubic-bezier(0.3, 0.7, 0.3, 1)',
      when: 'fades and moves',
    },
  ],

  motion: [
    'Three durations and one curve. Nothing fades in on arrival, so every section shows whole before it is reached.',
    "The agent list alone moves by itself, on Claude Code's 1.2s spinner and 1.4s pulse. It rests off screen, under a pointer, and on Pause.",
    'Under reduced motion every end state renders at once, so a duration is never the only way to reach one.',
  ],

  iconography: [
    'No icon library. `assets/brand/mark.svg` is the one authored icon.',
    'The mark takes its colors from `src/design/favicon.ts`: the c in the text ink and the pip in the accent pair.',
    'The terminal draws glyphs: `│ ├ ✓ ! ✗ + - ◆ ◇ ❯`.',
  ],
}

/** A role's value, or `undefined` where the record declares no such role. */
export function colorValue(
  role: string,
  tokens: DesignTokens = TOKENS,
): string | undefined {
  return tokens.color.find((token) => token.role === role)?.value
}
