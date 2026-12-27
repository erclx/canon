import { describe, expect, it } from 'vitest'
import {
  countEvidenceCases,
  type EvidenceItem,
  type EvidenceReel,
  type EvidenceState,
  findEvidenceChecklist,
  findEvidenceReels,
  findEvidenceSkips,
  hasMarkedEvidenceComment,
  nextEvidenceReels,
  readOwed,
  renderEvidenceBody,
} from '@/pr/evidence'

describe('renderEvidenceBody', () => {
  it('should render a changed case beside an added one, and end on the marker', () => {
    const body = renderEvidenceBody(
      [
        {
          state: 'dark',
          items: [
            { path: 'web/evidence/dark/hero.png', stem: 'hero', added: false },
            {
              path: 'web/evidence/dark/new-case.png',
              stem: 'new-case',
              added: true,
            },
          ],
        },
      ],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
    )

    expect(body).toContain(
      [
        '**dark / hero**',
        '',
        '| Before | After |',
        '| --- | --- |',
        '| <img src="https://github.com/erclx/annex/blob/aaaa000/web/evidence/dark/hero.png?raw=true" width="400" alt="hero base"> | <img src="https://github.com/erclx/annex/blob/bbbb111/web/evidence/dark/hero.png?raw=true" width="400" alt="hero head"> |',
      ].join('\n'),
    )
    expect(body).toContain('**dark / new-case** new screen')
    expect(body.endsWith('<!-- pr-evidence: head=bbbb111 -->')).toBe(true)
  })

  describe('image width', () => {
    function render(items: EvidenceState['items']): string {
      return renderEvidenceBody(
        [{ state: 'dark', items }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )
    }

    it('should show a small image at its own width', () => {
      const body = render([
        { path: 'evidence/dark/a.png', stem: 'a', added: true, width: 38 },
      ])

      expect(body).toContain('width="38" alt="a head"')
    })

    it('should cap a large image at the ceiling', () => {
      const body = render([
        { path: 'evidence/dark/a.png', stem: 'a', added: true, width: 2880 },
      ])

      expect(body).toContain('width="1000" alt="a head"')
    })

    it('should fall back to the ceiling when no width was read', () => {
      const body = render([
        { path: 'evidence/dark/a.png', stem: 'a', added: true },
      ])

      expect(body).toContain('width="1000" alt="a head"')
    })

    it('should give base and head of one case their own widths', () => {
      const body = render([
        {
          path: 'evidence/dark/a.png',
          stem: 'a',
          added: false,
          width: 300,
          baseWidth: 38,
        },
      ])

      expect(body).toContain('width="38" alt="a base"')
      expect(body).toContain('width="300" alt="a head"')
    })

    it('should still count a case whose image carries a narrow width', () => {
      const body = render([
        { path: 'evidence/dark/a.png', stem: 'a', added: true, width: 38 },
      ])

      expect(countEvidenceCases(body)).toBe(1)
    })
  })

  it('should escape a stem carrying a pipe or an angle bracket in the label and the alt text', () => {
    const body = renderEvidenceBody(
      [
        {
          state: 'dark',
          items: [{ path: 'evidence/dark/a.png', stem: 'a|<b>"', added: true }],
        },
      ],
      'o/r',
      'aaaa000',
      'bbbb111',
    )

    expect(body).toContain('**dark / a&#124;&lt;b&gt;&quot;** new screen\n')
    expect(body).toContain('alt="a&#124;&lt;b&gt;&quot; head">')
    expect(countEvidenceCases(body)).toBe(1)
  })

  it('should open the body with the heading and the commits under it', () => {
    const body = renderEvidenceBody(
      [
        {
          state: 'dark',
          items: [
            { path: 'web/evidence/dark/hero.png', stem: 'hero', added: false },
          ],
        },
      ],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
    )

    expect(body.split('\n').slice(0, 3)).toEqual([
      '## Evidence',
      '',
      '**Base:** [`aaaa000`](https://github.com/erclx/annex/commit/aaaa000) · **Head:** [`bbbb111`](https://github.com/erclx/annex/commit/bbbb111)',
    ])
  })

  it('should say there is nothing to show rather than post a bare heading', () => {
    const body = renderEvidenceBody([], 'erclx/annex', 'aaaa000', 'bbbb111')

    expect(body).toBe(
      [
        '## Evidence',
        '',
        'No picture, reel, or check on this head.',
        '',
        '<!-- pr-evidence: head=bbbb111 -->',
      ].join('\n'),
    )
  })

  it('should render the checklist below the comparison and above the marker', () => {
    const body = renderEvidenceBody(
      [
        {
          state: 'dark',
          items: [
            { path: 'web/evidence/dark/hero.png', stem: 'hero', added: false },
          ],
        },
      ],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      '- [ ] the hero settles without a jump',
    )

    const lines = body.split('\n')
    expect(lines.indexOf('## Evidence')).toBeLessThan(
      lines.indexOf('## What to look at'),
    )
    expect(lines.indexOf('## What to look at')).toBeLessThan(
      lines.indexOf('<!-- pr-evidence: head=bbbb111 -->'),
    )
    expect(body).toContain('- [ ] the hero settles without a jump')
  })

  it('should render the checklist alone when no evidence changed', () => {
    const body = renderEvidenceBody(
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      '- [ ] the hero settles without a jump',
    )

    expect(body).toBe(
      [
        '## Evidence',
        '',
        '## What to look at',
        '',
        '<!-- pr-checklist:start -->',
        '- [ ] the hero settles without a jump',
        '<!-- pr-checklist:end -->',
        '',
        '<!-- pr-evidence: head=bbbb111 -->',
      ].join('\n'),
    )
  })

  it('should fold the checks when none is open and read them back unchanged', () => {
    const checklist =
      '- [x] the hero settles · passed at `bbbb111`\n- [x] it feels calm (taste)'
    const body = renderEvidenceBody(
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      checklist,
    )

    expect(body).toContain('<summary>Checks (2)</summary>')
    expect(findEvidenceChecklist([{ body }])).toBe(checklist)
  })

  it('should leave the checks open while a taste box waits, with every other box passed', () => {
    const body = renderEvidenceBody(
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      '- [x] the hero settles · passed at `bbbb111`\n- [ ] it feels calm (taste)',
    )

    expect(body).not.toContain('<details>')
  })

  it('should fold bare ticks in an app with no address, where a person runs each box', () => {
    const args = [
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      '- [x] the hero settles',
    ] as const
    const desktop = renderEvidenceBody(
      ...args,
      [],
      {},
      [],
      undefined,
      undefined,
      'a desktop app',
    )

    expect(desktop).toContain('<summary>Checks (1)</summary>')
    expect(renderEvidenceBody(...args)).not.toContain('<details>')
  })

  it('should not fold a checklist that holds no box', () => {
    const body = renderEvidenceBody(
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      'Nothing to drive.',
    )

    expect(body).not.toContain('<details>')
  })

  it('should round trip a rendered checklist back through the reader unchanged', () => {
    const checklist =
      '- [x] the hero settles without a jump · passed at `bbbb111`\n- [ ] the nav wraps at 360px'
    const body = renderEvidenceBody(
      [],
      'erclx/annex',
      'aaaa000',
      'bbbb111',
      checklist,
    )

    expect(
      findEvidenceChecklist([
        { url: 'https://github.com/o/r/pull/1#issuecomment-222', body },
      ]),
    ).toBe(checklist)
  })

  describe('the open screen and the fold', () => {
    const FOLD = /<details>\n<summary>More pictures \((\d+)\)<\/summary>/

    function shot(stem: string, added = false): EvidenceItem {
      return { path: `evidence/${stem}.png`, stem, added }
    }

    function render(...items: EvidenceItem[]): string {
      return renderEvidenceBody([{ state: '', items }], 'o/r', 'aaaa', 'bbbb')
    }

    it('should open the first screen in both themes, light first, and fold the rest', () => {
      const body = render(
        shot('menu-dark-1280'),
        shot('menu-light-1280'),
        shot('nav-light-1280', true),
      )
      const [open = '', folded = ''] = body.split('<details>')

      expect(open.match(/^\*\*.*?\*\*(?: new screen)?$/gm)).toEqual([
        '**menu, 1280 light**',
        '**menu, 1280 dark**',
      ])
      expect(FOLD.exec(body)?.[1]).toBe('1')
      expect(folded).toContain('**nav, 1280 light** new screen')
    })

    it('should fold another width of the first view', () => {
      const body = render(shot('menu-light-390'), shot('menu-light-1280'))
      const [open = '', folded = ''] = body.split('<details>')

      expect(open).toContain('**menu, 390 light**')
      expect(folded).toContain('**menu, 1280 light**')
    })

    it('should write no fold for one screen with a theme missing', () => {
      const body = render(shot('menu-dark-1280'))

      expect(body).toContain('**menu, 1280 dark**')
      expect(body).not.toContain('light')
      expect(body).not.toContain('<details')
    })

    it('should pair the theme that changed and show the new one alone', () => {
      const body = render(shot('menu-light-390'), shot('menu-dark-390', true))

      expect(body.match(/^\| Before \| After \|$/gm)).toHaveLength(1)
      expect(body).toContain('alt="menu-light-390 base"')
      expect(body).toMatch(
        /\*\*menu, 390 dark\*\* new screen\n\n<img [^>]*alt="menu-dark-390 head">/,
      )
      expect(body).not.toContain('alt="menu-dark-390 base"')
    })

    it('should count every picture past the first screen, whatever its state', () => {
      const body = renderEvidenceBody(
        [
          { state: 'a', items: [shot('one'), shot('two')] },
          { state: 'b', items: [shot('three', true)] },
        ],
        'o/r',
        'aaaa',
        'bbbb',
      )

      expect(FOLD.exec(body)?.[1]).toBe('2')
      expect(countEvidenceCases(body)).toBe(3)
    })
  })

  describe('within tolerance', () => {
    function folded(path: string, stem: string): EvidenceItem {
      return { path, stem, added: false, withinTolerance: true }
    }

    function moved(path: string, stem: string): EvidenceItem {
      return { path, stem, added: false, withinTolerance: false }
    }

    it('should fold matched cases into one closed block after the screens and before the checklist', () => {
      const body = renderEvidenceBody(
        [
          {
            state: 'dark',
            items: [
              folded('evidence/dark/a.png', 'a'),
              moved('evidence/dark/b.png', 'b'),
            ],
          },
          {
            state: 'light',
            items: [folded('evidence/light/a.png', 'a')],
          },
        ],
        'o/r',
        'aaaa000',
        'bbbb111',
        '- [ ] look',
      )

      const foldBlock = body.indexOf(
        '<details>\n<summary>Within tolerance (2)</summary>',
      )
      const checklist = body.indexOf('## What to look at')
      expect(body).not.toContain('More pictures')
      expect(foldBlock).toBeGreaterThan(body.indexOf('**dark / b**'))
      expect(checklist).toBeGreaterThan(foldBlock)
    })

    it('should label each folded case by its state and view', () => {
      const body = renderEvidenceBody(
        [
          {
            state: 'dark',
            items: [
              folded('evidence/dark/home-light-1280.png', 'home-light-1280'),
              folded('evidence/dark/stray.png', 'stray'),
            ],
          },
          { state: '', items: [folded('evidence/root.png', 'root')] },
        ],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**dark / home, 1280 light**')
      expect(body).toContain('**dark / stray**')
      expect(body).toContain('**root**')
    })

    it('should keep both images of a matched case', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [folded('evidence/dark/a.png', 'a')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('alt="a head"')
      expect(body).toContain('alt="a base"')
    })

    it('should leave a compared case that moved out of the tolerance fold', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [moved('evidence/dark/a.png', 'a')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**dark / a**')
      expect(body).not.toContain('Within tolerance')
    })

    it('should render the folded block alone when every case folds', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [folded('evidence/dark/a.png', 'a')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**Base:**')
      expect(body).toContain('<summary>Within tolerance (1)</summary>')
      expect(body).not.toContain('More pictures')
    })
  })

  describe('a renamed image', () => {
    const renamed = (
      verdict: 'identical' | 'near' | 'changed',
    ): EvidenceItem => ({
      path: 'evidence/dark/a.png',
      stem: 'a',
      added: false,
      basePath: 'evidence/a-dark.png',
      withinTolerance: verdict !== 'changed',
      identical: verdict === 'identical',
    })

    it('should drop a byte-identical rename from the listing and count it on one line', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [renamed('identical')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**Moved unchanged:** 1 image')
      expect(body).not.toContain('<summary>')
      expect(body).not.toContain('alt="a head"')
    })

    it('should count several unchanged renames in the plural', () => {
      const body = renderEvidenceBody(
        [
          {
            state: 'dark',
            items: [
              renamed('identical'),
              {
                ...renamed('identical'),
                path: 'evidence/dark/b.png',
                stem: 'b',
              },
            ],
          },
        ],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**Moved unchanged:** 2 images')
    })

    it('should render a rename with edits as a pair whose before reads from the old path, with no new mark', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [renamed('changed')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('/blob/bbbb111/evidence/dark/a.png?raw=true')
      expect(body).toContain('/blob/aaaa000/evidence/a-dark.png?raw=true')
      expect(body).not.toContain('new screen')
      expect(body).not.toContain('Moved unchanged')
    })

    it('should fold a rename within tolerance but not byte-identical, keeping both images', () => {
      const body = renderEvidenceBody(
        [{ state: 'dark', items: [renamed('near')] }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('<summary>Within tolerance (1)</summary>')
      expect(body).toContain('/blob/aaaa000/evidence/a-dark.png?raw=true')
      expect(body).not.toContain('Moved unchanged')
    })

    it('should render a copy as added, with its head alone', () => {
      const body = renderEvidenceBody(
        [
          {
            state: 'dark',
            items: [
              { path: 'evidence/dark/a.png', stem: 'a', added: true },
              { path: 'evidence/dark/b.png', stem: 'b', added: false },
            ],
          },
        ],
        'o/r',
        'aaaa000',
        'bbbb111',
      )

      expect(body).toContain('**dark / a** new screen')
      expect(body).not.toContain('alt="a base"')
    })
  })

  describe('screens read off the file name', () => {
    function shot(stem: string, extension = 'png'): EvidenceItem {
      return { path: `evidence/${stem}.${extension}`, stem, added: true }
    }

    function labels(items: EvidenceItem[], state = ''): string[] {
      const body = renderEvidenceBody(
        [{ state, items }],
        'o/r',
        'aaaa000',
        'bbbb111',
      )
      return [...body.matchAll(/^\*\*(.+)\*\* new screen$/gm)].map(
        (match) => match[1] ?? '',
      )
    }

    it('should order screens by view, then width as a number, then light before dark', () => {
      expect(
        labels([
          shot('grid-dark-1024'),
          shot('grid-dark-320'),
          shot('grid-light-320'),
          shot('card-dark-1440'),
        ]),
      ).toEqual([
        'card, 1440 dark',
        'grid, 320 light',
        'grid, 320 dark',
        'grid, 1024 dark',
      ])
    })

    it('should split a view name that carries a hyphen at the theme rather than the first hyphen', () => {
      expect(labels([shot('menu-open-light-1440')])).toEqual([
        'menu-open, 1440 light',
      ])
    })

    it('should name the state ahead of the view when the directory is not empty', () => {
      expect(labels([shot('grid-dark-320')], 'before')).toEqual([
        'before / grid, 320 dark',
      ])
    })

    it('should land a name outside the form after the views', () => {
      expect(labels([shot('board'), shot('grid-dark-320')])).toEqual([
        'grid, 320 dark',
        'board',
      ])
    })

    it('should show both files that share a view, a theme, and a width', () => {
      expect(
        labels([shot('grid-dark-320'), shot('grid-dark-320', 'webp')]),
      ).toEqual(['grid, 320 dark', 'grid, 320 dark'])
    })

    it('should escape the view in the label', () => {
      expect(labels([shot('a|<b>"-dark-320')])).toEqual([
        'a&#124;&lt;b&gt;&quot;, 320 dark',
      ])
    })
  })

  describe('commit line', () => {
    const states = [
      {
        state: 'dark',
        items: [{ path: 'evidence/dark/hero.png', stem: 'hero', added: false }],
      },
    ]

    it('should link both commits as short shas right after the heading', () => {
      const body = renderEvidenceBody(states, 'o/r', 'aaaa000', 'bbbb111')

      const lines = body.split('\n')
      expect(lines.slice(0, 3)).toEqual([
        '## Evidence',
        '',
        '**Base:** [`aaaa000`](https://github.com/o/r/commit/aaaa000) · **Head:** [`bbbb111`](https://github.com/o/r/commit/bbbb111)',
      ])
    })

    it('should show seven characters while the links and image urls keep the full sha', () => {
      const base = 'a'.repeat(40)
      const head = 'b'.repeat(40)

      const body = renderEvidenceBody(states, 'o/r', base, head)

      expect(body).toContain(
        `**Base:** [\`aaaaaaa\`](https://github.com/o/r/commit/${base}) · **Head:** [\`bbbbbbb\`](https://github.com/o/r/commit/${head})`,
      )
      expect(body).toContain(`/blob/${head}/evidence/dark/hero.png?raw=true`)
    })

    it('should read every field back from a body carrying a checklist', () => {
      const body = renderEvidenceBody(
        states,
        'o/r',
        'aaaa000',
        'bbbb111',
        '- [ ] look',
      )

      const comments = [
        { url: 'https://github.com/o/r/pull/1#issuecomment-9', body },
      ]
      expect(findEvidenceChecklist(comments)).toBe('- [ ] look')
      expect(countEvidenceCases(body)).toBe(1)
    })

    it('should carry no commit line when there are no states', () => {
      const body = renderEvidenceBody([], 'o/r', 'aaaa000', 'bbbb111')

      expect(body).not.toContain('**Base:**')
    })
  })
})

describe('the reel line', () => {
  const LINK =
    'https://github.com/o/r/blob/canon/frames/pr-1/bbbb111/20261026T120000Z/reel.webp?raw=true'
  const states: EvidenceState[] = [
    {
      state: '',
      items: [{ path: 'evidence/hero.png', stem: 'hero', added: false }],
    },
  ]

  it('should sit under the heading and name the head it was filmed at', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] the menu opens',
      [{ link: LINK, head: 'bbbb1112222', width: 1280 }],
    )

    expect(body.split('\n').slice(0, 5)).toEqual([
      '## Evidence',
      '',
      `**Reel** filmed at \`bbbb111\`: [1280 wide](${LINK})`,
      '',
      '## What to look at',
    ])
  })

  it('should sit above the Base line and every picture, adding no case', () => {
    const body = renderEvidenceBody(
      states,
      'o/r',
      'aaaa000',
      'bbbb111',
      undefined,
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
    )
    const lines = body.split('\n')
    const reel = lines.findIndex((line) => line.startsWith('**Reel**'))
    const base = lines.findIndex((line) => line.startsWith('**Base:**'))
    const picture = lines.findIndex((line) => line.includes('<img'))

    expect(reel).toBeGreaterThan(-1)
    expect(reel).toBeLessThan(base)
    expect(base).toBeLessThan(picture)
    expect(countEvidenceCases(body)).toBe(1)
  })

  it('should leave a body without a reel exactly as before', () => {
    const args = [states, 'o/r', 'aaaa000', 'bbbb111', '- [ ] look'] as const

    expect(renderEvidenceBody(...args, undefined)).toBe(
      renderEvidenceBody(...args),
    )
    expect(renderEvidenceBody(...args)).not.toContain('**Reel**')
  })

  it('should read the reel back without disturbing the other fields', () => {
    const body = renderEvidenceBody(
      states,
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] look',
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
    )

    const comments = [
      { url: 'https://github.com/o/r/pull/1#issuecomment-9', body },
    ]
    expect(findEvidenceReels(comments)).toEqual([
      { link: LINK, head: 'bbbb111', width: 1280 },
    ])
    expect(findEvidenceChecklist(comments)).toBe('- [ ] look')
    expect(countEvidenceCases(body)).toBe(1)
  })

  it('should read no reel off an unmarked comment or one without the line', () => {
    expect(
      findEvidenceReels([
        { body: `**Reel** filmed at \`bbbb111\`:<br><img src="${LINK}">` },
      ]),
    ).toEqual([])
    expect(
      findEvidenceReels([
        { body: '## Evidence\n\n<!-- pr-evidence: head=bbbb111 -->' },
      ]),
    ).toEqual([])
  })

  describe('nextEvidenceReels', () => {
    const carried = [
      {
        body: renderEvidenceBody(
          [],
          'o/r',
          'aaaa000',
          'bbbb111',
          '- [ ] look',
          [{ link: LINK, head: 'bbbb111', width: 1280 }],
        ),
      },
    ]

    it('should carry the posted reel forward under its old head when none is passed', () => {
      expect(nextEvidenceReels([], 'cccc222', carried)).toEqual([
        { link: LINK, head: 'bbbb111', width: 1280 },
      ])
    })

    it('should replace a carried reel with a passed one filmed at this head', () => {
      expect(
        nextEvidenceReels([{ link: 'https://new.link' }], 'cccc222', carried),
      ).toEqual([{ link: 'https://new.link', head: 'cccc222', width: 1280 }])
    })

    it('should give no reel when none is passed or posted', () => {
      expect(nextEvidenceReels([], 'cccc222', [])).toEqual([])
    })
  })
})

describe('the skip lines', () => {
  const LINK = 'https://github.com/o/r/blob/canon/frames/reel.webp?raw=true'
  const states: EvidenceState[] = [
    {
      state: '',
      items: [{ path: 'evidence/hero.png', stem: 'hero', added: false }],
    },
  ]

  function marked(body: string): { url: string; body: string }[] {
    return [{ url: 'https://github.com/o/r/pull/1#issuecomment-9', body }]
  }

  it('should render each skip on its own line under the heading, local first', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] look',
      undefined,
      { local: 'no-server: nothing listens', reel: 'no-server' },
    )

    expect(body.split('\n').slice(0, 7)).toEqual([
      '## Evidence',
      '',
      '**No local preview:** no-server: nothing listens',
      '',
      '**No reel:** no-server',
      '',
      '## What to look at',
    ])
  })

  it('should drop the reel skip when a reel filmed at the head renders beside it', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] look',
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
      { reel: 'no-checklist' },
    )

    expect(body).toContain('**Reel** filmed at `bbbb111`')
    expect(body).not.toContain('No reel')
  })

  it('should keep the reel skip beside a reel filmed at an earlier head', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'cccc222',
      '- [ ] look',
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
      { reel: 'reel-too-large' },
    )

    expect(body).toContain('**Reel** filmed at `bbbb111`')
    expect(body).toContain('**No reel:** reel-too-large')
  })

  it('should drop the reel skip beside an earlier reel carried to the head', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'cccc222',
      '- [ ] look',
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
      { reel: 'reel-too-large' },
      [],
      new Set([1280]),
    )

    expect(body).toContain('**Reel** filmed at `bbbb111`')
    expect(body).not.toContain('No reel')
  })

  it('should fold a multi-line reason onto one escaped line', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] look',
      undefined,
      { reel: 'film-failed: exit 1\n  <stderr> | tail' },
    )

    expect(body).toContain(
      '**No reel:** film-failed: exit 1 &lt;stderr&gt; &#124; tail',
    )
  })

  it('should leave a body with no skips exactly as before', () => {
    const args = [
      states,
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] look',
      [{ link: LINK, head: 'bbbb111', width: 1280 }],
    ] as const

    expect(renderEvidenceBody(...args, {})).toBe(renderEvidenceBody(...args))
  })

  it('should read both skips back, unescaped, without disturbing the other fields', () => {
    const comments = marked(
      renderEvidenceBody(
        states,
        'o/r',
        'aaaa000',
        'bbbb111',
        '- [ ] look',
        undefined,
        { local: 'no-server: a <b> | c', reel: 'no-server' },
      ),
    )

    expect(findEvidenceSkips(comments)).toEqual({
      local: 'no-server: a <b> | c',
      reel: 'no-server',
    })
    expect(findEvidenceReels(comments)).toEqual([])
    expect(findEvidenceChecklist(comments)).toBe('- [ ] look')
    expect(countEvidenceCases(comments[0]?.body ?? '')).toBe(1)
  })

  it('should read no skips off an unmarked comment or one below the addresses', () => {
    expect(findEvidenceSkips([{ body: '**No reel:** no-server' }])).toEqual({})
    expect(
      findEvidenceSkips(
        marked(
          '## Evidence\n\n## What to look at\n\n**No reel:** quoted\n\n<!-- pr-evidence: head=bbbb111 -->',
        ),
      ),
    ).toEqual({})
  })

  it('should not count a skip-only body as owing evidence once it is marked', () => {
    const comments = marked(
      renderEvidenceBody(
        [],
        'o/r',
        'aaaa000',
        'bbbb111',
        '- [ ] look',
        undefined,
        { local: 'no-server', reel: 'no-server' },
      ),
    )

    expect(hasMarkedEvidenceComment(comments)).toBe(true)
    expect(
      readOwed({
        hasEvidenceChange: true,
        hasMarkedComment: hasMarkedEvidenceComment(comments),
        carriedPreview: false,
        deployServesChange: false,
      }),
    ).toEqual([])
  })
})

