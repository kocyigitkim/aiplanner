import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { parseRates } from './usage'
import { decideRequirement, questions, requirements } from './requirements'
import { realpathSync } from 'node:fs'
import { taskSelection, snapshotOf } from './skillSelection'
import { catalog, prepare, saveCatalog } from './skillCatalog'
import { saveDefinition } from './designRegistry'
import { planningInstructions, scopeLines, validateRows } from './planScope'
import { planInput, planImpact } from './planInputs'
import { contextFor } from './memoryContext'
import {
  designMode,
  designOptions,
  selected,
  skillNames,
  policy,
  guidance,
  requireSkillCriteria,
  parseDesign,
  designPrompt,
} from './design'
import { tr, dialogs } from './i18n'
import { designPreview } from './screen'
import { approve, sources, defaults, system } from './standards'
import { transaction, key } from './store'
import * as v from 'vscode'
import { Store, Item, statuses } from './store'
import { Register, trusted } from './observe'
import { recordImport } from './workflow'
import { editedDraft, duplicates, applyDraft, parseDraft, set, setting } from './studio'
import { providers } from './providers'
import { plan, active } from './tasks'
import { managedHead, checkpoint, mergeInfo, git } from './git'

export function workspace(
  s: Store,
  register: Register,
  show: (i: Item) => void,
  refresh: (project: string) => void,
) {
  const root = (i: Item) =>
    s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
  register('requirements', (i) => reviewRequirements(s, i, refresh))
  register('navigator', async (i) => {
    const rows = plan(s, i.project)
    const pick = await v.window.showQuickPick(
      [
        ...['generate', 'memory', 'checkpoint']
          .map((action, n) => ({
            label: ['Generate plan', 'Project memory', 'Git checkpoint'][n],
            action,
          }))
          .filter((x) => v.workspace.isTrusted || x.action === 'memory'),
        ...rows.map((item) => ({
          label: item.title,
          description: item.kind === 'task' ? statuses[item.status] : item.kind,
          item,
        })),
      ],
      { placeHolder: displayText('Find a task, sprint, or command'), matchOnDescription: true },
    )
    if (pick)
      if ('item' in pick) show(pick.item)
      else await v.commands.executeCommand('pm.' + pick.action, i)
  })
  register('memory', async (i) => {
    const value = await v.window.showInputBox({
      value: setting(s, i.project, 'memory'),
      prompt:
        displayText('The AI receives this project note for new App Server tasks and plans. Do not include secrets.'),
    })
    if (value !== undefined) {
      set(s, i.project, 'memory', value.trim())
      refresh(i.project)
    }
  })
  register('tokenRates', async (i) => {
    const text = await v.window.showInputBox({
      value: setting(s, i.project, 'tokenRates') || '{}',
      prompt:
        displayText('Enter USD rates per million tokens. Input includes cached tokens. Use {} to clear the rates.'),
      placeHolder: '{"Codex/model":{"input":0,"cached":0,"output":0}}',
      validateInput: (value) => {
        try {
          parseRates(value)
          return undefined
        } catch {
          return 'Enter a provider/model key and numeric input, cached and output rates.'
        }
      },
    })
    if (text !== undefined) {
      set(s, i.project, 'tokenRates', JSON.stringify(parseRates(text)))
      refresh(i.project)
    }
  })
  register('budget', async (i) => {
    if (!['project', 'sprint', 'task'].includes(i.kind))
      throw Error('Select a project, sprint or task.')
    const value = await v.window.showInputBox({
      value: setting(s, i.id, 'tokens') || '0',
      prompt:
        'Set the ' +
        i.kind +
        ' token limit for new App Server and MCP runs. Missing reports do not count. Use 0 for no limit.',
      validateInput: (x) => (/^\d{1,12}$/.test(x) ? null : 'Enter a positive integer or 0.'),
    })
    if (value !== undefined) {
      set(s, i.id, 'tokens', Number(value) ? value : '')
      refresh(i.project)
    }
  })
  register('design', async (i) => {
    trusted()
    if (i.kind === 'task' && setting(s, i.id, 'designBrief')) {
      if (
        (await dialogs(v.window).showWarningMessage(
          'Approve the current design?',
          {
            modal: true,
            detail: [
              policy(s, i.project),
              setting(s, i.id, 'designBrief'),
              JSON.stringify(sources(s, i.project)),
            ].join('\n'),
          },
          'Approve',
        )) === 'Approve'
      ) {
        if (s.get(i.project, i.id).version !== i.version) throw Error('The task changed.')
        approve(s, i)
        refresh(i.project)
      }
      return
    }
    const mode = await v.window.showQuickPick(
      designOptions(designMode(s, i.project),tr),
      { title: tr('Project design mode') },
    )
    if (!mode) return
    const skills = await v.window.showQuickPick(
      skillNames.map((name) => ({ label: name, picked: selected(s, i.project).includes(name) })),
      { canPickMany: true, title: tr('Planning guides · The model receives the selected sections.') },
    )
    if (!skills) return
    if (skills.length) guidance(skills.map((x) => x.label))
    const limits = await v.window.showInputBox({
      prompt: tr('Components, colors, and dimensions to keep. Do not enter secrets.'),
      value: setting(s, i.project, 'designRules'),
    })
    if (limits === undefined) return
    const old = setting(s, i.project, 'system')
    const edit = (await v.window.showQuickPick(
      [
        'Keep current system',
        'Edit system',
        ...(setting(s, i.project, 'previousSystem') ? ['Load previous system'] : []),
        'Review project skills',
      ].map(id => ({ id, label: tr(id) })),
      { title: tr('Design system') },
    ))?.id
    if (!edit) return
    if (edit === 'Review project skills') {
      const doc = await v.workspace.openTextDocument({
        language: 'json',
        content: JSON.stringify(catalog(s, i.project), null, 2),
      })
      await v.window.showTextDocument(doc, { preview: false })
      if (
        (await displayDialogs(v.window).showInformationMessage(
          'Specify the reviewed commit, license and section names. Enable the entries to use.',
          'Preview',
        )) !== 'Preview' ||
        doc.isClosed
      )
        return
      const rows = prepare(root(i), doc.getText())
      const preview = JSON.stringify(rows)
      if (
        (await dialogs(v.window).showWarningMessage(
          'Allow both providers to read these sections?',
          {
            modal: true,
            detail:
              rows.map((r) => r.id + ' · ' + r.digest + '\n' + r.text).join('\n') ||
              'Disable optional skills.',
          },
          'Save',
        )) !== 'Save' ||
        doc.isClosed
      )
        return
      trusted()
      checkProject(i)
      saveCatalog(s, i.project, doc.getText(), preview)
      refresh(i.project)
      return
    }
    let schema = old
    if (edit === 'Edit system') {
      const doc = await v.workspace.openTextDocument({
        language: 'json',
        content: JSON.stringify(old ? JSON.parse(old) : defaults, null, 2),
      })
      await v.window.showTextDocument(doc, { preview: false })
      if (
        (await displayDialogs(v.window).showInformationMessage(
          'Use paths relative to the project root for components and references.',
          'Save',
        )) !== 'Save' ||
        doc.isClosed
      )
        return
      schema = system(root(i), doc.getText())
    } else if (edit === 'Load previous system')
      schema = system(root(i), setting(s, i.project, 'previousSystem'))
    transaction(s.db, () => {
      if (old !== schema) saveDefinition(s, i.project, schema, old)
      set(s, i.project, 'designMode', mode.id)
      set(s, i.project, 'designSkills', skills.map((x) => x.label).join(',') || 'off')
      set(s, i.project, 'designRules', limits.trim())
    })
    refresh(i.project)
  })
  function checkProject(i: Item) {
    trusted()
    if (
      !v.workspace.workspaceFolders?.some(
        (folder) =>
          folder.uri.scheme === 'file' &&
          realpathSync.native(folder.uri.fsPath) === realpathSync.native(root(i)),
      )
    )
      throw Error('The project closed. Open the project again.')
  }
  register('generate', async (i) => {
    trusted()
    const request = await v.window.showInputBox({
      prompt:
        displayText('Enter the objective. The model receives task titles, file paths, rules, decisions, and change requests. Fees can apply.'),
    })
    if (!request?.trim()) return
    const names = selected(s, i.project)
    const choice = await v.window.showQuickPick(
      [
        ...(names.length
          ? [
              {
                label: 'Plan and screen design',
                description: designMode(s, i.project),
                detail:
                  names.join(' + ') +
                  ' · The model receives the selected sections and design rules.',
                design: true,
              },
            ]
          : []),
        { label: 'Development plan only', design: false },
      ],
      { title: displayText('Plan scope') },
    )
    if (!choice) return
    if (choice.design && setting(s, i.project, 'system'))
      system(root(i), setting(s, i.project, 'system'))
    const guides = choice.design ? sources(s, i.project) : []
    const fingerprint = key(guides)
    const baseline = policy(s, i.project)
    const provider = await v.window.showQuickPick(providers(root(i)))
    if (!provider) return
    checkProject(i)
    const inputs = planInput(s, i.project, request, guides)
    const memoryContext = contextFor(s, i, request, false)
    const prompt = choice.design
      ? designPrompt(s, i.project, request, guidance(names))
      : 'Do not change files. Make a project plan in English. Return only a JSON array. Use at most 100 tasks. Use zero-based indexes of earlier tasks in after. Include all 17 task fields in each row. The following example shows only the base fields. [ {"phase":"Phase 1","sprint":"Sprint 1","title":"Task","criteria":["measurable behavior","regression check"],"minutes":30,"after":[]}]. Project note ' +
        setting(s, i.project, 'memory') +
        '\nObjective · ' +
        request
    const raw = await v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        title: displayText('Preparing plan'),
        cancellable: true,
      },
      async (_, token) => {
        const text = await provider.generate(
          'Plan Manager supplied the project context for this draft. Do not call MCP. Return the draft for review.\n' +
            prompt +
            '\n' +
            planningInstructions +
            '\nCheck the source of each requirement. Put unresolved critical questions in openQuestions as a list of English strings on each affected row. Use an empty list if the task has no open question. Do not infer a user decision.' +
            '\nProject data · ' +
            inputs +
            memoryContext,
          token,
        )
        return token.isCancellationRequested ? '' : text
      },
    )
    checkProject(i)
    if (!raw) return
    let { rows, brief, components } = choice.design
      ? parseDesign(raw)
      : { rows: parseDraft(raw), brief: '', components: [] }
    for (;;) {
      if (brief) requireSkillCriteria(rows, guides)
      validateRows(rows)
      const resolveGuides = () =>
        rows.map((r) =>
          taskSelection(s, {
            project: i.project,
            title: r.title,
            description: scopeLines(r).join('\n'),
          }),
        )
      const selections = resolveGuides()
      selections.forEach((selection, index) => {
        for (const guide of selection.selected.filter((g) => g.required)) {
          const criterion = 'Record one result for `' + guide.id + '`. ' + guide.check
          if (!rows[index].criteria.includes(criterion)) rows[index].criteria.push(criterion)
        }
      })
      validateRows(rows)
      const analyzeTask = planImpact(s, i.project)
      const matches = duplicates(s, i.project, rows)
      const detail =
        (memoryContext ? 'Project memory · ' + memoryContext.split('\n').at(-1) + '\n' : '') +
        (brief
          ? 'DESIGN PROPOSAL · ' + names.join(' + ') + '\n' + baseline + '\n\n' + brief + '\n\n'
          : 'Design limits · ' + baseline + '\n') +
        rows
          .map((r, n) =>
            [
              (matches[n] ? '[Match] ' : '') +
                (n + 1) +
                '. ' +
                r.phase +
                ' / ' +
                r.sprint +
                ' / ' +
                r.title +
                ' · ' +
                r.minutes +
                ' min',
              ...(choice.design ? [r.ui ? 'Interface task' : 'Technical task'] : []),
              ...selections[n].selected.map(
                (g) => 'Guide · ' + g.id + ' · ' + g.reason + ' · ' + g.check,
              ),
              ...selections[n].excluded.map((g) => 'Excluded · ' + g.id + ' · ' + g.reason),
              ...(r.openQuestions ?? []).map((q) => 'Resolve before start · ' + q),
              ...r.criteria.map((c) => '  □ ' + c),
              ...scopeLines(r),
              ...analyzeTask({
                ...i,
                id: 'draft-' + n,
                title: r.title,
                description: scopeLines(r).join('\n'),
              }),
              'Prerequisite · ' + (r.after.map((x) => x + 1).join(', ') || 'none'),
            ].join('\n'),
          )
          .join('\n\n')
      const preview = await v.workspace.openTextDocument({ content: detail, language: 'plaintext' })
      await v.window.showTextDocument(preview, { preview: true })
      const action = await displayDialogs(v.window).showInformationMessage(
        rows.length +
          (brief ? ' tasks. Approve the tasks and design?' : ' tasks. Add them to the project?'),
        'Add plan',
        'Edit',
        ...(brief ? ['Compare designs'] : []),
        ...(matches.some(Boolean) ? ['Skip matches'] : []),
      )
      if (!action) return
      if (action === 'Compare designs') {
        const panel = v.window.createWebviewPanel(
          'pm.designPreview',
          'Design comparison',
          v.ViewColumn.Beside,
          { enableScripts: false, localResourceRoots: [] },
        )
        panel.webview.html = designPreview(
          setting(s, i.project, 'designBrief') || baseline,
          brief,
          components,
          designMode(s, i.project),
        )
        await new Promise<void>((resolve) => panel.onDidDispose(() => resolve()))
        continue
      }
      if (action === 'Edit') {
        const doc = await v.workspace.openTextDocument({
          language: 'json',
          content: JSON.stringify(
            rows.map((r, j) => ({ ...r, ref: 'T' + j, after: r.after.map((n) => 'T' + n) })),
            null,
            2,
          ),
        })
        await v.window.showTextDocument(doc, { preview: false })
        while (!doc.isClosed) {
          if (
            (await displayDialogs(v.window).showInformationMessage(
              'Edit the rows. Use ref for prerequisites.',
              'Preview',
            )) !== 'Preview'
          )
            return
          try {
            const next = editedDraft(doc.getText())
            validateRows(next)
            if (brief) parseDesign(JSON.stringify({ design: 'ok', wireframe: 'ok', tasks: next }))
            rows = next
            break
          } catch (e) {
            void displayDialogs(v.window).showErrorMessage(String(e))
          }
        }
        if (doc.isClosed) return
        continue
      }
      trusted()
      checkProject(i)
      const p = s.get(i.project, i.project)
      if (
        preview.isClosed ||
        key(selections) !== key(resolveGuides()) ||
        inputs !== planInput(s, i.project, request, guides) ||
        preview.getText().replace(/\r\n/g, '\n') !== detail.replace(/\r\n/g, '\n') ||
        (choice.design && fingerprint !== key(sources(s, i.project))) ||
        baseline !== policy(s, i.project) ||
        names.join() !== selected(s, i.project).join()
      )
        throw Error('The preview or design settings changed. Generate the plan again.')
      transaction(s.db, () => {
        if (JSON.stringify(matches) !== JSON.stringify(duplicates(s, i.project, rows)))
          throw Error('The plan changed.')
        const digest = key('AI', rows, brief)
        if (!s.run('INSERT OR IGNORE INTO imports VALUES(?,?)', p.id, digest).changes)
          throw Error('This draft is already in the plan.')
        const tasks = recordImport(
          s,
          p.id,
          'AI',
          () => applyDraft(s, p, rows, brief, action === 'Skip matches' ? matches : []),
          digest,
        )
        if (setting(s, p.id, 'skillCatalog'))
          tasks.forEach((t, j) => {
            if (!(action === 'Skip matches' && matches[j]))
              set(
                s,
                t.id,
                'approvedGuides',
                key(snapshotOf(selections[j]).filter((x) => x.required)),
              )
          })
        if (brief)
          tasks.forEach((t, j) => {
            if (rows[j].ui && !(action === 'Skip matches' && matches[j])) approve(s, t)
          })
        if (brief) set(s, p.id, 'designBrief', brief)
      })
      refresh(i.project)
      show(p)
      break
    }
  })
  register('checkpoint', async (i) => {
    trusted()
    const cp = await checkpoint(root(i))
    set(s, i.project, 'checkpoint', cp.ref)
    refresh(i.project)
    void displayDialogs(v.window).showInformationMessage('Git checkpoint created · ' + cp.ref)
  })
  register('worktree', async (i) => {
    trusted()
    const path = setting(s, i.id, 'path')
    if (!path) return
    const branch = setting(s, i.id, 'branch')
    const action = await v.window.showQuickPick(['Open folder', 'Remove merged worktree'], {
      title: branch + ' · ' + path,
    })
    if (action === 'Open folder')
      return void (await v.commands.executeCommand('vscode.openFolder', v.Uri.file(path), true))
    if (!action) return
    const verify = async () => {
      const head = await managedHead(root(i), path, branch)
      if (
        head !== setting(s, i.id, 'merged') ||
        active(s, i) ||
        s.get(i.project, i.id).status !== 'done' ||
        (await git(path, 'status', '--porcelain', '--ignored'))
      )
        throw Error('The worktree is active, has changes, or is not merged.')
      await git(root(i), 'merge-base', '--is-ancestor', head, 'HEAD')
    }
    await verify()
    if (
      (await dialogs(v.window).showWarningMessage(branch, { modal: true, detail: path }, 'Remove')) !==
      'Remove'
    )
      return
    trusted()
    await verify()
    await git(root(i), 'worktree', 'remove', path)
    s.run("DELETE FROM preferences WHERE item=? AND name='path'", i.id)
    refresh(i.project)
  })
  register('merge', async (i) => {
    trusted()
    if (i.status !== 'done' || active(s, i)) throw Error('Accept the task first.')
    const path = setting(s, i.id, 'path'),
      branch = setting(s, i.id, 'branch')
    if (!path || !branch) throw Error('No task branch.')
    const info = await mergeInfo(root(i), path, branch)
    if (
      info.target !== setting(s, i.id, 'reviewTarget') ||
      info.base !== setting(s, i.id, 'reviewBase') ||
      info.head !== setting(s, i.id, 'reviewed')
    )
      throw Error(
        'The target or source changed. Repeat the run and acceptance procedure.\n' + info.diff,
      )
    if (
      (await dialogs(v.window).showWarningMessage(
        branch + ' → ' + info.target + ' Merge this branch?',
        { modal: true, detail: info.diff },
        'Merge',
      )) !== 'Merge'
    )
      return
    trusted()
    const check = await mergeInfo(root(i), path, branch)
    if (
      JSON.stringify(check) !== JSON.stringify(info) ||
      s.get(i.project, i.id).version !== i.version
    )
      throw Error('The branch or task changed.')
    await git(root(i), 'merge', '--no-edit', info.head)
    set(s, i.id, 'merged', info.head)
    refresh(i.project)
  })
}

