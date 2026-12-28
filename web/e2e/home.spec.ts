import { createRequire } from 'node:module'

import { type Page, expect, test } from '@playwright/test'

/**
 * Journeys and layout only a real browser computes, one test per behavior the
 * locked prototype was checked for. The copy is unit tested beside
 * `web/src/content/copy.ts`, so nothing here asserts wording the page only shows.
 */

/** Every settle on an observer or a transition is bounded explicitly. */
const SETTLE = { timeout: 5_000 }

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

const SECTIONS = ['practices', 'checks', 'how', 'agents', 'install'] as const

/** The three drawn widths, and the narrowest the page reflows to. */
const DRAWN = [
  { width: 1280, height: 832 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
] as const

/** The drawn widths, each side of every breakpoint, and two past them. */
const EVERY_WIDTH = [
  320, 330, 380, 381, 390, 480, 640, 641, 657, 690, 720, 721, 768, 834, 900,
  901, 960, 1024, 1055, 1100, 1101, 1150, 1200, 1201, 1280, 1440, 1920,
]

const scrollTo = (page: Page, top: number) =>
  page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top)

const pageHeight = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight)

const marked = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      [
        ...document.querySelectorAll<HTMLElement>(
          '.site-nav [data-section][aria-current]',
        ),
      ].map((link) => link.dataset.section),
    ),
  ])

/** Records what the page copies, since only Chromium can be granted the clipboard. */
const stubClipboard = (page: Page, works = true) =>
  page.addInitScript((ok) => {
    const copied: string[] = []
    Object.assign(window, { copied })
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          if (!ok) return Promise.reject(new Error('refused'))
          copied.push(text)
          return Promise.resolve()
        },
      },
    })
    if (!ok) document.execCommand = () => false
  }, works)

/** Opens the page on a stopped clock, so time passes only where a test steps it and never while a check waits. */
async function openStopped(page: Page) {
  await page.clock.install({ time: '2026-01-01T09:00:00' })
  await page.goto('/')
  await page.clock.pauseAt('2026-01-01T10:00:00')
}

const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { copied: string[] }).copied)

test.describe('the page', () => {
  test('runs the first screen and five sections in order', async ({ page }) => {
    await page.goto('/')

    const ids = await page
      .locator('main > section')
      .evaluateAll((nodes) => nodes.map((node) => node.id))

    expect(ids).toEqual(['top', ...SECTIONS])
  })

  test('scrolls down alone and cuts nothing at an edge at every width', async ({
    page,
  }) => {
    await page.goto('/')
    const faults: string[] = []
    for (const width of EVERY_WIDTH) {
      await page.setViewportSize({ width, height: 900 })
      faults.push(
        ...(await page.evaluate(() => {
          const root = document.documentElement
          const found: string[] = []
          const at = (what: string) => found.push(`${innerWidth}: ${what}`)
          if (root.scrollWidth > root.clientWidth) at('sideways scroll')
          // The tab row scrolls, and the list clips its own rows.
          const clips = '.tabs, .lst, .menu-list, .sr-only, .skip'
          for (const node of document.body.querySelectorAll('*')) {
            const box = node.getBoundingClientRect()
            if (box.width && box.right > innerWidth + 1 && !node.closest(clips))
              at(`${node.tagName}.${node.getAttribute('class')} past the edge`)
          }
          const reach = (selector: string) => {
            const range = document.createRange()
            const node = document.querySelector(selector)
            if (!node) return 0
            range.selectNodeContents(node)
            return range.getBoundingClientRect().right
          }
          const code = document.querySelector('.code')?.getBoundingClientRect()
          if (code?.width && reach('.code') > code.right - 8)
            at('the test runs past its edge')
          const hero = document.querySelector('#top')
          const gutter = hero
            ? parseFloat(getComputedStyle(hero).paddingRight)
            : 0
          if (reach('.intro .cap') > innerWidth - gutter + 1)
            at('the line under the button runs past the page')
          const command = document.querySelector('.install-bar code')
          if (command && command.scrollWidth > command.clientWidth)
            at('the command in the button is cut')
          return found
        })),
      )
    }

    expect(faults).toEqual([])
  })

  for (const theme of ['light', 'dark'] as const) {
    for (const { width, height } of [DRAWN[0], DRAWN[2]]) {
      test(`passes the accessibility rules in ${theme} at ${width}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height })
        await page.emulateMedia({ colorScheme: theme })
        await page.goto('/')
        await page.addScriptTag({ path: AXE })

        const violations = await page.evaluate(async () => {
          const { axe } = window as unknown as {
            axe: {
              run: (
                context: Document,
                options: object,
              ) => Promise<{
                violations: { id: string; nodes: { target: string[] }[] }[]
              }>
            }
          }
          const result = await axe.run(document, {
            runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
          })
          return result.violations.map(
            ({ id, nodes }) =>
              `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`,
          )
        })

        expect(violations).toEqual([])
      })
    }
  }

  test('links to nothing that is missing', async ({ page }) => {
    await page.goto('/')

    const dead = await page
      .locator('a')
      .evaluateAll((links) =>
        links
          .map((link) => link.getAttribute('href') ?? '')
          .filter((href) =>
            href.startsWith('#')
              ? href === '#' || !document.querySelector(href)
              : !href.startsWith('https://'),
          ),
      )

    expect(dead).toEqual([])
  })

  test('draws no line between sections, steps, or around the header and footer', async ({
    page,
  }) => {
    await page.goto('/')
    await scrollTo(page, 900)

    const lined = await page
      .locator(
        '.site-nav, .site-nav nav, .site-footer, .site-footer .wrap, main > section, .steps, .steps li, .tabs, .session-list',
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => {
            const style = getComputedStyle(node)
            return (
              parseFloat(style.borderTopWidth) > 0 ||
              parseFloat(style.borderBottomWidth) > 0
            )
          })
          .map((node) => node.className),
      )

    expect(lined).toEqual([])
  })

  test.describe('with scripts off', () => {
    test.use({ javaScriptEnabled: false })

    for (const { width, height } of [DRAWN[0], DRAWN[2]]) {
      test(`reads every section, one practice, and both commands at ${width}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height })
        await page.goto('/')

        for (const id of SECTIONS)
          await expect(page.locator(`#${id} h2`)).toBeVisible()
        await expect(page.locator('#practices blockquote:visible')).toHaveCount(
          1,
        )
        await expect(page.locator('.install-bar code')).toBeVisible()
        await expect(page.locator('#install code').first()).toBeVisible()
        await expect(page.locator('.session-list')).toBeHidden()
        const cut = await page
          .locator('.install-bar')
          .evaluate((bar) => bar.scrollWidth > bar.clientWidth)
        expect(cut).toBe(false)
      })
    }
  })
})