describe('reels at several widths', () => {
  const frames =
    'https://github.com/o/r/blob/canon/frames/pr-1/bbbb111/20261026T120000Z'
  const NARROW = {
    link: `${frames}/reel-390.webp?raw=true`,
    head: 'bbbb111',
    width: 390,
  }
  const WIDE = {
    link: `${frames}/reel-1280.webp?raw=true`,
    head: 'bbbb111',
    width: 1280,
  }
  const CHECKLIST =
    '- [ ] /board, 390: tap → opens\n- [ ] /board: click → opens'

  function render(
    head: string,
    reels: readonly EvidenceReel[],
    skips = {},
    covered?: ReadonlySet<number>,
  ): string {
    return renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      head,
      CHECKLIST,
      reels,
      skips,
      [],
      covered,
    )
  }

  it('should post a 390 and a 1280 reel, each linked under its width over its own covers line', () => {
    const body = render('bbbb111', [
      { ...NARROW, covers: 'filmed: Board · left out: none' },
      { ...WIDE, covers: 'filmed: Sheet · left out: Board at 768' },
    ])

    expect(body.split('\n').slice(0, 10)).toEqual([
      '## Evidence',
      '',
      `**Reel** filmed at \`bbbb111\`: [390 wide](${NARROW.link})`,
      '',
      '**Reel covers:** filmed: Board · left out: none',
      '',
      `**Reel** filmed at \`bbbb111\`: [1280 wide](${WIDE.link})`,
      '',
      '**Reel covers:** filmed: Sheet · left out: Board at 768',
      '',
    ])
  })

  it('should write a skip line per width, narrowest first, under the line naming every width', () => {
    const body = render('bbbb111', [], {
      reel: 'deferred: behind #1',
      reelByWidth: new Map([
        [1280, 'wrong-state'],
        [390, 'no-visible-change'],
      ]),
    })

    expect(body.split('\n').slice(2, 8)).toEqual([
      '**No reel:** deferred: behind #1',
      '',
      '**No reel at 390:** no-visible-change',
      '',
      '**No reel at 1280:** wrong-state',
      '',
    ])
  })

  it('should drop a width skip once that width has a reel at the head and keep the other', () => {
    const body = render('bbbb111', [WIDE], {
      reelByWidth: new Map([
        [390, 'no-visible-change'],
        [1280, 'wrong-state'],
      ]),
    })

    expect(body).toContain('**No reel at 390:** no-visible-change')
    expect(body).not.toContain('No reel at 1280')
  })

  it('should drop the line naming every width once each width a desktop-only project owes is covered', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      CHECKLIST,
      [WIDE],
      { reel: 'deferred: behind #1' },
      [],
      new Set([1280]),
      ['desktop'],
    )

    expect(body).not.toContain('**No reel:**')
  })

  it('should keep the line naming every width while no reel covers the head', () => {
    const body = render('bbbb111', [], { reel: 'deferred: behind #1' })

    expect(body).toContain('**No reel:** deferred: behind #1')
    expect(body).not.toContain('No reel at')
  })

  it('should split the line naming every width into one line per unfilmed width once a reel covers some', () => {
    const body = render('bbbb111', [WIDE], { reel: 'deferred: behind #1' })

    expect(body).toContain('**No reel at 390:** deferred: behind #1')
    expect(body).not.toContain('**No reel:**')
    expect(body).not.toContain('No reel at 1280')
  })

  it('should read the split lines back as per-width skips', () => {
    const body = render('bbbb111', [WIDE], { reel: 'deferred: behind #1' })

    expect(findEvidenceSkips([{ body }])).toEqual({
      reelByWidth: new Map([[390, 'deferred: behind #1']]),
    })
  })

  it('should keep the reason passed for a width over the split one', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      '- [ ] /board, 390: tap → opens\n- [ ] /board, 768: tap → opens\n- [ ] /board: click → opens',
      [WIDE],
      {
        reel: 'deferred: behind #1',
        reelByWidth: new Map([[768, 'no-visible-change']]),
      },
    )

    expect(body).toContain('**No reel at 390:** deferred: behind #1')
    expect(body).toContain('**No reel at 768:** no-visible-change')
  })

  it('should write no skip line once a reel covers the head and no checklist owes a width', () => {
    const body = renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      'bbbb111',
      undefined,
      [WIDE],
      { reel: 'deferred: behind #1' },
    )

    expect(body).not.toContain('No reel')
  })

  it('should drop the line naming every width once each owed width has a covering reel', () => {
    const body = render(
      'cccc222',
      [NARROW, WIDE],
      { reel: 'deferred: behind #1' },
      new Set([390, 1280]),
    )

    expect(body).not.toContain('No reel')
  })
})

