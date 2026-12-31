type Work = {
  description: string
  criteria: string
  design: string
  executionInstructions?: string
  impact: { requirements: string[] }
}
export function compactWork(task: Work, language?: string) {
  if (language && task.executionInstructions?.startsWith(language + ' '))
    task.executionInstructions = task.executionInstructions.slice(language.length + 1)
  const copies = new Set([
    'Requirements · ' + task.description,
    'Acceptance criteria · ' + task.criteria,
  ])
  const prefix = 'Design limits · '
  const design = '\n' + task.design + '\n'
  task.impact.requirements = task.impact.requirements.filter((line) => {
    if (copies.has(line)) return false
    if (!line.startsWith(prefix)) return true
    const limits = line.slice(prefix.length)
    return !limits || !design.includes('\n' + limits + '\n')
  })
}

export function transferInstructions(
  task: { status: string; activeRun?: string },
  instructions: string,
) {
  return task.status === 'pending' && !task.activeRun ? '' : instructions
}

import { key } from './store'
export function reuseSections(
  project: string,
  task: { id: string; memory: unknown; impact: unknown },
  saved: string,
) {
  const names = ['memory', 'impact'] as const
  const digests = names.map((name) => key(project, task.id, name, task[name]))
  const previous = saved.split('.')
  for (const [i, name] of names.entries()) {
    if (previous[i] === digests[i]) task[name] = { unchanged: true }
  }
  return { ...task, sections: digests.join('.') }
}

// Apply the limit only to optional source excerpts.
export function sourceLimit(risk: string, files: number) {
  if (files > 4 || !['Low', 'Medium'].includes(risk)) return 8192
  return files > 1 || risk === 'Medium' ? 4096 : 2048
}

// The last approved step is validation. Count implementation steps only.
export function taskTools(
  steps: readonly string[] | undefined,
  impact: { risk: string; proposed: string[] },
) {
  const files = [...new Set(impact.proposed)]
  const testPath = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[^/]+$/i
  const singleSource =
    steps?.length === 4 &&
    files.filter((file) => !testPath.test(file)).length === 1 &&
    files.some((file) => testPath.test(file) && steps[2].includes(file)) &&
    /\btests?\b/i.test(steps[2])
  const large =
    !steps ||
    (steps.length > 3 && !singleSource) ||
    files.length > 3 ||
    !['Low', 'Medium'].includes(impact.risk)
  const budget = sourceLimit(impact.risk, files.length)
  const reuse = `Target ${budget} UTF-8 bytes per source read. Read each needed function and helper once. Reuse complete excerpts until the file changes. Request only missing lines. Expand the budget for required checks or incomplete code.`
  if (!large) {
    const count = steps.length - 1
    const sequence =
      count > 0
        ? [
            'For a fresh compact run with script support, use two tool calls before review.',
            'First, call start_task. For known functions in one expected JS or TS file, include path and symbol if supported. Set symbol to up to eight comma-separated names. Verify the run ID and compact mode. In that same call, read the test helper and missing dependencies locally. Reuse sourceContext from the result. Check incomplete or truncated code locally.',
            `Next, use a single script for all ${count} edits if the changes are clear. For each step, await its patch. Check success from the patch result. Read the file again only if necessary. Immediately await report_progress with that step number. Check completed and next before the next edit.`,
            `Only after confirmation of step ${count}, run all required checks at the end of that script. Inspect the results before a separate submit_review.`,
            'Stop on any error or new decision. Use separate calls if necessary. Never repeat a confirmed step.',
          ].join(' ')
        : ''
    return [
      'Small task. Use one grouped local read and direct test output. Skip get_file_context and test_evidence. Keep all progress and review calls.',
      sequence,
      reuse,
    ].join(' ')
  }
  const groupEdits = steps && steps.length > 3 && ['Low', 'Medium'].includes(impact.risk)
  return [
    'Large task. Group reads with start_task after you verify the run ID. Use get_file_context once per file for named JS or TS functions. Set symbol to up to eight comma-separated names. Read helpers without named targets locally in that group. Check missing or truncated code locally.',
    reuse + ' Send sourceDigest only for retained excerpts.',
    groupEdits
      ? `If the client supports scripts and all edits are clear, use one script for the ${steps.length - 1} steps. For each step, apply its patch, check success, then await and verify report_progress before the next edit. Stop on any error or new decision. Otherwise use separate calls.`
      : 'Use separate edits. Check each progress result.',
    'After all reports succeed, group all validation commands in one script. Send successful TAP logs of 1024 to 1000000 bytes to test_evidence there. Return only verified counts and observations for success. Keep failures in full. Use local reads and tests if tools are absent. Submit evidence separately.',
  ].join(' ')
}