test.describe('the theme', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`opens in the ${theme} theme of a system set to it`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto('/', { waitUntil: 'commit' })

      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    })
  }

  test('sets its theme before the first section is parsed', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const seen: (string | null)[] = []
      Object.assign(window, { seen })
      new MutationObserver((_, observer) => {
        if (!document.body) return
        seen.push(document.documentElement.getAttribute('data-theme'))
        observer.disconnect()
      }).observe(document, { childList: true, subtree: true })
    })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')

    const seen = await page.evaluate(
      () => (window as unknown as { seen: string[] }).seen,
    )

    expect(seen).toEqual(['light'])
  })

  test('switches on its button, which names the other one, and stays through a reload', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const toggle = page.locator('.theme-toggle')
    const lightName = await toggle.getAttribute('aria-label')

    await toggle.click()

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(toggle).not.toHaveAttribute('aria-label', lightName ?? '')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  })
})

test.describe('the header', () => {
  test('stays at the top and covers what passes under it', async ({ page }) => {
    await page.goto('/')

    await scrollTo(page, 900)

    const held = await page.evaluate(() => {
      const bar = document.querySelector('.site-nav')
      const over = document.elementFromPoint(innerWidth / 2, 20)
      return {
        top: bar?.getBoundingClientRect().top,
        covers: over !== null && bar?.contains(over),
      }
    })
    expect(held).toEqual({ top: 0, covers: true })
  })

  for (const { width, height } of DRAWN) {
    test(`lands and marks each section it links to at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')

      for (const id of SECTIONS) {
        if (width <= 900) await page.locator('.menu-btn').click()
        const row = width <= 900 ? '.menu-panel' : '.links'
        await page.locator(`${row} > a[href="#${id}"]`).click()

        await expect.poll(() => marked(page), SETTLE).toEqual([id])
        const gap = await page.evaluate((section) => {
          const heading = document.querySelector(`#${section} h2`)
          const bar = document.querySelector('.site-nav')
          if (!heading || !bar) return -1
          return (
            heading.getBoundingClientRect().top -
            bar.getBoundingClientRect().bottom
          )
        }, id)
        // The last section is short, so the page's end can hold it lower.
        expect(gap).toBeGreaterThanOrEqual(0)
        expect(gap).toBeLessThan(height / 2)
        if (width <= 900) await expect(page.locator('.menu-panel')).toBeHidden()
      }

      await page.locator('.site-nav .brand').click()
      await expect
        .poll(() => page.evaluate(() => window.scrollY), SETTLE)
        .toBe(0)
    })
  }

  for (const viewport of [
    ...DRAWN,
    { width: 1280, height: 650 },
    { width: 2560, height: 1400 },
  ]) {
    test(`marks the section being read all the way down at ${viewport.width} by ${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      await page.goto('/')

      const wrong = await page.evaluate(async (ids) => {
        const root = document.documentElement
        const end = root.scrollHeight - innerHeight
        const found: string[] = []
        const frame = () => new Promise((done) => requestAnimationFrame(done))
        for (let top = 0; top <= end + 90; top += 90) {
          window.scrollTo({ top, behavior: 'instant' })
          await frame()
          await frame()
          const read = ids.filter((id) => {
            const heading = document.querySelector(`#${id} h2`)
            const y = heading?.getBoundingClientRect().top ?? Infinity
            return y < innerHeight * 0.6
          })
          const want = scrollY >= end - 2 ? ids.at(-1) : read.at(-1)
          const got = document.querySelector<HTMLElement>(
            '.links > [aria-current]',
          )?.dataset.section
          if (got !== want) found.push(`${top}: ${got} for ${want}`)
        }
        return found
      }, SECTIONS)

      expect(wrong).toEqual([])
    })
  }

  test('lets go of a pressed link on a scroll that sends no wheel or key', async ({
    page,
  }) => {
    await openStopped(page)
    await page.locator('.links > a[href="#install"]').click()
    await expect.poll(() => marked(page), SETTLE).toEqual(['install'])
    // The marker holds until the page has stood still for 200 ms.
    await page.clock.runFor(300)

    await page.evaluate(() =>
      document.querySelector('#checks')?.scrollIntoView(),
    )

    await expect
      .poll(async () => {
        await page.clock.runFor(20)
        return marked(page)
      }, SETTLE)
      .toEqual(['checks'])
  })

  test('marks where Back lands', async ({ page }) => {
    await page.goto('/')
    await page.locator('.links > a[href="#practices"]').click()
    await expect.poll(() => marked(page), SETTLE).toEqual(['practices'])
    await page.locator('.links > a[href="#install"]').click()
    await expect.poll(() => marked(page), SETTLE).toEqual(['install'])

    await page.goBack()

    await expect.poll(() => marked(page), SETTLE).toEqual(['practices'])
  })

  test('marks a link by weight and ink, moving no link', async ({ page }) => {
    await page.goto('/')
    const row = page.locator('.links > a')
    const lefts = () =>
      row.evaluateAll((links) =>
        links.map((link) => link.getBoundingClientRect().left),
      )
    const before = await lefts()

    await page.locator('.links > a[href="#how"]').click()
    await expect.poll(() => marked(page), SETTLE).toEqual(['how'])

    const [now, other] = await Promise.all(
      ['how', 'checks'].map((id) =>
        page.locator(`.links > a[href="#${id}"]`).evaluate((link) => {
          const { fontWeight, color, textDecorationLine } =
            getComputedStyle(link)
          return { fontWeight, color, textDecorationLine }
        }),
      ),
    )
    expect(now?.fontWeight).toBe('650')
    expect(other?.fontWeight).toBe('500')
    expect(now?.color).not.toBe(other?.color)
    expect(now?.textDecorationLine).toBe('none')
    expect(await lefts()).toEqual(before)
  })
})

