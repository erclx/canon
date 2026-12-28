import {
  APP_CONFIG_REL,
  type AppTableRead,
  type ConfigFiles,
  readAppTableFrom,
} from '@/config/app'

export type NoAddressFault =
  | 'unparsable'
  | 'wrong-type'
  | 'blank'
  | 'has-address'

export type NoAddressRead =
  | {
      readonly ok: true
      /** Why no browser can open the app, absent when the project declares nothing. */
      readonly reason?: string
    }
  | {
      readonly ok: false
      readonly fault: NoAddressFault
      readonly message: string
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The first thing in the config a UI review can judge, being an address or a proof command. */
function reviewableIn(
  drive: Record<string, unknown>,
  preview: AppTableRead,
  prove: AppTableRead,
): string | undefined {
  if ('access' in drive) return 'drive.access'
  if (isRecord(drive.targets) && Object.keys(drive.targets).length > 0) {
    return 'drive.targets'
  }
  if (preview.kind !== 'absent') return '[preview]'
  return prove.kind === 'absent' ? undefined : '[prove]'
}

/**
 * The reason `[drive]` gives for the app having no address. The key turns a
 * review off, so a value that cannot be trusted, or one beside an address or a
 * proof command, is refused rather than read as declared.
 */
export function noAddressFrom(files: ConfigFiles): NoAddressRead {
  // The key never lived in the old drive file, so asking for that file would spend a read on nothing.
  const drive = readAppTableFrom(
    {
      ...files,
      read: (rel) => (rel === APP_CONFIG_REL ? files.read(rel) : undefined),
    },
    'drive',
  )
  if (drive.kind === 'absent') return { ok: true }
  const refuse = (fault: NoAddressFault, detail: string): NoAddressRead => ({
    ok: false,
    fault,
    message: `${drive.source}${detail}`,
  })
  if (drive.kind === 'unparsable') {
    return refuse('unparsable', ` ${drive.detail}.`)
  }
  if (!isRecord(drive.value)) {
    return refuse('wrong-type', ': drive needs a table.')
  }
  if (!('no-address' in drive.value)) return { ok: true }
  const reason = drive.value['no-address']
  if (typeof reason !== 'string') {
    return refuse('wrong-type', ': drive.no-address needs a string.')
  }
  if (reason.trim() === '') {
    return refuse(
      'blank',
      ': drive.no-address needs a reason saying why no browser can open the app.',
    )
  }
  const reviewable = reviewableIn(
    drive.value,
    readAppTableFrom(files, 'preview'),
    readAppTableFrom(files, 'prove'),
  )
  if (reviewable !== undefined) {
    return refuse(
      'has-address',
      `: drive.no-address turns the UI review off for the whole repository, and ${reviewable} says that review has something to judge. Remove one.`,
    )
  }
  return { ok: true, reason: reason.trim() }
}
