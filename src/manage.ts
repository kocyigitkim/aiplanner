import { claudeArgs } from './claude'
import { active, ready } from './tasks'
import { mode } from './workflow'
import { defaults, designFindings, audit, signature, currentDesign } from './standards'
import { designMode } from './design'
import { setting, set } from './studio'
import { git, managedHead, cleanHead } from './git'

import * as v from 'vscode'
import { join } from 'node:path'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { Store, Item, key, permitted } from './store'
import { home, trusted, executable, Register } from './observe'
import { configure } from './mcp'
import { recordImport } from './workflow'
import { parsePlan, importPlan } from './import'
import { note, criteria, dependencies, finish, plan, start } from './tasks'
export function prompt(i: Item) {
  return [i.title, 'Görev ' + i.id, i.description, 'Kabul kriterleri', i.criteria].join('\n')
}
export function manage(ctx: v.ExtensionContext, s: Store, register: Register, refresh: () => void) {
  register('claude', async (item) => {
    trusted()
    const i = s.get(item.project, item.id)
    const folder = v.workspace.workspaceFolders?.find(
      (f) =>
        f.uri.scheme === 'file' &&
        key(require('node:fs').realpathSync.native(f.uri.fsPath)) === i.project,
    )
    if (!folder || i.kind !== 'task') throw Error('Açık projeden bir görev seçin.')
    if (
      mode(s, i.project) === 'Planlama' ||
      !['pending', 'failed', 'blocked', 'cancelled'].includes(i.status) ||
      active(s, i) ||
      !ready(s, i.id)
    )
      throw Error('Görev çalıştırmaya hazır değil.')
    if (setting(s, i.id, 'path')) throw Error('Ayrı çalışma ağacında Claude çalıştırılamıyor.')
    const cli = executable('claude')
    const args = claudeArgs(executable('node'), ctx.asAbsolutePath('out/mcp.js'), s.path, i.id)
    const answer = await v.window.showWarningMessage(
      'Claude Code ile çalıştır?',
      {
        modal: true,
        detail:
          i.title +
          '\nClaude proje planını okuyabilir, dosyaları düzenleyebilir ve testleri çalıştırabilir. CLI izinleri ve kullanım ücretleri geçerlidir.',
      },
      'Çalıştır',
    )
    if (answer !== 'Çalıştır') return
    trusted()
    v.window
      .createTerminal({
        name: 'Plan Manager · Claude Code',
        cwd: folder.uri,
        shellPath: cli,
        shellArgs: args,
      })
      .show()
  })
  for (const install of [true, false])
    register(install ? 'installMcp' : 'removeMcp', async () => {
      trusted()
      const file = ctx.asAbsolutePath('out/mcp.js'),
        action = install ? 'Kur' : 'Kaldır'
      const detail = `Kullanıcı düzeyinde plan_manager · ${file}\n${s.path}\nAraçlar yalnız açılmış proje kökü ile çalışır.`
      if (
        (await v.window.showWarningMessage(
          'Codex MCP ayarını değiştir?',
          { modal: true, detail },
          action,
        )) === action
      ) {
        configure(
          executable('codex'),
          executable('node'),
          file,
          s.path,
          install,
          ctx.globalStorageUri.fsPath,
        )
        v.window.showInformationMessage('Plan Manager MCP ayarı güncellendi.')
      }
    })
  register('chat', async (i) => {
    let opened = false
    if ((await v.commands.getCommands(true)).includes('chatgpt.openSidebar')) {
      try {
        await v.commands.executeCommand('chatgpt.openSidebar')
        opened = true
      } catch {
        /* The IDE extension can be installed but unavailable in Restricted Mode. */
      }
    }
    void v.window
      .showInformationMessage(
        opened
          ? 'Görev mesajını sohbete kendiniz yapıştırabilirsiniz.'
          : 'Codex kenar çubuğu kullanılamıyor. Görev talimatını kopyalayabilirsiniz.',
        'Kopyala',
      )
      .then((choice) => (choice === 'Kopyala' ? v.env.clipboard.writeText(prompt(i)) : undefined))
    return opened
  })
  const bindings = join(home, 'plan-manager', 'bindings')
  const owner = key(s.path)
  function validBinding(i: Item) {
    return i.kind === 'task' && i.status !== 'done' && plan(s, i.project).some((x) => x.id === i.id)
  }
  // Only revoke files created by this database. Other VS Code profiles share CODEX_HOME.
  if (existsSync(bindings) && lstatSync(bindings).isDirectory()) {
    for (const name of readdirSync(bindings)) {
      if (!/^[0-9a-f]{64}\.json$/.test(name)) continue
      const file = join(bindings, name)
      try {
        if (!lstatSync(file).isFile()) continue
        const data = JSON.parse(readFileSync(file, 'utf8'))
        if (data.owner !== owner || data.binding + '.json' !== name) continue
        const item = s.all<Item>(
          'SELECT * FROM items WHERE project=? AND id=?',
          data.project,
          data.task,
        )[0]
        if (!item || !validBinding(item) || prompt(item) !== data.context)
          rmSync(file, { force: true })
      } catch {
        void v.window.showWarningMessage(
          'Sohbet bağı doğrulanamadı. Bağı kaldırıp tekrar oluşturun.',
        )
      }
    }
  }
  for (const add of [true, false])
    register(add ? 'bind' : 'unbind', async (i) => {
      trusted()
      if (i.kind !== 'task') return
      const session = await v.window.showInputBox({ prompt: 'Yerel Codex oturum kimliği' })
      if (!session?.trim()) return
      const dir = bindings,
        binding = key(i.project, session.trim()),
        path = join(dir, binding + '.json')
      if (existsSync(dir) && !lstatSync(dir).isDirectory()) throw Error('Geçersiz bağ dizini.')
      if (!add) {
        rmSync(path, { force: true })
        return
      }
      if (
        (await v.window.showWarningMessage(
          'Bu oturumdaki yeni mesajlara görev kapsamını ekle?',
          { modal: true, detail: prompt(i) },
          'Bağla',
        )) !== 'Bağla'
      )
        return
      trusted()
      const current = s.get(i.project, i.id)
      if (!validBinding(current) || current.version !== i.version)
        throw Error('Görev kapalı veya değişmiş.')
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(
        path,
        JSON.stringify({ owner, binding, project: i.project, task: i.id, context: prompt(i) }),
        { mode: 0o600, flag: 'wx' },
      )
    })
  register('import', async (i) => {
    const uri = (
      await v.window.showOpenDialog({ filters: { Markdown: ['md', 'txt'] }, canSelectMany: false })
    )?.[0]
    if (!uri) return
    const phases = parsePlan(Buffer.from(await v.workspace.fs.readFile(uri)).toString())
    const preview = phases
      .map(
        (p) =>
          p.name +
          '\n' +
          p.sprints
            .map((sp) => '  ' + sp.name + '\n' + sp.tasks.map((t) => '    • ' + t).join('\n'))
            .join('\n'),
      )
      .join('\n')
    await v.window.showTextDocument(await v.workspace.openTextDocument({ content: preview }), {
      preview: true,
    })
    if (
      (await v.window.showInformationMessage(
        'Önizlemedeki görevler bekliyor olarak eklensin mi?',
        { modal: true, detail: s.get(i.project, i.project).title },
        'İçe aktar',
      )) === 'İçe aktar'
    ) {
      if (!recordImport(s, i.project, 'Markdown', () => importPlan(s, i, phases), key(phases)))
        v.window.showInformationMessage('Bu plan zaten aktarıldı.')
      refresh()
    }
  })
  register('dependencies', async (i) => {
    if (i.kind !== 'task') return
    const ids = s.all<{ prerequisite: string }>(
      'SELECT prerequisite FROM dependencies WHERE task=?',
      i.id,
    )
    const choices = plan(s, i.project)
      .filter((p) => p.kind === 'task' && p.id !== i.id)
      .map((p) => ({
        label: p.title,
        description: p.id,
        picked: ids.some((d) => d.prerequisite === p.id),
      }))
    const selected = await v.window.showQuickPick(choices, {
      canPickMany: true,
      title: 'Ön koşullar',
    })
    if (selected) {
      dependencies(
        s,
        i,
        selected.map((p) => p.description),
      )
      refresh()
    }
  })
  register('complete', async (i) => {
    if (i.kind !== 'task') return
    const path = setting(s, i.id, 'path')
    if (path) trusted()
    const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    const base = path ? await cleanHead(root) : ''
    const target = path ? await git(root, 'branch', '--show-current') : ''
    const reviewed = path ? await managedHead(root, path, setting(s, i.id, 'branch')) : ''
    if (!criteria(i).length) throw Error('Önce kabul kriteri ekleyin.')
    if (setting(s, i.id, 'designBrief')) {
      currentDesign(s, i)
      const run = s.all<{ id: string }>(
        'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
        i.id,
      )[0]
      if (!run) throw Error('Deneme yok.')
      trusted()
      const system = setting(s, i.project, 'system')
      const mode = designMode(s, i.project)
      const prior = JSON.parse(setting(s, i.id, 'findings:' + run.id) || 'null')
      const collect = async () => {
        const dir = path || root
        let diff = ''
        try {
          diff = await git(
            dir,
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            path ? base + '...' + reviewed : 'HEAD',
            '--',
            '.',
          )
          const extra = await git(dir, 'ls-files', '--others', '--exclude-standard', '--', '.')
          if (extra)
            diff +=
              '\n' +
              extra
                .split('\n')
                .map((f) => '+++ b/' + f)
                .join('\n')
        } catch {
          if (!prior)
            throw Error('Görsel kapsam doğrulanamadı. Git farkı veya App Server kaydı gerekli.')
          return prior
        }
        const current = designFindings(diff, system ? JSON.parse(system) : defaults, mode)
        if (prior) {
          current.issues.push(...prior.issues)
          current.files.push(...prior.files)
        }
        return current
      }
      const report = await collect()
      if (report.issues.length) {
        note(s, run.id, report.issues.join(' · '), 'Tasarım denetimi')
        throw Error(report.issues.join(' · '))
      }
      const file = await v.window.showInputBox({
        prompt: 'Görsel denetim JSON raporu · projeye göre yol',
      })
      if (!file) return
      const hash = audit(path || root, file, designMode(s, i.project))
      const choice = await v.window.showWarningMessage(
        'Dokuz görüntüyü ve değişiklikleri kabul et?',
        { modal: true, detail: [file, hash, ...(report?.files || [])].join(' · ') },
        'Kabul et',
        'Reddet',
      )
      if (choice === 'Reddet') {
        const reason = await v.window.showInputBox({ prompt: 'Görsel ret gerekçesi' })
        if (reason?.trim()) {
          set(s, i.id, 'visual:' + run.id, '')
          note(s, run.id, reason, 'Görsel ret')
          refresh()
        }
        return
      }
      if (choice !== 'Kabul et') return
      currentDesign(s, i)
      if (report.hash !== (await collect()).hash) throw Error('Görsel kapsam değişti.')
      if (hash !== audit(path || root, file, designMode(s, i.project)))
        throw Error('Rapor değişti.')
      set(s, i.id, 'visual:' + run.id, signature(s, i))
      set(s, i.id, 'audit:' + run.id, JSON.stringify({ file, hash }))
    }
    const checks = s.all<{ name: string; duration: number }>(
      'SELECT name,duration FROM checks WHERE passed=1 AND run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)',
      i.id,
    )
    const draft = checks.map((c) => c.name + ' geçti · ' + c.duration + ' ms').join(' · ')
    const evidence: string[] = []
    for (const prompt of criteria(i)) {
      const text = await v.window.showInputBox({
        prompt,
        value: draft,
        placeHolder: 'Doğrulama kanıtı',
      })
      if (text === undefined) return
      evidence.push(text)
    }
    if (path && ((await cleanHead(path)) !== reviewed || (await cleanHead(root)) !== base))
      throw Error('İnceleme sırasında görev dalı değişti.')
    if (
      s.all(
        "SELECT 1 FROM runs WHERE task=? AND source='MCP' AND id=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)",
        i.id,
        i.id,
      ).length
    ) {
      if (i.status !== 'review') throw Error('Önce MCP inceleme göndermeli.')
      if (
        (await v.window.showWarningMessage(
          'Görevi kanıtlarıyla kabul ediyor musunuz?',
          { modal: true, detail: [i.title, ...evidence].join('\n') },
          'Kabul et',
        )) !== 'Kabul et'
      )
        return
      permitted(s, i.id, 'accept', () => finish(s, i, 'done', evidence))
    } else finish(s, i, 'done', evidence)
    if (reviewed && s.get(i.project, i.id).status === 'done') {
      set(s, i.id, 'reviewTarget', target)
      const latest = s.all<{ id: string }>(
        'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
        i.id,
      )[0]
      note(s, latest.id, reviewed + ' → ' + target + ' ' + base, 'Git kabulü')
      set(s, i.id, 'reviewBase', base)
      set(s, i.id, 'reviewed', reviewed)
    }
    refresh()
  })
  register('start', (i) => {
    start(s, i, 'Yerel')
    refresh()
  })
}
