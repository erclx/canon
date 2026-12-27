/**
 * Finds what a rendered frame's stylesheets ask for and nothing answers. A value
 * read off such a frame is the browser's default rather than the design's.
 */
export interface PropertyGaps {
  /** Custom properties an element uses with no definition in reach, by name. */
  readonly undefined: readonly string[]
  /** Sheets of another origin, whose rules the browser keeps from the page. */
  readonly unreadable: readonly string[]
}

/**
 * Computes each named custom property as the value a subject reads, skipping one
 * the frame never defines or that is no such value. Serialized to source and run in the page.
 */
export function readNamedValues(args: {
  readonly subject: string
  readonly named: readonly string[]
}): string[] {
  const property = {
    color: 'background-color',
    radius: 'border-top-left-radius',
    shadow: 'box-shadow',
  }[args.subject]
  if (!property) return []

  const probe = document.createElement('div')
  probe.style.setProperty('transition', 'none', 'important')
  document.body.append(probe)
  const style = getComputedStyle(probe)
  const values = args.named.flatMap((name) => {
    const defined = style.getPropertyValue(name)
    if (defined === '' || !CSS.supports(property, defined)) return []
    probe.style.setProperty(property, `var(${name})`, 'important')
    return [style.getPropertyValue(property)]
  })
  probe.remove()
  return values
}

