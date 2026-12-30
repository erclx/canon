import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { groupByTreatment } from '@/inventory/group'
import { FRAME_SUBJECTS, findSubject } from '@/inventory/subjects'
import { walk } from '@/inventory/walk'
import { fixtureBoard, type FixtureBoard, pageOf } from '@/prototype/fixture'
import { publishPrototype } from '@/prototype/publish'

/**
 * Opens published prototypes in a real browser, served the way a board serves
 * them, since focus, inert content, and a shadow root's edge exist nowhere else.
 */

const FIXTURES = new URL('./fixtures/', import.meta.url)
const PAGE = readFileSync(new URL('page.html', FIXTURES), 'utf8')
const SCENARIOS = readFileSync(new URL('scenarios.js', FIXTURES), 'utf8')
const BOARD_STYLE =
  '<style data-frameboard>#version{color:rgb(1, 2, 3)}</style>'
const BAR_HEIGHT = 44

async function launch(): Promise<Browser | undefined> {
  try {
    return await chromium.launch()
  } catch {
    return undefined
  }
}

const browser = await launch()

describe.skipIf(!browser)('the version bar', () => {
  let board: FixtureBoard
  let folder: string
  let page: Page
  let origin: string
  let stop: () => void
  let errors: string[]

  beforeEach(async () => {
    if (!browser) throw new Error('no browser')
    board = fixtureBoard()
    const server = Bun.serve({ port: 0, fetch: serveBoard })
    origin = `http://127.0.0.1:${server.port}`
    stop = () => server.stop(true)
    folder = board.prototype('prototype', PAGE)
    board.write('assets/prototype/scenarios.js', SCENARIOS)
    publish('First page.')
    board.write(
      'assets/prototype/page.html',
      PAGE.replace('<p id="version">one', '<p id="version">two'),
    )
    publish('Second page.')
    page = await browser.newPage()
    errors = []
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
  })

  afterEach(async () => {
    await page.close()
    stop()
    rmSync(board.root, { recursive: true, force: true })
  })

  afterAll(async () => {
    await browser?.close()
  })

  /** Adds a style to a frame and to nothing in `assets/`, as Frameboard does. */
  async function serveBoard(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    const file = Bun.file(join(board.project, pathname))
    if (!(await file.exists())) return new Response('', { status: 404 })
    if (pathname.startsWith('/assets/')) return new Response(file)
    const html = (await file.text()).replace('<head>', `<head>${BOARD_STYLE}`)
    return new Response(html, { headers: { 'content-type': 'text/html' } })
  }

  function publish(what: string, date = '2026-01-02'): void {
    publishPrototype({
      folder,
      what,
      who: 'the operator',
      look: 'same',
      date,
    })
  }

  /** Publishes one more version per day given, and none has the page before it. */
  function publishOn(...days: readonly string[]): void {
    for (const [index, day] of days.entries()) {
      board.write(
        'assets/prototype/page.html',
        PAGE.replace('<p id="version">one', `<p id="version">day ${index}`),
      )
      publish(`Change ${index + 1}.`, day)
    }
  }

  function publishScenarios(
    list: readonly { name: string; where?: string }[],
  ): void {
    const rows = list.map((row) => `{...${JSON.stringify(row)}, run() {}}`)
    board.write(
      'assets/prototype/scenarios.js',
      `window.SCENARIOS = [${rows.join(',')}]`,
    )
    publish('The same page.')
  }

  const open = (width = 1280) =>
    page
      .setViewportSize({ width, height: 800 })
      .then(() => page.goto(`${origin}/prototype/prototype-1280.html`))

  const button = (name: string | RegExp) => page.getByRole('button', { name })
  const now = () => page.locator('prototype-bar .now')
  const older = () => page.frameLocator('prototype-bar iframe')
  const count = () => page.locator('#count').textContent()

  /** The rows a reader sees in a list, with each heading marked. */
  const listed = (list: string) =>
    page
      .locator(`prototype-bar ${list}`)
      .locator('h3:visible, b:visible')
      .evaluateAll((lines) =>
        lines.map((line) =>
          line.matches('h3, .fold b')
            ? `# ${line.textContent}`
            : line.textContent,
        ),
      )

  /** Whether the focused row is what a reader sees at its top and bottom edge. */
  const focusedRow = () =>
    page.evaluate(() => {
      const shadow = document.querySelector('prototype-bar')?.shadowRoot
      const row = shadow?.activeElement
      if (!shadow || !row) throw new Error('no row has the focus')
      const { left, top, bottom } = row.getBoundingClientRect()
      const seen = (y: number) =>
        row.contains(shadow.elementFromPoint(left + 20, y))
      return {
        name: row.querySelector('b')?.textContent,
        clear: seen(top + 2) && seen(bottom - 2),
      }
    })

  async function step(key: 'ArrowUp' | 'ArrowDown', presses: number) {
    const passed = []
    for (let press = 0; press < presses; press += 1) {
      await page.keyboard.press(key)
      passed.push(await focusedRow())
    }
    return passed
  }

  /** Reaches a control the way a keyboard does, from the last thing in the page. */
  async function tabTo(name: string): Promise<void> {
    await page.locator('#add').focus()
    for (let press = 0; press < 12; press += 1) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => {
        const inside =
          document.querySelector('prototype-bar')?.shadowRoot?.activeElement
        return inside?.getAttribute('aria-label') ?? inside?.textContent?.trim()
      })
      if (at === name) return
    }
    throw new Error(`Tab never reached ${name}`)
  }

  describe('an older version', () => {
    it('should open from the list and go back to the newest by pointer', async () => {
      await open()

      await now().click()
      await button(/^Version 1 First page/).click()

      await expect.poll(() => now().textContent()).toContain('Version 1 of 2')
      expect(await older().locator('#version').textContent()).toBe('one')

      await button('Back to newest').click()

      expect(await page.locator('prototype-bar iframe').count()).toBe(0)
      expect(await page.locator('#version').textContent()).toBe('two')
      expect(errors).toEqual([])
    })

    it('should open from the list and go back to the newest by keyboard', async () => {
      await open()
      await tabTo('Version 2 of 2')

      await page.keyboard.press('Enter')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      expect(await now().textContent()).toContain('Version 1 of 2')

      await page.keyboard.press('Enter')
      await page.keyboard.press('Home')
      await page.keyboard.press('Enter')

      expect(await now().textContent()).toContain('Version 2 of 2')
    })

    it('should carry no bar of its own', async () => {
      await open()

      await button('Older version').click()
      await older().locator('#version').waitFor()

      expect(await older().locator('prototype-bar').count()).toBe(0)
    })

    it('should take the styles the board gives a frame', async () => {
      await open()

      await button('Older version').click()

      await expect
        .poll(() =>
          older()
            .locator('#version')
            .evaluate((element) => getComputedStyle(element).color),
        )
        .toBe('rgb(1, 2, 3)')
    })

    it('should keep the focus on the bar when a step reaches the oldest', async () => {
      await open()
      await tabTo('Older version')

      await page.keyboard.press('Enter')

      expect(await now().evaluate((element) => element.matches(':focus'))).toBe(
        true,
      )
    })

    it('should hold the page behind it out of reach until the newest is back', async () => {
      await open()
      const inert = () =>
        page
          .locator('main')
          .evaluate((element) => (element as HTMLElement).inert)

      await button('Older version').click()
      expect(await inert()).toBe(true)
      await button('Newer version').click()

      expect(await inert()).toBe(false)
    })
  })

  describe('the version list', () => {
    const fold = (name: RegExp) =>
      page.locator('prototype-bar .fold').filter({ hasText: name })

    it('should stay plain while every version is from one day', async () => {
      await open()

      await now().click()

      expect(await listed('.versions')).toEqual(['Version 2', 'Version 1'])
      expect(await page.getByText('2026-01-02, newest').isVisible()).toBe(true)
    })

    it('should show the newest day open and each older one as a line', async () => {
      publishOn('2026-01-03', '2026-01-04', '2026-01-04')
      await open()

      await now().click()

      expect(await listed('.versions')).toEqual([
        '# 2026-01-04',
        'Version 5',
        'Version 4',
        '# 2026-01-03',
        '# 2026-01-02',
      ])
      expect(await fold(/01-03/).textContent()).toContain('1 version')
      expect(await fold(/01-02/).textContent()).toContain('2 versions')
    })

    it('should open an older version from a folded day by pointer', async () => {
      publishOn('2026-01-03')
      await open()

      await now().click()
      await fold(/01-02/).click()
      await button(/^Version 1 First page/).click()

      await expect.poll(() => now().textContent()).toContain('Version 1 of 3')
      expect(await older().locator('#version').textContent()).toBe('one')
    })

    it('should open an older version from a folded day by keyboard', async () => {
      publishOn('2026-01-03')
      await open()
      await tabTo('Version 3 of 3')

      await page.keyboard.press('Enter')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await step('ArrowDown', 2)
      await page.keyboard.press('Enter')

      expect(await now().textContent()).toContain('Version 1 of 3')
    })

    it('should pass over the rows of a folded day with the arrow keys', async () => {
      publishOn('2026-01-03', '2026-01-04')
      await open()
      await now().click()

      await page.keyboard.press('End')
      const passed = [await focusedRow(), ...(await step('ArrowUp', 4))]

      expect(passed.map(({ name }) => name)).toEqual([
        '2026-01-02',
        '2026-01-03',
        'Version 4',
        '2026-01-04',
        '2026-01-02',
      ])
    })

    it('should show an open older version in its unfolded day', async () => {
      const sameDay = Array.from({ length: 12 }, () => '2026-01-03')
      publishOn(...sameDay, '2026-01-04')
      await open()
      await now().click()
      await fold(/01-03/).click()
      await button(/^Version 13 /).click()

      await now().click()

      expect(await fold(/01-03/).getAttribute('aria-expanded')).toBe('true')
      expect(await focusedRow()).toEqual({ name: 'Version 13', clear: true })
    })

    it('should show the first row of a day opened at the foot of the list', async () => {
      publishOn(...Array.from({ length: 12 }, () => '2026-01-03'))
      await open()
      await now().click()

      await page.keyboard.press('End')
      await page.keyboard.press('Enter')

      const list = await page.locator('prototype-bar .versions').boundingBox()
      const row = await button(/^Version 2 /).boundingBox()
      expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(
        (list?.y ?? 0) + (list?.height ?? 0),
      )
    })

    it('should keep a day in view when it is folded from the middle of its rows', async () => {
      const older = Array.from({ length: 12 }, () => '2026-01-03')
      const newer = Array.from({ length: 12 }, () => '2026-01-04')
      publishOn(...older, ...newer)
      await open()
      await now().click()
      await fold(/01-03/).click()
      await page.keyboard.press('Home')
      await step('ArrowDown', 10)

      await fold(/01-04/).click()

      expect(await focusedRow()).toEqual({ name: '2026-01-04', clear: true })
    })

    it('should leave a version with a wrong date in its place, on its own day', async () => {
      publishOn('2026-01-04', '2020-01-01', '2026-01-04')
      await open()

      await now().click()

      expect(await listed('.versions')).toEqual([
        '# 2026-01-04',
        'Version 5',
        '# 2020-01-01',
        '# 2026-01-04',
        '# 2026-01-02',
      ])
    })
  })

  describe('a scenario', () => {
    it('should run from a clean start by pointer', async () => {
      await open()
      await page.locator('#add').click()

      await button('Scenarios').click()
      await button(/^Two are added/).click()

      await expect.poll(count).toBe('2')
    })

    it('should run from a clean start by keyboard, and once', async () => {
      await open()
      await page.locator('#add').click()
      await tabTo('Scenarios')

      await page.keyboard.press('Enter')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect.poll(count).toBe('2')
      await page.reload()

      expect(await count()).toBe('0')
    })

    it('should sit under its part, after those with none', async () => {
      await open()

      await button('Scenarios').click()

      expect(await listed('.scenarios')).toEqual([
        'Nothing is added',
        '# Main',
        'Two are added',
        'One is added',
        '# Header',
        'The header is marked',
      ])
    })

    it('should keep a plain list on a page that names no parts', async () => {
      publishScenarios([{ name: 'First' }, { name: 'Second' }])
      await open()

      await button('Scenarios').click()

      expect(await listed('.scenarios')).toEqual(['First', 'Second'])
    })

    it.each([
      { place: 'the name of a part', y: 10 },
      { place: 'the gap above a part', y: -5 },
    ])('should keep its keys after a click on $place', async ({ y }) => {
      await open()
      await button('Scenarios').click()
      const name = await page
        .locator('prototype-bar h3', { hasText: 'Header' })
        .boundingBox()

      await page.mouse.click((name?.x ?? 0) + 20, (name?.y ?? 0) + y)
      await page.keyboard.press('Escape')

      expect(await page.locator('prototype-bar .scenarios').isVisible()).toBe(
        false,
      )
    })

    it('should stay clear of the heading above it when the arrow keys reach it', async () => {
      publishScenarios(
        Array.from({ length: 20 }, (_, index) => ({
          name: `Case ${index + 1}`,
          where: index < 10 ? 'Header' : 'Main',
        })),
      )
      await open()
      await button('Scenarios').click()

      await page.keyboard.press('End')
      const passed = await step('ArrowUp', 19)

      expect(passed.at(-1)?.name).toBe('Case 1')
      expect(passed.filter((row) => !row.clear)).toEqual([])
    })

    it('should have no button on a page with none', async () => {
      rmSync(join(folder, 'scenarios.js'))
      board.write('assets/prototype/page.html', pageOf('<p>three</p>'))
      publish('Third page.')

      await open()

      expect(await button('Scenarios').count()).toBe(0)
    })
  })

  describe('leaving a list by Tab', () => {
    it.each([
      { from: 'Version 2 of 2', key: 'Tab', to: 'Scenarios' },
      { from: 'Version 2 of 2', key: 'Shift+Tab', to: 'Older version' },
      { from: 'Scenarios', key: 'Tab', to: 'Start over' },
    ])('should go from $from to $to on $key', async ({ from, key, to }) => {
      await open()
      await button(from).click()
      await page.keyboard.press('ArrowDown')

      await page.keyboard.press(key)

      expect(await page.locator('prototype-bar ol:visible').count()).toBe(0)
      expect(
        await button(to).evaluate((element) => element.matches(':focus')),
      ).toBe(true)
    })
  })

  describe('starting over', () => {
    it('should load the page again from the top by pointer', async () => {
      await open()
      await page.locator('#add').click()
      await page.evaluate(() => window.scrollTo(0, 900))

      await button('Start over').click()

      await expect.poll(count).toBe('0')
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
    })

    it('should load the page again by keyboard', async () => {
      await open()
      await page.locator('#add').click()
      await tabTo('Start over')

      await page.keyboard.press('Enter')

      await expect.poll(count).toBe('0')
    })

    it('should stay on the older version that is open', async () => {
      await open()
      await button('Older version').click()
      await older().locator('#add').click()

      await button('Start over').click()

      await expect.poll(() => older().locator('#count').textContent()).toBe('0')
      expect(await now().textContent()).toContain('Version 1 of 2')
    })
  })

  describe('a newer version', () => {
    const comeBack = () =>
      page.evaluate(() => window.dispatchEvent(new Event('focus')))

    it('should say one is out when the page is looked at again, and open it', async () => {
      await open()
      board.write(
        'assets/prototype/page.html',
        PAGE.replace('<p id="version">one', '<p id="version">three'),
      )
      publish('Third page.')

      await comeBack()
      await page.getByText('A newer version is out.').waitFor()
      await button('Open version 3').click()

      await expect
        .poll(() => page.locator('#version').textContent())
        .toBe('three')
      expect(await now().textContent()).toContain('Version 3 of 3')
    })

    it('should say nothing on a page opened from a file, which cannot know', async () => {
      const file = join(board.project, 'prototype', 'prototype-1280.html')
      await page.goto(pathToFileURL(file).href)

      await comeBack()
      await button('Older version').click()

      expect(await now().textContent()).toContain('Version 1 of 2')
      expect(errors).toEqual([])
    })
  })

  describe('the page under it', () => {
    const topOf = (selector: string) =>
      page
        .locator(selector)
        .evaluate((element) => element.getBoundingClientRect().top)

    it('should show a header fixed to the top whole', async () => {
      await open()

      expect(await topOf('header')).toBe(BAR_HEIGHT)
    })

    it('should show the first line of a page with no header whole', async () => {
      board.write('assets/prototype/page.html', pageOf('<p id="first">Hi</p>'))
      publish('Third page.')

      await open()

      expect(await topOf('#first')).toBeGreaterThanOrEqual(BAR_HEIGHT)
    })

    it('should get every key while no list is open, and none a list used', async () => {
      await open()
      await tabTo('Version 2 of 2')
      await page.locator('#keys').evaluate((element) => {
        element.textContent = ''
      })

      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Escape')
      await now().click()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Escape')

      expect(await page.locator('#keys').textContent()).toBe(
        'ArrowDown Escape ',
      )
    })

    it('should not scroll sideways at the narrowest width', async () => {
      await open(320)
      await button('Older version').click()

      const overflow = await page
        .locator('prototype-bar .bar')
        .evaluate((bar) => bar.scrollWidth - bar.clientWidth)
      expect(overflow).toBe(0)
    })

    it.each([...FRAME_SUBJECTS])(
      'should count the same %s values with the bar and without it',
      async (name) => {
        const subject = findSubject(name)
        if (!subject) throw new Error(`no ${name} subject`)
        board.write(
          'prototype/bare-1280.html',
          readFileSync(join(folder, 'source', 'v02.html'), 'utf8'),
        )
        const read = async (frame: string) => {
          const result = await walk({
            targets: [
              { label: frame, url: `${origin}/prototype/${frame}.html` },
            ],
            subject,
            query: '',
            frames: true,
          })
          if (result.status !== 'read') throw new Error(result.message)
          return groupByTreatment(result.readings).map((group) => [
            group.treatment,
            group.count,
          ])
        }

        expect(await read('prototype-1280')).toEqual(await read('bare-1280'))
      },
      60_000,
    )
  })
})
