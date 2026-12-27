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

  interface Use {
    readonly selector: string
    readonly values: readonly string[]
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
  const valuesIn = (style: CSSStyleDeclaration): string[] =>
    split(style.cssText, ';').flatMap((declaration) => {
      const at = declaration.indexOf(':')
      const name = declaration.slice(0, at).trim()
      const value = declaration.slice(at + 1).trim()
      if (name.startsWith('--')) {
        definitions.set(name, [...(definitions.get(name) ?? []), value])
        return []
      }
      return /var\(/i.test(value) ? [value] : []
    })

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
        const values = valuesIn(rule.style)
        if (values.length > 0 && selector !== '')
          uses.push({ selector, values })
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

  /** Reports the names in a value that resolve to nothing where the value is used. */
  const check = (
    value: string,
    style: CSSStyleDeclaration,
    seen: readonly string[],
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
        if (fallback !== undefined) check(fallback, style, seen)
        else report(name, style, seen)
      }
      const next = value.slice(end).search(/var\(/i)
      at = next === -1 ? -1 : end + next
    }
  }

  const report = (
    name: string,
    style: CSSStyleDeclaration,
    seen: readonly string[],
  ): void => {
    const defined = definitions.get(name) ?? []
    // Declared with an empty value, which a utility sheet does to switch a part off.
    if (defined.includes('')) return
    const aliases = defined.filter((value) => /var\(/i.test(value))
    if (aliases.length === 0 || seen.includes(name)) {
      undefinedNames.add(name)
      return
    }
    for (const alias of aliases) check(alias, style, [...seen, name])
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

  for (const { selector, values } of uses) {
    for (const part of split(selector, ',')) {
      const pseudo = part.match(PSEUDO)?.[1]
      const host = part.replace(PSEUDO, '')
      const drawn = /[\s>+~]$|^$/.test(host) ? `${host}*` : host
      for (const element of matching(pseudo ? drawn : part)) {
        if (getComputedStyle(element).display === 'none') continue
        const style = getComputedStyle(element, pseudo ? `::${pseudo}` : null)
        if (pseudo && /^(none|normal)$/.test(style.content)) continue
        for (const value of values) check(value, style, [])
      }
    }
  }
  for (const element of matching('[style*="--"]')) {
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) {
      continue
    }
    const style = getComputedStyle(element)
    if (style.display === 'none') continue
    for (const value of valuesIn(element.style)) check(value, style, [])
  }

  return {
    undefined: [...undefinedNames],
    unreadable: [...unreadable],
  }
}
