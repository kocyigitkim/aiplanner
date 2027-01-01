import { tr as displayText } from './i18n'
import * as v from 'vscode'
import type { Store, Item } from './store'
import { releasePreview, github, repositoryId, syncLinks, Snapshot, linkURL } from './githubLinks'
export async function githubReport(
  context: v.ExtensionContext,
  s: Store,
  i: Item,
  mode = 'links',
  input: (options: v.InputBoxOptions) => Thenable<string | undefined> = (options) =>
    v.window.showInputBox(options),
) {
  if (!v.workspace.isTrusted) throw Error('Open a trusted project.')
  const repo = (await input({ prompt: displayText('Enter the GitHub repository. Use owner/name.') }))?.trim()
  if (!repo) return
  const token = await input({
    prompt:
      displayText('Enter a read-only token for this repository. Leave this field empty for public access.'),
    password: true,
    ignoreFocusOut: true,
  })
  if (token === undefined) return
  const client = github(repo, token),
    id = await repositoryId(client),
    key = 'github:' + i.project + ':' + id
  const items = s.list(i.project),
    titles = new Map(items.map((t) => [t.id, t.title]))
  if (mode === 'release') {
    const base = await input({ prompt: displayText('Enter a base tag or commit ID.') })
    if (base === undefined) return
    const head = await input({
      prompt: displayText('Enter the full commit ID for the release.'),
    })
    if (!head) return
    const { snapshot } = await syncLinks(client, id, items)
    const records = activeMemory(s, i.project)
    const deps = s.all<{ task: string; prerequisite: string }>(
      'SELECT task,prerequisite FROM dependencies JOIN items ON items.id=task WHERE items.project=?',
      i.project,
    )
    const lines = await releasePreview(
      client,
      snapshot,
      items,
      base.trim(),
      head.trim(),
      deps,
      (t) => taskProof(s, t, records),
    )
    await v.window.showTextDocument(
      await v.workspace.openTextDocument({ language: 'plaintext', content: lines.join('\n') }),
    )
    return
  }
  if (mode === 'checks') {
    const cache = context.workspaceState.get<Snapshot>(key)
    const choices =
      cache?.id === id
        ? cache.links
            .filter((l) => l.sha && titles.has(l.task))
            .map((link) => ({
              label: titles.get(link.task)!,
              description: link.kind + ' · ' + link.ref,
              link,
            }))
        : []
    const choice = choices.length
      ? await v.window.showQuickPick(
          [...choices, { label: 'Enter a commit ID', link: undefined }],
          { title: displayText('Select a task revision') },
        )
      : { link: undefined }
    if (!choice) return
    const link = choice.link
    if (!link) {
      const sha = (
        await input({ prompt: displayText('Enter the full commit ID to check without a task link.') })
      )
        ?.trim()
        .toLowerCase()
      if (sha === undefined) return
      if (!shaPattern.test(sha)) throw Error('Enter the full commit ID.')
      const checks = await readChecks(client, id, sha)
      const lines = [repo + ' · ' + sha, 'No task selected.', ...checkLines(checks, id, sha)]
      await v.window.showTextDocument(
        await v.workspace.openTextDocument({ language: 'plaintext', content: lines.join('\n') }),
      )
      return
    }
    const task = items.find((t) => t.id === link.task)!
    const checks = await readChecks(client, id, link.sha!)
    const head =
      link.kind === 'Pull request'
        ? (await client.get('/pulls/' + Number(link.ref))).body.head.sha
        : link.sha!
    const saved = taskProof(s, task, activeMemory(s, i.project))
    const lines = [
      task.title,
      repo + ' · ' + head,
      'Task proof · ' + (saved.sha || 'Unavailable'),
      'CI checks for ' + link.sha,
      ...checkLines(checks, id, head, saved),
    ]
    if (head !== link.sha) lines.push('The pull request changed. Read GitHub links again.')
    await v.window.showTextDocument(
      await v.workspace.openTextDocument({ language: 'plaintext', content: lines.join('\n') }),
    )
    return
  }
  const { snapshot, stale } = await syncLinks(
    client,
    id,
    items,
    context.workspaceState.get<Snapshot>(key),
  )
  if (!stale) await context.workspaceState.update(key, snapshot)
  const lines = [
    repo + ' · ' + id + ' · ' + snapshot.date,
    stale ? 'Request limit reached. Check the saved data.' : 'GitHub links',
    ...linkSummary(snapshot),
  ]
  for (const link of snapshot.links) {
    lines.push((titles.get(link.task) ?? link.task) + ' · ' + linkURL(repo, link))
    for (const dep of link.blockedBy) lines.push('  Requires ' + (titles.get(dep) ?? dep))
  }
  await v.window.showTextDocument(
    await v.workspace.openTextDocument({ language: 'plaintext', content: lines.join('\n') }),
  )
}

import { linkSummary, checkLines, readChecks, shaPattern } from './githubLinks'
import { activeMemory } from './memoryImpact'
import { criteria, proof } from './tasks'

function taskProof(s: Store, item: Item, records: ReturnType<typeof activeMemory>) {
  const required = criteria(item)
  const latest = s.all<{ id: string }>(
    'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
    item.id,
  )[0]
  const row = records.find(
    (r) =>
      r.task === item.id &&
      r.run === latest?.id &&
      r.id === 'run-' + r.run &&
      r.state !== 'Outdated' &&
      s.all("SELECT 1 FROM runs WHERE id=? AND task=? AND result='done'", r.run, item.id).length,
  )
  const saved = row ? proof(s, item, row.run) : {}
  const sha = row?.evidence.find((e) => /^Git head · [a-f0-9]{40}$/.test(e))?.split(' · ')[1] ?? ''
  return {
    sha,
    criteria: item.status === 'done' ? required.filter((c) => saved[c]) : [],
    missing: !required.length || required.some((c) => !saved[c]) || item.status !== 'done',
  }
}
