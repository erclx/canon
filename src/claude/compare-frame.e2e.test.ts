import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright-core'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * Fills the shipped compare frame the way a session does and reads the rendered
 * page, since its script runs nowhere else and wrapping needs a real browser.
 */

const FRAME = readFileSync(
  fileURLToPath(
    new URL(
      '../../claude/skills/design-pick/assets/compare.html',
      import.meta.url,
    ),
  ),
  'utf8',
)
const WORDS =
  /(<script type="application\/json" id="words">)[\s\S]*?(<\/script>)/

interface Line {
  readonly old?: string
  readonly new?: string
  readonly command?: boolean
}

interface Row {
  readonly where: string
  readonly heading?: boolean
  readonly lines: readonly Line[]
}

async function launch(): Promise<Browser | undefined> {
  try {
    return await chromium.launch()
  } catch {
    return undefined
  }
}

const browser = await launch()

describe.skipIf(!browser)('compare frame', () => {
  let page: Page

  beforeAll(async () => {
    if (!browser) throw new Error('no browser')
    page = await browser.newPage()
  })

  afterAll(async () => {
    await browser?.close()
  })

  async function draw(rows: readonly Row[], width = 1280): Promise<void> {
    if (!WORDS.test(FRAME)) throw new Error('the frame holds no words block')
    const words = JSON.stringify({ title: 'Landing page: new wording', rows })
    await page.setViewportSize({ width, height: 900 })
    // setContent keeps the last page's globals, which refuse the script a rerun.
    await page.goto('about:blank')
    await page.setContent(
      FRAME.replace(
        WORDS,
        (_, open: string, close: string) => open + words + close,
      ),
    )
  }

  /** Draws one row holding one line, which most cases need. */
  const drawLine = (line: Line, width?: number) =>
    draw([{ where: 'Hero', lines: [line] }], width)

  const texts = (selector: string) => page.locator(selector).allTextContents()
  const before = 'tbody td:nth-of-type(1)'
  const after = 'tbody td:nth-of-type(2)'

  describe('marks', () => {
    it('should mark only the changed words of a line that mostly stays', async () => {
      await drawLine({
        old: '“The overall design of the CL”',
        new: '“The overall design of the [change]”',
      })

      expect(await texts('del')).toEqual(['CL'])
      expect(await texts('ins')).toEqual(['[change]'])
      expect(await texts('small')).toEqual([])
    })

    it('should mark a line when exactly half of its words stay', async () => {
      await drawLine({ old: 'one two three four', new: 'one two five six' })

      expect(await texts('del')).toEqual(['three four'])
      expect(await texts('ins')).toEqual(['five six'])
    })

    it('should keep a changed phrase in one mark around one unchanged word', async () => {
      await drawLine({
        old: 'Agents build it fast and cheap in the same repo today',
        new: 'Agents build it slow and dear in the same repo today',
      })

      expect(await texts('del')).toEqual(['fast and cheap'])
      expect(await texts('ins')).toEqual(['slow and dear'])
    })

    it('should part two changes that have two unchanged words between them', async () => {
      await drawLine({
        old: 'Ship it fast and then cheap for all of them',
        new: 'Ship it slow and then dear for all of them',
      })

      expect(await texts('del')).toEqual(['fast', 'cheap'])
      expect(await texts('ins')).toEqual(['slow', 'dear'])
    })

    it('should not mark the last word a longer line carries on from', async () => {
      await drawLine({
        old: 'Skills that cite sources',
        new: 'Skills that cite sources first',
      })

      expect(await texts('del')).toEqual([])
      expect(await texts('ins')).toEqual(['first'])
    })

    it('should leave an unchanged line with no mark and no label', async () => {
      await drawLine({ old: 'bun install canon', new: 'bun install canon' })

      expect(await texts('del, ins, small')).toEqual([])
      expect(await texts(before)).toEqual(['bun install canon'])
      expect(await texts(after)).toEqual(['bun install canon'])
    })
  })

  describe('labels', () => {
    it('should say Rewritten on a line that keeps less than half its words', async () => {
      await drawLine({
        old: 'Push your tests down the pyramid',
        new: 'Will the tests fail when code breaks?',
      })

      expect(await texts('del, ins')).toEqual([])
      expect(await texts('th small')).toEqual(['Rewritten'])
    })

    it('should say Rewritten on the one rewritten line beside a marked one', async () => {
      await draw([
        {
          where: 'Hero',
          lines: [
            {
              old: 'Several agents at once',
              new: 'Run several agents at once',
            },
            { old: 'Each has its own copy.', new: 'Nothing waits for you.' },
          ],
        },
      ])

      expect(await texts('th small')).toEqual([])
      expect(await texts(`${after} p`)).toEqual([
        'Run several agents at once',
        'RewrittenNothing waits for you.',
      ])
    })

    it('should mark a line only one side has whole and say which way it went', async () => {
      await draw([
        { where: 'Hero', lines: [{ new: 'Runs on `macOS` too.' }] },
        { where: 'Skills', lines: [{ old: 'An audit fails.' }] },
      ])

      expect(await texts('ins')).toEqual(['Runs on macOS too.'])
      expect(await texts('del')).toEqual(['An audit fails.'])
      expect(await texts('th small')).toEqual(['Added', 'Removed'])
    })
  })

  describe('text as written', () => {
    it('should cover quotes, accents, and code in one mark and lose nothing', async () => {
      await drawLine({
        old: 'Open the “café” with `canon init` before you build it',
        new: 'Open the “naïve façade” with `canon sync` before you build it',
      })

      expect(await texts('del')).toEqual(['café” with canon init'])
      expect(await texts('ins')).toEqual(['naïve façade” with canon sync'])
      expect(await texts('ins code')).toEqual(['canon sync'])
      expect(await texts(after)).toEqual([
        'Open the “naïve façade” with canon sync before you build it',
      ])
    })

    it('should show markup characters rather than read them', async () => {
      await drawLine({
        old: 'Write <b>bold</b> &amp; plain here',
        new: 'Write <b>bold</b> &amp; plain there',
      })

      expect(await texts(before)).toEqual([
        'Write <b>bold</b> &amp; plain here',
      ])
      expect(await page.locator('tbody b').count()).toBe(0)
    })

    it('should keep a backtick in a command, where it is shell', async () => {
      await drawLine({
        old: 'echo `date` one two',
        new: 'echo `date` one three',
        command: true,
      })

      expect(await texts(before)).toEqual(['echo `date` one two'])
    })
  })

  it('should give the wording more room than the row label at 1280', async () => {
    await drawLine({ old: 'one two three', new: 'one two four' })

    const widths = await page
      .locator('tbody tr > *')
      .evaluateAll((cells) => cells.map((cell) => cell.clientWidth))
    const [label, old, next] = widths
    expect(label).toBeLessThan((old ?? 0) / 2)
    expect(old).toBe(next)
  })

  describe('on a phone', () => {
    it('should wrap a long command between words and keep its flag whole', async () => {
      const command =
        'claude plugin install canon --marketplace erclx/canon --scope project'
      await drawLine({ old: command, new: command, command: true }, 390)

      const flag = page.locator(`${after} .flag`).first()
      expect(await flag.textContent()).toBe('--marketplace')
      const rows = (el: Element) => el.getClientRects().length
      expect(await flag.evaluate(rows)).toBe(1)
      const { height, line } = await page
        .locator(`${after} p`)
        .evaluate((el) => ({
          height: el.getBoundingClientRect().height,
          line: Number.parseFloat(getComputedStyle(el).lineHeight),
        }))
      expect(height).toBeGreaterThan(line * 1.5)
    })

    it('should fit 320 with a word longer than its column', async () => {
      await drawLine(
        {
          old: 'git clone https://github.com/example/a_very_very_very_very_long_repository_name_with_no_break',
          new: 'See a_very_very_very_very_long_name_with_no_break_inside_of_it now',
        },
        320,
      )

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )
      expect(overflow).toBe(0)
    })

    it('should break a flag wider than its column and keep it marked', async () => {
      await drawLine(
        {
          old: 'run example now please',
          new: 'run example --allow-dangerously-skip-every-permission-check now please',
          command: true,
        },
        320,
      )

      const flag = await page.locator(`${after} ins .flag`).evaluate((el) => ({
        right: el.getBoundingClientRect().right,
        text: el.scrollWidth - el.clientWidth,
        column: el.closest('td')?.getBoundingClientRect().right ?? 0,
        line: getComputedStyle(el).textDecorationLine,
      }))
      expect(flag.right).toBeLessThanOrEqual(flag.column)
      expect(flag.text).toBe(0)
      expect(flag.line).toBe('underline')
    })

    it('should put Before above After, both bolder than the row label', async () => {
      await drawLine({ old: 'one two three', new: 'one two four' }, 390)

      const side = (selector: string) =>
        page.locator(selector).evaluate((el) => {
          const label = getComputedStyle(el, '::before')
          return {
            top: el.getBoundingClientRect().top,
            label: label.content,
            weight: Number(label.fontWeight),
          }
        })
      const [first, second] = [await side(before), await side(after)]
      const where = await page
        .locator('tbody th')
        .evaluate((el) => Number(getComputedStyle(el).fontWeight))
      expect([first.label, second.label]).toEqual(['"Before"', '"After"'])
      expect(first.top).toBeLessThan(second.top)
      expect(Math.min(first.weight, second.weight)).toBeGreaterThan(where)
    })
  })
})