test.describe('the menu', () => {
  for (const { width, height } of DRAWN.slice(1)) {
    test(`opens inside the screen with nothing over it after a scroll at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await expect(page.locator('.menu-panel')).toBeHidden()
      await scrollTo(page, 900)

      await page.locator('.menu-btn').click()

      const drawn = await page.locator('.menu-panel').evaluate((panel) => {
        const box = panel.getBoundingClientRect()
        const top = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + 4,
        )
        return {
          inside: box.left >= 0 && box.right <= innerWidth,
          onTop: panel.contains(top),
        }
      })
      expect(drawn).toEqual({ inside: true, onTop: true })
    })
  }

  test.describe('at 768', () => {
    test.use({ viewport: { width: 768, height: 1024 } })

    test('closes on Escape and returns focus to its button', async ({
      page,
    }) => {
      await page.goto('/')
      await page.locator('.menu-btn').click()

      await page.keyboard.press('Escape')

      await expect(page.locator('.menu-panel')).toBeHidden()
      await expect(page.locator('.menu-btn')).toBeFocused()
    })

    test('closes on a press outside it', async ({ page }) => {
      await page.goto('/')
      await page.locator('.menu-btn').click()

      await page.mouse.click(300, 900)

      await expect(page.locator('.menu-panel')).toBeHidden()
    })

    test('closes once focus moves past its last link', async ({ page }) => {
      await page.goto('/')
      await page.locator('.menu-btn').click()
      await page.locator('.menu-panel a').last().focus()
      await expect(page.locator('.menu-panel')).toBeVisible()

      await page.locator('.theme-toggle').focus()

      await expect(page.locator('.menu-panel')).toBeHidden()
    })
  })
})

test.describe('the first screen', () => {
  for (const { width, height } of DRAWN) {
    test(`stacks the title, its line, and the button on one edge at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')

      const boxes = await Promise.all(
        ['h1', '.intro .lead', '.install-bar'].map(async (part) => {
          const box = await page.locator(`#top ${part}`).boundingBox()
          expect(box).not.toBeNull()
          return box!
        }),
      )

      expect(new Set(boxes.map((box) => Math.round(box.x))).size).toBe(1)
      expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height)
      expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height)
    })
  }

  test('sets the guidance beside the name of the test it shaped at 1280', async ({
    page,
  }) => {
    await page.setViewportSize(DRAWN[0])
    await page.goto('/')
    const code = await page.locator('#top .code').boundingBox()
    const said = await page.locator('#top .aside .file').boundingBox()
    expect(code).not.toBeNull()
    expect(said).not.toBeNull()

    expect(said!.x).toBeGreaterThan(code!.x + code!.width)
    // The first line of the test runs from 20 to 56 px under its edge.
    expect(said!.y).toBeGreaterThan(code!.y)
    expect(said!.y).toBeLessThan(code!.y + 56)
  })

  test('leaves the test out on a phone and keeps the guidance', async ({
    page,
  }) => {
    await page.setViewportSize(DRAWN[2])
    await page.goto('/')

    await expect(page.locator('#top .code')).toBeHidden()
    await expect(page.locator('#top .guidance')).toBeVisible()
  })
})

