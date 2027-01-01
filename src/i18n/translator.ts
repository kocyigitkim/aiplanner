export const languages = ['en', 'tr', 'de', 'es', 'it', 'fr'] as const
export type Language = typeof languages[number]
export type Parameters = Readonly<Record<string, string | number>>
export type Dictionary = Readonly<Record<string, string>>
export type Catalog<K extends string> = Record<K, string>

export function translator<K extends string>(english: Catalog<K>, translated: Partial<Catalog<K>>) {
  return (key: K, values: Parameters = {}): string => {
    const source = Object.hasOwn(english, key) ? english[key] : String(key)
    const candidate = Object.hasOwn(translated, key) ? translated[key] : undefined
    const text = candidate?.trim() ? candidate : source
    return text.replace(/\{([a-zA-Z_]\w*)\}/g, (token, name) =>
      Object.hasOwn(values, name) ? String(values[name]) : token,
    )
  }
}

function argumentsOf(value: string) {
  return Array.from(value.matchAll(/\{([\w]+)\}/g), match => match[1]).sort().join(',')
}

export function checkCatalog(source: Dictionary, target: Dictionary, file: string) {
  const issues: string[] = []
  for (const key of [...new Set([...Object.keys(source), ...Object.keys(target)])].sort()) {
    if (!Object.hasOwn(source, key)) issues.push(file + ': extra key ' + key)
    else if (!Object.hasOwn(target, key) || typeof target[key] !== 'string' || !target[key].trim())
      issues.push(file + ': missing value for ' + key)
    else if (argumentsOf(source[key]) !== argumentsOf(target[key]))
      issues.push(file + ': invalid parameters for ' + key)
  }
  return issues
}
