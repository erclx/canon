import type { Command } from 'commander'
import { registerKeyChanges } from '@/commands/pr/key-changes'
import { registerHead } from '@/commands/pr/head'
import { registerChecks } from '@/commands/pr/checks'
import { registerReviewState } from '@/commands/pr/review-state'
import { registerEvidence } from '@/commands/pr/evidence'
import { registerLift } from '@/commands/pr/lift'
import { registerMerge } from '@/commands/pr/merge'
import { registerClose } from '@/commands/pr/close'
import { registerHold } from '@/commands/pr/hold'
import { registerPreview } from '@/commands/pr/preview'
import { registerLocal } from '@/commands/pr/local'
import { registerTick } from '@/commands/pr/tick'
import { registerDriveCopy } from '@/commands/pr/drive-copy'
import { registerProve } from '@/commands/pr/prove'
import { registerReviewCopy } from '@/commands/pr/review-copy'
import { registerFrames } from '@/commands/pr/frames'
import { registerBody } from '@/commands/pr/body'
import { registerList } from '@/commands/pr/list'
import { registerThread } from '@/commands/pr/thread'
import { registerPoll } from '@/commands/pr/poll'
import { registerPost } from '@/commands/pr/post'
import { registerResolve } from '@/commands/pr/resolve'
import { registerSections } from '@/commands/pr/sections'

export function register(program: Command): void {
  const pr = program
    .command('pr')
    .description('Read a pull request body against the change it describes')
    .helpOption('-h, --help', 'Show this help message')

  registerKeyChanges(pr)

  registerHead(pr)

  registerChecks(pr)

  registerReviewState(pr)

  registerEvidence(pr)

  registerLift(pr)

  registerMerge(pr)

  registerHold(pr)

  registerClose(pr)

  registerPreview(pr)

  registerLocal(pr)

  registerTick(pr)

  registerDriveCopy(pr)

  registerProve(pr)

  registerReviewCopy(pr)

  registerFrames(pr)

  registerBody(pr)

  registerList(pr)

  registerThread(pr)

  registerPoll(pr)

  registerPost(pr)

  registerResolve(pr)

  registerSections(pr)
}
