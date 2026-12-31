import type { Item } from './store'

export function taskIndex(items: Item[]) {
  const ids = new Map<string, string>()
  for (const item of items.filter((i) => i.kind === 'task' && !i.archived)) {
    ids.set(item.id, item.id)
    const label = /^PM-\d+\b/.exec(item.title)?.[0]
    if (label) ids.set(label, ids.has(label) ? '' : item.id)
  }
  return (text: string) => [
    ...new Set(
      (
        text.match(/(?<![\w-])(?:PM-\d+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?![\w-])/g) ??
        []
      )
        .map((x) => ids.get(x))
        .filter((x): x is string => !!x),
    ),
  ]
}
export class RateLimit extends Error {}
export function github(repo: string, token: string, request = fetch) {
  if (!/^[a-zA-Z0-9_-]+\/[\w.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo))
    throw Error('Enter the owner and repository name.')
  async function get(path: string) {
    let response: Response
    try {
      response = await request('https://api.github.com/repos/' + repo + path, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Accept: 'application/vnd.github+json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
      })
    } catch {
      throw Error('Cannot read GitHub. Check the connection.')
    }
    if (
      response.status === 429 ||
      (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' ||
          response.headers.has('retry-after')))
    )
      throw new RateLimit('GitHub request limit reached.')
    if (!response.ok)
      throw Error('Cannot read the repository. Check the revision and read permissions.')
    try {
      return {
        body: await response.json(),
        next: /rel="next"/.test(response.headers.get('link') ?? ''),
      }
    } catch {
      throw Error('Invalid GitHub response.')
    }
  }
  async function pages(path: string, key?: string) {
    const rows: any[] = []
    for (let page = 1; page <= 500; page++) {
      const { body, next } = await get(
        path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page,
      )
      const items = key ? body[key] : body
      if (!Array.isArray(items)) throw Error('Invalid GitHub page.')
      rows.push(...items)
      if (!next) return rows
    }
    throw Error('The repository exceeds the page limit.')
  }
  return { repo, get, pages }
}
export type Client = ReturnType<typeof github>
type Link = {
  kind: 'Issue' | 'Pull request' | 'Commit'
  ref: string
  task: string
  sha?: string
  blockedBy: string[]
}
export type Snapshot = {
  repo: string
  id: number
  date: string
  links: Link[]
  counts?: { issues: number; pulls: number; commits: number }
}
export async function repositoryId(client: Client) {
  const { body } = await client.get('')
  if (
    !Number.isSafeInteger(body.id) ||
    body.id <= 0 ||
    body.full_name?.toLowerCase() !== client.repo.toLowerCase()
  )
    throw Error('Check the repository name and ID.')
  return body.id as number
}
export const shaPattern = /^[a-f0-9]{40}$/
export async function syncLinks(client: Client, id: number, items: Item[], cached?: Snapshot) {
  const match = taskIndex(items),
    links = new Map<string, Link>()
  function add(link: Link) {
    links.set(JSON.stringify([link.kind, link.ref, link.task]), link)
  }
  try {
    const issues = await client.pages('/issues?state=all')
    for (const issue of issues) {
      if (issue.pull_request || !Number.isSafeInteger(issue.number)) continue
      const tasks = match(issue.title + ' ' + (issue.body ?? ''))
      if (!tasks.length) continue
      const deps = await client.pages('/issues/' + issue.number + '/dependencies/blocked_by')
      const blockedBy = [
        ...new Set(
          deps
            .filter(
              (d) =>
                d.repository_url === 'https://api.github.com/repos/' + client.repo ||
                d.repository?.id === id,
            )
            .flatMap((d) => match(d.title + ' ' + (d.body ?? ''))),
        ),
      ]
      for (const task of tasks) add({ kind: 'Issue', ref: String(issue.number), task, blockedBy })
    }
    const pulls = await client.pages('/pulls?state=all')
    for (const pr of pulls) {
      if (!Number.isSafeInteger(pr.number) || !shaPattern.test(pr.head?.sha)) continue
      for (const task of match(pr.title + ' ' + (pr.body ?? '')))
        add({ kind: 'Pull request', ref: String(pr.number), sha: pr.head.sha, task, blockedBy: [] })
    }
    const commits = await client.pages('/commits')
    for (const c of commits) {
      if (!shaPattern.test(c.sha)) continue
      for (const task of match(String(c.commit.message)))
        add({ kind: 'Commit', ref: c.sha, sha: c.sha, task, blockedBy: [] })
    }
    if ((await repositoryId(client)) !== id) throw Error('The repository changed. Select it again.')
    return {
      snapshot: {
        repo: client.repo,
        id,
        date: new Date().toISOString(),
        links: [...links.values()],
        counts: {
          issues: issues.filter((i) => !i.pull_request).length,
          pulls: pulls.length,
          commits: commits.length,
        },
      },
      stale: false,
    }
  } catch (error) {
    if (error instanceof RateLimit && cached?.id === id && cached.repo === client.repo)
      return { snapshot: cached, stale: true }
    throw error
  }
}
export function linkURL(repo: string, link: Link) {
  return (
    'https://github.com/' +
    repo +
    '/' +
    (link.kind === 'Issue' ? 'issues' : link.kind === 'Commit' ? 'commit' : 'pull') +
    '/' +
    link.ref
  )
}

