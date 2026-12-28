import { describe, expect, it } from 'vitest'
import { checkSection } from '@/prototype/section-styles'

/** A section page as the skill has one written: markup and style between marks. */
function page(css: string, markup = '<section id="checks"></section>'): string {
  return [
    '<!doctype html><html><head><style>',
    '.row{color:red}',
    '/* section: checks */',
    css,
    '/* end: checks */',
    '</style></head><body data-only="checks">',
    `<!-- section: checks -->${markup}<!-- end: checks -->`,
    '</body></html>',
  ].join('\n')
}

describe('checkSection', () => {
  it('should ask nothing of a page that is no section', () => {
    const main = '<html><body><style>.row{color:red}</style></body></html>'

    expect(checkSection(main)).toEqual({ kind: 'whole' })
  })

  it.each([
    ['a descendant', '#checks .row{color:orange}'],
    ['the section itself', '#checks{color:orange}'],
    ['a state of the section', '#checks:hover > .row::before{color:orange}'],
    ['a theme above the section', '[data-theme=dark] #checks .row{top:0}'],
    ['a sibling inside the section', '#checks .a + .b{top:0}'],
    ['every selector of a list', '#checks .a, #checks .b{top:0}'],
    ['a rule in a media query', '@media (width<640px){#checks .a{top:0}}'],
    ['a rule nested in the section', '#checks{.a{top:0} &:hover{top:0}}'],
    ['a parent named from inside', '#checks .a{.dark &{top:0}}'],
    ['a list that is all the section', ':where(#checks, #checks.on) .a{top:0}'],
    ['a scope on the section', '@scope (#checks){.a{top:0}}'],
    ['a motion named for the section', '@keyframes checks-in{to{top:0}}'],
    ['a font', '@font-face{font-family:X;src:url(x.woff2)}'],
    ['a fallback position', '@position-try --checks-below{top:0}'],
    ['a palette', '@font-palette-values --checks-p{font-family:X}'],
    ['a transition', '::view-transition-old(checks-card){top:0}'],
    [
      'a transition from the root',
      ':root::view-transition-new(checks-a){top:0}',
    ],
    ['a link in the section', '#checks a[href="#how"]{top:0}'],
    ['a sibling of an attribute', '#checks [data-on] + .b{top:0}'],
    ['a brace in a string', '#checks .a::before{content:"} .b{"}'],
    ['a comment between rules', '/* .b{} */ #checks .a{top:0}'],
    ['no rule at all', ''],
  ])('should pass %s', (_name, css) => {
    expect(checkSection(page(css))).toEqual({ kind: 'section', id: 'checks' })
  })

  it.each([
    ['a class another section may use', '.row{color:orange}', '.row'],
    ['a bare tag', 'body{margin:0}', 'body'],
    ['the root', ':root{--gap:4px}', ':root'],
    ['one selector of a list', '#checks .a, .b{top:0}', '.b'],
    ['the section after this one', '#checks + .b{top:0}', '#checks + .b'],
    ['a later section', '#checks ~ section .b{top:0}', '#checks ~ section .b'],
    ['an id that only starts the same', '#checks-2 .a{top:0}', '#checks-2 .a'],
    [
      'a page that holds the section',
      'body:has(#checks){top:0}',
      'body:has(#checks)',
    ],
    ['all but the section', ':not(#checks){top:0}', ':not(#checks)'],
    [
      'a list that is partly the section',
      ':is(#checks, #how) .a{top:0}',
      ':is(#checks, #how) .a',
    ],
    ['a rule in a media query', '@media print{.a{top:0}}', '.a'],
    ['a nested sibling of the section', '#checks{& + .a{top:0}}', '& + .a'],
    [
      'a motion any section may name',
      '@keyframes spin{to{top:0}}',
      '@keyframes spin',
    ],
    ['a scope on the page', '@scope (main){.a{top:0}}', '@scope (main)'],
    [
      'a link to the section from the shared header',
      'a[href="#checks"]{color:red}',
      'a[href="#checks"]',
    ],
    [
      'an attribute that quotes a list of the section',
      'a[title=":is(#checks)"]{top:0}',
      'a[title=":is(#checks)"]',
    ],
    ['a class that escapes a hash', '.a\\#checks{top:0}', '.a\\#checks'],
    [
      'a fallback position any section may name',
      '@position-try --below{top:0}',
      '@position-try --below',
    ],
    [
      'a transition any section may name',
      '::view-transition-old(card){top:0}',
      '::view-transition-old(card)',
    ],
    [
      'every transition on the page',
      '::view-transition-group(*){top:0}',
      '::view-transition-group(*)',
    ],
    ['a sheet it brings in', '@import url(x.css);', '@import url(x.css)'],
  ])('should name %s', (_name, css, selector) => {
    expect(checkSection(page(css))).toEqual({
      kind: 'reaches-out',
      id: 'checks',
      selector,
    })
  })

  it('should name the first of several', () => {
    const css = '#checks .a{top:0} .b{top:0} .c{top:0}'

    expect(checkSection(page(css))).toMatchObject({ selector: '.b' })
  })

  it('should read a style element inside the section markup', () => {
    const markup = '<section id="checks"><style>.a{top:0}</style></section>'

    expect(checkSection(page('', markup))).toMatchObject({ selector: '.a' })
  })

  it('should refuse a section whose styles carry no marks', () => {
    const unmarked = page('').replace('/* section: checks */', '')

    expect(checkSection(unmarked)).toEqual({
      kind: 'unmarked',
      id: 'checks',
      part: 'style',
    })
  })

  it('should refuse a section whose markup carries no marks', () => {
    const unmarked = page('').replace('<!-- section: checks -->', '')

    expect(checkSection(unmarked)).toMatchObject({
      kind: 'unmarked',
      part: 'markup',
    })
  })

  it('should refuse a script that is in twice, since both copies would run', () => {
    const script = '<script>/* section: checks */go()/* end: checks */</script>'
    const twice = page('').replace('</body>', `${script}${script}</body>`)

    expect(checkSection(twice)).toMatchObject({
      kind: 'repeated',
      part: 'script',
    })
  })
})
