import { statSync, readFileSync } from 'node:fs'
import { defaults, localFile } from './designRegistry'

const styles = /\.(css|s[ac]ss|less|html?|vue|svelte|[jt]sx?)$/i
// Build a read-only diff for new style sources that Git diff cannot see.
export function newFiles(root: string, paths: string[]) {
  let total = 0
  return paths
    .map((path) => {
      if (/[\r\n]/.test(path)) throw Error('Check the file name before review.')
      const header = '+++ b/' + path
      if (!styles.test(path)) return header
      const file = localFile(root, path)
      total += statSync(file).size
      if (total > 4000000) throw Error('The new interface files are too large to check.')
      return header + '\n+' + readFileSync(file, 'utf8').replaceAll('\n', '\n+')
    })
    .join('\n')
}

export function compliance(diff: string, definition: typeof defaults) {
  const issues = new Set<string>()
  const colors = new Set(definition.colors.map(normalColor))
  let path = '',
    added: string[] = []
  function normalColor(value: string) {
    return value.startsWith('var(') ? value : value.toLowerCase().replace(/\s+/g, '')
  }
  function check() {
    if (!styles.test(path) || !added.length) return
    const text = added.join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
    const declarations =
      /(?:^|[;{"'\x60])\s*((?:background-|border-(?:top-|bottom-|left-|right-)?|outline-)?color|background|fill|stroke|(?:margin|padding)(?:-[a-z-]+)?|(?:row-|column-)?gap|border-(?:[a-z-]+-)?radius)\s*:\s*([^;}"'\x60]+)/gim
    for (const [, property, raw] of text.matchAll(declarations)) {
      const name = property.toLowerCase()
      const value = raw.replace(/\s*!important\s*$/i, '').trim()
      if (/^(inherit|initial|unset|revert|none|transparent|currentcolor)$/i.test(value)) continue
      if (/^(margin|padding)|gap$|radius$/.test(name)) {
        const radius = name.endsWith('radius')
        const allowed = radius ? definition.radius : definition.spacing
        for (const part of value.split(/[\s/]+/)) {
          if (
            !part ||
            part === '0' ||
            part === '0px' ||
            (part === 'auto' && name.startsWith('margin'))
          )
            continue
          if (!/^\d+(?:\.\d+)?px$/.test(part) || !allowed.includes(parseFloat(part)))
            issues.add(
              path + ' · ' + (radius ? 'Corner radius' : 'Spacing') + ' outside the design system',
            )
        }
      } else if (
        !colors.has(normalColor(value)) &&
        !(
          definition.colors.includes('var(--vscode-foreground)') &&
          /^var\(--vscode-[\w-]+\)$/.test(value)
        )
      ) {
        issues.add(path + ' · Color outside the design system')
      }
    }
  }
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('+++ b/') || line.startsWith('diff --git ') || line.startsWith('@@ ')) {
      check()
      added = []
      if (line.startsWith('+++ b/')) path = line.slice(6).trimEnd()
      else if (line.startsWith('diff --git ')) path = ''
    } else if (line.startsWith('+')) added.push(line.slice(1))
  }
  check()
  return [...issues]
}
