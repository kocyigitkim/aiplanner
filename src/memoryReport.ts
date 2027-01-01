import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { localeScript } from './i18n'
import { randomUUID } from 'node:crypto'

export type ReportData = {
  summary: string[]
  sections: [string, string[]][]
  sprint?: string
  files: string[]
  related: string[]
  risk?: string
  requirements: string[]
  evidence: string[]
  category?: string
  alternate?: string
  proposed?: string[]
  observed?: string[]
}
const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function sequence(d: ReportData) {
  const proof = d.evidence.join('\n')
  const match = proof.match(
    /After the search for ([^,]+), clearing the search kept the reading filter and restored (.+?) and (.+?)\./,
  )
  if (
    (d.category === 'Task history' || !d.category) &&
    match &&
    /restored all four book titles in their original order/i.test(proof)
  ) {
    const [, query, a, b] = match
    const count = [a, b].filter((title) => title.toLowerCase().includes(query.toLowerCase())).length
    if (count)
      return {
        name: d.category ? 'Filter sequence' : 'Filter impact',
        books: true,
        steps: [
          ['Search', count, 'Search for “' + query + '” in the two titles.'],
          [
            'Clear search',
            2,
            'The reading filter stays active. The shelf shows ' + a + ' and ' + b + '.',
          ],
          ['Reset status', 4, 'All four books appear in the original order.'],
        ] as const,
      }
  }
  const stage = (label: string, values: string[]) => {
    const first = values[0] || 'No entries.'
    const note =
      label === 'Evidence' && values.length
        ? 'Select History to see the evidence.'
        : first.length > 100
          ? first.slice(0, 97) + '…'
          : first
    return [label, values.length, note] as const
  }
  return {
    name: d.category ? 'Task sequence' : 'Impact Analysis',
    books: false,
    steps: [
      d.proposed ? stage('Proposed files', d.proposed) : stage('Files', d.files),
      d.observed ? stage('Observed files', d.observed) : stage('Evidence', d.evidence),
      stage('Related tasks', d.related),
    ],
  }
}