test.describe('copying', () => {
  for (const { width, height } of [DRAWN[0], DRAWN[2]]) {
    test(`takes both commands from the first screen and says so for 1.6 s at ${width}`, async ({
      page,
    }) => {
      await stubClipboard(page)
      await page.setViewportSize({ width, height })
      await openStopped(page)
      const bar = page.locator('.install-bar')
      const before = await bar.boundingBox()

      await bar.click()

      await expect(bar.locator('[data-state="done"]')).toBeVisible()
      await expect(bar.locator('[data-state="rest"]')).toBeHidden()
      expect(await copied(page)).toEqual([
        'claude plugin install canon --marketplace erclx/canon\nbun install --global @erclx/canon',
      ])
      expect(await bar.boundingBox()).toEqual(before)
      await page.clock.runFor(100)
      await expect(page.locator('#copy-status')).toHaveText(/both/)
      await page.clock.runFor(1_400)
      await expect(bar.locator('[data-state="done"]')).toBeVisible()
      await page.clock.runFor(200)
      await expect(bar.locator('[data-state="rest"]')).toBeVisible()
      await expect(page.locator('#copy-status')).toHaveText('')
    })
  }

  test('starts the time again on a second press', async ({ page }) => {
    await stubClipboard(page)
    await openStopped(page)
    const bar = page.locator('.install-bar')
    await bar.click()
    await expect(bar).toHaveClass(/done/)
    await page.clock.runFor(1_200)

    await bar.click()
    await expect.poll(async () => (await copied(page)).length).toBe(2)
    await page.clock.runFor(1_200)

    await expect(bar).toHaveClass(/done/)
  })

  for (const { width, height } of DRAWN) {
    test(`takes one command from its own box, holding its row at ${width}`, async ({
      page,
    }) => {
      await stubClipboard(page)
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const rows = page.locator('#install .gets li')
      await expect(rows).toHaveCount(2)

      for (const row of await rows.all()) {
        const button = row.locator('.one')
        const tall = (await row.boundingBox())?.height
        await expect(button.locator('.icon:visible')).toHaveCount(1)

        await button.click()

        await expect(button.locator('.icon.ok')).toBeVisible()
        await expect(button.locator('.icon:visible')).toHaveCount(1)
        const shown = (await row.locator('code').innerText()).replace(
          /\s+/g,
          ' ',
        )
        expect((await copied(page)).at(-1)).toBe(shown.trim())
        expect((await row.boundingBox())?.height).toBe(tall)
      }
    })
  }

  test('says it failed where the browser refuses, in both places', async ({
    page,
  }) => {
    await stubClipboard(page, false)
    await page.goto('/')

    await page.locator('.install-bar').click()
    await expect(
      page.locator('.install-bar [data-state="failed"]'),
    ).toBeVisible()
    await expect(page.locator('#copy-status')).toHaveText(/by hand/)

    const one = page.locator('#install .one').first()
    await one.click()
    await expect(one).toHaveClass(/failed/)
    const word = await one.evaluate(
      (button) => getComputedStyle(button, '::before').content,
    )
    expect(word).toContain('Failed')
  })
})