export type RemoteCheck = {
  repo: number
  sha: string
  id: number
  name: string
  status: 'Pending' | 'Failed' | 'Cancelled' | 'Passed'
  annotations: { path: string; line: number }[]
}
export async function readChecks(client: Client, repo: number, sha: string) {
  if (!shaPattern.test(sha) || (await repositoryId(client)) !== repo)
    throw Error('Check the repository and commit ID.')
  const checks = await checksAt(client, repo, sha)
  if ((await repositoryId(client)) !== repo) throw Error('Select the repository again.')
  return checks
}
async function checksAt(client: Client, repo: number, sha: string) {
  const runs = await client.pages('/commits/' + sha + '/check-runs?filter=all', 'check_runs')
  const result = new Map<number, RemoteCheck>()
  for (const run of runs) {
    if (!Number.isSafeInteger(run.id) || !shaPattern.test(run.head_sha))
      throw Error('Invalid check run.')
    const status =
      run.status !== 'completed'
        ? 'Pending'
        : run.conclusion === 'success'
          ? 'Passed'
          : run.conclusion === 'cancelled'
            ? 'Cancelled'
            : 'Failed'
    const annotations = run.output?.annotations_count
      ? await client.pages('/check-runs/' + run.id + '/annotations')
      : []
    result.set(run.id, {
      repo,
      sha: run.head_sha,
      id: run.id,
      name: String(run.name),
      status,
      annotations: annotations.map((a) => ({ path: String(a.path), line: Number(a.start_line) })),
    })
  }
  return [...result.values()]
}
export function checkProof(
  checks: RemoteCheck[],
  repo: number,
  head: string,
  proof: { sha: string; criteria: string[] },
) {
  const rows = checks.map((c) => ({
    ...c,
    stale: c.repo !== repo || c.sha !== head || proof.sha !== head,
  }))
  const verified =
    rows.length && rows.every((c) => !c.stale && c.status === 'Passed') ? proof.criteria : []
  return { rows, verified }
}

export async function compareRevisions(client: Client, base: string, head: string, items: Item[]) {
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(base) || base.includes('..') || base === '.')
    throw Error('Enter a base revision.')
  if (!shaPattern.test(head)) throw Error('Enter the full commit ID.')
  const resolve = async (ref: string) =>
    (await client.get('/commits/' + encodeURIComponent(ref))).body.sha
  let from: string
  try {
    from = await resolve(base)
  } catch (error) {
    if (error instanceof RateLimit) throw error
    throw Error('Cannot read the base revision. Enter an accessible tag or commit ID.')
  }
  if (!shaPattern.test(from)) throw Error('Enter a base revision.')
  if ((await resolve(head)) !== head) throw Error('Check the selected commit.')
  const match = taskIndex(items)
  const entries = new Map<string, { commits: Set<string>; pulls: Set<number> }>()
  const commits = await client.pages('/compare/' + from + '...' + head, 'commits')
  const unlinked: string[] = []
  for (const c of commits) {
    if (!shaPattern.test(c.sha)) throw Error('Invalid commit ID.')
    const pulls = await client.pages('/commits/' + c.sha + '/pulls')
    const tasks = new Set(match(String(c.commit.message)))
    for (const pr of pulls)
      for (const task of match(pr.title + ' ' + (pr.body ?? ''))) tasks.add(task)
    if (!tasks.size) unlinked.push(c.sha)
    for (const task of tasks) {
      const entry = entries.get(task) ?? { commits: new Set<string>(), pulls: new Set<number>() }
      entry.commits.add(c.sha)
      for (const pr of pulls) if (Number.isSafeInteger(pr.number)) entry.pulls.add(pr.number)
      entries.set(task, entry)
    }
  }
  return { entries, from, head, unlinked, commits: [...new Set<string>(commits.map((c) => c.sha))] }
}

