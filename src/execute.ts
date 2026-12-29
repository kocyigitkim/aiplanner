import { linkLifecycle } from './activity'
import { defaults, designFindings } from './standards'
import { designMode, taskDesign } from './design'
import { alternative, rejectedModel, plannerModel } from './model'
import { reserve, guard, setting, set } from './studio'
import { checkpoint, isolate } from './git'
import { ready } from './tasks'
import { mode, setup } from './workflow'
import * as v from 'vscode'
import { Store, Item } from './store'
import { Server, Live, record } from './server'
import { Register, executable, trusted } from './observe'
import { active, start, finish, Run, plan, note } from './tasks'
import { prompt } from './manage'
import { queue, save, next, Queue, pause, decide, Decision } from './queue'

export function execute(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  refresh: () => void,
  show: (i: Item) => void,
  stream?: (i: Item, live: Live) => void,
) {
  setup(s)
  const sessions = new Map<string, Server>(),
    data = new Map<string, Live>()
  let pending = false,
    closed = false,
    playing: Item | undefined
  let timerRefresh: NodeJS.Timeout | undefined
  const stop = (sprint: Item) => {
    if (playing?.id === sprint.id) playing = undefined
    pause(s, sprint)
    if (!closed) refresh()
  }
  function connect(i: Item, run: Run) {
    trusted()
    const cwd =
      setting(s, i.id, 'path') ||
      s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    if (
      !v.workspace.workspaceFolders?.some(
        (f) => f.uri.scheme === 'file' && s.project(f.uri.fsPath, f.name).id === i.project,
      )
    )
      throw Error('Proje kapalı.')
    const seconds =
      v.workspace.getConfiguration?.('planManager').get<number>('approvalTimeoutSeconds', 0) ?? 0
    const live = new Live()
    live.runId = run.id
    live.connecting = true
    if (data.size >= 10) data.delete(data.keys().next().value!)
    data.set(i.id, live)
    const server: Server = new Server(
      executable('codex'),
      cwd,
      (method, p) => {
        if (closed || !run.session || p.threadId !== run.session) return
        if (method === 'turn/started' && !run.turn) {
          run.turn = p.turn.id
          s.run('UPDATE runs SET turn=? WHERE id=?', run.turn, run.id)
          note(s, run.id, 'Tur başladı', 'Codex')
        }
        if (!record(s, run, live, method, p)) return
        if (method === 'turn/completed') {
          if (setting(s, i.id, 'designBrief') && live.diff) {
            const rules = setting(s, i.project, 'system')
            const report = designFindings(
              live.diff,
              rules ? JSON.parse(rules) : defaults,
              designMode(s, i.project),
            )
            set(s, i.id, 'findings:' + run.id, JSON.stringify(report))
            if (report.issues.length || report.review)
              note(s, run.id, [...report.issues, ...report.files].join(' · '), 'Tasarım denetimi')
          }
          const result =
            p.turn.status === 'interrupted'
              ? 'cancelled'
              : live.denied
                ? 'blocked'
                : p.turn.status !== 'completed' || live.failed
                  ? 'failed'
                  : 'review'
          if (active(s, i)?.id === run.id) {
            const saved = finish(s, s.get(i.project, i.id), result)
            if (saved.status === 'failed' && playing) stop(playing)
          }
          sessions.delete(i.id)
          server.close()
          if (
            result === 'failed' &&
            rejectedModel(p.turn.error?.message) &&
            !playing &&
            !setting(s, i.id, 'branch')
          ) {
            const failed = s.get(i.project, i.id)
            void alternative()
              .then((next) => {
                if (next && !closed && s.get(i.project, i.id).version === failed.version)
                  return launch(failed, false, next)
              })
              .catch((e) => v.window.showErrorMessage(String(e)))
          }
          if (result !== 'review' && playing) stop(playing)
        }
        if (
          stream &&
          (method.endsWith('/delta') || method.endsWith('/outputDelta')) &&
          (live.output || live.preview || live.commands)
        ) {
          stream(i, live)
          return
        }
        if (!timerRefresh)
          timerRefresh = setTimeout(() => {
            timerRefresh = undefined
            if (!closed) refresh()
          }, 80)
      },
      async (method, p, signal) => {
        const current = () =>
          !closed &&
          !signal.aborted &&
          v.workspace.isTrusted &&
          !!run.turn &&
          p.threadId === run.session &&
          p.turnId === run.turn &&
          sessions.get(i.id) === server &&
          active(s, i)?.id === run.id
        if (!current()) return false
        const detail = [
          i.title,
          p.cwd ?? p.grantRoot ?? cwd,
          p.reason,
          p.command,
          ...(live.changes.get(p.itemId) ?? []),
          p.itemId,
          seconds > 0
            ? `${seconds} saniye içinde yanıt verilmezse istek reddedilir.`
            : 'Kararınız bekleniyor. Pencereyi kapatırsanız istek reddedilir.',
        ]
          .filter(Boolean)
          .join('\n')
        live.pendingApprovals++
        refresh()
        const clear = () => {
          live.pendingApprovals--
          if (!closed && sessions.get(i.id) === server) refresh()
        }
        signal.addEventListener('abort', clear, { once: true })
        try {
          const answer = await v.window.showWarningMessage(
            method.includes('fileChange') ? 'Dosya değişikliğine izin ver?' : 'Komuta izin ver?',
            { modal: true, detail },
            'Bir kez izin ver',
          )
          return answer === 'Bir kez izin ver' && current()
        } finally {
          signal.removeEventListener('abort', clear)
          if (!signal.aborted) clear()
        }
      },
      () => {
        live.connected = false
        live.connecting = false
        if (closed || sessions.get(i.id) !== server) return
        sessions.delete(i.id)
        if (playing) stop(playing)
        if (active(s, i)?.id === run.id)
          note(s, run.id, 'Bağlantı kesildi. Durumu tekrar okuyun.', 'Bağlantı')
        refresh()
      },
      (reason) => {
        if (closed || sessions.get(i.id) !== server) return
        live.denied = true
        note(
          s,
          run.id,
          reason === 'timeout' ? 'İzin süresi doldu. İstek reddedildi.' : 'İstek reddedildi.',
          'İzin',
        )
        if (playing) stop(playing)
        refresh()
      },
      seconds * 1000,
    )
    sessions.set(i.id, server)
    return server
  }
  async function launch(i: Item, isolated = false, override?: string) {
    trusted()
    if (i.kind !== 'task' || pending || (!isolated && (sessions.size || preparing)) || active(s, i))
      throw Error('Başka bir çalışma var veya görev seçilmedi.')
    if (mode(s, i.project) === 'Planlama')
      throw Error('Önce geliştirme veya otomatik pilot modunu seçin.')
    guard(s, i)
    const run = reserve(s, i, () => start(s, i, 'App Server'))
    pending = true
    let server: Server | undefined
    try {
      server = connect(i, run)
      show(i)
      refresh()
      await server.init()
      const model = override ?? plannerModel()
      if (model) note(s, run.id, model, 'Model')
      run.session = await server.thread(undefined, undefined, model)
      s.run('UPDATE runs SET session=? WHERE id=?', run.session, run.id)
      const title = [
        s.get(i.project, i.project).title,
        s.get(i.project, i.parent!).title.split(' — ')[0],
        i.title,
      ].join(' · ')
      void server
        .request('thread/name/set', { threadId: run.session, name: title.slice(0, 160) })
        .catch(() => {})
      const turn = await server.turn(
        run.session,
        prompt(i) +
          taskDesign(s, i) +
          (setting(s, i.project, 'memory')
            ? '\nProje notu · ' + setting(s, i.project, 'memory')
            : '') +
          (mode(s, i.project) === 'Otomatik pilot'
            ? '\nDeğişikliklerden sonra ilgili testleri çalıştır, sonuçları ve kabul kanıtlarını özetle.'
            : '') +
          '\nÇok adımlı işlerde update_plan ile planı paylaş ve her adımdan sonra güncelle.',
      )
      run.turn = turn
      s.run('UPDATE runs SET turn=? WHERE id=?', turn, run.id)
      linkLifecycle(s, i.project, run.id, run.session, turn)
    } catch (e) {
      if (!closed && !run.session && active(s, i)?.id === run.id)
        finish(s, s.get(i.project, i.id), 'failed')
      server?.close()
      if (!closed) refresh()
      throw e
    } finally {
      pending = false
    }
  }
  let preparing = false
  register('parallel', async (sprint) => {
    trusted()
    if (
      sprint.kind !== 'sprint' ||
      playing ||
      pending ||
      sessions.size ||
      preparing ||
      mode(s, sprint.project) === 'Planlama'
    )
      throw Error('Boş bir geliştirme oturumunda sprint seçin.')
    const candidates = plan(s, sprint.project).filter(
      (i) =>
        i.parent === sprint.id &&
        i.status === 'pending' &&
        ready(s, i.id) &&
        !setting(s, i.id, 'path'),
    )
    const picks = await v.window.showQuickPick(
      candidates.map((i) => ({ label: i.title, i })),
      {
        canPickMany: true,
        placeHolder: '2–4 bağımsız görev seçin · ayrı Codex oturumları model kullanır',
      },
    )
    if (!picks) return
    if (picks.length < 2 || picks.length > 4) throw Error('2–4 görev seçin.')
    const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', sprint.project)[0]
      .root
    if (!ctx.globalStorageUri || preparing || playing || pending || sessions.size)
      throw Error('Oturum değişti.')
    preparing = true
    try {
      trusted()
      for (const { i } of picks) guard(s, i)
      const cp = await checkpoint(root)
      set(s, sprint.project, 'checkpoint', cp.ref)
      for (const { i } of picks) {
        if (closed || playing || pending || s.get(i.project, i.id).version !== i.version)
          throw Error('Görev veya kuyruk değişti.')
        const branch = await isolate(root, ctx.globalStorageUri.fsPath, i.id, cp.head)
        set(s, i.id, 'path', branch.path)
        set(s, i.id, 'branch', branch.branch)
        await launch(i, true)
      }
    } finally {
      preparing = false
      refresh()
    }
  })
  register('develop', launch)
  register('repair', async (i) => {
    if (i.status !== 'failed') throw Error('Başarısız görev gerekli.')
    const failed = s.all<{ name: string }>(
      'SELECT name FROM checks WHERE passed=0 AND run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)',
      i.id,
    )
    const errors = s.all<{ tool: string; exitCode: number }>(
      'SELECT tool,exitCode FROM activity WHERE run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1) AND exitCode!=0 ORDER BY started DESC LIMIT 5',
      i.id,
    )
    await launch({
      ...i,
      description:
        i.description +
        '\nÖnceki denemenin hatasını incele, düzelt ve ilgili testleri yeniden çalıştır. Başarısız test adları ' +
        JSON.stringify(failed.map((c) => c.name)) +
        '\nÖnceki araç çıkışları ' +
        JSON.stringify(errors),
    })
  })
  register('reconnect', async (i) => {
    const run = active(s, i)
    if (preparing || run?.source !== 'App Server' || !run.session || sessions.size)
      throw Error('Bağlantısı kesilmiş bir çalışma seçin.')
    const server = connect(i, run)
    try {
      refresh()
      await server.init()
      const { thread } = await server.read(run.session)
      const turn = run.turn
        ? thread.turns.find((x: any) => x.id === run.turn)
        : thread.turns.length === 1
          ? thread.turns[0]
          : undefined
      if (!turn) throw Error('Tur doğrulanamadı. Yeniden çalıştırılmadı.')
      if (!run.turn) {
        run.turn = turn.id
        s.run('UPDATE runs SET turn=? WHERE id=?', run.turn, run.id)
      }
      const live = data.get(i.id)!
      for (const item of turn.items ?? [])
        record(s, run, live, item.status === 'inProgress' ? 'item/started' : 'item/completed', {
          threadId: run.session,
          turnId: run.turn,
          item,
        })
      live.connecting = false
      if (turn.status === 'inProgress') {
        await server.thread(run.session, turn.id)
        live.connected = sessions.get(i.id) === server
      } else {
        finish(
          s,
          i,
          turn.status === 'completed'
            ? live.denied
              ? 'blocked'
              : live.failed
                ? 'failed'
                : 'review'
            : turn.status === 'interrupted'
              ? 'cancelled'
              : 'failed',
        )
        sessions.delete(i.id)
        server.close()
      }
      refresh()
    } catch (e) {
      server.close()
      throw e
    }
  })
  for (const steer of [true, false])
    register(steer ? 'steer' : 'interrupt', async (i) => {
      trusted()
      const run = active(s, i),
        server = sessions.get(i.id)
      if (!run?.turn || !run.session || !server) throw Error('Aktif tur yok.')
      if (!steer) return server.interrupt(run.session, run.turn)
      const text = await v.window.showInputBox({ prompt: 'Aktif tura yönlendirme gönder' })
      if (text) await server.steer(run.session, run.turn, text)
    })
  register('queue', async (i) => {
    trusted()
    if (preparing || i.kind !== 'sprint' || playing || pending || sessions.size)
      throw Error('Bir sprint seçin ve mevcut kuyruğu duraklatın.')
    const scope = plan(s, i.project).filter((t) => t.parent === i.id && t.status !== 'done')
    if (!scope.length) return
    if (
      (await v.window.showWarningMessage(
        'Sprinti sırayla çalıştır?',
        { modal: true, detail: scope.map((t) => t.title).join('\n') },
        'Başlat',
      )) !== 'Başlat'
    )
      return
    if (playing || pending || sessions.size) throw Error('Başka bir çalışma başladı.')
    if (mode(s, i.project) === 'Planlama') throw Error('Planlama modunda sprint başlatılamaz.')
    save(s, { sprint: i.id, state: 'running', tasks: scope.map((t) => t.id) })
    playing = i
    refresh()
  })
  register('pause', stop)
  register('resume', async (i) => {
    trusted()
    let q = queue(s, i)
    if (!q || ['cancelled', 'done'].includes(q.state) || playing || sessions.size || pending)
      throw Error('Bekleyen kuyruğu seçin.')
    if (q.state === 'running') {
      pause(s, i)
      q.state = 'paused'
    }
    const tasks = q.tasks.map((id) => s.get(i.project, id))
    const uncertain = tasks.find((t) => active(s, t))
    if (uncertain)
      throw Error('Açık denemeyi önce yeniden bağlayın veya durdurun · ' + uncertain.title)
    if (tasks.some((t) => t.parent !== i.id || t.archived)) throw Error('Kuyruk kapsamı değişti.')
    const failed = tasks.find((t) => ['failed', 'blocked', 'cancelled'].includes(t.status))
    if (failed) {
      const choice = await v.window.showQuickPick(['Yeniden dene', 'Atla', 'Kuyruğu iptal et'], {
        title: failed.title,
      })
      if (!choice) return
      q = decide(s, i, failed, choice as Decision)
      refresh()
      if (q.state === 'cancelled') return
    }
    if (playing || sessions.size || pending) throw Error('Başka bir çalışma başladı.')
    q.state = 'running'
    save(s, q)
    playing = i
    refresh()
  })
  const timer = setInterval(async () => {
    const i = playing
    if (!i || pending || sessions.size) return
    try {
      const q: Queue | undefined = queue(s, i)
      if (!q || q.state !== 'running') {
        playing = undefined
        refresh()
        return
      }
      const task = next(s, i, q)
      if (task) await launch(task)
      else {
        playing = undefined
        refresh()
        v.window.showInformationMessage(
          queue(s, i)?.state === 'done'
            ? 'Kuyruk tamamlandı.'
            : 'Kuyruk bekliyor. Kabul kanıtını ve ön koşulları kontrol edip sürdürün.',
        )
      }
    } catch (e) {
      if (!closed) {
        stop(i)
        v.window.showErrorMessage(String(e))
      }
    }
  }, 1500)
  ctx.subscriptions.push({
    dispose: () => {
      closed = true
      if (playing) pause(s, playing)
      clearInterval(timer)
      clearTimeout(timerRefresh)
      for (const server of sessions.values()) server.close()
    },
  })
  return data
}