test.describe('the practices', () => {
  const open = (page: Page) =>
    page.evaluate(() => ({
      tab: [...document.querySelectorAll('[role="tab"]')].findIndex(
        (tab) => tab.getAttribute('aria-selected') === 'true',
      ),
      panels: [...document.querySelectorAll('[role="tabpanel"]')].flatMap(
        (panel, index) =>
          getComputedStyle(panel).visibility === 'visible' ? [index] : [],
      ),
    }))

  for (const { width, height } of DRAWN) {
    test(`shows each pick in one spot, never moving the page at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      expect(await open(page)).toEqual({ tab: 1, panels: [1] })
      const tall = await pageHeight(page)
      const tops = await page
        .locator('[role="tabpanel"]')
        .evaluateAll((panels) =>
          panels.map((panel) => Math.round(panel.getBoundingClientRect().top)),
        )
      expect(new Set(tops).size).toBe(1)

      for (const index of [0, 1, 2, 3, 4]) {
        await page.locator(`#tab-${index}`).click()

        expect(await open(page)).toEqual({ tab: index, panels: [index] })
        expect(await pageHeight(page)).toBe(tall)
      }
    })
  }

  test('moves by arrow, Home, and End, and wraps past the last', async ({
    page,
  }) => {
    await page.goto('/')
    await page.locator('#tab-4').click()

    await page.keyboard.press('ArrowRight')
    expect(await open(page)).toEqual({ tab: 0, panels: [0] })
    await expect(page.locator('#tab-0')).toBeFocused()

    await page.keyboard.press('ArrowLeft')
    expect(await open(page)).toEqual({ tab: 4, panels: [4] })
    await page.keyboard.press('Home')
    expect(await open(page)).toEqual({ tab: 0, panels: [0] })
    await page.keyboard.press('End')
    expect(await open(page)).toEqual({ tab: 4, panels: [4] })
  })

  test('brings a picked tab into view on a phone', async ({ page }) => {
    await page.setViewportSize(DRAWN[2])
    await page.goto('/')
    await page.locator('#tab-1').focus()

    await page.keyboard.press('End')

    await expect(page.locator('#tab-4')).toBeInViewport({ ratio: 1, ...SETTLE })
  })

  test('holds one stop in the tab order', async ({ page }) => {
    await page.goto('/')

    const stops = await page
      .locator('[role="tab"]')
      .evaluateAll((tabs) =>
        tabs.map((tab) => (tab as HTMLButtonElement).tabIndex),
      )

    expect(stops).toEqual([-1, 0, -1, -1, -1])
  })
})

test.describe('the checks', () => {
  test('fills the merge card alone, and drops a shadow behind it on light alone', async ({
    page,
  }) => {
    const look = () =>
      page.locator('#checks .card').evaluateAll((cards) =>
        cards.map((card) => {
          const { backgroundColor, boxShadow } = getComputedStyle(card)
          return { backgroundColor, shadow: boxShadow.includes('8px 8px') }
        }),
      )
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const light = await look()
    await page.locator('.theme-toggle').click()
    const dark = await look()

    expect(light.map((card) => card.shadow)).toEqual([false, false, true])
    expect(dark.map((card) => card.shadow)).toEqual([false, false, false])
    for (const cards of [light, dark]) {
      expect(cards[0]!.backgroundColor).toBe(cards[1]!.backgroundColor)
      expect(cards[2]!.backgroundColor).not.toBe(cards[0]!.backgroundColor)
    }
  })

  test('sets the merge beside the other two at 768 and last under them on a phone', async ({
    page,
  }) => {
    const boxes = () =>
      page.locator('#checks .card').evaluateAll((cards) =>
        cards.map((card) => {
          const { left, right, top, bottom } = card.getBoundingClientRect()
          return {
            left: Math.round(left),
            right: Math.round(right),
            top: Math.round(top),
            bottom: Math.round(bottom),
          }
        }),
      )
    await page.setViewportSize(DRAWN[1])
    await page.goto('/')
    const wide = await boxes()
    await page.setViewportSize(DRAWN[2])
    const narrow = await boxes()

    expect(wide[2]!.left).toBeGreaterThan(wide[0]!.right)
    expect(wide[2]!.top).toBe(wide[0]!.top)
    expect(wide[2]!.bottom).toBe(wide[1]!.bottom)
    expect(narrow[2]!.top).toBeGreaterThan(narrow[1]!.bottom)
    expect(narrow[2]!.left).toBe(narrow[0]!.left)
  })
})

