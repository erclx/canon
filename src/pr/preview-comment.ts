import {
  commentIdOf,
  commitLink,
  endsWithMarker,
  type EvidenceComment,
  findEvidenceLocal,
  findEvidencePreview,
} from '@/pr/evidence'

/**
 * The trailing marker of the Preview comment. It names no head, so a push that
 * moves no link leaves the comment as it stands.
 */
const PREVIEW_MARKER = '<!-- pr-preview -->'

const LINK_ROW = /^\| (Hosted|Local) \| \[.*?\]\((\S+?)\) \|/

/** The addresses a reviewer can open the branch at, either one absent. */
export interface PreviewLinks {
  readonly preview?: string
  readonly local?: string
}

/** The address as a table link, with the characters that would end the cell or the link encoded. */
function linkCell(url: string): string {
  const safe = url
    .replaceAll('|', '%7C')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
  return `[${safe.replace(/^https?:\/\//, '').replace(/\/$/, '')}](${safe})`
}

/**
 * The Preview comment, holding one row per link, or nothing without a link, so
 * a caller posts no empty table. `built` is the commit the hosted address was
 * deployed from, absent when the deploy runs could not be read.
 */
export function renderPreviewBody(
  links: PreviewLinks,
  repo: string,
  built?: string,
): string | undefined {
  const { preview, local } = links
  if (preview === undefined && local === undefined) return undefined
  const from = built === undefined ? 'Unknown' : commitLink(repo, built)
  return [
    '## Preview',
    '',
    '| Where | Link | Built from |',
    '| --- | --- | --- |',
    ...(preview === undefined
      ? []
      : [`| Hosted | ${linkCell(preview)} | ${from} |`]),
    ...(local === undefined
      ? []
      : [
          `| Local | ${linkCell(local)} | The author's computer, while it runs |`,
        ]),
    '',
    PREVIEW_MARKER,
  ].join('\n')
}

function findMarkedPreview(
  comments: readonly EvidenceComment[],
): EvidenceComment | undefined {
  return comments.find((comment) =>
    endsWithMarker(comment.body, PREVIEW_MARKER),
  )
}

/** The REST id of the Preview comment already posted, which an edit or a delete names. */
export function findPreviewCommentId(
  comments: readonly EvidenceComment[],
): number | undefined {
  const marked = findMarkedPreview(comments)
  return marked === undefined ? undefined : commentIdOf(marked)
}

/**
 * The links the thread already shows. The Preview comment answers whole when
 * there is one, since a link it leaves out was dropped, and an Evidence comment
 * posted before it existed answers off its address line.
 */
export function findPostedLinks(
  comments: readonly EvidenceComment[],
): PreviewLinks {
  const marked = findMarkedPreview(comments)
  if (marked === undefined) {
    const preview = findEvidencePreview(comments)
    const local = findEvidenceLocal(comments)
    return {
      ...(preview !== undefined && { preview }),
      ...(local !== undefined && { local }),
    }
  }
  const rows = new Map(
    marked.body.split('\n').flatMap((line) => {
      const [, where, url] = LINK_ROW.exec(line) ?? []
      return where === undefined || url === undefined
        ? []
        : [[where, url] as const]
    }),
  )
  const preview = rows.get('Hosted')
  const local = rows.get('Local')
  return {
    ...(preview !== undefined && { preview }),
    ...(local !== undefined && { local }),
  }
}
