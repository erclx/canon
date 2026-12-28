/**
 * Holds a section prototype to its own id. The main page carries every section
 * at once, so a class or a bare tag one section styles would restyle another,
 * and a second copy of its script would run beside the first.
 */

export type SectionPart = 'markup' | 'style' | 'script'

export type SectionCheck =
  | { readonly kind: 'whole' }
  | { readonly kind: 'section'; readonly id: string }
  | {
      readonly kind: 'unmarked' | 'repeated'
      readonly id: string
      readonly part: SectionPart
    }
  | {
      readonly kind: 'reaches-out'
      readonly id: string
      readonly selector: string
    }

/** The section a page shows alone, named by `data-only` on its body. */
export function sectionId(page: string): string | undefined {
  return page.match(/<body\b[^>]*\bdata-only=["']?([\w-]+)/i)?.[1]
}

export function checkSection(page: string): SectionCheck {
  const id = sectionId(page)
  if (!id) return { kind: 'whole' }

  const markup = marked(page, `<!-- section: ${id} -->`, `<!-- end: ${id} -->`)
  const open = `/* section: ${id} */`
  const close = `/* end: ${id} */`
  const style = elements(page, 'style').flatMap((css) =>
    marked(css, open, close),
  )
  const script = elements(page, 'script').flatMap((code) =>
    marked(code, open, close),
  )

  if (markup.length === 0) return { kind: 'unmarked', id, part: 'markup' }
  if (style.length === 0) return { kind: 'unmarked', id, part: 'style' }
  const parts: [SectionPart, string[]][] = [
    ['markup', markup],
    ['style', style],
    ['script', script],
  ]
  const repeated = parts.find(([, found]) => found.length > 1)
  if (repeated) return { kind: 'repeated', id, part: repeated[0] }

  const sheets = [
    ...style,
    ...markup.flatMap((html) => elements(html, 'style')),
  ]
  for (const css of sheets) {
    const selector = firstOutside(withoutComments(css), id, 'outside')
    if (selector) return { kind: 'reaches-out', id, selector }
  }
  return { kind: 'section', id }
}

function elements(html: string, tag: 'style' | 'script'): string[] {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}`, 'gi')
  return [...html.matchAll(pattern)].map((match) => match[1] ?? '')
}

function marked(text: string, open: string, close: string): string[] {
  return text
    .split(open)
    .slice(1)
    .flatMap((rest) => {
      const end = rest.indexOf(close)
      return end === -1 ? [] : [rest.slice(0, end)]
    })
}

/** Where a selector lands: on the section, under it, or anywhere else. */
type Reach = 'on' | 'under' | 'outside'

/** At-rules whose block holds ordinary rules, so the rules inside are read. */
const GROUPS = /^@(media|supports|container|layer|starting-style)\b/i

/** At-rules that name nothing a selector could match in another section. */
const INERT = /^@(font-face|charset|page|namespace)\b/i

/** At-rules whose name is shared by the whole page. */
const NAMED =
  /^@(?:-webkit-)?(keyframes|property|counter-style|position-try|font-palette-values)\s+(?:--)?(\S+)/i

/** The parts of a view transition, whose name is shared by the whole page too. */
const TRANSITION =
  /::view-transition-(?:group|image-pair|old|new|group-children)\(\s*([^)\s]+)\s*\)/i

/** An attribute, whose value may quote an id the selector never names. */
const ATTRIBUTE = /\[(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|[^\]"'\\])*\]/g

function firstOutside(
  css: string,
  id: string,
  parent: Reach,
): string | undefined {
  for (const { prelude, block } of statements(css)) {
    if (prelude === '') continue
    if (!prelude.startsWith('@')) {
      if (block === undefined) continue
      const found = outsideRule(prelude, block, id, parent)
      if (found) return found
      continue
    }
    if (INERT.test(prelude)) continue
    if (GROUPS.test(prelude)) {
      if (block === undefined) continue
      if (parent === 'outside' && holdsDeclaration(block)) return prelude
      const found = firstOutside(block, id, parent)
      if (found) return found
      continue
    }
    const named = prelude.match(NAMED)?.[2]
    if (named?.startsWith(`${id}-`)) continue
    const scope = prelude.match(/^@scope\s*\((.*?)\)(?:\s*to\b.*)?$/i)?.[1]
    if (scope && splitList(scope).every((one) => within(one, id, parent)))
      continue
    return prelude
  }
  return undefined
}

function outsideRule(
  prelude: string,
  block: string,
  id: string,
  parent: Reach,
): string | undefined {
  for (const selector of splitList(prelude)) {
    const lands = reach(selector, id, parent)
    if (lands === 'outside' && holdsDeclaration(block)) return selector
    const found = firstOutside(block, id, lands)
    if (found) return found
  }
  return undefined
}

function within(selector: string, id: string, parent: Reach): boolean {
  return reach(selector, id, parent) !== 'outside'
}

/**
 * Follows a selector from left to right. A sibling step leaves the section only
 * from the section itself, since a sibling of something under it is under it too.
 */
function reach(selector: string, id: string, parent: Reach): Reach {
  const plain = selector.replace(ATTRIBUTE, '[]')
  const nests = plain.includes('&')
  let lands: Reach = nests ? 'outside' : parent
  let step = ' '
  for (const token of compounds(plain)) {
    if (/^[>+~]$/.test(token)) {
      step = token
      continue
    }
    const own = isSection(token, id, parent)
    if (own) lands = own
    else if (lands === 'on') lands = /[+~]/.test(step) ? 'outside' : 'under'
    step = ' '
  }
  return lands
}

/** What a single compound names by itself, reading `:is` and `:where` as their lists. */
function isSection(
  compound: string,
  id: string,
  parent: Reach,
): Reach | undefined {
  const bare = withoutArguments(compound)
  if (new RegExp(`#${id}(?![\\w-])`).test(bare)) return 'on'
  if (compound.match(TRANSITION)?.[1]?.startsWith(`${id}-`)) return 'under'
  if (bare.includes('&') && parent !== 'outside') return parent
  const list = compound.match(/:(?:is|where)\((.*)\)/i)?.[1]
  if (!list) return undefined
  const lands = splitList(list).map((one) => reach(one, id, 'outside'))
  if (lands.includes('outside')) return undefined
  return lands.includes('on') ? 'on' : 'under'
}

function withoutArguments(compound: string): string {
  let bare = ''
  walk(compound, (char, depth) => {
    if (depth === 0) bare += char
  })
  return bare
}

function compounds(selector: string): string[] {
  return split(selector, /[\s>+~]/, true).filter((part) => part.trim() !== '')
}

function splitList(selectors: string): string[] {
  return split(selectors, /,/, false)
    .map((selector) => selector.trim())
    .filter((selector) => selector !== '')
}

/** Splits outside brackets and strings, keeping each separator when asked. */
function split(text: string, at: RegExp, keep: boolean): string[] {
  const parts = ['']
  walk(text, (char, depth) => {
    if (depth === 0 && at.test(char)) parts.push(...(keep ? [char, ''] : ['']))
    else parts[parts.length - 1] += char
  })
  return parts
}

interface Statement {
  readonly prelude: string
  /** Absent on a declaration or an at-rule ending at its semicolon. */
  readonly block?: string
}

function statements(css: string): Statement[] {
  const found: Statement[] = []
  let prelude = ''
  let block: string | undefined
  let braces = 0
  walk(css, (char, depth) => {
    if (char === '}' && depth === 0) {
      braces -= 1
      if (braces === 0) {
        found.push({ prelude: prelude.trim(), block })
        prelude = ''
        block = undefined
        return
      }
    }
    if (braces > 0) block += char
    else if (char === '{' && depth === 0) block = ''
    else if (char === ';' && depth === 0) {
      found.push({ prelude: prelude.trim() })
      prelude = ''
    } else prelude += char
    if (char === '{' && depth === 0) braces += 1
  })
  if (prelude.trim() !== '') found.push({ prelude: prelude.trim() })
  return found
}

function holdsDeclaration(block: string): boolean {
  return statements(block).some(
    ({ prelude, block: inner }) =>
      inner === undefined && prelude !== '' && !prelude.startsWith('@'),
  )
}

/** Hands over each character with its bracket depth, reading a string as nested. */
function walk(text: string, visit: (char: string, depth: number) => void) {
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? ''
    if (char === '\\') {
      visit(char, depth + 1)
      i += 1
      visit(text[i] ?? '', depth + 1)
      continue
    }
    if (quote !== '') {
      visit(char, depth + 1)
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      visit(char, depth + 1)
      continue
    }
    if (char === ')' || char === ']') depth -= 1
    visit(char, depth)
    if (char === '(' || char === '[') depth += 1
  }
}

/** Drops comments and leaves a string that looks like one alone. */
function withoutComments(css: string): string {
  return css.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\/\*[\s\S]*?\*\//g,
    (_match, string: string | undefined) => string ?? ' ',
  )
}