test.describe('the agent list', () => {
  const list = (page: Page) => page.locator('#av-list')
  const ask = (page: Page) => page.locator('#av-ask')
  /** The list's words without its ages, which step on their own. */
  const words = async (page: Page) =>
    (await list(page).innerText()).replace(/\d+[mh]\b/g, '')

  for (const { width, height } of DRAWN) {
    test(`opens with every row whole and clear of its prompt at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')

      const drawn = await page.evaluate(() => {
        const box = document.querySelector('#av-list')?.getBoundingClientRect()
        const prompt = document
          .querySelector('.session-list .prompt')
          ?.getBoundingClientRect()
        const rows = [...document.querySelectorAll('#av-list .r')]
        const counts = document.querySelector('#av-counts')
        return {
          rows: rows.length,
          faded: rows.filter((row) => getComputedStyle(row).opacity !== '1')
            .length,
          over: rows.filter(
            (row) =>
              row.getBoundingClientRect().bottom > (box?.bottom ?? 0) + 1,
          ).length,
          crosses: (box?.bottom ?? 0) > (prompt?.top ?? 0) + 1,
          countsCut: (counts?.scrollWidth ?? 1) > (counts?.clientWidth ?? 0),
        }
      })

      expect(drawn.rows).toBeGreaterThan(5)
      expect(drawn).toMatchObject({
        faded: 0,
        over: 0,
        crosses: false,
        countsCut: false,
      })
    })
  }

  test('selects the pinned row by its fill, with no blue on light', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')

    const look = await page.evaluate(() => {
      const pin = document.querySelector('#av-list .pin')
      const blue = [
        ...document.querySelectorAll('#av-list .pin *, #av-list .pr'),
      ].filter((node) => {
        const [r = 0, g = 0, b = 0] = (
          getComputedStyle(node).color.match(/\d+/g) ?? []
        ).map(Number)
        return b - Math.max(r, g) > 20
      })
      return {
        fill: pin && getComputedStyle(pin, '::before').opacity,
        blue: blue.length,
      }
    })

    expect(look).toEqual({ fill: '1', blue: 0 })
  })

  test('fills the row under the pointer lighter than the selected one', async ({
    page,
  }) => {
    await page.goto('/')
    const row = list(page).locator('.r:not(.pin)').first()
    const size = await row.boundingBox()

    await row.hover()

    await expect(row).toHaveClass(/hot/)
    const look = await row.evaluate((node) => ({
      fill: getComputedStyle(node, '::before').opacity,
      own: getComputedStyle(node).backgroundColor,
      shadow: getComputedStyle(node).boxShadow,
    }))
    expect(look).toEqual({
      fill: '0.45',
      own: 'rgba(0, 0, 0, 0)',
      shadow: 'none',
    })
    expect((await row.boundingBox())?.height).toBe(size?.height)
  })

  for (const { width, height } of DRAWN) {
    test(`opens Canon skills on / and takes one, holding the page at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const tall = await pageHeight(page)
      const menu = page.locator('#av-menu')

      await ask(page).click()
      await page.keyboard.type('/')
      await expect(menu).toBeVisible()
      await page.keyboard.press('ArrowDown')
      await expect(menu.locator('.mi.on')).toHaveAttribute('data-i', '1')
      await page.keyboard.type('test-c')
      await expect(menu.locator('.mi.on .mn')).toHaveText('/canon:test-craft')
      await page.keyboard.press('Enter')

      await expect(ask(page)).toHaveValue('/canon:test-craft ')
      await expect(menu).toBeHidden()
      expect(await pageHeight(page)).toBe(tall)
    })
  }

  test('says when no skill matches, and Escape closes the menu', async ({
    page,
  }) => {
    await page.goto('/')
    const menu = page.locator('#av-menu')
    await ask(page).click()

    await page.keyboard.type('/zzz')
    await expect(menu).toHaveText('No matching command')
    await page.keyboard.press('Escape')

    await expect(menu).toBeHidden()
    await expect(ask(page)).toHaveValue('/zzz')
  })

  test('enters shell mode on ! and leaves it on Backspace', async ({
    page,
  }) => {
    await page.goto('/')
    const prompt = page.locator('.session-list .prompt')
    await ask(page).click()

    await page.keyboard.type('!ls')
    await expect(prompt).toHaveClass(/shell/)
    await expect(ask(page)).toHaveValue('ls')
    await ask(page).fill('')
    await page.keyboard.press('Backspace')

    await expect(prompt).not.toHaveClass(/shell/)
  })

  test('starts a planner on a typed task and puts no markup in the list', async ({
    page,
  }) => {
    await page.goto('/')
    await ask(page).click()

    await page.keyboard.type('Please add <b>dark mode</b> to the settings')
    await page.keyboard.press('Enter')

    await expect(list(page)).toContainText('planner-add-b-dark')
    await expect(list(page).locator('b')).toHaveCount(0)
    await expect(page.locator('.session-list .keys')).toContainText('demo')
  })

  test('gives a typed task its own pull request number, not that of a change it ends like', async ({
    page,
  }) => {
    await page.clock.install()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    await ask(page).click()
    await page.keyboard.type('Add dark mode to settings')
    await page.keyboard.press('Enter')
    await ask(page).blur()
    await page.mouse.move(2, 2)

    const number = list(page)
      .locator('.r', { hasText: 'worker-add-dark-mode' })
      .locator('.pr')
    await expect
      .poll(async () => {
        await page.clock.runFor(2_600)
        return number.count()
      }, SETTLE)
      .toBe(1)

    // The twelve listed changes take 212 to 223, so the first typed one is next.
    await expect(number).toHaveText('#224')
  })

  test('says a shell command runs nothing, then shows its hints again', async ({
    page,
  }) => {
    await openStopped(page)
    const keys = page.locator('.session-list .keys')
    const usual = await keys.innerText()
    await ask(page).click()

    await page.keyboard.type('!rm x')
    await page.keyboard.press('Enter')
    await expect(keys).toContainText('nothing runs')
    await page.clock.runFor(2_700)

    await expect(keys).toHaveText(usual)
  })

  test('keeps eight typed tasks inside the list on a phone', async ({
    page,
  }) => {
    await page.setViewportSize(DRAWN[2])
    await page.goto('/')
    await ask(page).click()

    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.type(`task number${index}`)
      await page.keyboard.press('Enter')
    }

    const over = await list(page).evaluate(
      (box) =>
        [...box.querySelectorAll<HTMLElement>('.r:not(.leave)')].filter(
          (row) =>
            parseFloat(row.style.top) + row.offsetHeight > box.clientHeight,
        ).length,
    )
    expect(over).toBe(0)
  })

  test('rests off screen, moves in view, and holds on Pause and while typed in', async ({
    page,
  }) => {
    await page.clock.install()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    const pause = page.locator('#agents .pz')
    const start = await words(page)
    await page.clock.runFor(8_000)
    expect(await words(page)).toBe(start)

    await page.locator('.session-list').scrollIntoViewIfNeeded()
    await page.mouse.move(2, 2)
    await expect
      .poll(async () => {
        await page.clock.runFor(2_600)
        return (await words(page)) === start
      }, SETTLE)
      .toBe(false)

    await pause.click()
    await page.mouse.move(2, 2)
    await expect(pause).toHaveAttribute('aria-label', /^Play/)
    // A row that has just left fades out before it is removed.
    await page.clock.runFor(500)
    const paused = await words(page)
    await page.clock.runFor(8_000)
    expect(await words(page)).toBe(paused)

    await pause.click()
    await page.mouse.move(2, 2)
    await page.clock.runFor(8_000)
    expect(await words(page)).not.toBe(paused)

    await ask(page).click()
    await page.mouse.move(2, 2)
    await page.clock.runFor(500)
    const typing = await words(page)
    await page.clock.runFor(8_000)
    expect(await words(page)).toBe(typing)
  })

  test('rests under reduced motion with no Pause, and its prompt still works', async ({
    page,
  }) => {
    await page.clock.install()
    await page.goto('/')
    await page.locator('.session-list').scrollIntoViewIfNeeded()
    const start = await words(page)

    await page.clock.runFor(8_000)

    expect(await words(page)).toBe(start)
    await expect(page.locator('#agents .pz')).toBeHidden()
    await ask(page).click()
    await page.keyboard.type('/')
    await expect(page.locator('#av-menu')).toBeVisible()
  })
})