function results(evidence: string[]) {
  const checks = evidence.flatMap((line) => {
    const m = line.match(/^(Passed|Failed) · (.+) · (\d+) ms$/)
    if (!m) return []
    const count = m[2].match(/\((\d+)\/(\d+)(?: on [^)]*)?\)$/)
    const total = Number(count?.[2]) || 1,
      passed = count ? Number(count[1]) : Number(m[1] === 'Passed')
    return [
      { total, passed, ok: m[1] === 'Passed' && passed === total, ms: Number(m[3]), name: m[2] },
    ]
  })
  if (!checks.length) return '<p data-i18n="No test results.">No test results.</p>'
  const largest = checks.reduce((a, b) => (a.total > b.total ? a : b))
  const full = checks.every((c) => c.ok)
  const total = full && largest.total > 1 ? largest.total : checks.length
  const passed = full ? total : checks.filter((c) => c.ok).length
  return (
    `<div class="dial ${full ? '' : 'partial'}"><svg aria-hidden="true" viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" pathLength="${Math.min(100, total) * 10}"/></svg><b>${passed}/${total}</b>${full ? '✓ All tests passed' : 'Checks passed'}</div>` +
    checks
      .map(
        (c) =>
          `<div class=info title="${esc(c.name)}">${c.ok ? '✓' : '×'} ${c.total === 1 ? 'Individual check' : 'Test suite'}<strong>${c.ms >= 1000 ? (c.ms / 1000).toFixed(2) + ' s' : c.ms + ' ms'}</strong></div>`,
      )
      .join('')
  )
}
export function memoryReport(d: ReportData) {
  const nonce = randomUUID()
  const asset = (ext: string) => readFileSync(join(__dirname, '../media/report.' + ext), 'utf8')
  const flow = sequence(d)
  const fields = d.requirements.join('\n').split('\n')
  const field = (label: string) =>
    fields.find((x) => x.startsWith(label + ' · '))?.slice(label.length + 3)
  const criteria = (
    d.requirements
      .find((x) => x.startsWith('Acceptance criteria · '))
      ?.slice('Acceptance criteria · '.length) ?? ''
  )
    .split(/[|\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
  const proofs = criteria.map((x) =>
    d.evidence.find((e) => e.startsWith(x + ' · '))?.slice(x.length + 3),
  )
  const count = proofs.filter(Boolean).length
  const card = (title: string, values: string[]) =>
    values.length
      ? `<section class=copy><h2>${esc(title)}</h2>${values
          .filter(Boolean)
          .map((x) => '<p>' + esc(x) + '</p>')
          .join('')}</section>`
      : ''
  const blocks = (re: RegExp) => d.sections.map(([k, v]) => (re.test(k) ? card(k, v) : '')).join('')
  const action = (id: string, title: string) => `<button data-action="${id}">${esc(title)}</button>`
  const files = d.files
    .map((f, i) => `<div class=info><code>${action('file' + i, f)}</code></div>`)
    .join('')
  const [title, status] =
    d.category === 'Task history'
      ? d.summary[0].split(/ · (?=Complete$|In review$|Blocked$)/)
      : [d.summary[0]]
  function shortCriterion(text: string) {
    if (!flow.books) return text
    if (
      /confirms that the selected status remains active and only matching books appear/i.test(text)
    )
      return 'Keep the reading filter active'
    if (/all shelf books are restored/i.test(text)) return 'Restore all four books'
    if (/does not modify stored book records/i.test(text)) return 'Keep saved records unchanged'
    return text
  }
  const heading =
    flow.books && /clearing title search while preserving reading status/i.test(title)
      ? 'Clear search and keep the reading status'
      : title
  const map =
    !d.category && d.related.length
      ? `<section class=impactMap><h2>Task impact map</h2><div class=branches><strong>${esc(heading)}</strong><div>${d.related.map((t, i) => action('task' + i, t)).join('')}</div></div></section>`
      : ''
  const mode = field('Design limits')?.split(' · ')[0]
  return `<!doctype html><html lang=en><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><meta name=viewport content="width=device-width,initial-scale=1"><style nonce="${nonce}">${asset('css')}${readFileSync(join(__dirname, '../media/compact.css'), 'utf8')}</style><body><main>
 <div class=crumb><b>▱ ${d.category ? 'Project Memory' : 'Impact Analysis'}</b> ${[
   d.sprint,
   d.category,
 ]
   .filter(Boolean)
   .map((x) => ' / ' + esc(x!))
   .join('')}</div>
 <header><div><h1 title="${esc(title)}">${esc(heading)}</h1>${status ? `<span class=tag>${status === 'Complete' ? '✓ ' : ''}${esc(status)}</span>　` : ''}<small class="${d.category ? 'record' : 'risk'}">${esc(d.summary[1] ?? '')}</small></div>${d.alternate ? action('switch', d.alternate + ' ↗') : ''}</header>
 <nav>${['Overview', 'Files', 'History'].map((x, i) => `<button aria-pressed="${!i}">${x}</button>`).join('')}</nav>
 <div class=grid><div class=stack id=pages><div class=stack>
 <section><div class=row><h2><span>⑂</span>${flow.name}</h2><button id=replay>↻ Replay</button></div>
 <div class=flow>${flow.steps.map(([label, n, note]) => `<button class=stage data-note="${esc(note)}">${flow.books ? `<span class=books>${'<i></i>'.repeat(n)}</span>` : `<strong>${n}</strong>`}${label}${flow.books ? `<small>${n} book${n === 1 ? '' : 's'}</small>` : ''}</button>`).join('<span class=track></span>')}</div><p class=caption aria-live=polite></p></section>
 ${map}
 ${!d.category ? card('Risk factors', d.summary.slice(2)) + blocks(/Proposed and observed files|Proposed files|Observed files|Git comparison/) + blocks(/Change requests|Dependency paths|Regression tests|File change preview/) : ''}
 ${
   criteria.length
     ? `<section><div class=row><h2>Acceptance criteria</h2><b class=tag>${count} / ${criteria.length}</b></div><progress data-i18n-aria-label="Criteria with evidence" aria-label="Criteria with evidence" value=${count} max=${criteria.length}></progress>
 ${criteria.map((x, i) => `<details ${proofs[i] ? 'class=proved' : ''} ${i ? '' : 'open'}><summary title="${esc(x)}">${esc(shortCriterion(x))}</summary><p${proofs[i] ? '' : ' data-i18n="No evidence for this criterion."'}>${esc(proofs[i] || 'No evidence for this criterion.')}</p></details>`).join('')}</section>`
     : ''
 }
 ${field('Decision') ? `<section class=copy><h2><span>⑂</span>Decision</h2>${['Decision', 'Reason', 'Alternative'].map((k) => (field(k) ? '<p><b>' + (k === 'Decision' ? '' : k) + '</b>' + esc(field(k)!) + '</p>' : '')).join('')}</section>` : ''}
 ${blocks(d.category ? /Decisions|Change requests|Outside the planned scope|Source history/ : /Decisions/)}
 ${!criteria.length ? card('Summary', d.summary) : ''}
 </div><div class=stack hidden><section><h2>Files</h2>${files || 'No files.'}</section>${card('Expected files', field('Expected files') ? [field('Expected files')!] : [])}${blocks(/files|Files|paths|scope/)}</div>
 <div class=stack hidden>${card('Report details', d.summary)}${blocks(/./)}</div></div>
 <aside class=stack><section class=results><h2><span>◉</span>Test results</h2>${results(d.evidence)}</section>
 <section>${d.files.length === 1 ? files : '<div class=info>Files <b>' + d.files.length + '</b></div>'}
 ${mode ? '<div class=info>Design mode <b class=tag>' + esc(mode) + '</b></div>' : ''}
 <div class=info>Related tasks <b>${d.related.length}</b></div>
  ${map ? '' : d.related.map((t, i) => '<div class=info>' + action('task' + i, t) + '</div>').join('')}
 ${d.risk ? '<div class=info>Current risk <b class=risk data-risk="' + esc(d.risk) + '">' + esc(d.risk) + '</b></div>' : ''}</section>
 <div class=row>${action('actions', 'Report actions')}${action('text', 'Text report')}</div></aside></div></main>
 <script nonce="${nonce}">${localeScript()}${asset('js')}</script></body></html>`
}