describe('the uncaptured line', () => {
  const LINK = 'https://github.com/o/r/blob/canon/frames/reel.webp?raw=true'
  const HEAD = 'bbbb111bbbb111bbbb111bbbb111bbbb111bbbb1'
  const LATER = 'cccc222cccc222cccc222cccc222cccc222cccc2'

  function render(
    head: string,
    uncaptured: readonly string[],
    reel?: { link: string; head: string },
    reelCovers?: boolean,
  ): string {
    return renderEvidenceBody(
      [],
      'o/r',
      'aaaa000',
      head,
      undefined,
      reel === undefined ? [] : [{ ...reel, width: 1280 }],
      {},
      uncaptured,
      reelCovers === undefined ? undefined : new Set(reelCovers ? [1280] : []),
    )
  }

  it('should list each uncaptured path on one line under the heading', () => {
    const body = render(HEAD, ['src/app.css', 'src/board.tsx'])

    expect(body.split('\n').slice(0, 3)).toEqual([
      '## Evidence',
      '',
      '**Uncaptured:** `src/app.css`, `src/board.tsx`',
    ])
  })

  it('should render the line again at a later head while the paths stay uncaptured', () => {
    const body = render(LATER, ['src/board.tsx'])

    expect(body).toContain('**Uncaptured:** `src/board.tsx`')
    expect(body).toContain('<!-- pr-evidence: head=cccc222')
  })

  it('should drop the line once a capture empties the list', () => {
    expect(render(HEAD, [])).not.toContain('Uncaptured')
  })

  it('should drop the line beside a reel filmed at the head', () => {
    const body = render(HEAD, ['src/board.tsx'], { link: LINK, head: HEAD })

    expect(body).not.toContain('Uncaptured')
  })

  it('should keep the line beside a reel filmed at an earlier head', () => {
    const body = render(LATER, ['src/board.tsx'], { link: LINK, head: HEAD })

    expect(body).toContain('**Uncaptured:** `src/board.tsx`')
  })

  it('should drop the line beside an earlier reel carried to the head', () => {
    const body = render(
      LATER,
      ['src/board.tsx'],
      { link: LINK, head: HEAD },
      true,
    )

    expect(body).toContain('**Reel** filmed at `bbbb111`')
    expect(body).not.toContain('Uncaptured')
  })

  it('should keep the line beside an earlier reel the carry did not reach', () => {
    const body = render(
      LATER,
      ['src/board.tsx'],
      { link: LINK, head: HEAD },
      false,
    )

    expect(body).toContain('**Uncaptured:** `src/board.tsx`')
  })

  it('should keep the line when a covered flag arrives with no reel', () => {
    const body = render(HEAD, ['src/board.tsx'], undefined, true)

    expect(body).toContain('**Uncaptured:** `src/board.tsx`')
  })
})