/** Serialized to source and run in the page, so every helper is declared inside it. */
export function readPropertyGaps(): PropertyGaps {
  const undefinedNames = new Set<string>()
  const unreadable = new Set<string>()
  /** What each property's own declarations say, so an alias is followed to the name behind it. */
  const definitions = new Map<string, string[]>()

  /** One declaration whose value names a custom property, and the elements its rule reaches. */
  interface Use {
    readonly source: string | Element
    readonly style: CSSStyleDeclaration
    readonly property: string
    readonly value: string
  }
  const uses: Use[] = []

  /** Splits on a separator outside every bracket and quote. */
  const split = (text: string, separator: string): string[] => {
    const parts = ['']
    let depth = 0
    let quote = ''
    for (const char of text) {
      if (quote) quote = char === quote ? '' : quote
      else if (char === '"' || char === "'") quote = char
      else if ('([{'.includes(char)) depth += 1
      else if (')]}'.includes(char)) depth -= 1
      if (char === separator && depth === 0 && !quote) parts.push('')
      else parts[parts.length - 1] += char
    }
    return parts.map((part) => part.trim()).filter((part) => part !== '')
  }

  /** Keeps a custom property's own declaration apart, since defining one paints nothing. */
  const collect = (
    style: CSSStyleDeclaration,
    source: string | Element,
  ): void => {
    for (const declaration of split(style.cssText, ';')) {
      const at = declaration.indexOf(':')
      const property = declaration.slice(0, at).trim()
      const value = declaration.slice(at + 1).trim()
      if (property.startsWith('--')) {
        definitions.set(property, [...(definitions.get(property) ?? []), value])
      } else if (/var\(/i.test(value)) {
        uses.push({ source, style, property, value })
      }
    }
  }

  const nest = (selector: string, parent: string): string => {
    if (parent === '') return selector
    return split(selector, ',')
      .map((part) =>
        part.includes('&')
          ? part.replaceAll('&', `:is(${parent})`)
          : `:is(${parent}) ${part}`,
      )
      .join(', ')
  }

  const visitRules = (rules: CSSRuleList, parent: string): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) visitSheet(rule.styleSheet)
        continue
      }
      if (
        rule instanceof CSSMediaRule &&
        !matchMedia(rule.media.mediaText).matches
      ) {
        continue
      }
      if (
        rule instanceof CSSSupportsRule &&
        !CSS.supports(rule.conditionText)
      ) {
        continue
      }
      let selector = parent
      if (rule instanceof CSSStyleRule) {
        selector = nest(rule.selectorText, parent)
      }
      if ('style' in rule && rule.style instanceof CSSStyleDeclaration) {
        collect(rule.style, selector)
      }
      if ('cssRules' in rule && !(rule instanceof CSSKeyframesRule)) {
        visitRules(rule.cssRules as CSSRuleList, selector)
      }
    }
  }

  const visitSheet = (sheet: CSSStyleSheet): void => {
    if (sheet.disabled) return
    const { mediaText } = sheet.media
    if (mediaText !== '' && !matchMedia(mediaText).matches) return
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      unreadable.add(sheet.href ?? 'an inline sheet')
      return
    }
    visitRules(rules, '')
  }

  /** Collects the names in a value that resolve to nothing where the value is used. */
  const check = (
    value: string,
    style: CSSStyleDeclaration,
    seen: readonly string[],
    missing: Set<string>,
  ): void => {
    for (let at = value.search(/var\(/i); at !== -1;) {
      const open = at + 'var('.length
      let depth = 1
      let end = open
      for (; end < value.length && depth > 0; end += 1) {
        if (value[end] === '(') depth += 1
        if (value[end] === ')') depth -= 1
      }
      const inside = value.slice(open, end - 1)
      const comma = inside.indexOf(',')
      const name = (comma === -1 ? inside : inside.slice(0, comma)).trim()
      const fallback = comma === -1 ? undefined : inside.slice(comma + 1)
      if (style.getPropertyValue(name) === '') {
        if (fallback !== undefined) check(fallback, style, seen, missing)
        else report(name, style, seen, missing)
      }
      const next = value.slice(end).search(/var\(/i)
      at = next === -1 ? -1 : end + next
    }
  }

  const report = (
    name: string,
    style: CSSStyleDeclaration,
    seen: readonly string[],
    missing: Set<string>,
  ): void => {
    const defined = definitions.get(name) ?? []
    // Declared with an empty value, which a utility sheet does to switch a part off.
    if (defined.includes('')) return
    const aliases = defined.filter((value) => /var\(/i.test(value))
    if (aliases.length === 0 || seen.includes(name)) {
      missing.add(name)
      return
    }
    for (const alias of aliases) check(alias, style, [...seen, name], missing)
  }

  for (const sheet of [
    ...Array.from(document.styleSheets),
    ...document.adoptedStyleSheets,
  ]) {
    visitSheet(sheet)
  }

  const PSEUDO = /::?(before|after)$/i
  const matching = (selector: string): Element[] => {
    try {
      return Array.from(document.querySelectorAll(selector))
    } catch {
      return []
    }
  }

  for (const element of matching('[style*="--"]')) {
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      collect(element.style, element)
    }
  }

  /** One box a declaration reaches, being an element or a pseudo-element it draws. */
  interface Host {
    readonly element: Element
    readonly pseudo?: string
  }
  const styleOf = ({ element, pseudo }: Host): CSSStyleDeclaration =>
    getComputedStyle(element, pseudo ? `::${pseudo}` : null)

  const hostsOf = (source: string | Element): Host[] => {
    if (typeof source !== 'string') return [{ element: source }]
    return split(source, ',').flatMap((part) => {
      const pseudo = part.match(PSEUDO)?.[1]
      const host = part.replace(PSEUDO, '')
      const drawn = /[\s>+~]$|^$/.test(host) ? `${host}*` : host
      return matching(drawn).map((element) => ({ element, pseudo }))
    })
  }

  const drawn = (host: Host): boolean =>
    getComputedStyle(host.element).display !== 'none' &&
    !(host.pseudo && /^(none|normal)$/.test(styleOf(host).content))

  // A value still moving between two colors would hide that a declaration changed it.
  const still = document.createElement('style')
  still.textContent = '*, *::before, *::after { transition: none !important }'
  const scratch = document.createElement('div')
  scratch.style.display = 'none'
  // In the head, so neither moves a `:last-child` rule on the page.
  document.head.append(still, scratch)

  /** One of each kind of value, so any property accepts two that compute apart. */
  const TRIALS = [
    'initial',
    'inherit',
    'none',
    'rgb(1, 2, 3)',
    '7.3px',
    '0.37',
    '731',
    '731ms',
    'serif',
    'monospace',
    'italic 7px serif',
    '7px 7px rgb(1, 2, 3)',
    'linear-gradient(red, blue)',
    'blur(7px)',
    'translate(7px)',
    '"x"',
  ]

  /** The hosts whose computed value follows this declaration, so one another rule overrides drops out. */
  const followers = (use: Use, hosts: readonly Host[]): readonly Host[] => {
    const { style, property } = use
    const important = style.getPropertyPriority(property)
    const saved = style.cssText
    // The sheet above holds every transition still, so a declaration of one cannot be tried.
    if (property.startsWith('transition')) return hosts
    const trials = TRIALS.filter((trial) => CSS.supports(property, trial))
    scratch.style.cssText = `display: none; ${property}: initial`
    const parts = Array.from(scratch.style)
    const readIn = (computed: CSSStyleDeclaration): string =>
      parts.map((part) => computed.getPropertyValue(part)).join('\n')

    const free = new Set<string>()
    const read = hosts.map(() => new Set<string>())
    for (const trial of trials) {
      scratch.style.setProperty(property, trial)
      free.add(readIn(getComputedStyle(scratch)))
      style.setProperty(property, trial, important)
      hosts.forEach((host, index) => read[index]?.add(readIn(styleOf(host))))
    }
    style.cssText = saved
    // No trial moves this property even unopposed, so nothing shows the declaration loses.
    if (free.size < 2) return hosts
    return hosts.filter((_host, index) => (read[index]?.size ?? 0) > 1)
  }

  for (const use of uses) {
    const missing = new Map<Host, Set<string>>()
    for (const host of hostsOf(use.source).filter(drawn)) {
      const names = new Set<string>()
      check(use.value, styleOf(host), [], names)
      if ([...names].some((name) => !undefinedNames.has(name))) {
        missing.set(host, names)
      }
    }
    if (missing.size === 0) continue
    for (const host of followers(use, [...missing.keys()])) {
      for (const name of missing.get(host) ?? []) undefinedNames.add(name)
    }
  }
  still.remove()
  scratch.remove()

  return {
    undefined: [...undefinedNames],
    unreadable: [...unreadable],
  }
}
