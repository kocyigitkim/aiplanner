export * from './translator'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { language, onLanguageChange } from './locale'
import { translator, type Language, type Dictionary, type Parameters } from './translator'

const root = join(__dirname, '../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const dictionary = (path: string): Dictionary => JSON.parse(read(path))
const host = dictionary('l10n/bundle.l10n.json')
function load(code: Language) {
  const messages = code === 'en' ? {} : dictionary('l10n/bundle.l10n.' + code + '.json')
  return { translate: translator(host, messages), labels: dictionary('media/i18n/' + code + '.json') }
}
const catalogs = new Map<Language, ReturnType<typeof load>>()
function current() {
  let catalog = catalogs.get(language)
  if (!catalog) {
    catalog = load(language)
    catalogs.set(language, catalog)
  }
  return catalog
}
export function tr(label: string, args?: Parameters) {
  return current().translate(label, args)
}
export function localeMessage() {
  return { type: 'locale', language, labels: current().labels }
}
export function localeScript() {
  return read('media/i18n.js') + '\nwindow.pmI18n.apply(' +
    JSON.stringify(localeMessage()).replaceAll('<', '\\u003c') + ');\n'
}
export function bindLocale(web: {postMessage(data: unknown): PromiseLike<boolean>}) {
  const send = () => { void Promise.resolve(web.postMessage(localeMessage())).catch(() => {}) }
  const subscription = onLanguageChange(send)
  return { ready: send, dispose: subscription.dispose }
}

type WindowApi = typeof import('vscode').window
export function dialogs(window: WindowApi) {
  const message = (method: 'showInformationMessage' | 'showErrorMessage' | 'showWarningMessage') =>
    async (text: string, ...args: (string | import('vscode').MessageOptions)[]) => {
      const options = typeof args[0] === 'object' ? args.shift() as import('vscode').MessageOptions : {}
      const items = (args as string[]).map(id => ({ title: tr(id), id }))
      const choice = await window[method](tr(text), options, ...items)
      return choice?.id
    }
  return {
    showWarningMessage: message('showWarningMessage'),
    showInformationMessage: message('showInformationMessage'),
    showErrorMessage: message('showErrorMessage'),
    showQuickPick: window.showQuickPick,
    showInputBox: (options: import('vscode').InputBoxOptions) => window.showInputBox({
      ...options,
      prompt: options.prompt && tr(options.prompt),
      placeHolder: options.placeHolder && tr(options.placeHolder),
    }),
  }
}