export async function releasePreview(
  client: Client,
  snapshot: Snapshot,
  items: Item[],
  base: string,
  head: string,
  dependencies: { task: string; prerequisite: string }[],
  proofFor: (item: Item) => { missing: boolean; sha: string },
) {
  if ((await repositoryId(client)) !== snapshot.id) throw Error('Select the repository again.')
  const range = await compareRevisions(client, base, head, items)
  const url = 'https://github.com/' + client.repo
  const title = (id: string) => items.find((i) => i.id === id)?.title ?? id
  const lines = [
    'Release preview · ' + range.from + ' → ' + head,
    'Dependency snapshot · ' + snapshot.date,
    'Commits · ' +
      range.commits.length +
      ' · Linked tasks · ' +
      range.entries.size +
      ' · Unlinked commits · ' +
      range.unlinked.length,
  ]
  for (const [task, entry] of range.entries) {
    const saved = proofFor(items.find((i) => i.id === task)!)
    lines.push(
      '',
      title(task),
      saved.missing
        ? 'Missing proof'
        : entry.commits.has(saved.sha)
          ? 'Reviewed'
          : 'Check the proof revision.',
    )
    for (const ref of entry.commits) lines.push(url + '/commit/' + ref)
    for (const n of entry.pulls) lines.push(url + '/pull/' + n)
    const issues = snapshot.links.filter((l) => l.kind === 'Issue' && l.task === task)
    if (!issues.length) {
      lines.push('Remote dependencies unavailable.')
      continue
    }
    const remote = new Set(issues.flatMap((l) => l.blockedBy))
    const local = new Set(dependencies.filter((d) => d.task === task).map((d) => d.prerequisite))
    for (const id of remote) if (!local.has(id)) lines.push('Remote addition · ' + title(id))
    for (const id of local) if (!remote.has(id)) lines.push('Remote removal · ' + title(id))
  }
  for (const sha of range.unlinked) lines.push('No task link · ' + url + '/commit/' + sha)
  lines.push('', 'GitHub checks')
  for (const sha of new Set([head, ...range.commits])) {
    const checks = await checksAt(client, snapshot.id, sha)
    if (!checks.length) lines.push(sha + ' · No check results')
    for (const c of checks)
      lines.push(
        [sha, c.name, c.id, c.status, c.sha !== sha ? 'Stale' : ''].filter(Boolean).join(' · '),
      )
  }
  if ((await repositoryId(client)) !== snapshot.id) throw Error('Select the repository again.')
  return lines
}

export function linkSummary(snapshot: Snapshot) {
  const { counts, links } = snapshot
  const lines = counts
    ? [
        'Issues · ' +
          counts.issues +
          ' · Pull requests · ' +
          counts.pulls +
          ' · Commits · ' +
          counts.commits,
      ]
    : []
  lines.push('Task links · ' + links.length)
  if (!links.length)
    lines.push(
      'No task ID matches a GitHub record.',
      'Include the exact task ID in the issue, pull request or commit message.',
    )
  return lines
}

export function checkLines(
  checks: RemoteCheck[],
  repo: number,
  head: string,
  proof?: { sha: string; criteria: string[] },
) {
  const result = checkProof(checks, repo, head, proof ?? { sha: head, criteria: [] })
  const lines = ['Verified criteria · ' + result.verified.length, ...result.verified]
  if (!checks.length) lines.push('GitHub returned no check runs for this commit.')
  for (const c of result.rows)
    lines.push(
      [c.id, c.name, c.status, c.stale ? 'Stale' : 'Current'].join(' · '),
      ...c.annotations.map((a) => '  ' + a.path + ':' + a.line),
    )
  return lines
}
