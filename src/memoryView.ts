import { tr as displayText } from './i18n'
import { tr } from './i18n'
import { onLanguageChange } from './i18n/locale'
import { manageMemory } from './memoryManage'
import * as v from 'vscode'
import { Store, Item } from './store'
import { MemoryFiles } from './memoryFiles'
import { categories, MemoryRecord, MemorySelection } from './memory'
import { registerCapture, syncMemory } from './memoryCapture'
import { MemoryIndex, RevisionIndex } from './memoryIndex'
import { current } from './memoryReview'
import { distinct } from './memoryGraph'
import { memoryActions } from './memoryActions'

type Entry = { category: string; project: string; count: number; row?: MemoryRecord }
export function registerMemoryView(
  context: v.ExtensionContext,
  s: Store,
  folders: Map<string, string>,
  tree: v.TreeView<Item>,
  changes: v.Event<void>,
) {
  const changed = new v.EventEmitter<void>(),
    selection = new MemorySelection(),
    index = new MemoryIndex()
  const trusted = () => v.workspace.isTrusted,
    project = () => selection.current(folders)
  let records: MemoryRecord[] = [],
    filter: NonNullable<Parameters<MemoryIndex['search']>[0]> = {},
    loaded = '',
    registered = false
  const visible = () => {
    const ids = new Set(index.search(filter))
    return records.filter((r) => ids.has(r.id) && r.state !== 'Archived')
  }
  const provider: v.TreeDataProvider<Entry> = {
    onDidChangeTreeData: changed.event,
    getChildren(item) {
      const id = project()
      if (!id || !trusted() || item?.row || loaded !== id || (item && item.project !== id))
        return []
      const rows = visible()
      if (!item)
        return categories
          .map((category) => ({
            project: id,
            category,
            count: rows.filter((r) => r.category === category).length,
          }))
          .sort((a, b) => Number(b.count > 0) - Number(a.count > 0))
      return rows.filter((r) => r.category === item.category).map((row) => ({ ...item, row }))
    },
    getTreeItem(item) {
      const r = item.row
      const row = new v.TreeItem(
        r ? (r.request ? r.request.ref + ' · ' : '') + r.summary.split('\n')[0] : tr(item.category),
        r || !item.count ? v.TreeItemCollapsibleState.None : v.TreeItemCollapsibleState.Collapsed,
      )
      row.id = item.project + '/' + item.category + '/' + (r?.id ?? '')
      row.description = r ? tr(r.state) : String(item.count)
      const glyphs: Record<string, string> = {
        'Task history': 'history',
        Overview: 'dashboard',
        Architecture: 'type-hierarchy',
        Components: 'symbol-class',
        'File relationships': 'references',
        Decisions: 'law',
        'Change requests': 'git-pull-request',
        'Task rules': 'checklist',
        'Lessons learned': 'lightbulb',
        'Known issues': 'warning',
        'Design rules': 'symbol-color',
        'Test knowledge': 'beaker',
      }
      const tone =
        r?.state === 'Verified'
          ? 'green'
          : r?.state === 'Rejected' || item.category === 'Known issues'
            ? 'red'
            : item.category === 'Change requests'
              ? 'orange'
              : item.category === 'Task history'
                ? 'blue'
                : 'blue'
      row.iconPath = new v.ThemeIcon(
        r ? 'note' : (glyphs[item.category] ?? 'folder'),
        new v.ThemeColor(item.count ? 'charts.' + tone : 'disabledForeground'),
      )
      if (r) {
        row.tooltip = [
          item.category,
          r.summary,
          ...r.files.map((f) => f.operation + ' · ' + f.path),
        ].join('\n')
        row.command = {
          command: 'pm.memoryRecord',
          title: displayText('Open memory details'),
          arguments: [item],
        }
      }
      return row
    },
  }
  const panel = v.window.createTreeView('pm.projectMemory', {
    treeDataProvider: provider,
    showCollapseAll: false,
  })
  let timer: NodeJS.Timeout | undefined
  function update(force = true) {
    panel.title = tr('Project Memory')
    if (timer) clearTimeout(timer)
    timer = undefined
    const id = project()
    if (id !== loaded) filter = {}
    panel.message = trusted() ? undefined : 'Open a trusted folder to use project memory.'
    try {
      if (id && trusted()) {
        if (!registered) {
          registerCapture(s)
          registered = true
        }
        for (const [p, root] of folders) {
          const result = syncMemory(s, p, new MemoryFiles(root, trusted))
          if (p === id) {
            if (result.failed)
              panel.message = 'Some records could not be saved. Check the project memory folder.'
            if (!force && !result.count && loaded === id) continue
            const revisions = new RevisionIndex(root)
            records = distinct(new MemoryFiles(root, trusted).list()).map((r) =>
              current(s, p, r, revisions),
            )
            index.rebuild(records)
            loaded = p
          }
        }
      } else {
        records = []
        loaded = ''
        index.rebuild([])
      }
    } catch {
      records = []
      loaded = ''
      index.rebuild([])
      panel.message = tr('Check the project memory files.')
    }
    panel.description = Object.values(filter).filter(Boolean).join(' · ')
    void v.commands.executeCommand('setContext', 'pm.memoryFiltered', !!panel.description)
    if (!panel.message && panel.description && !visible().length)
      panel.message = tr('No records match. Clear the filters.')
    changed.fire()
  }
  function schedule() {
    if (!timer) timer = setTimeout(() => update(false), 150)
  }
  context.subscriptions.push(onLanguageChange(schedule))
  const actions = memoryActions(
    context,
    s,
    project,
    () => records,
    update,
    () => tree.selection[0],
  )
  manageMemory(actions, s, project, update)
  actions.register('searchMemory', async (p) => {
    const text = await v.window.showInputBox({
      title: displayText('Search project memory'),
      prompt: displayText('Enter text or a file path. Leave the field empty to show all records.'),
      value: filter.text,
    })
    if (text === undefined) return
    const state = await v.window.showQuickPick(
      ['All states', 'Observed', 'Inferred', 'Verified', 'Outdated', 'Rejected'],
      { title: displayText('Filter by state') },
    )
    if (!state || p !== project()) return
    filter = { text, state: state === 'All states' ? undefined : (state as MemoryRecord['state']) }
    update()
  })
  actions.register('clearMemory', async () => {
    filter = {}
    update()
  })
  context.subscriptions.push(
    panel,
    changed,
    index,
    changes(schedule),
    v.workspace.onDidSaveTextDocument((doc) => {
      if (
        doc.uri.scheme === 'file' &&
        records.some((r) => r.state === 'Verified' || r.revisions?.length)
      )
        update()
    }),
    tree.onDidChangeSelection((e) => {
      const item = e.selection[0]
      if (item && project() !== item.project) {
        selection.select(item.project)
        update()
      }
    }),
    {
      dispose() {
        if (timer) clearTimeout(timer)
      },
    },
  )
  update()
  return { provider, selection, visible }
}
