const v = require('vscode'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
exports.run = async () => {
  const mode = process.env.PM_MODE
  if (mode !== 'sidebar') assert.equal(v.extensions.getExtension('openai.chatgpt'), undefined)
  const ext = v.extensions.getExtension('local.codex-plan-manager')
  assert.ok(ext)
  if (mode === 'vsix') assert.equal(ext.packageJSON.version, require('../package.json').version)
  if (mode === 'vsix')
    assert.ok(ext.extensionPath.includes('/extensions/local.codex-plan-manager-'))
  const { store, view, memoryView, provider, refresh, openDiff, surfaces, codexVisible } =
    await ext.activate()
  await v.commands.executeCommand('pm.open')
  for (let i = 0; i < 50 && !view.visible; i++) await new Promise((r) => setTimeout(r, 100))
  assert.ok(view.visible)
  const roots = await provider.getChildren()
  assert.equal(roots.length, 2)
  assert.notEqual(roots[0].id, roots[1].id)
  const { backgroundReport } = require(path.join(ext.extensionPath, 'out/reportWorker'))
  assert.match(await backgroundReport(store, roots[0]), /tasks complete/)
  console.log('Worker report OK')
  if (mode === 'dev') {
    require(path.join(ext.extensionPath, 'out/studio')).set(
      store,
      roots[0].id,
      'designRules',
      'Strict fixture',
    )
    const { parsePlan, importPlan } = require(path.join(ext.extensionPath, 'out/import'))
    const draft = parsePlan('## Faz 1\n### Sprint 1\n- [ ] Demo\n### Sprint 2\n- [ ] İkinci görev')
    assert.ok(importPlan(store, roots[0], draft))
    const a = store.list(roots[0].id).find((i) => i.kind === 'phase')
    store.edit(a, { title: 'İlk faz', archived: 1 })
    refresh()
  }
  assert.equal(
    require(path.join(ext.extensionPath, 'out/studio')).setting(store, roots[0].id, 'designRules'),
    'Strict fixture',
  )
  const phase = store.list(roots[0].id).find((i) => i.kind === 'phase')
  assert.equal(phase.archived, 1)
  assert.equal((await provider.getChildren(roots[0])).length, 0)
  await v.commands.executeCommand('pm.archives')
  assert.equal((await provider.getChildren(roots[0]))[0].title, 'İlk faz')
  assert.equal((await provider.getChildren(roots[1])).length, 0)
  const commands = await v.commands.getCommands(true)
  for (const entry of ext.packageJSON.contributes.commands)
    assert.ok(commands.includes(entry.command), entry.command)
  const theme = mode === 'dev' ? 'Default Light Modern' : 'Default Dark Modern'
  await v.workspace
    .getConfiguration('workbench')
    .update('colorTheme', theme, v.ConfigurationTarget.Global)
  await v.window.showTextDocument(
    await v.workspace.openTextDocument({ content: 'editör' }),
    v.ViewColumn.One,
  )
  await v.commands.executeCommand('pm.details', phase)
  await new Promise((r) => setTimeout(r, 450))
  assert.ok(
    v.window.tabGroups.all.some((group) => group.tabs.some((tab) => tab.label === 'İlk faz')),
  )
  assert.equal(
    v.window.activeColorTheme.kind,
    mode === 'dev' ? v.ColorThemeKind.Light : v.ColorThemeKind.Dark,
  )
  for (let n = 0; n < 50 && (!surfaces().detail || !surfaces().sidebar); n++)
    await new Promise((r) => setTimeout(r, 100))
  assert.deepEqual(surfaces(), { detail: true, sidebar: true })
  console.log('Host UI', theme, v.window.activeColorTheme.kind, 'trusted', v.workspace.isTrusted)
  if (mode === 'dev') {
    const imported = store.list(roots[0].id)
    const sp2 = imported.find((i) => i.title === 'Sprint 2')
    const task = store.edit(
      imported.find((i) => i.title === 'Demo'),
      { criteria: 'Dosya kaydı' },
    )
    store.move(task, sp2)
    store.edit(phase, { archived: 0 })
    refresh()
    const moved = store.get(task.project, task.id)
    await v.commands.executeCommand('pm.details', moved)
    if (!v.workspace.isTrusted) {
      await v.commands.executeCommand('pm.generate', moved)
      await v.commands.executeCommand('pm.test', moved)
      await v.commands.executeCommand('pm.develop', moved)
      assert.equal(store.all('SELECT * FROM runs').length, 0)
      assert.equal(store.get(moved.project, moved.id).status, 'pending')
    } else {
      const dir = process.env.PM_TEST
      fs.copyFileSync(path.join(__dirname, 'mock-cli.cjs'), path.join(dir, 'codex-mock'))
      const bin = path.join(dir, 'bin')
      fs.mkdirSync(bin)
      fs.renameSync(path.join(dir, 'codex-mock'), path.join(bin, 'codex'))
      fs.chmodSync(path.join(bin, 'codex'), 0o700)
      const envPath = process.env.PATH
      process.env.PATH = bin + path.delimiter + envPath
      try {
        await v.commands.executeCommand('pm.develop', moved)
        for (let i = 0; i < 50 && store.get(task.project, task.id).status !== 'review'; i++)
          await new Promise((r) => setTimeout(r, 100))
        assert.equal(store.get(task.project, task.id).status, 'review')
        assert.equal(store.all('SELECT * FROM runs').length, 1)
        assert.equal(
          store.all("SELECT files FROM activity WHERE tool='fileChange'")[0].files,
          '["example.txt"]',
        )
      } finally {
        process.env.PATH = envPath
      }
    }
    if (v.workspace.isTrusted) {
      const records = () => memoryView.visible()
      for (
        let i = 0;
        i < 50 && !records().some((r) => r.summary.endsWith('In review') && r.files.length);
        i++
      )
        await new Promise((r) => setTimeout(r, 100))
      assert.equal(records()[0]?.task, task.id)
      const groups = memoryView.provider.getChildren()
      assert.equal(groups.length, 12)
      const history = groups.find((g) => g.category === 'Task history')
      assert.equal(history.count, 1)
      const row = memoryView.provider.getChildren(history)[0]
      assert.equal(memoryView.provider.getTreeItem(row).command.command, 'pm.memoryRecord')
      await v.commands.executeCommand('pm.projectMemory.focus')
      const details = v.commands.executeCommand('pm.memoryRecord', row)
      for (
        let n = 0;
        n < 40 && v.window.activeTextEditor?.document.uri.scheme !== 'plan-memory';
        n++
      )
        await new Promise((r) => setTimeout(r, 100))
      assert.ok(v.window.activeTextEditor.document.getText().includes('example.txt'))
      await new Promise((r) => setTimeout(r, 150))
      await v.commands.executeCommand('workbench.action.closeQuickOpen')
      await details
      await v.commands.executeCommand('workbench.action.closeActiveEditor')
      const report = v.commands.executeCommand('pm.impact', moved)
      for (
        let n = 0;
        n < 40 && v.window.activeTextEditor?.document.uri.scheme !== 'plan-memory';
        n++
      )
        await new Promise((r) => setTimeout(r, 100))
      assert.equal(v.window.activeTextEditor.document.languageId, 'plan-manager-report')
      assert.equal(
        v.workspace.getConfiguration('editor', v.window.activeTextEditor.document).get('wordWrap'),
        'on',
      )
      assert.ok(v.window.activeTextEditor.document.getText().includes('Regression tests'))
      await new Promise((r) => setTimeout(r, 150))
      await v.commands.executeCommand('workbench.action.closeQuickOpen')
      assert.ok(
        v.window.activeTextEditor.document
          .getText()
          .includes('Current task rules and design criteria'),
      )
      await report
      assert.equal(store.all('SELECT * FROM runs').length, 1)
      await v.commands.executeCommand('workbench.action.closeActiveEditor')
      console.log('Memory categories, file evidence, and read-only impact report OK')
      await view.reveal(roots[1], { select: true, focus: true })
      for (let i = 0; i < 30 && records().length; i++) await new Promise((r) => setTimeout(r, 100))
      assert.equal(records().length, 0)
      console.log('Memory view switches projects OK')
    } else assert.deepEqual(memoryView.visible(), [])
    const sibling = store.list(roots[0].id).find((i) => i.title === 'İkinci görev')
    refresh()
    await new Promise((r) => setTimeout(r, 600))
    await v.commands.executeCommand('pm.open')
    await view.reveal(moved, { select: true, focus: true, expand: true })
    await new Promise((r) => setTimeout(r, 800))
    await v.commands.executeCommand('pm.open')
    await view.reveal(moved, { select: true, focus: true })
    assert.equal(view.selection[0]?.id, moved.id)
    const binding = ext.packageJSON.contributes.keybindings.find((k) => k.key === 'alt+enter')
    assert.equal(binding.command, 'pm.details')
    assert.equal(binding.when, 'focusedView == pm.tree && listFocus')
    await view.reveal(sibling, { select: true, focus: true })
    for (let n = 0; n < 30 && view.selection[0]?.id !== sibling.id; n++)
      await new Promise((r) => setTimeout(r, 100))
    await v.commands.executeCommand(binding.command)
    assert.equal(view.selection[0]?.id, sibling.id)
    await new Promise((r) => setTimeout(r, 400))
    assert.ok(
      v.window.tabGroups.all.some(
        (g) => g.viewColumn === v.ViewColumn.Two && g.tabs.some((t) => t.label === sibling.title),
      ),
    )
    console.log('Keyboard command for current selection and side editor OK')
    await v.commands.executeCommand('pm.start', sibling)
    assert.equal(store.get(sibling.project, sibling.id).status, 'running')
    store.edit(store.get(phase.project, phase.id), { archived: 1 })
  } else {
    const rows = store.list(roots[0].id)
    const task = rows.find((i) => i.title === 'Demo')
    assert.equal(rows.find((i) => i.id === task.parent).title, 'Sprint 2')
    assert.deepEqual(
      rows.filter((i) => i.parent === task.parent).map((i) => i.title),
      ['İkinci görev', 'Demo'],
    )
    const sibling = rows.find((i) => i.title === 'İkinci görev')
    assert.equal(sibling.status, 'running')
    assert.equal(store.all('SELECT * FROM runs WHERE task=?', sibling.id).length, 1)
    if (task.status === 'review')
      assert.equal(store.all('SELECT * FROM runs WHERE task=?', task.id).length, 1)
    await v.commands.executeCommand('pm.details', task)
  }
  if (mode === 'sidebar') {
    const codex = v.extensions.getExtension('openai.chatgpt')
    assert.ok(codex)
    if (process.platform === 'darwin' && process.arch === 'arm64') {
      const { executable } = require(path.join(ext.extensionPath, 'out/observe'))
      assert.equal(
        executable('codex'),
        path.join(codex.extensionPath, 'bin', 'macos-aarch64', 'codex'),
      )
    }
    assert.equal(await v.commands.executeCommand('pm.chat', phase), true)
    assert.ok(codex.isActive)
    const task = store.list(roots[0].id).find((i) => i.title === 'Demo')
    await v.commands.executeCommand('pm.openInCodex', task)
    for (let n = 0; n < 60 && !codexVisible(); n++) await new Promise((r) => setTimeout(r, 80))
    assert.ok(codexVisible(), 'custom view alongside Codex')
    await v.commands.executeCommand('pm.details', task)
    assert.equal(surfaces().detail, false, 'no separate editor while docked')
    assert.ok(codexVisible())
    const uri = v.Uri.from({
      scheme: 'openai-codex',
      authority: 'route',
      path: '/local/00000000-0000-4000-8000-000000000001',
    })
    await v.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor')
    assert.ok(
      v.window.tabGroups.all.some((g) =>
        g.tabs.some(
          (t) =>
            t.input?.viewType === 'chatgpt.conversationEditor' &&
            t.input.uri.toString() === uri.toString(),
        ),
      ),
    )
    console.log('Official conversation editor route registered')
    await v.commands.executeCommand('pm.undock')
    assert.equal(codexVisible(), false)
    console.log('Real Codex sidebar command OK + Plan Manager dock and undock')
  } else {
    assert.equal(await v.commands.executeCommand('pm.chat', phase), false)
  }
  const local = path.join(v.workspace.workspaceFolders[0].uri.fsPath, 'a.ts')
  fs.writeFileSync(local, 'kullanıcı değişikliği')
  await openDiff('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n')
  await new Promise((r) => setTimeout(r, 350))
  const diffTab = v.window.tabGroups.all
    .flatMap((g) => g.tabs)
    .find((tab) => tab.input instanceof v.TabInputTextDiff)
  assert.ok(diffTab)
  assert.equal(diffTab.input.modified.scheme, 'pm-change')
  assert.equal(fs.readFileSync(local, 'utf8'), 'kullanıcı değişikliği')
  console.log('Read-only diff OK')
  console.log(
    mode,
    process.platform,
    process.arch,
    process.versions.node,
    store.all('select sqlite_version() as v'),
  )
  fs.writeFileSync(path.join(process.env.PM_TEST, mode + '.ok'), 'ok')
}
