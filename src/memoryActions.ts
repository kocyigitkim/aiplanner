import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { memoryReport } from './memoryReport'
import {
  validity,
  reportRequirements,
  trace,
  taskSnapshot,
  affected,
  requestLines,
} from './memoryTrace'
import { localeMessage } from './i18n'
import { onLanguageChange } from './i18n/locale'
import * as v from 'vscode'
import { Store, Item } from './store'
import { MemoryRecord, fields, parseMemory } from './memory'
import { localFile, projectRoot } from './memoryGit'
import { expectedFiles, impact } from './memoryImpact'
import { inspectSymbols } from './memorySymbols'
import { MemoryFiles } from './memoryFiles'
import { reviewMemory, revisionDetails } from './memoryReview'
import { links } from './memoryGraph'
import { randomUUID } from 'node:crypto'

export function memoryActions(
  context: v.ExtensionContext,
  s: Store,
  project: () => string | undefined,
  rows: () => MemoryRecord[],
  refresh: () => void,
  selection: () => Item | undefined,
) {
  type Report = { text: string; project: string; actions: () => Promise<void>; headings: number[] }
  const docs = new Map<string, Report>()
  const heading = v.window.createTextEditorDecorationType({ fontWeight: 'bold' })
  function style(editor: v.TextEditor) {
    const report = docs.get(editor.document.uri.toString())
    if (!report) return
    editor.options = { lineNumbers: v.TextEditorLineNumbersStyle.Off }
    editor.setDecorations(
      heading,
      report.headings.map((n) => editor.document.lineAt(n).range),
    )
  }
  context.subscriptions.push(
    heading,
    v.workspace.registerTextDocumentContentProvider('plan-memory', {
      provideTextDocumentContent: (uri) => docs.get(uri.toString())?.text ?? '',
    }),
    v.workspace.onDidCloseTextDocument((doc) => docs.delete(doc.uri.toString())),
    v.window.onDidChangeVisibleTextEditors((editors) => editors.forEach(style)),
    v.languages.registerCodeLensProvider(
      { scheme: 'plan-memory' },
      {
        provideCodeLenses(doc) {
          if (!docs.has(doc.uri.toString())) return []
          return [
            new v.CodeLens(new v.Range(0, 0, 0, 0), {
              command: 'pm.reportActions',
              title: displayText('Report actions'),
              arguments: [doc.uri],
            }),
          ]
        },
      },
    ),
  )
  let panel: v.WebviewPanel | undefined
  let reportTitle = ''
  context.subscriptions.push(onLanguageChange(() => {
    if (panel) {
      panel.title = displayText(reportTitle)
      void panel.webview.postMessage(localeMessage())
    }
  }))
  let active: Pick<Report, 'project' | 'actions'> | undefined
  let receiver: v.Disposable | undefined
  context.subscriptions.push({
    dispose() {
      panel?.dispose()
    },
  })
  register('reportActions', async (p, uri?: v.Uri) => {
    const key = (uri ?? v.window.activeTextEditor?.document.uri)?.toString()
    const report = !uri && panel?.active ? active : key && docs.get(key)
    if (!report || report.project !== p)
      throw Error('Open the report again in the selected project.')
    await report.actions()
  })
  async function show(
    p: string,
    title: string,
    summary: string[],
    sections: [string, string[]][],
    actions: () => Promise<void>,
    item: Item | undefined,
    row: MemoryRecord | undefined,
    analysis: ReturnType<typeof impact> | undefined,
    requirements: string[],
    evidence: string[],
    ids: string[],
  ) {
    if (p !== project() || !v.workspace.isTrusted) return
    const items = s.list(p)
    const linked = requirements
      .join('\n')
      .split('\n')
      .filter((x) => x.startsWith('Affected tasks · '))
      .join(' ')
    const tasks = items.filter(
      (t) =>
        t.kind === 'task' && t.id !== item?.id && (ids.includes(t.id) || linked.includes(t.id)),
    )
    const files = [...new Set(row ? row.files.map((f) => f.path) : (analysis?.chains.flat() ?? []))]
    const historyByRun = new Map(
      rows()
        .filter(
          (r) =>
            r.task === item?.id &&
            r.category === 'Task history' &&
            !['Archived', 'Rejected', 'Outdated'].includes(r.state),
        )
        .map((r) => [r.run, r]),
    )
    const history =
      row ??
      (item
        ? s
            .all<{ id: string }>(
              'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC',
              item.id,
            )
            .map((run) => historyByRun.get(run.id))
            .find(Boolean)
        : undefined) ??
      (historyByRun.size === 1 ? [...historyByRun.values()][0] : undefined)
    const alternate = row
      ? item
        ? 'Impact Analysis'
        : undefined
      : history
        ? 'Project Memory'
        : undefined
    const html = memoryReport({
      summary,
      sections,
      files,
      related: tasks.map((t) => t.title),
      risk: analysis?.risk,
      requirements,
      evidence: row ? evidence : (history?.evidence ?? []),
      category: row?.category,
      alternate,
      proposed: row ? undefined : analysis?.proposed,
      observed: row ? undefined : analysis?.observed,
      sprint: items.find((t) => t.id === item?.parent)?.title,
    })
    reportTitle = title
    if (!panel) {
      panel = v.window.createWebviewPanel('pm.memoryReport', displayText(title), v.ViewColumn.Active, {
        enableScripts: true,
        localResourceRoots: [],
        retainContextWhenHidden: true,
      })
      panel.onDidDispose(() => {
        receiver?.dispose()
        panel = undefined
        active = undefined
      })
    } else {
      panel.title = displayText(title)
      panel.reveal()
    }
    active = { project: p, actions }
    receiver?.dispose()
    const handlers = new Map<string, () => Promise<unknown>>([
      ['actions', actions],
      ['text', () => showText(p, title, summary, sections, actions)],
    ])
    files.forEach((f, i) => handlers.set('file' + i, () => open(p, 'file', f)))
    tasks.forEach((t, i) => handlers.set('task' + i, () => open(p, 'task', t.id)))
    if (alternate)
      handlers.set('switch', async () =>
        row
          ? v.commands.executeCommand('pm.impact', item)
          : v.commands.executeCommand('pm.memoryRecord', { project: p, row: history }),
      )
    receiver = panel.webview.onDidReceiveMessage(async (key) => {
      if (key === "localeReady") { void panel?.webview.postMessage(localeMessage()); return }
      if (!panel?.active || project() !== p || !v.workspace.isTrusted) return
      try {
        await handlers.get(key)?.()
      } catch (e) {
        void displayDialogs(v.window).showErrorMessage(e instanceof Error ? e.message : 'Cannot open the report.')
      }
    })
    panel.webview.html = html
  }
  async function showText(
    p: string,
    title: string,
    summary: string[],
    sections: [string, string[]][],
    actions: () => Promise<void>,
  ) {
    if (p !== project() || !v.workspace.isTrusted) return
    const uri = v.Uri.from({ scheme: 'plan-memory', path: '/' + title, query: randomUUID() })
    const lines = summary.join('\n').split('\n'),
      headings = [0]
    for (const [label, values] of sections) {
      if (!values.length) continue
      headings.push(lines.length + 1)
      lines.push('', label, ...values.flatMap((x) => x.split('\n').map((line) => '  ' + line)))
    }
    const report = { text: lines.join('\n'), actions, project: p, headings }
    docs.set(uri.toString(), report)
    const document = await v.workspace.openTextDocument(uri)
    // Changing the language closes and reopens the virtual document.
    const formatted = await v.languages.setTextDocumentLanguage(document, 'plan-manager-report')
    if (p !== project() || !v.workspace.isTrusted) return
    docs.set(uri.toString(), report)
    style(await v.window.showTextDocument(formatted, { preview: true }))
  }
  function register(id: string, handler: (p: string, arg: any) => Promise<void>) {
    context.subscriptions.push(
      v.commands.registerCommand('pm.' + id, async (arg) => {
        try {
          const p = project()
          if (!p || !v.workspace.isTrusted) throw Error('Select a trusted project.')
          await handler(p, arg)
        } catch (e) {
          void displayDialogs(v.window).showErrorMessage(
            e instanceof Error ? e.message : 'Cannot open project memory.',
          )
        }
      }),
    )
  }
  async function open(p: string, kind: string, value: string) {
    if (project() !== p || !v.workspace.isTrusted) return
    if (kind === 'file') {
      try {
        await v.window.showTextDocument(v.Uri.file(localFile(projectRoot(s, p), value)))
      } catch {
        throw Error('The file is missing or outside this project.')
      }
    } else await v.commands.executeCommand('pm.details', s.get(p, value))
  }
  register('recordContext', async (p, arg) => {
    const tasks = s.list(p).filter((t) => t.kind === 'task' && !t.archived)
    const options = tasks.map((item) => ({ label: item.title, description: item.id, item }))
    const i =
      tasks.find((t) => t.id === (arg?.id ?? selection()?.id)) ??
      (await v.window.showQuickPick(options, { title: displayText('Select a task') }))?.item
    if (!i) return
    const category = await v.window.showQuickPick(['Decisions', 'Task rules', 'Change requests'], {
      title: displayText('Select a record type'),
    })
    if (!category) return
    const ask = async (prompt: string) =>
      (await v.window.showInputBox({ prompt, ignoreFocusOut: true }))?.trim()
    let summary = await ask(
      category === 'Change requests'
        ? 'Why is this change necessary?'
        : category === 'Decisions'
          ? 'What did you decide?'
          : 'Enter the rule for this task.',
    )
    if (!summary) return
    let request: MemoryRecord['request']
    if (category === 'Change requests') {
      const ref = await ask('Enter the change request ID.')
      if (!ref) return
      const extra = await v.window.showQuickPick(
        options.filter((o) => o.item.id !== i.id),
        { title: displayText('Select additional tasks to change. Press Enter to continue.'), canPickMany: true },
      )
      if (!extra) return
      const edits = []
      for (const item of [i, ...extra.map((o) => o.item)]) {
        const choice = await v.window.showQuickPick(
          (Object.keys(fields) as (keyof typeof fields)[]).map((field) => ({
            label: fields[field],
            field,
            detail: item[field],
          })),
          { title: item.title },
        )
        if (!choice) return
        const field = choice.field
        const after = await v.window.showInputBox({
          title: item.title,
          prompt: 'Enter the proposed value for ' + fields[field] + '.',
          value: item[field],
          validateInput: (x) =>
            !x.trim() || x.trim() === item[field] ? 'Enter a different value.' : undefined,
        })
        if (!after || project() !== p || !v.workspace.isTrusted) return
        edits.push({ item, field, after: after.trim(), related: impact(s, item).tasks })
      }
      request = { ref, targets: affected(s, i, edits) }
    } else {
      const reason = await ask('Give the reason.')
      if (!reason) return
      summary += '\nReason · ' + reason
      if (category === 'Decisions') {
        const alternative = await ask(
          'Enter the alternative. Leave this field empty if none applies.',
        )
        if (alternative === undefined) return
        if (alternative) summary += '\nAlternative · ' + alternative
      }
    }
    if (project() !== p || !v.workspace.isTrusted) return
    const row = new MemoryFiles(
      projectRoot(s, p),
      () => v.workspace.isTrusted && project() === p,
    ).save(
      parseMemory({
        version: 1,
        id: 'entry-' + randomUUID(),
        task: i.id,
        run: 'entry',
        revision: 1,
        recorded: Date.now(),
        state: 'Observed',
        category,
        summary,
        request,
        files:
          category === 'Decisions'
            ? expectedFiles('Expected files · ' + summary.split('\n')[0]).map((path) => ({
                path,
                operation: 'read',
              }))
            : [],
        evidence: [i.id, new Date().toISOString()],
        snapshot: taskSnapshot(s, i, rows()),
      }),
    )
    refresh()
    await v.commands.executeCommand('pm.memoryRecord', { project: p, row })
  })
  register('impact', async (p, arg) => {
    const item = arg?.id ? arg : selection()
    const i =
      item?.kind === 'task'
        ? s.get(p, item.id)
        : (
            await v.window.showQuickPick(
              s
                .list(p)
                .filter((t) => t.kind === 'task' && !t.archived)
                .map((t) => ({ task: t, label: t.title })),
              { title: displayText('Select a task') },
            )
          )?.task
    if (!i || project() !== p) return
    const editor = v.window.activeTextEditor?.document.uri
    const path =
      editor?.scheme === 'file' &&
      v.workspace.getWorkspaceFolder(editor)?.uri.fsPath === projectRoot(s, p)
        ? v.workspace.asRelativePath(editor, false)
        : undefined
    const report = impact(s, i, path && !path.startsWith('.aiplanner/') ? [path] : [])
    const titles = new Map(
      s
        .list(p)
        .filter((t) => t.kind === 'task')
        .map((t) => [t.id, t.title]),
    )
    const choices = [
      ...report.chains.map((c) => ({
        label: c.at(-1)!,
        description: c.length > 1 ? c.slice(0, -1).join(' → ') : 'File',
        kindName: 'file',
        value: c.at(-1)!,
      })),
      ...[
        ...new Set([
          i.id,
          ...report.tasks,
          ...report.requests.flatMap((r) => r.targets.map((t) => t.task)),
        ]),
      ]
        .filter((id) => titles.has(id))
        .map((id) => ({
          label: titles.get(id)!,
          description: id === i.id ? 'Selected task' : 'Related task',
          kindName: 'task',
          value: id,
        })),
    ]
    const tests = [
      ...report.outdated.map(
        (row) =>
          'Outdated · ' + row.criterion + ' · ' + row.paths.join(', ') + ' · Run the test again.',
      ),
      ...report.tests.map((t) => t.check + ' · ' + t.source.slice(0, 12)),
    ]
    await show(
      p,
      'Impact Analysis',
      [i.title, 'Risk · ' + report.risk, ...report.factors],
      [
        ['Proposed and observed files', report.proposed.filter((p) => report.observed.includes(p))],
        ['Proposed files', report.proposed.filter((p) => !report.observed.includes(p))],
        ['Git comparison for task files', report.comparison ?? []],
        ['Observed files', report.observed.filter((p) => !report.proposed.includes(p))],
        [
          'File change preview',
          [
            ...report.architecture.nodes.map((n) =>
              [
                n.depth === 0 ? 'Source' : n.depth === 1 ? 'Direct' : 'Indirect',
                n.path,
                n.link,
                n.via,
              ]
                .filter(Boolean)
                .join(' · '),
            ),
            ...(report.architecture.truncated ? ['This preview shows the first 100 files.'] : []),
            ...report.architecture.checks,
          ],
        ],
        ['Dependency paths', report.chains.filter((c) => c.length > 1).map((c) => c.join(' → '))],
        ['Related tasks', report.tasks.map((id) => titles.get(id) ?? id)],
        ['Regression tests', tests.length ? tests : ['No related tests.']],
        ['Current task rules and design criteria', reportRequirements(report.requirements)],
        ['Decisions', report.decisions],
        ['Change requests', requestLines(s, p, report.requests)],
      ],
      async () => {
        const choice = await v.window.showQuickPick(choices, { title: displayText('Open a file or task') })
        if (choice) await open(p, choice.kindName, choice.value)
      },
      i,
      undefined,
      report,
      report.requirements,
      [],
      choices.filter((c) => c.kindName === 'task').map((c) => c.value),
    )
  })
  register('memoryRecord', async (p, arg) => {
    if (!arg || arg.project !== p) throw Error('Select a memory record.')
    const row = rows().find((r) => r.id === arg.row?.id)
    if (!row) throw Error('Refresh the project memory list.')
    const related = links(rows().filter((r) => !['Archived', 'Rejected'].includes(r.state))).filter(
      (l) => row.files.some((f) => f.path === l.path),
    )
    const item = s.list(p).find((t) => t.id === row.task && t.kind === 'task')
    const info = item
      ? trace(
          s,
          item,
          rows().filter((r) => r.id !== row.id || r.category === 'Task rules'),
        )
      : undefined
    const requests = row.request
      ? [{ summary: row.summary, ...row.request }]
      : (info?.requests ?? [])
    const ids = [
      ...new Set([
        row.task,
        ...requests.flatMap((r) => r.targets.map((t) => t.task)),
        ...related.map((l) => l.task),
      ]),
    ]
    const tasks = s.list(p).filter((i) => i.kind === 'task' && ids.includes(i.id))
    const choices = [
      ...row.files.map((f) => ({
        label: f.path,
        description: f.operation,
        action: 'file',
        value: f.path,
      })),
      ...tasks.map((t) => ({ label: t.title, description: 'Task', action: 'task', value: t.id })),
      ...[
        ...(tasks.some((t) => t.id === row.task) ? ['Impact Analysis'] : []),
        ...(row.request ? [] : ['Edit']),
        ...(!row.request && ['Observed', 'Inferred'].includes(row.state) ? ['Verify'] : []),
        ...(row.state === 'Rejected' ? [] : ['Reject']),
        'Archive',
      ].map((label) => ({
        label,
        action: label,
        value: '',
      })),
    ]
    const event = row.id.startsWith('finding-') ? row.id.slice(8) : undefined
    const source = event
      ? rows().find(
          (r) =>
            r.id === 'run-' + row.run &&
            r.task === row.task &&
            r.state !== 'Archived' &&
            r.state !== 'Rejected',
        )
      : undefined
    const evidence = [...new Set([...row.evidence, ...(source?.evidence ?? [])])].filter(
      (e) => e !== row.run && e !== event,
    )
    const refs = evidence.filter((e) => /^Git (base|head) · /.test(e))
    const outside = evidence.filter((e) => e.startsWith('Outside scope · '))
    const display = evidence.filter((e) => !refs.includes(e) && !outside.includes(e))
    const details = await inspectSymbols(projectRoot(s, p), { ...row, evidence })
    let analysis: ReturnType<typeof impact> | undefined
    if (item)
      try {
        analysis = impact(s, item)
      } catch {
        /* A saved record remains readable without a live analysis. */
      }
    await show(
      p,
      'Memory details',
      [row.summary, row.category + ' · ' + row.state + ' · Revision ' + row.revision],
      [
        ['Change requests', requestLines(s, p, requests)],
        ['Recorded rules and design criteria', reportRequirements(row.snapshot ?? [])],
        [
          'Current task rules and design criteria',
          JSON.stringify(row.snapshot) === JSON.stringify(info?.requirements)
            ? []
            : reportRequirements(info?.requirements ?? []),
        ],
        ['Decisions', info?.decisions ?? []],
        ['Source history', row.category === 'Task history' ? [] : validity(row, rows())],
        [
          'Files and symbols',
          [...(row.reviewReasons ?? []), ...details, ...revisionDetails(projectRoot(s, p), row)],
        ],
        ['Git comparison for task files', row.comparison ?? []],
        ['Outside the planned scope', outside.map((e) => e.slice('Outside scope · '.length))],
        ['Evidence', display],
        ['Related tasks', tasks.filter((t) => t.id !== row.task).map((t) => t.title)],
        [
          'Source',
          [
            'Task · ' + (tasks.find((t) => t.id === row.task)?.title ?? row.task),
            'Run · ' + row.run,
            ...(event ? ['Event · ' + event] : []),
            ...refs,
          ],
        ],
      ],
      async () => {
        if (!rows().some((r) => r.id === row.id && r.revision === row.revision))
          throw Error('The record changed. Open it again.')
        const picked = await v.window.showQuickPick(choices, {
          title: displayText('Select a record action'),
        })
        if (!picked || project() !== p || !v.workspace.isTrusted) return
        const { action, value } = picked
        if (action === 'file' || action === 'task') return open(p, action, value)
        if (action === 'Impact Analysis') {
          await v.commands.executeCommand('pm.impact', s.get(p, row.task))
          return
        }
        const input =
          action === 'Edit' || action === 'Reject'
            ? await v.window.showInputBox({
                prompt: action === 'Edit' ? 'Edit the finding.' : 'Give the reason for rejection.',
                value: action === 'Edit' ? row.summary : undefined,
              })
            : ''
        if (input === undefined || project() !== p) return
        if (
          action === 'Verify' &&
          (
            await v.window.showQuickPick(
              [
                { label: 'Cancel' },
                { label: 'Verify this record', description: row.summary.split('\n')[0] },
              ],
              { title: displayText('Check the evidence before you verify this record.') },
            )
          )?.label !== 'Verify this record'
        )
          return
        reviewMemory(
          s,
          p,
          new MemoryFiles(projectRoot(s, p), () => v.workspace.isTrusted && project() === p),
          row,
          action as Parameters<typeof reviewMemory>[4],
          input,
        )
        refresh()
        if (!panel?.active && v.window.activeTextEditor?.document.uri.scheme !== 'plan-memory')
          return
        if (action === 'Archive') {
          await v.commands.executeCommand('workbench.action.closeActiveEditor')
          return
        }
        await v.commands.executeCommand('pm.memoryRecord', arg)
      },
      item,
      row,
      analysis,
      row.snapshot ?? info?.requirements ?? [],
      display,
      [...ids, ...(analysis?.tasks ?? [])],
    )
  })
  return { register, show }
}