test.describe('the keyboard', () => {
  test.skip(
    ({ browserName }) => browserName === 'webkit',
    'WebKit leaves links out of the Tab order unless the system asks for them',
  )

  test('reaches the skip link first, then rings every stop clear of the header', async ({
    page,
  }) => {
    await page.goto('/')
    await page.keyboard.press('Tab')
    await expect(page.locator('.skip')).toBeFocused()
    const ring = await page.locator('.skip').evaluate((link) => {
      const { left, top } = link.getBoundingClientRect()
      const { outlineWidth, outlineOffset } = getComputedStyle(link)
      const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset)
      return { left: left - reach, top: top - reach }
    })
    expect(ring.left).toBeGreaterThanOrEqual(0)
    expect(ring.top).toBeGreaterThanOrEqual(0)

    const faults: string[] = []
    let stops = 0
    for (; stops < 60; stops += 1) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => {
        const node = document.activeElement
        if (!node || node === document.body) return null
        const ringed = [node, node.parentElement].some((box) => {
          if (!box) return false
          const { outlineStyle, outlineWidth } = getComputedStyle(box)
          return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2
        })
        const bar = document.querySelector('.site-nav')
        const under =
          !bar?.contains(node) &&
          node.getBoundingClientRect().top <
            (bar?.getBoundingClientRect().bottom ?? 0)
        return {
          name: node.getAttribute('aria-label') ?? node.textContent?.trim(),
          ringed,
          under,
        }
      })
      if (!stop) break
      if (!stop.ringed) faults.push(`${stop.name} shows no ring`)
      if (stop.under) faults.push(`${stop.name} sits under the header`)
    }

    expect(stops).toBeGreaterThan(20)
    expect(faults).toEqual([])
  })

  test('leaves the practices row for the source of the open one', async ({
    page,
  }) => {
    await page.goto('/')
    await page.locator('#tab-1').focus()

    await page.keyboard.press('Tab')

    await expect(page.locator('#panel-1 .src a')).toBeFocused()
  })
})

