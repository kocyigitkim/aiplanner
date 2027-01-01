import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { dialogs as localizedDialogs, tr as localText } from './i18n'
import { tr, localeMessage } from './i18n'
import { setLanguage, onLanguageChange } from './i18n/locale'
import { githubReport } from './githubCommands'
import { reviewRequirements } from './workspace'
import { reviewVersion } from './modes'
import { decisions, resolveDecision } from './decisions'
import { checkEnglish } from './english'
import { chatSetup } from './chatSetup'
import { structured } from './planScope'
import { registerMemoryView } from './memoryView'
import { Changes } from './events'
import { editEdge, saveDates } from './roadmap'
import { transaction } from './store'
import { workspace } from './workspace'
import { controls, modesUI } from './modes'
import { ide } from './ide'
import { inspect } from './inspect'
import { execute } from './execute'
import { manage } from './manage'
import { finish } from './tasks'
import { observe } from './observe'
import * as v from 'vscode'
import { join } from 'node:path'
import { Store, Item, Filter, tree, statuses, Status } from './store'
import { stepProgress } from './planTool'
import { documentHtml } from './screen'
import { activityItem, details } from './details'

import {Monitor} from './orchestratorPanel'
export function activate(context: v.ExtensionContext) {
  const syncLanguage = () => setLanguage(v.workspace.getConfiguration('aiPlanner').get('language'), v.env.language)
  syncLanguage()
  context.subscriptions.push(v.commands.registerCommand('pm.language', async () => {
    const choice = await v.window.showQuickPick([
      { label: tr('Auto — Follow VS Code'), id: 'auto' },
      { label: 'English', id: 'en' },
      { label: 'Türkçe', id: 'tr' },
      { label: 'Deutsch', id: 'de' },
      { label: 'Español', id: 'es' },
      { label: 'Italiano', id: 'it' },
      { label: 'Français', id: 'fr' },
    ], { title: tr('Select the interface language') })
    if (!choice) return
    await v.workspace.getConfiguration('aiPlanner').update('language', choice.id, v.ConfigurationTarget.Global)
    syncLanguage()
    void displayDialogs(v.window).showInformationMessage(tr('The panels use the selected language. Native menus follow the VS Code display language. Reload the window after you change that language.'))
  }))
  context.subscriptions.push(v.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('aiPlanner.language')) syncLanguage()
  }))
  const store = new Store(join(context.globalStorageUri.fsPath, 'plan.sqlite'))
  const bus = new Changes(store)
  context.subscriptions.push(bus)
  const changed = new v.EventEmitter<void>()
  const filter: Filter = {}
  let focusedRun: string | undefined
  let panel: v.WebviewPanel | undefined, selected: Item | undefined
  const folders = new Map<string, string>()
  function roots() {
    folders.clear()
    return (v.workspace.workspaceFolders ?? [])
      .filter((f) => f.uri.scheme === 'file')
      .map((f) => {
        const p = store.project(f.uri.fsPath, f.name)
        folders.set(p.id, f.uri.fsPath)
        return p
      })
  }
  const cache = new Map<string, ReturnType<typeof tree>>()
  function model(project: string) {
    if (!cache.has(project)) cache.set(project, tree(store.list(project), filter))
    return cache.get(project)!
  }
  let sidebar: v.WebviewView | undefined
  let dock: v.WebviewView | undefined
  let docked = false
  const states = new WeakMap<v.Webview, { key: string; item: Item; html: string; run?: string }>()
  const ready = new WeakSet<v.Webview>()
  function wire(web: v.Webview, compact: boolean) {
    web.options = { enableScripts: true, localResourceRoots: [] }
    web.onDidReceiveMessage(async (message) => {
      if (message?.action === 'ready') {
        ready.add(web)
        void web.postMessage(localeMessage())
        render()
        return
      }
      const state = states.get(web)
      if (
        !state ||
        message?.key !== state.key ||
        typeof message.action !== 'string' ||
        typeof message.target !== 'string'
      )
        return
      const id = message.action,
        target = message.target
      if (id === 'edge') {
        const { source, version, remove } = message
        if (
          typeof source !== 'string' ||
          typeof remove !== 'boolean' ||
          !Number.isSafeInteger(version) ||
          ![source, target].every(
            (x) => /^[a-zA-Z0-9-]+$/.test(x) && state.html.includes('data-node="' + x + '"'),
          )
        )
          return
        try {
          const a = store.get(state.item.project, source),
            b = store.get(state.item.project, target)
          const action = remove ? 'Remove link' : 'Add prerequisite'
          if (
            (await localizedDialogs(v.window).showWarningMessage(
              action + '?',
              { modal: true, detail: a.title + ' → ' + b.title },
              action,
            )) !== action ||
            states.get(web)?.key !== state.key
          )
            return
          transaction(store.db, () => editEdge(store, state.item, source, target, version, remove))
          refresh(state.item.project)
        } catch (error) {
          localizedDialogs(v.window).showErrorMessage(String(error))
        }
        return
      }
      if (
        !/^[a-zA-Z]+$/.test(id) ||
        !/^[a-zA-Z0-9-]*$/.test(target) ||
        !state.html.includes(`data-action="${id}" data-target="${target}"`)
      )
        return
      try {
        const current = store.get(state.item.project, state.item.id)
        if (current.version !== state.item.version) {
          refresh()
          return
        }
        if (target) {
          const child = store.get(current.project, target)
          if (id === 'schedule' || id === 'unschedule') {
            if (![message.start, message.end, message.previous].every((x) => typeof x === 'string'))
              return
            if (id === 'schedule' && (!message.start || !message.end))
              throw Error(localText('Select both dates.'))
            transaction(store.db, () =>
              saveDates(
                store,
                child,
                id === 'schedule' ? message.start : '',
                id === 'schedule' ? message.end : '',
                message.previous,
              ),
            )
            refresh(child.project)
            return
          }
          if (id === 'locate' && child.kind === 'task') {
            showDetails(child)
            return
          }
          if (id !== 'details' || child.parent !== current.id) return
          await view.reveal(child, { select: true })
          await v.commands.executeCommand('pm.details', child)
        } else await v.commands.executeCommand('pm.' + id, current)
      } catch (error) {
        localizedDialogs(v.window).showErrorMessage(String(error))
      }
    })
    web.html = documentHtml(compact)
  }
  function frame(web: v.Webview, item: Item, compact: boolean, run?: string) {
    if (!ready.has(web)) return
    const task = currentTask(item)
    const session = !run && task ? live.get(task.id) : undefined
    const key = item.id + '/' + (run ?? '')
    const html =
      details(store, item, session, run, v.workspace.isTrusted, compact) +
      (compact ? '' : controls(store, item))
    states.set(web, { key, item, html, run })
    void web.postMessage({
      type: 'frame',
      key,
      html,
      commands: compact ? '' : session?.commands,
      text: item.kind === 'task' ? (session?.text ?? '') : '',
    })
  }
  const pendingText = new Map<string, NodeJS.Timeout>()
  function stream(item: Item, session: import('./server').Live) {
    if (pendingText.has(item.id)) return
    pendingText.set(
      item.id,
      setTimeout(() => {
        pendingText.delete(item.id)
        if (live.get(item.id) !== session) return
        for (const web of [panel?.webview, sidebar?.webview, dock?.webview]) {
          if (!web) continue
          const state = states.get(web)
          if (state?.item.id === item.id && !state.run)
            void web.postMessage({
              type: 'stream',
              key: state.key,
              text: session.text,
              commands: session.commands,
            })
        }
      }, 45),
    )
  }
  function render() {
    if (panel && selected) {
      selected = store.get(selected.project, selected.id)
      panel.title = selected.title
      frame(panel.webview, selected, false, focusedRun)
    }
    for (const side of [sidebar, docked ? dock : undefined]) {
      if (!side?.visible || !ready.has(side.webview)) continue
      const current = selected ?? view.selection[0]
      const item = current && folders.has(current.project) ? current : roots()[0]
      const compact = side === sidebar
      if (item) {
        const currentItem = store.get(item.project, item.id)
        frame(
          side.webview,
          compact ? activityItem(store, currentItem) : currentItem,
          compact,
          compact ? undefined : focusedRun,
        )
      } else {
        states.delete(side.webview)
        void side.webview.postMessage({
          type: 'frame',
          key: 'empty',
          html: '<p>Open a local folder to make a plan.</p>',
          text: '',
        })
      }
    }
  }
  function refresh(project?: string) {
    bus.emit({ kind: 'local', project })
  }
  context.subscriptions.push(onLanguageChange(() => {
    for (const web of [panel?.webview, sidebar?.webview, dock?.webview]) {
      if (web && ready.has(web)) void web.postMessage(localeMessage())
    }
    invalidate()
  }))
  bus.subscribe(({ project }) => invalidate(project))
  function invalidate(project?: string) {
    if (typeof project === 'string') cache.delete(project)
    else cache.clear()
    changed.fire()
    view.description = [
      filter.text,
      filter.status && tr(statuses[filter.status]),
      filter.sprint ? tr('Sprint filter') : '',
      filter.archives ? tr('Include archive') : '',
    ]
      .filter(Boolean)
      .join(' · ')
    render()
  }
  function currentTask(item: Item) {
    if (item.kind === 'task') return item
    if (item.kind === 'sprint')
      return model(item.project).items.find(
        (t) => t.parent === item.id && t.status === 'running' && !t.archived,
      )
  }
  const provider: v.TreeDataProvider<Item> = {
    onDidChangeTreeData: changed.event,
    getChildren(parent) {
      return parent ? model(parent.project).items.filter((i) => i.parent === parent.id) : roots()
    },
    getParent(i) {
      return i.parent ? store.get(i.project, i.parent) : undefined
    },
    getTreeItem(item) {
      const row = new v.TreeItem(item.title, item.kind === 'task' ? 0 : 2)
      row.id = item.id
      row.contextValue = item.kind
      const stat = model(item.project).progress(item.id)
      const done =
        item.kind === 'task' ? item.status === 'done' : stat.total > 0 && stat.done === stat.total
      const running = item.status === 'running'
      const icon = done
        ? 'pass-filled'
        : running
          ? 'loading~spin'
          : item.kind === 'task'
            ? 'circle-outline'
            : item.kind === 'project'
              ? 'root-folder'
              : item.kind === 'phase'
                ? 'layers'
                : 'milestone'
      row.iconPath = new v.ThemeIcon(
        item.archived
          ? 'archive'
          : item.status === 'blocked'
            ? 'circle-slash'
            : item.status === 'failed'
              ? 'error'
              : item.status === 'review'
                ? 'watch'
                : icon,
        new v.ThemeColor(
          item.archived
            ? 'disabledForeground'
            : done
              ? 'charts.green'
              : running
                ? 'charts.blue'
                : item.status === 'review'
                  ? 'charts.yellow'
                  : ['failed', 'blocked'].includes(item.status)
                    ? 'charts.red'
                    : item.kind === 'phase'
                      ? 'charts.blue'
                      : item.kind === 'sprint'
                        ? 'charts.orange'
                        : item.kind === 'project'
                          ? 'charts.blue'
                          : 'descriptionForeground',
        ),
      )
      row.description =
        (item.archived ? 'Archive · ' : '') +
        (item.kind === 'task' ? tr(statuses[item.status]) : stat.label)
      const task = currentTask(item)
      const session = task?.status === 'running' ? live.get(task.id) : undefined
      if (session?.connected) {
        const steps = stepProgress(session.plan)
        const prefix = item.kind === 'sprint' ? stat.done + '/' + stat.total + ' · ' : ''
        if (session.pendingApprovals) row.description = prefix + tr('Waiting for permission')
        else if (steps)
          row.description =
            prefix +
            (!steps.done && steps.current
              ? 'Step ' + steps.current + ' in progress'
              : steps.done + '/' + steps.total + ' steps · ' + steps.percent + '%')
      }
      const root = item.kind === 'project' ? folders.get(item.id) : undefined
      if (root && folders.size > 1) row.description += '  ' + root
      row.tooltip = [item.title, root, item.description, item.id].filter(Boolean).join('\n')
      if (item.kind === 'task')
        row.command = { command: 'pm.details', title: tr('Details'), arguments: [item] }
      return row
    },
  }
  const mime = 'application/vnd.code.tree.pm.tree'
  const view = v.window.createTreeView('pm.tree', {
    treeDataProvider: provider,
    showCollapseAll: true,
    dragAndDropController: {
      dragMimeTypes: [mime],
      dropMimeTypes: [mime],
      handleDrag(items, transfer) {
        transfer.set(mime, new v.DataTransferItem(items[0]))
      },
      handleDrop(target, transfer) {
        const source = transfer.get(mime)?.value
        if (source && target) {
          store.move(source, target)
          refresh()
        }
      },
    },
  })
  context.subscriptions.push(
    changed,
    view,
    v.workspace.onDidChangeWorkspaceFolders(() => {
      selected = undefined
      roots()
      panel?.dispose()
      refresh()
    }),
  )
  const updateTitles = () => {
    view.title = tr('Development plan')
    if (sidebar) sidebar.title = tr('Codex activity')
  }
  updateTitles()
  context.subscriptions.push(onLanguageChange(updateTitles))
  function command(id: string, fn: (i?: Item) => unknown) {
    context.subscriptions.push(
      v.commands.registerCommand('pm.' + id, async (item?: Item) => {
        try {
          const arg = item ?? view.selection[0]
          if (arg && !roots().some((r) => r.id === arg.project))
            throw Error(localText('Open the project first.'))
          return await fn(arg && store.get(arg.project, arg.id))
        } catch (error) {
          localizedDialogs(v.window).showErrorMessage(String(error))
        }
      }),
    )
  }
  function onItem(id: string, fn: (i: Item) => unknown) {
    command(id, async (arg) => {
      const projects = roots()
      const i =
        arg ??
        (projects.length === 1
          ? projects[0]
          : (await localizedDialogs(v.window).showQuickPick(projects.map((p) => ({ label: folders.get(p.id)!, p }))))
              ?.p)
      if (i) return await fn(i)
    })
  }
  command('open', () => v.commands.executeCommand('pm.tree.focus'))
  command('refresh', () => refresh())
  command('archives', () => {
    filter.archives = !filter.archives
    refresh()
  })
  command('clear', () => {
    delete filter.text
    delete filter.status
    delete filter.sprint
    refresh()
  })
  command('filter', async () => {
    const choice = (await v.window.showQuickPick(
      ['Title or ID', 'Status', 'Sprint', 'Clear'].map(id => ({ id, label: tr(id) })),
    ))?.id
    if (choice === 'Clear') return v.commands.executeCommand('pm.clear')
    if (choice === 'Title or ID')
      filter.text =
        (await localizedDialogs(v.window).showInputBox({ prompt: choice, value: filter.text })) ?? filter.text
    if (choice === 'Status') filter.status = (await pickStatus()) ?? filter.status
    if (choice === 'Sprint')
      filter.sprint =
        (
          await pickItem(
            roots()
              .flatMap((r) => store.list(r.id))
              .filter((i) => i.kind === 'sprint'),
          )
        )?.id ?? filter.sprint
    refresh()
  })
  command('undock', async () => {
    docked = false
    focusedRun = undefined
    selected = undefined
    await v.commands.executeCommand('setContext', 'pm.docked', false)
    render()
  })
  command('openInCodex', async (i) => {
    if (!v.extensions.getExtension('openai.chatgpt'))
      throw Error(localText('The Codex extension is not installed. Use the Plan Manager view.'))
    await v.commands.executeCommand('chatgpt.openSidebar')
    selected = i ?? selected ?? roots()[0]
    focusedRun = undefined
    docked = true
    try {
      await v.commands.executeCommand('setContext', 'pm.docked', true)
      if (!dock?.visible) {
        try {
          await v.commands.executeCommand('pm.codex.focus', { preserveFocus: true })
        } catch {
          await v.commands.executeCommand('pm.codexPrimary.focus', { preserveFocus: true })
        }
      }
      for (let n = 0; n < 40 && !dock?.visible; n++)
        await new Promise((resolve) => setTimeout(resolve, 50))
      if (!dock?.visible) throw Error(localText('Cannot open Codex. Use the Plan Manager view.'))
      panel?.dispose()
      render()
    } catch (error) {
      docked = false
      await v.commands.executeCommand('setContext', 'pm.docked', false)
      throw error
    }
  })
  function showDetails(i: Item, runId?: string) {
    focusedRun = runId
    selected = i
    if (docked) {
      dock?.show?.(true)
      render()
      return
    }
    if (!panel) {
      panel = v.window.createWebviewPanel(
        'pm.detail',
        i.title,
        { viewColumn: v.ViewColumn.Beside, preserveFocus: true },
        { localResourceRoots: [] },
      )
      wire(panel.webview, false)
      panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.visible) render()
      })
      panel.onDidDispose(() => {
        panel = undefined
        if (!docked) selected = undefined
        render()
      })
    } else panel.reveal(panel.viewColumn, true)
    render()
  }
  onItem('details', showDetails)
  onItem('add', async (i) => {
    if (i.kind === 'task') i = store.get(i.project, i.parent!)
    const title = await localizedDialogs(v.window).showInputBox({
      prompt: { project: 'New phase', phase: 'New sprint', sprint: 'New task', task: '' }[i.kind],
      validateInput: (s) => (s.trim() ? '' : 'Enter a title.'),
    })
    if (title) {
      checkEnglish(title, 'title')
      const created = store.create(i, title)
      delete filter.text
      delete filter.sprint
      delete filter.status
      refresh()
      await view.reveal(created, { select: true })
    }
  })
  onItem('edit', async (i) => {
    if (i.kind === 'project') return
    const title = await localizedDialogs(v.window).showInputBox({ prompt: displayText('Title'), value: i.title })
    if (!title) return
    if (title !== i.title) checkEnglish(title, 'title')
    let description = i.description
    if (i.kind === 'task' && structured(description)) {
      const lines = description.split('\n')
      const selected = await localizedDialogs(v.window).showQuickPick(
        [
          { label: 'Keep the requirements', index: -1 },
          ...lines.map((line, index) => ({ label: line.split(' · ')[0], index })),
        ],
        { title: displayText('Select a field to edit') },
      )
      if (!selected) return
      if (selected.index >= 0) {
        const line = lines[selected.index]
        const split = line.indexOf(' · ')
        const prefix = split < 0 ? '' : line.slice(0, split + 3)
        const value = await localizedDialogs(v.window).showInputBox({
          prompt: selected.label,
          value: line.slice(prefix.length),
        })
        if (value === undefined) return
        if (value !== line.slice(prefix.length)) checkEnglish(value, selected.label)
        lines[selected.index] = prefix + value
        description = lines.join('\n')
      }
    } else {
      const value = await localizedDialogs(v.window).showInputBox({ prompt: displayText('Description'), value: description })
      if (value === undefined) return
      if (value !== description) checkEnglish(value, 'description')
      description = value
    }
    const criteria =
      i.kind === 'task'
        ? await localizedDialogs(v.window).showInputBox({
            prompt: displayText('Acceptance criteria (separate with |)'),
            value: i.criteria,
          })
        : ''
    if (criteria !== undefined) {
      if (criteria !== i.criteria) checkEnglish(criteria, 'acceptance criteria')
      store.edit(i, { title, description, criteria })
      refresh()
    }
  })
  onItem('status', async (i) => {
    if (i.kind !== 'task') return
    const status = await pickStatus()
    if (status === 'done') return v.commands.executeCommand('pm.complete', i)
    if (status === 'running') return v.commands.executeCommand('pm.start', i)
    if (status) {
      finish(store, i, status)
      refresh()
    }
  })
  onItem('archive', (i) => {
    if (i.kind !== 'project') {
      store.edit(i, { archived: i.archived ? 0 : 1 })
      refresh()
    }
  })
  onItem('move', async (i) => {
    const parentKind = store.list(i.project).find((p) => p.id === i.parent)?.kind
    const target = await pickItem(
      tree(store.list(i.project)).items.filter((p) => p.kind === parentKind),
    )
    if (target) {
      store.move(i, target)
      refresh()
    }
  })
  context.subscriptions.push(
    view.onDidChangeSelection((e) => {
      const item = e.selection[0]
      if ((panel || docked) && item && selected?.id !== item.id) {
        focusedRun = undefined
        selected = item
      }
      render()
    }),
  )
  workspace(store, onItem, showDetails, refresh)
  onItem('githubChecks', (i) => githubReport(context, store, i, 'checks'))
  onItem('releasePreview', (i) => githubReport(context, store, i, 'release'))
  onItem('githubLinks', (i) => githubReport(context, store, i))
  onItem('decisions', async (i) => {
    if (!v.workspace.isTrusted) throw Error(localText('Open a trusted project.'))
    const rows = decisions(store, i.project)
    if (!rows.length) return localizedDialogs(v.window).showInformationMessage('No decisions are pending.')
    const selection = await localizedDialogs(v.window).showQuickPick(rows, {
      title: 'Pending decisions · ' + store.get(i.project, i.project).title,
      matchOnDescription: true,
      matchOnDetail: true,
    })
    if (!selection || !v.workspace.isTrusted) return
    const row = resolveDecision(store, i.project, selection)
    if (row.command === 'requirements')
      return reviewRequirements(store, row.item, refresh, row.source)
    if (row.command === 'versions') return reviewVersion(store, row.item, refresh, row.source)
    return v.commands.executeCommand('pm.' + row.command, row.item)
  })
  modesUI(context, store, onItem, roots, refresh, showDetails)
  const monitor = new Monitor(context,refresh)
  context.subscriptions.push(monitor)
  onItem('orchestrator', i => monitor.open(i,store))
  const live = execute(context, store, onItem, refresh, showDetails, stream)
  context.subscriptions.push(
    ...['pm.codex', 'pm.codexPrimary'].map((id) =>
      v.window.registerWebviewViewProvider(id, {
        resolveWebviewView(side) {
          dock = side
          side.onDidDispose(() => {
            if (dock === side) dock = undefined
          })
          side.onDidChangeVisibility(() => {
            if (side.visible) render()
          })
          wire(side.webview, false)
          render()
        },
      }),
    ),
    v.window.registerWebviewViewProvider('pm.live', {
      resolveWebviewView(side) {
        sidebar = side
        side.title = tr('Codex activity')
        side.onDidDispose(() => {
          if (sidebar === side) sidebar = undefined
        })
        side.onDidChangeVisibility(() => {
          if (side.visible) render()
        })
        wire(side.webview, true)
        render()
      },
    }),
    v.workspace.onDidGrantWorkspaceTrust(() => refresh()),
    {
      dispose: () => {
        for (const timer of pendingText.values()) clearTimeout(timer)
        panel?.dispose()
      },
    },
  )
  const openDiff = inspect(context, store, onItem, refresh, live, showDetails)
  context.subscriptions.push(ide(store, onItem, roots, showDetails, refresh))
  manage(context, store, onItem, refresh)
  roots()
  chatSetup(context, store, folders, bus, onItem)
  const memoryView = registerMemoryView(context, store, folders, view, changed.event)
  observe(context, store, onItem, refresh)
  const waiting = roots().flatMap((p) =>
    store.list(p.id).filter((t) => t.status === 'running' && !t.archived),
  )
  if (waiting.length && v.workspace.isTrusted) {
    selected = waiting[0]
    void localizedDialogs(v.window).showInformationMessage('Active run · ' + selected.title, 'Show').then((a) => {
      if (a) showDetails(store.get(waiting[0].project, waiting[0].id))
    })
  }
  context.subscriptions.push(store)
  return {
    store,
    provider,
    view,
    refresh,
    openDiff,
    memoryView,
    codexVisible: () => docked && !!dock?.visible && ready.has(dock.webview),
    surfaces: () => ({
      detail: !!panel && ready.has(panel.webview),
      sidebar: !!sidebar && ready.has(sidebar.webview),
    }),
  }
}
async function pickItem(rows: Item[]) {
  return (
    await localizedDialogs(v.window).showQuickPick(rows.map((i) => ({ label: i.title, description: i.id, item: i })))
  )?.item
}
async function pickStatus() {
  return (
    await localizedDialogs(v.window).showQuickPick(
      (Object.keys(statuses) as Status[]).map((key) => ({ label: tr(statuses[key]), key })),
    )
  )?.key
}
