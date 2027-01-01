import { tr as displayText } from './i18n'
import * as v from 'vscode'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

// Catalog visibility alone did not guarantee that the CLI accepted the configured model.
export function plannerModel() {
  const explicit = v.workspace
    .getConfiguration?.('planManager')
    .get<string>('codexModel', '')
    ?.trim()
  if (explicit) return explicit === 'default' ? undefined : explicit
  const home = process.env.CODEX_HOME || join(homedir(), '.codex')
  try {
    const config = readFileSync(join(home, 'config.toml'), 'utf8').split(/^\s*\[/m)[0]
    if (!/^model\s*=\s*["']gpt-6\.3-astra["']/m.test(config) || /^model_provider\s*=/m.test(config))
      return
    const models = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8')).models
    const available = (slug: string) =>
      models.some(
        (m: { slug: string; visibility: string }) => m.slug === slug && m.visibility === 'list',
      )
    if (available('gpt-6-luna')) return 'gpt-6-luna'
  } catch {
    return
  }
}

export function rejectedModel(message: unknown) {
  return /model.{0,100}(?:not supported|unsupported|not available|does not exist|not found)|unsupported_model/i.test(
    String(message),
  )
}
export async function alternative() {
  const answer = await v.window.showInputBox({
    prompt: displayText('The provider rejected the model. Enter a model ID for this run. Press Esc to cancel.'),
    validateInput: (x) => (/^[\w.-]+$/.test(x) ? undefined : 'Enter a valid model ID.'),
  })
  return answer || undefined
}
