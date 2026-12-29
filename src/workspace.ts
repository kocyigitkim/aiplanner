import {
  rules,
  designMode,
  selected,
  skillNames,
  policy,
  guidance,
  parseDesign,
  designPrompt,
} from './design'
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
  register('navigator', async (i) => {
    const rows = plan(s, i.project)
    const pick = await v.window.showQuickPick(
      [
        ...['generate', 'memory', 'checkpoint']
          .map((action, n) => ({
            label: ['AI planı üret', 'Proje hafızası', 'Git kontrol noktası'][n],
            action,
          }))
          .filter((x) => v.workspace.isTrusted || x.action === 'memory'),
        ...rows.map((item) => ({
          label: item.title,
          description: item.kind === 'task' ? statuses[item.status] : item.kind,
          item,
        })),
      ],
      { placeHolder: 'Görev, sprint veya komut ara', matchOnDescription: true },
    )
    if (pick)
      if ('item' in pick) show(pick.item)
      else await v.commands.executeCommand('pm.' + pick.action, i)
  })
  register('memory', async (i) => {
    const value = await v.window.showInputBox({
      value: setting(s, i.project, 'memory'),
      prompt:
        'Proje notu yeni App Server görevlerine ve plan üretimine gönderilir. Gizli bilgi girmeyin.',
    })
    if (value !== undefined) {
      set(s, i.project, 'memory', value.trim())
      refresh(i.project)
    }
  })
  register('budget', async (i) => {
    if (!['sprint', 'task'].includes(i.kind)) throw Error('Görev veya sprint seçin.')
    const value = await v.window.showInputBox({
      value: setting(s, i.id, 'tokens') || '0',
      prompt: 'Bildirilen token sınırı · 0 sınırsız. Yeni App Server başlangıçlarını sınırlar.',
      validateInput: (x) => (/^\d{1,12}$/.test(x) ? null : 'Pozitif tam sayı veya 0 girin.'),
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
        (await v.window.showWarningMessage(
          'Güncel tasarımı onayla?',
          {
            modal: true,
            detail: [
              policy(s, i.project),
              setting(s, i.id, 'designBrief'),
              JSON.stringify(sources(s, i.project)),
            ].join('\n'),
          },
          'Onayla',
        )) === 'Onayla'
      ) {
        if (s.get(i.project, i.id).version !== i.version) throw Error('Görev değişti.')
        approve(s, i)
        refresh(i.project)
      }
      return
    }
    const mode = await v.window.showQuickPick(
      Object.entries(rules).map(([label, detail]) => ({
        label,
        detail,
        description: label === designMode(s, i.project) ? 'Etkin' : '',
      })),
      { title: 'Proje tasarım modu' },
    )
    if (!mode) return
    const skills = await v.window.showQuickPick(
      skillNames.map((name) => ({ label: name, picked: selected(s, i.project).includes(name) })),
      { canPickMany: true, title: 'Planlama rehberleri · seçilen bölümler modele gönderilir' },
    )
    if (!skills) return
    if (skills.length) guidance(skills.map((x) => x.label))
    const limits = await v.window.showInputBox({
      prompt: 'Korunacak bileşenler, renkler ve ölçüler · gizli bilgi girmeyin',
      value: setting(s, i.project, 'designRules'),
    })
    if (limits === undefined) return
    const old = setting(s, i.project, 'system')
    const edit = await v.window.showQuickPick(
      [
        'Mevcut sistemi koru',
        'Sistemi düzenle',
        ...(setting(s, i.project, 'previousSystem') ? ['Önceki sistemi yükle'] : []),
      ],
      { title: 'Tasarım sistemi' },
    )
    if (!edit) return
    let schema = old
    if (edit === 'Sistemi düzenle') {
      const doc = await v.workspace.openTextDocument({
        language: 'json',
        content: JSON.stringify(old ? JSON.parse(old) : defaults, null, 2),
      })
      await v.window.showTextDocument(doc, { preview: false })
      if (
        (await v.window.showInformationMessage(
          'Bileşen ve referans yolları proje köküne göre olmalı.',
          'Kaydet',
        )) !== 'Kaydet' ||
        doc.isClosed
      )
        return
      schema = system(root(i), doc.getText())
    } else if (edit === 'Önceki sistemi yükle')
      schema = system(root(i), setting(s, i.project, 'previousSystem'))
    transaction(s.db, () => {
      if (old !== schema) {
        set(s, i.project, 'previousSystem', old || JSON.stringify(defaults))
        set(s, i.project, 'system', schema)
      }
      set(s, i.project, 'designMode', mode.label)
      set(s, i.project, 'designSkills', skills.map((x) => x.label).join(',') || 'off')
      set(s, i.project, 'designRules', limits.trim())
    })
    refresh(i.project)
  })
  register('generate', async (i) => {
    trusted()
    const request = await v.window.showInputBox({
      prompt: 'Plan hedefi · Seçilen modelin kullanım ücreti olabilir.',
    })
    if (!request?.trim()) return
    const names = selected(s, i.project)
    const choice = await v.window.showQuickPick(
      [
        ...(names.length
          ? [
              {
                label: 'Plan ve ekran tasarımı',
                description: designMode(s, i.project),
                detail:
                  names.join(' + ') +
                  ' rehberlerinden seçilen bölümler ve tasarım kuralları modele gönderilir.',
                design: true,
              },
            ]
          : []),
        { label: 'Yalnız geliştirme planı', design: false },
      ],
      { title: 'Plan kapsamı' },
    )
    if (!choice) return
    if (choice.design && setting(s, i.project, 'system'))
      system(root(i), setting(s, i.project, 'system'))
    const fingerprint = choice.design ? key(sources(s, i.project)) : ''
    const baseline = policy(s, i.project)
    const provider = await v.window.showQuickPick(providers(root(i)))
    if (!provider) return
    const prompt = choice.design
      ? designPrompt(s, i.project, request, guidance(names))
      : 'Dosyalara dokunma. Türkçe proje planı üret. Yalnız JSON dizisi döndür. En çok 100 görev. after önceki görevlerin sıfır tabanlı indisleri. Şema [{"phase":"Faz 1","sprint":"Sprint 1","title":"Görev","criteria":["ölçülebilir kriter"],"tests":"test planı","minutes":30,"after":[]}]. Proje notu: ' +
        setting(s, i.project, 'memory') +
        '\nHedef: ' +
        request
    const raw = await v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        title: 'Plan hazırlanıyor',
        cancellable: true,
      },
      async (_, token) => {
        const text = await provider.generate(prompt, token)
        return token.isCancellationRequested ? '' : text
      },
    )
    if (!raw) return
    let { rows, brief, components } = choice.design
      ? parseDesign(raw)
      : { rows: parseDraft(raw), brief: '', components: [] }
    for (;;) {
      const matches = duplicates(s, i.project, rows)
      const detail =
        (brief
          ? 'TASARIM ÖNERİSİ · ' + names.join(' + ') + '\n' + baseline + '\n\n' + brief + '\n\n'
          : '') +
        rows
          .map((r, n) =>
            [
              (matches[n] ? '[Eşleşme] ' : '') +
                (n + 1) +
                '. ' +
                r.phase +
                ' / ' +
                r.sprint +
                ' / ' +
                r.title +
                ' · ' +
                r.minutes +
                ' dk',
              ...(choice.design
                ? [
                    r.ui ? 'Arayüz görevi' : 'Teknik görev',
                    'Hedef · ' + r.objective,
                    'Teknik · ' + r.technical,
                  ]
                : []),
              ...r.criteria.map((c) => '  □ ' + c),
              'Test · ' + r.tests,
              'Ön koşul · ' + (r.after.map((x) => x + 1).join(', ') || 'yok'),
            ].join('\n'),
          )
          .join('\n\n')
      const preview = await v.workspace.openTextDocument({ content: detail, language: 'plaintext' })
      await v.window.showTextDocument(preview, { preview: true })
      const action = await v.window.showInformationMessage(
        rows.length + (brief ? ' görevi ve tasarımı onaylıyor musunuz?' : ' görevi projeye ekle?'),
        'Planı ekle',
        'Düzenle',
        ...(brief ? ['Görsel karşılaştır'] : []),
        ...(matches.some(Boolean) ? ['Eşleşenleri atla'] : []),
      )
      if (!action) return
      if (action === 'Görsel karşılaştır') {
        const panel = v.window.createWebviewPanel(
          'pm.designPreview',
          'Tasarım karşılaştırması',
          v.ViewColumn.Beside,
          { enableScripts: false, localResourceRoots: [] },
        )
        panel.webview.html = designPreview(
          setting(s, i.project, 'designBrief') || baseline,
          brief,
          components,
        )
        await new Promise<void>((resolve) => panel.onDidDispose(() => resolve()))
        continue
      }
      if (action === 'Düzenle') {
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
            (await v.window.showInformationMessage(
              'Satırları düzenleyin. Ön koşullarda ref kullanın.',
              'Önizle',
            )) !== 'Önizle'
          )
            return
          try {
            const next = editedDraft(doc.getText())
            if (brief) parseDesign(JSON.stringify({ design: 'ok', wireframe: 'ok', tasks: next }))
            rows = next
            break
          } catch (e) {
            void v.window.showErrorMessage(String(e))
          }
        }
        if (doc.isClosed) return
        continue
      }
      trusted()
      const p = s.get(i.project, i.project)
      if (
        preview.isClosed ||
        preview.getText().replace(/\r\n/g, '\n') !== detail.replace(/\r\n/g, '\n') ||
        (choice.design && fingerprint !== key(sources(s, i.project))) ||
        baseline !== policy(s, i.project) ||
        names.join() !== selected(s, i.project).join()
      )
        throw Error('Önizleme veya tasarım ayarları değişti. Planı tekrar üretin.')
      transaction(s.db, () => {
        if (JSON.stringify(matches) !== JSON.stringify(duplicates(s, i.project, rows)))
          throw Error('Plan değişti.')
        const digest = key('AI', rows, brief)
        if (!s.run('INSERT OR IGNORE INTO imports VALUES(?,?)', p.id, digest).changes)
          throw Error('Bu taslak zaten eklendi.')
        const tasks = recordImport(
          s,
          p.id,
          'AI',
          () => applyDraft(s, p, rows, brief, action === 'Eşleşenleri atla' ? matches : []),
          digest,
        )
        if (brief)
          tasks.forEach((t, j) => {
            if (rows[j].ui && !(action === 'Eşleşenleri atla' && matches[j])) approve(s, t)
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
    void v.window.showInformationMessage('Git kontrol noktası oluşturuldu · ' + cp.ref)
  })
  register('worktree', async (i) => {
    trusted()
    const path = setting(s, i.id, 'path')
    if (!path) return
    const branch = setting(s, i.id, 'branch')
    const action = await v.window.showQuickPick(['Klasörü aç', 'Birleşmiş ağacı kaldır'], {
      title: branch + ' · ' + path,
    })
    if (action === 'Klasörü aç')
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
        throw Error('Ağaç aktif, kirli veya birleşmemiş.')
      await git(root(i), 'merge-base', '--is-ancestor', head, 'HEAD')
    }
    await verify()
    if (
      (await v.window.showWarningMessage(branch, { modal: true, detail: path }, 'Kaldır')) !==
      'Kaldır'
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
    if (i.status !== 'done' || active(s, i)) throw Error('Önce görevi kabul edin.')
    const path = setting(s, i.id, 'path'),
      branch = setting(s, i.id, 'branch')
    if (!path || !branch) throw Error('Görev dalı yok.')
    const info = await mergeInfo(root(i), path, branch)
    if (
      info.target !== setting(s, i.id, 'reviewTarget') ||
      info.base !== setting(s, i.id, 'reviewBase') ||
      info.head !== setting(s, i.id, 'reviewed')
    )
      throw Error('Hedef veya kaynak değişti. Yeni deneme ve kabul gerekli.\n' + info.diff + '')
    if (
      (await v.window.showWarningMessage(
        branch + ' → ' + info.target + ' birleştirilsin mi?',
        { modal: true, detail: info.diff },
        'Birleştir',
      )) !== 'Birleştir'
    )
      return
    trusted()
    const check = await mergeInfo(root(i), path, branch)
    if (
      JSON.stringify(check) !== JSON.stringify(info) ||
      s.get(i.project, i.id).version !== i.version
    )
      throw Error('Dal veya görev değişti.')
    await git(root(i), 'merge', '--no-edit', info.head)
    set(s, i.id, 'merged', info.head)
    refresh(i.project)
  })
}
