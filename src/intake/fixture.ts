import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface ItemFixture {
  readonly title?: string
  readonly open?: string
  readonly suggested?: string
  readonly worth?: string
  readonly answer?: string
}

/** A cluster file whose items are keyed by the label each heading carries. */
export function clusterText(
  holds: string,
  items: Readonly<Record<string, ItemFixture>>,
): string {
  const blocks = Object.entries(items).map(([label, item]) =>
    [
      `### ${label}. ${item.title ?? `Item ${label}`}`,
      '',
      '- **Problem:** a measured defect',
      '- **Fix:** the one change proposed',
      `- **Worth it:** ${item.worth ?? 'yes, it is cheap'}`,
      ...(item.open ? [`- **Open:** ${item.open}`] : []),
      ...(item.suggested ? [`- **Suggested:** ${item.suggested}`] : []),
      item.answer ? `- **You:** ${item.answer}` : '- **You:**',
      '',
    ].join('\n'),
  )

  return [
    `---\ntitle: A cluster\ndescription: ${holds}\n---\n\n# A cluster\n`,
    ...blocks,
  ].join('\n')
}

/** Writes files under a root, each keyed by its path below it. */
export function seedFiles(
  root: string,
  files: Readonly<Record<string, string>>,
): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}
