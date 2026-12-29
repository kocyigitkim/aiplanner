import * as v from 'vscode'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { release, homedir } from 'node:os'
import { join, delimiter, isAbsolute } from 'node:path'
import { existsSync, watch, FSWatcher } from 'node:fs'
import { Store, Item, statuses } from './store'
import { preview, events, readLog } from './hooks'
import { ingest, assign, importSteps, Step } from './activity'
import { Server } from './server'

export const home = process.env.CODEX_HOME || join(homedir(), '.codex')
export function executable(name: string) {
  // Use the IDE's CLI and model catalog together when both are available.
  if (name === 'codex' && process.platform === 'darwin' && process.arch === 'arm64') {
    const base = v.extensions.getExtension('openai.chatgpt')?.extensionPath
    const file = base && join(base, 'bin', 'macos-aarch64', 'codex')
    if (file && existsSync(file)) return file
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const file = join(dir, name)
    if (existsSync(file)) return file
  }
  if (name === 'claude') {
    const file = join(
      homedir(),
      '.local',
      'bin',
      process.platform === 'win32' ? 'claude.exe' : 'claude',
    )
    if (existsSync(file)) return file
  }
  throw Error(name + ' PATH içinde bulunamadı.')
}
export function trusted() {
  if (!v.workspace.isTrusted) throw Error('Çalışma alanı güveni gerekli.')
}
export type Register = (id: string, fn: (i: Item) => unknown) => void
export function observe(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  refresh: () => void,
) {
  const script = ctx.asAbsolutePath('media/capture.cjs')
  const log = join(home, 'plan-manager', 'events.jsonl')
  for (const install of [true, false])
    register(install ? 'installHooks' : 'removeHooks', async () => {
      trusted()
      const p = preview(home, script, executable('node'), install)
      const action = install ? 'Kur' : 'Kaldır'
      const detail = [
        p.path,
        p.command,
        events.join(', '),
        'Mevcut kayıt sayısı ' + p.count,
        'Aynı CODEX_HOME kullanan tüm oturumlar etkilenir. Plan metni, dosya adları ve oturum bilgileri yerelde tutulur. Kaldırma günlüğü silmez.',
      ].join('\n\n')
      if (
        (await v.window.showWarningMessage(
          'Codex hook kayıtları değişecek.',
          { modal: true, detail },
          action,
        )) !== action
      )
        return
      p.apply()
      v.window.showInformationMessage(
        install
          ? 'Kayıtlar yazıldı. /hooks üzerinden inceleyin ve yeni sohbet açın.'
          : 'Plan Manager kayıtları kaldırıldı.',
      )
    })
  register('diagnose', async (i) => {
    const p = preview(home, script, executable('node'), false)
    const last = s.all<{ t: number }>(
      "SELECT max(coalesce(ended,started)) t FROM activity WHERE source='Hook' AND project=?",
      i.project,
    )[0].t
    const version = async (name: string) => {
      try {
        const mac = name === 'macOS'
        if (!mac && !v.workspace.isTrusted) return 'bilinmiyor'
        return (
          await promisify(execFile)(
            mac ? '/usr/bin/sw_vers' : executable(name),
            mac ? ['-productVersion'] : ['--version'],
            { timeout: 3000 },
          )
        ).stdout
          .trim()
          .slice(0, 80)
      } catch {
        return 'bilinmiyor'
      }
    }
    const [os, node, cli] = await Promise.all([
      process.platform === 'darwin'
        ? version('macOS').then((x) => 'macOS ' + x)
        : process.platform + ' ' + release(),
      version('node'),
      version('codex'),
    ])
    let summary = 'Çalışma alanı güveni olmadan CLI sorgulanmadı.'
    const lines = [
      'Betik ' + (p.script ? 'eşleşiyor' : 'eksik veya farklı'),
      'hooks.json · ' + p.count + '/' + events.length,
    ]
    if (v.workspace.isTrusted) {
      let server: Server | undefined
      try {
        const cwd = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0]
          .root
        server = new Server(
          executable('codex'),
          cwd,
          () => {},
          async () => false,
          () => {},
        )
        await server.init()
        const state = await server.hookStatus(p.command)
        const missing = events.filter(
          (e) => !state.events.some((name: string) => name.toLowerCase() === e.toLowerCase()),
        )
        lines.push(
          `CLI · Kurulu ${state.installed} · Ayarlarda etkin ${state.enabled} · Devre dışı ${state.installed - state.enabled}`,
          `Güvenilen ve çalışabilir (Active) ${state.trusted} · Onaysız ${state.untrusted} · Değişmiş ${state.modified} · Bilinmeyen ${state.unknown}`,
        )
        if (missing.length) lines.push('Eksik olaylar · ' + missing.join(', '))
        summary = !p.script
          ? 'Hook betiği eksik veya farklı.'
          : missing.length || p.count !== events.length || state.installed !== events.length
            ? 'Hook kayıtları eksik veya farklı.'
            : state.enabled !== state.installed
              ? 'Devre dışı hook var.'
              : state.modified
                ? 'Değişen hookları inceleyin.'
                : state.untrusted
                  ? 'Hook güven onayı bekleniyor.'
                  : state.unknown
                    ? 'Hook güven durumu belirsiz.'
                    : 'Tüm Plan Manager hookları etkin ve güvenilir.'
        if (state.untrusted || state.modified)
          lines.push(
            'Codex /hooks ekranında plan-manager/capture.cjs komutunu inceleyin. Onaydan sonra yeni oturum açıp tanıyı tekrarlayın.',
          )
      } catch {
        summary = 'Codex CLI güven durumu okunamadı.'
      } finally {
        server?.close()
      }
    }
    lines.push(
      'Projedeki son olay · ' + (last ? new Date(last).toLocaleString('tr-TR') : 'yok'),
      [os, 'VS Code ' + v.version, 'Node ' + node, 'CLI ' + cli].join(' · '),
    )
    await v.window.showInformationMessage(summary, { modal: true, detail: lines.join('\n') })
  })
  type Row = {
    session: string
    turn: string
    tool: string
    summary: string
    t: number
    result: string
    project: string
  }
  function recent(i: Item, where: string) {
    return s.all<Row>(
      `SELECT *,coalesce(ended,started) t FROM activity WHERE (project=? OR project IS NULL) AND ${where} ORDER BY t DESC LIMIT 200`,
      i.project,
    )
  }
  register('unassigned', (i) =>
    v.window.showQuickPick(
      recent(i, 'run IS NULL').map((r) => ({
        label: r.project ? r.tool : 'Proje belirsiz · ' + r.tool,
        description: new Date(r.t).toLocaleString('tr-TR'),
        detail: r.project ? [r.session, r.turn, r.result].filter(Boolean).join(' · ') : 'Atanmamış',
      })),
      { title: 'Atanmamış olaylar' },
    ),
  )
  register('assign', async (i) => {
    const rows = recent(i, 'run IS NULL AND session IS NOT NULL AND turn IS NOT NULL').filter(
      (r) => r.project,
    )
    const choice = await v.window.showQuickPick(
      rows.map((r) => ({
        label: r.tool + ' · ' + new Date(r.t).toLocaleString('tr-TR'),
        description: r.session + ' / ' + r.turn,
        r,
      })),
      { title: 'Bu turun tüm olaylarını göreve bağla' },
    )
    if (choice) {
      assign(s, i, choice.r.session, choice.r.turn)
      refresh()
    }
  })
  register('steps', async (i) => {
    const rows = recent(i, "tool='update_plan' AND summary!=''").filter((r) => r.project)
    const pick = await v.window.showQuickPick(
      rows.map((r) => ({ label: new Date(r.t).toLocaleString('tr-TR'), description: r.turn, r })),
      { title: 'Plan güncellemesini seçin' },
    )
    if (!pick) return
    const steps: Step[] = JSON.parse(pick.r.summary)
    const choices = new Map<string, string>()
    for (const p of steps) {
      const matches = s
        .list(i.project)
        .filter((t) => t.parent === i.id && t.title === p.step.trim())
      if (matches.length < 2) continue
      const selected = await v.window.showQuickPick(
        matches.map((t) => ({ label: t.title, detail: t.description, description: t.id })),
        { title: 'Eşleşecek görevi seçin' },
      )
      if (!selected) return
      choices.set(p.step.trim(), selected.description)
    }
    const detail =
      'Tamamlanan adımlar kanıt eklenene kadar incelemede kalır.\n' +
      steps.map((p) => statuses[p.status] + ' · ' + p.step).join('\n')
    if (
      (await v.window.showInformationMessage(
        i.title + ' içindeki eşleşen adımları güncelle?',
        { modal: true, detail },
        'Uygula',
      )) === 'Uygula'
    ) {
      importSteps(s, i, steps, choices)
      refresh()
    }
  })
  let lastError = ''
  let watcher: FSWatcher | undefined, burst: NodeJS.Timeout | undefined
  function readEvents() {
    if (!v.workspace.isTrusted || !v.workspace.workspaceFolders?.length) return
    try {
      if (!watcher && existsSync(join(home, 'plan-manager'))) {
        try {
          watcher = watch(join(home, 'plan-manager'), (_event, name) => {
            if ((!name || name.startsWith('events.jsonl')) && !burst)
              burst = setTimeout(() => {
                burst = undefined
                readEvents()
              }, 50)
          })
          watcher.on('error', () => {
            watcher?.close()
            watcher = undefined
          })
        } catch {
          /* Polling remains available on file systems without native notifications. */
        }
      }
      const read = (path: string) => readLog(s, path, (e) => ingest(s, e))
      if (read(log + '.1') + read(log) > 0) refresh()
      lastError = ''
    } catch (error) {
      if (String(error) !== lastError) {
        lastError = String(error)
        v.window.showWarningMessage(lastError)
      }
    }
  }
  const timer = setInterval(readEvents, 1200)
  readEvents()
  ctx.subscriptions.push({
    dispose: () => {
      watcher?.close()
      clearTimeout(burst)
      clearInterval(timer)
    },
  })
}
