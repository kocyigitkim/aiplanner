// Use verified outcomes from the workload checks. Count each Codex session once.
const { codexUsage, compareUsage } = require('../out/tokenBenchmark')
function liveUsage(pairs) {
  const sessions = new Set()
  const rows = []
  function read(run) {
    if (!run || !Array.isArray(run.events)) return
    const { events, task, model, revision, passed } = run
    const id = events.find((e) => e.type === 'thread.started')?.thread_id
    if (!id || sessions.has(id)) return
    sessions.add(id)
    const counts = codexUsage(events)
    if (!counts) return
    return { provider: 'Codex', task, model, revision, passed, ...counts }
  }
  const observed = pairs.map(({ baseline, optimized }) => {
    const pair = { baseline: read(baseline), optimized: read(optimized) }
    if (compareUsage([pair]).matched) rows.push(pair)
    return pair
  })
  return { summary: compareUsage(observed), rows }
}
module.exports = { liveUsage }
