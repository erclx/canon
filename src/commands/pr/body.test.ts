import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execa } from 'execa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLI, RUN_TIMEOUT_MS, writeFakeGh } from '@/commands/pr/fixture'
import { UI_PASS_MARKER } from '@/pr/tick'

describe('canon pr body', () => {
  let tempDir: string
  let bin: string
  let bodyFile: string

  const PASS = `- [x] UI pass, 1 of 1 boxes passed at \`abc1234\` ${UI_PASS_MARKER}`
  const LIVE = `## Summary\n\n- old\n\n## Testing\n\n- [x] ran\n${PASS}\n`
  const written = (): string => join(tempDir, 'body-write.log')

  async function runBody(args: string[]): Promise<{
    readonly record: Record<string, unknown>
    readonly exit: number
  }> {
    const result = await execa(
      process.execPath,
      [CLI, 'pr', 'body', ...args, '--json', '--root', tempDir],
      {
        cwd: tempDir,
        reject: false,
        timeout: RUN_TIMEOUT_MS,
        env: { PATH: `${bin}:${process.env.PATH}` },
      },
    )
    return { record: JSON.parse(result.stdout), exit: result.exitCode ?? -1 }
  }

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'canon-pr-body-'))
    bin = join(tempDir, 'bin')
    bodyFile = join(tempDir, 'next.md')
    writeFakeGh(bin, join(tempDir, 'comments.json'), join(tempDir, 'api.log'))
    writeFileSync(join(tempDir, 'head'), 'a'.repeat(40))
    writeFileSync(join(tempDir, 'pr-body'), LIVE)
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('should PATCH the file with the live UI pass line carried in', async () => {
    writeFileSync(bodyFile, '## Summary\n\n- new\n\n## Testing\n\n- [x] ran\n')

    const outcome = await runBody(['7', '--file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({
        reason: 'patched',
        number: 7,
        carried: ['ui-pass'],
      }),
      exit: 0,
    })
    expect(readFileSync(written(), 'utf8')).toBe(
      `body=## Summary\n\n- new\n\n## Testing\n\n- [x] ran\n${PASS}\n`,
    )
  })

  it('should report unchanged and PATCH nothing when the file matches the live body', async () => {
    writeFileSync(bodyFile, LIVE)

    const outcome = await runBody(['7', '--file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'unchanged', carried: [] }),
      exit: 0,
    })
    expect(existsSync(written())).toBe(false)
  })

  it('should read a live body with CRLF endings as the same body', async () => {
    writeFileSync(join(tempDir, 'pr-body'), LIVE.replaceAll('\n', '\r\n'))
    writeFileSync(bodyFile, LIVE)

    const outcome = await runBody(['7', '--file', bodyFile])

    expect(outcome.record.reason).toBe('unchanged')
  })

  it('should refuse an edited marker line as marker-edited and PATCH nothing', async () => {
    writeFileSync(bodyFile, `## Testing\n\n${PASS.replace('[x]', '[ ]')}\n`)

    const outcome = await runBody(['7', '--file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({
        reason: 'marker-edited',
        markers: ['ui-pass'],
      }),
      exit: 1,
    })
    expect(existsSync(written())).toBe(false)
  })

  describe('label scan', () => {
    it.each([
      ['a session link', 'See https://claude.ai/code/session_01abc for more.'],
      ['a phase label', 'Ships the v228.6 track.'],
    ])(
      'should refuse a body carrying %s as scan-failed and PATCH nothing',
      async (_name, line) => {
        writeFileSync(bodyFile, `## Summary\n\n- ${line}\n`)

        const outcome = await runBody(['7', '--file', bodyFile])

        expect(outcome).toEqual({
          record: expect.objectContaining({ reason: 'scan-failed' }),
          exit: 1,
        })
        expect(existsSync(written())).toBe(false)
      },
    )
  })

  it('should refuse a missing file as file-missing before reading the pull request', async () => {
    const outcome = await runBody(['7', '--file', join(tempDir, 'absent.md')])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'file-missing' }),
      exit: 1,
    })
    expect(existsSync(written())).toBe(false)
  })

  it('should report patch-refused when gh cannot edit the body', async () => {
    writeFileSync(bodyFile, '## Summary\n\n- new\n')
    writeFileSync(join(tempDir, 'body-fail'), '')

    const outcome = await runBody(['7', '--file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'patch-refused' }),
      exit: 1,
    })
  })

  it('should refuse a malformed number as bad-input', async () => {
    writeFileSync(bodyFile, '## Summary\n')

    const outcome = await runBody(['7x', '--file', bodyFile])

    expect(outcome).toEqual({
      record: expect.objectContaining({ reason: 'bad-input' }),
      exit: 1,
    })
  })
})
