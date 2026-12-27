import { describe, expect, it } from 'vitest'
import {
  findPostedLinks,
  findPreviewCommentId,
  renderPreviewBody,
} from '@/pr/preview-comment'

const HOSTED = 'https://feat-x.site.pages.dev'
const LOCAL = 'http://localhost:5184'
const BUILT = 'c59f31b0c59f31b0c59f31b0c59f31b0c59f31b0'

const MARKED_EVIDENCE = [
  '## Evidence',
  '',
  '**Preview:** https://old.site.pages.dev · **Local preview:** http://localhost:4000',
  '',
  '<!-- pr-evidence: head=abc1234 -->',
].join('\n')

function posted(body: string | undefined, id = 41) {
  return {
    url: `https://github.com/o/r/pull/7#issuecomment-${id}`,
    body: body ?? '',
  }
}

describe('renderPreviewBody', () => {
  it('should give each link a row with what it was built from', () => {
    expect(
      renderPreviewBody({ preview: HOSTED, local: LOCAL }, 'o/r', BUILT),
    ).toBe(
      [
        '## Preview',
        '',
        '| Where | Link | Built from |',
        '| --- | --- | --- |',
        `| Hosted | [feat-x.site.pages.dev](${HOSTED}) | [\`c59f31b\`](https://github.com/o/r/commit/${BUILT}) |`,
        `| Local | [localhost:5184](${LOCAL}) | The author's computer, while it runs |`,
        '',
        '<!-- pr-preview -->',
      ].join('\n'),
    )
  })

  it('should hold the local row alone when nothing is hosted', () => {
    const body = renderPreviewBody({ local: LOCAL }, 'o/r')

    expect(body).toContain('| Local |')
    expect(body).not.toContain('| Hosted |')
  })

  it('should say the build is unknown rather than guess a commit', () => {
    expect(renderPreviewBody({ preview: HOSTED }, 'o/r')).toContain(
      `| Hosted | [feat-x.site.pages.dev](${HOSTED}) | Unknown |`,
    )
  })

  it('should render nothing with no link to show', () => {
    expect(renderPreviewBody({}, 'o/r')).toBeUndefined()
  })
})

describe('findPreviewCommentId', () => {
  it('should find the marked Preview comment beside the Evidence one', () => {
    const comments = [
      posted(MARKED_EVIDENCE, 40),
      posted(renderPreviewBody({ local: LOCAL }, 'o/r'), 41),
    ]

    expect(findPreviewCommentId(comments)).toBe(41)
  })

  it('should pass over a comment a person headed Preview', () => {
    expect(findPreviewCommentId([posted('## Preview\n\nLooks good.')])).toBe(
      undefined,
    )
  })
})

describe('findPostedLinks', () => {
  it('should read both links back off the table', () => {
    const body = renderPreviewBody(
      { preview: `${HOSTED}/a?b=1`, local: LOCAL },
      'o/r',
      BUILT,
    )

    expect(findPostedLinks([posted(body)])).toEqual({
      preview: `${HOSTED}/a?b=1`,
      local: LOCAL,
    })
  })

  it('should read an older Evidence address line when no Preview comment exists', () => {
    expect(findPostedLinks([posted(MARKED_EVIDENCE)])).toEqual({
      preview: 'https://old.site.pages.dev',
      local: 'http://localhost:4000',
    })
  })

  it('should take the Preview comment whole over an older Evidence line', () => {
    const body = renderPreviewBody({ preview: HOSTED }, 'o/r', BUILT)

    expect(
      findPostedLinks([posted(MARKED_EVIDENCE, 40), posted(body, 41)]),
    ).toEqual({ preview: HOSTED })
  })

  it('should read no link off a thread holding neither', () => {
    expect(findPostedLinks([posted('LGTM')])).toEqual({})
  })
})
