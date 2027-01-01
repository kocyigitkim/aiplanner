import { owner } from './agentRouting'
export function frontendOrder(files: Record<string, string | null>, design: string) {
  const paths = Object.keys(files)
  if (
    !paths.length ||
    paths.some(
      (path) => owner(path, 'UI') !== 'frontend' || /\.(sql|prisma|py|go|java)$/i.test(path),
    )
  )
    throw Error('Select UI files only.')
  const source = Object.values(files).join('\n')
  const tokens = [...new Set(source.match(/--[a-zA-Z][\w-]+/g) || [])].slice(0, 32)
  const components = [
    ...new Set(
      Array.from(
        source.matchAll(/<([A-Z][\w.]*|button|input|select|dialog|form|nav|main)\b/g),
        (m) => m[1],
      ),
    ),
  ].slice(0, 32)
  return {
    paths,
    tokens,
    components,
    design,
    instructions: [
      'Reuse existing components and theme tokens. Follow the approved Interface Design and Impeccable guidance.',
      'Check loading, empty, error and success states. Keep accessible labels and keyboard focus.',
      'Check narrow and wide layouts. Respect reduced motion. Do not change data storage.',
    ].join(' '),
  }
}
export type ViewCheck = { width: number; overflow: boolean; keyboard: boolean }
export const viewWidths = [390, 1150]
export function visualReport(views: ViewCheck[]) {
  const results = viewWidths.map((width) => views.find((v) => v.width === width))
  const missing = results.some((v) => !v)
  return {
    name: 'Visual and keyboard checks',
    ok: !missing && results.every((v) => v?.overflow === false && v.keyboard === true),
    views: results,
    reason: missing ? 'The renderer did not return both views.' : '',
  }
}
