import type { Command } from 'commander'
import { registerArchive } from '@/commands/tasks/archive'
import { registerBoard } from '@/commands/tasks/board'
import { registerFile } from '@/commands/tasks/file'
import { registerList } from '@/commands/tasks/list'
import { registerPlans } from '@/commands/tasks/plans'
import { registerRecord } from '@/commands/tasks/record'
import { registerValidate } from '@/commands/tasks/validate'
import { noteCheckout } from '@/feedback/checkout'

export function register(program: Command): void {
  const tasks = program
    .command('tasks')
    .description('Manage the task board in .canon/tasks/')
    .helpOption('-h, --help', 'Show this help message')
    // A board command run in the toolkit's checkout proves its board is in use.
    .hook('preAction', () => noteCheckout(process.cwd()))

  registerArchive(tasks)
  registerValidate(tasks)
  registerPlans(tasks)
  registerFile(tasks)
  registerRecord(tasks)
  registerList(tasks)
  registerBoard(tasks)
}