test.describe('a finger', () => {
  test.use({ viewport: DRAWN[2], hasTouch: true })
  test.skip(
    ({ browserName }) => browserName === 'firefox',
    'Firefox reports a fine pointer whatever the emulation',
  )

  test('gets 44 px targets, and a tapped prompt draws no ring', async ({
    page,
  }) => {
    await page.goto('/')
    test.skip(
      !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
      'this engine emulates touch with a fine pointer',
    )

    const small = await page
      .locator(
        '.site-nav button, .site-nav .brand, .install-bar, #install .one, [role="tab"], #agents .pz, .site-footer a, .cap a, #panel-1 .src a',
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => {
            const { height } = node.getBoundingClientRect()
            return height > 0 && height < 43.5
          })
          .map((node) => node.textContent?.trim()),
      )
    expect(small).toEqual([])

    await page.locator('#av-ask').tap()
    await page.keyboard.type('/')
    await expect(page.locator('.session-list .fld')).toHaveCSS(
      'outline-style',
      'none',
    )
    const row = await page.locator('.mi').first().boundingBox()
    expect(row!.height).toBeGreaterThanOrEqual(44)
  })
})

test.describe('the footer', () => {
  for (const [width, columns] of [
    [1280, 4],
    [768, 3],
    [390, 2],
  ] as const) {
    test(`sets its lists in ${columns} columns at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')

      const lefts = await page
        .locator('.site-footer .wrap > div')
        .evaluateAll((parts) =>
          parts.map((part) => Math.round(part.getBoundingClientRect().left)),
        )

      expect(lefts).toHaveLength(4)
      expect(new Set(lefts).size).toBe(columns)
    })
  }

  test('keeps the current section mark out of its own links', async ({
    page,
  }) => {
    await page.goto('/')

    await page.locator('.site-footer a[href="#practices"]').click()

    await expect.poll(() => marked(page), SETTLE).toEqual(['practices'])
    await expect(page.locator('.site-footer [aria-current]')).toHaveCount(0)
  })
})

test.describe('the social card', () => {
  const card = '/og-image.png'

  test('both card tags name the composed card on the deployed origin', async ({
    page,
  }) => {
    await page.goto('/')
    const expected = new URL(card, 'https://canon.erclx.com').href

    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      expected,
    )
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
      'content',
      expected,
    )
  })

  test('the card tags declare the size the served image has', async ({
    page,
    request,
  }) => {
    await page.goto('/')
    const response = await request.get(card)
    expect(response.ok()).toBe(true)

    // IHDR holds width and height as big-endian words at bytes 16 and 20.
    const png = await response.body()
    const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }

    expect(size).toEqual({ width: 1200, height: 630 })
    await expect(
      page.locator('meta[property="og:image:width"]'),
    ).toHaveAttribute('content', String(size.width))
    await expect(
      page.locator('meta[property="og:image:height"]'),
    ).toHaveAttribute('content', String(size.height))
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      'content',
      /\S/,
    )
  })
})

test.describe('the page name', () => {
  test('the tab reads the capitalized name alone', async ({ page }) => {
    await page.goto('/')

    await expect(page).toHaveTitle('Canon')
  })

  test('the share label reads the host rather than repeating the name', async ({
    page,
  }) => {
    await page.goto('/')

    await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
      'content',
      'canon.erclx.com',
    )
  })
})
