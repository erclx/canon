import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gitEnv } from '@/git/env'
import { readProject } from '@/init/existing'
import { PROJECT_ROOT } from '@/roots/project'
import { stampPath } from '@/sync/stamp'

let target: string

function write(rel: string, body: string): void {
  mkdirSync(dirname(join(target, rel)), { recursive: true })
  writeFileSync(join(target, rel), body)
}

function git(...args: string[]): void {
  const run = spawnSync('git', ['-C', target, ...args], {
    encoding: 'utf8',
    env: {
      ...gitEnv(),
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })
  if (run.status !== 0) throw new Error(run.stderr)
}

function commitAll(): void {
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-q', '--no-verify', '-m', 'first')
}

function stampTooling(chain: readonly string[]): void {
  const path = stampPath(target)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    JSON.stringify({
      covers: ['tooling'],
      domains: {
        tooling: { syncedAt: '2026-01-01', version: '5.0.0', chain, files: {} },
      },
    }),
  )
}

beforeEach(() => {
  target = realpathSync(mkdtempSync(join(tmpdir(), 'canon-existing-')))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(target, { recursive: true, force: true })
})

describe('readProject', () => {
  describe('on a fresh project', () => {
    it('should read an empty folder as fresh', () => {
      expect(readProject(target)).toEqual({ replaces: [] })
    })

    it('should read a repository with no commit as fresh', () => {
      git('init', '-q')

      expect(readProject(target).leave).toBeUndefined()
    })

    it('should read a commit of a readme, a license, and git files as fresh', () => {
      write('README.md', '# App\n')
      write('LICENSE', 'MIT\n')
      write('.gitignore', 'dist/\n')
      write('src/.gitkeep', '')
      commitAll()

      expect(readProject(target).leave).toBeUndefined()
    })

    it('should read an uncommitted starter using none of the script names as fresh', () => {
      git('init', '-q')
      write('src/main.ts', 'export {}\n')
      write(
        'package.json',
        JSON.stringify({ scripts: { dev: 'vite', prepare: 'tsc' } }),
      )

      expect(readProject(target)).toEqual({ replaces: [] })
    })

    it('should read a config already matching the shipped one as fresh', () => {
      copyFileSync(
        join(PROJECT_ROOT, 'tooling/base/configs/.oxfmtrc.json'),
        join(target, '.oxfmtrc.json'),
      )

      expect(readProject(target)).toEqual({ replaces: [] })
    })

    it('should read a new folder inside a repository with code as fresh', () => {
      write('app/main.ts', 'export {}\n')
      commitAll()
      const frontend = join(target, 'frontend')
      mkdirSync(frontend)

      expect(readProject(frontend).leave).toBeUndefined()
    })
  })

  describe('on a project with its own code', () => {
    it('should leave out tooling when a commit holds a source file', () => {
      write('README.md', '# App\n')
      write('main.go', 'package main\n')
      commitAll()

      expect(readProject(target)).toEqual({ leave: 'has-code', replaces: [] })
    })

    it('should read a source file named after the license as code', () => {
      write('license.ts', 'export {}\n')
      commitAll()

      expect(readProject(target).leave).toBe('has-code')
    })

    it('should name each hook and script a folder with no git would lose', () => {
      write('.husky/pre-push', 'make test\n')
      write(
        'package.json',
        JSON.stringify({ scripts: { check: 'make lint', format: 'gofmt' } }),
      )

      expect(readProject(target)).toEqual({
        leave: 'has-code',
        replaces: [
          '.husky/pre-push',
          'package.json:check',
          'package.json:format',
        ],
      })
    })

    it('should read a folder committed inside a larger repository by its own files', () => {
      write('app/main.ts', 'export {}\n')
      commitAll()

      expect(readProject(join(target, 'app')).leave).toBe('has-code')
    })
  })

  describe('on a project with a stamp', () => {
    it('should name the stack nearest the project as the recorded one', () => {
      stampTooling(['vite-react', 'web', 'base'])

      expect(readProject(target).leave).toEqual({ stack: 'vite-react' })
    })

    it('should count no held edit as replaced', () => {
      stampTooling(['base'])
      write('.husky/pre-push', 'make test\n')

      expect(readProject(target).replaces).toEqual([])
    })

    it('should not read a stack recorded without base as base tooling', () => {
      stampTooling(['cloudflare'])

      expect(readProject(target).leave).toBeUndefined()
    })
  })

  describe('on a project it cannot read', () => {
    it('should not read a broken branch as a repository with no commit', () => {
      write('main.go', 'package main\n')
      commitAll()
      write('.git/refs/heads/main', 'garbage\n')

      expect(readProject(target).leave).toBe('unread')
    })

    it('should not read a commit git cannot load as fresh', () => {
      write('main.go', 'package main\n')
      commitAll()
      write('.git/refs/heads/main', `${'1'.repeat(40)}\n`)

      expect(readProject(target).leave).toBe('unread')
    })

    it('should not read a repository git refuses as a folder with no git', () => {
      write('.git/HEAD', 'garbage\n')

      expect(readProject(target).leave).toBe('unread')
    })

    it('should not read a machine with no git command as fresh', () => {
      git('init', '-q')
      vi.stubEnv('PATH', '/nonexistent')

      expect(readProject(target).leave).toBe('unread')
    })

    it('should leave the replaced list unknown when a config path cannot be read', () => {
      mkdirSync(join(target, '.oxfmtrc.json'))

      expect(readProject(target)).toEqual({ leave: 'unread' })
    })
  })
})
