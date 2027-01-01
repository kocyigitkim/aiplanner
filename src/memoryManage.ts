import { tr as displayText, dialogs as displayDialogs } from './i18n'
import * as v from 'vscode'
import { readFileSync, writeFileSync } from 'node:fs'
import { Store } from './store'
import { MemoryFiles } from './memoryFiles'
import { projectRoot } from './memoryGit'
import {
  backup,
  readBackup,
  restore,
  historyPreview,
  importHistory,
  componentRecords,
} from './memoryTransfer'
import type { memoryActions } from './memoryActions'

export function manageMemory(
  actions: ReturnType<typeof memoryActions>,
  s: Store,
  project: () => string | undefined,
  update: () => void,
) {
  actions.register('manageMemory', async (p) => {
    const root = projectRoot(s, p),
      trust = () => v.workspace.isTrusted && project() === p,
      store = new MemoryFiles(root, trust)
    const action = await v.window.showQuickPick(
      ['Import task history', 'Scan tracked files', 'Back up memory', 'Restore memory'],
      { title: displayText('Project Memory') },
    )
    if (!action || !trust()) return
    const rows = store.list(),
      prior = backup(rows)
    if (action === 'Import task history') {
      const preview = historyPreview(s, p, store)
      const detail =
        preview.runs
          .map((r) => r.title + ' · ' + r.checks + ' checks · ' + r.proofs + ' proofs')
          .join('\n') + (preview.note ? '\nProject note · ' + preview.note : '')
      if (!detail) {
        void displayDialogs(v.window).showInformationMessage('No new records.')
        return
      }
      if (
        (await displayDialogs(v.window).showInformationMessage(
          'Import the selected project history?',
          { modal: true, detail },
          'Import',
        )) !== 'Import'
      )
        return
      const result = importHistory(s, p, store)
      if (result.failed)
        void displayDialogs(v.window).showWarningMessage(
          'Some records could not be imported. Check the source data.',
        )
    } else if (action === 'Scan tracked files') {
      const components = await v.window.withProgress(
        {
          location: v.ProgressLocation.Notification,
          title: displayText('Scan tracked files'),
          cancellable: true,
        },
        (_, token) => componentRecords(root, p, () => token.isCancellationRequested),
      )
      if (!components.length) {
        void displayDialogs(v.window).showInformationMessage('No supported source files.')
        return
      }
      if (
        (await displayDialogs(v.window).showInformationMessage(
          'Update the component map?',
          { modal: true, detail: components.map((c) => c.summary).join('\n') },
          'Update',
        )) !== 'Update'
      )
        return
      restore(root, components, prior, trust)
    } else if (action === 'Back up memory') {
      const dest = await v.window.showSaveDialog({
        filters: { JSON: ['json'] },
        saveLabel: 'Save backup',
      })
      if (dest?.scheme === 'file' && trust())
        writeFileSync(dest.fsPath, prior, { mode: 0o600, flag: 'wx' })
      return
    } else {
      const [src] =
        (await v.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ['json'] } })) ?? []
      if (src?.scheme !== 'file' || !trust()) return
      const incoming = readBackup(readFileSync(src.fsPath, 'utf8'))
      const conflicts = incoming.filter((r) => rows.some((x) => x.id === r.id))
      if (
        (await displayDialogs(v.window).showWarningMessage(
          'Restore ' + incoming.length + ' records?',
          {
            modal: true,
            detail:
              'These records will change. The previous folder stays available.\n' +
              conflicts.map((c) => c.summary).join('\n'),
          },
          'Restore',
        )) !== 'Restore'
      )
        return
      restore(root, incoming, prior, trust)
    }
    update()
  })
}