export async function reviewRequirements(
  s: Store,
  i: Item,
  refresh: (p: string) => void,
  source?: string,
) {
  const rows = requirements(s, i.project)
  if (!rows.length) return displayDialogs(v.window).showInformationMessage('This project has no requirements.')
  const groups = questions(s, i.project)
  const choices = groups.map((q) => ({
    label: q.statement,
    description: q.blocked.length + ' blocked',
    refs: q.refs,
    reopen: false,
  }))
  for (const r of rows.filter((r) => r.status === 'Confirmed' || r.status === 'Detected'))
    choices.push({
      label: r.statement,
      description: r.status,
      refs: [{ id: r.id, revision: r.revision }],
      reopen: true,
    })
  const pick = source
    ? choices.find((x) => key(x.refs) === source)
    : await v.window.showQuickPick(choices, { title: displayText('Review project requirements') })
  if (!pick) return
  const detail = pick.refs
    .map((ref) => {
      const r = rows.find((x) => x.id === ref.id)!
      return [
        r.id,
        'Revision ' + r.revision,
        r.owner,
        r.source,
        r.impact,
        r.answer,
        ...r.tasks.map((id) => s.get(i.project, id).title),
      ]
        .filter(Boolean)
        .join(' · ')
    })
    .join('\n')
  const answer = pick.reopen
    ? undefined
    : await v.window.showInputBox({ title: pick.label, prompt: displayText('Enter the decision in English.') })
  if (!pick.reopen && !answer?.trim()) return
  const action = pick.reopen ? 'Reopen' : 'Confirm'
  if (
    (await dialogs(v.window).showWarningMessage(
      pick.label,
      { modal: true, detail: detail + (answer ? '\n' + answer : '') },
      action,
    )) !== action
  )
    return
  transaction(s.db, () => {
    for (const ref of pick.refs) decideRequirement(s, i.project, ref.id, ref.revision, answer)
  })
  refresh(i.project)
}
