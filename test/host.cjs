const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { execFileSync } = require('node:child_process')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-host-'))
const env = { ...process.env, CODEX_HOME: path.join(tmp, 'codex'), PM_TEST: tmp }
delete env.ELECTRON_RUN_AS_NODE
delete env.VSCODE_IPC_HOOK_CLI
const common = [
  '--user-data-dir',
  path.join(tmp, 'profile'),
  '--extensions-dir',
  path.join(tmp, 'extensions'),
]
const code = (...args) =>
  execFileSync('code', [...common, ...args], { env, stdio: 'inherit', timeout: 75000 })
const folders = ['a/demo', 'b/demo'].map((x) => ({ path: path.join(tmp, x) }))
for (const f of folders) fs.mkdirSync(f.path, { recursive: true })
const ws = path.join(tmp, 'pm.code-workspace')
fs.writeFileSync(ws, JSON.stringify({ folders }))
fs.mkdirSync(env.CODEX_HOME)
const launch = (mode, dev) => {
  env.PM_MODE = mode
  execFileSync(
    '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
    [
      ...common,
      '--new-window',
      '--locale=' + (mode === 'dev' ? 'en' : 'tr'),
      ...(process.env.PM_TRUST_FIXTURE === '1' ? ['--disable-workspace-trust'] : []),
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-updates',
      '--extensionDevelopmentPath=' + dev,
      '--extensionTestsPath=' + path.resolve('test/smoke.cjs'),
      ws,
    ],
    { env, stdio: 'inherit', timeout: 75000 },
  )
  if (!fs.existsSync(path.join(tmp, mode + '.ok'))) throw Error('Host testi tamamlanmadı ' + mode)
}
try {
  launch('dev', process.cwd())
  const harness = path.join(tmp, 'harness')
  fs.mkdirSync(harness)
  fs.writeFileSync(
    path.join(harness, 'package.json'),
    JSON.stringify({
      name: 'harness',
      publisher: 'local',
      version: '1.0.0',
      engines: { vscode: '^1.120.0' },
    }),
  )
  if (process.env.PM_PREVIOUS) code('--install-extension', path.resolve(process.env.PM_PREVIOUS))
  code(
    '--install-extension',
    path.resolve(process.env.PM_VSIX || 'codex-plan-manager.vsix'),
    '--force',
  )
  const assert = require('node:assert/strict')
  const version = require('../package.json').version
  const installed = path.join(tmp, 'extensions', 'local.codex-plan-manager-' + version)
  assert.equal(require(path.join(installed, 'package.json')).version, version)
  const i18n = require(path.join(installed, 'out/i18n'))
  const locale = require(path.join(installed, 'out/i18n/locale'))
  for (const [lang, action, tab, title] of [
    ['en', 'Accept', 'Overview', 'Change Language'],
    ['tr', 'Kabul et', 'Genel Bakış', 'Dili değiştir'],
    ['de', 'Akzeptieren', 'Übersicht', 'Sprache ändern'],
    ['es', 'Aceptar', 'Resumen', 'Cambiar idioma'],
    ['it', 'Accetta', 'Panoramica', 'Cambia lingua'],
    ['fr', 'Accepter', 'Vue d’ensemble', 'Changer de langue'],
  ]) {
    locale.setLanguage('auto', lang)
    const file = lang === 'en' ? 'package.nls.json' : 'package.nls.' + lang + '.json'
    assert.equal(require(path.join(installed, file))['pm.language.title'], title)
    assert.equal(i18n.tr('Accept'), action)
    assert.equal(i18n.localeMessage().labels.Overview, tab)
    assert.ok(i18n.localeScript().includes(tab))
    console.log('Installed language OK', version, lang)
  }
  launch('vsix', harness)
  if (process.env.PM_CODEX_EXTENSION) launch('sidebar', process.env.PM_CODEX_EXTENSION)
  code('--uninstall-extension', 'local.codex-plan-manager')
  console.log('Extension Development Host + VSIX OK')
  fs.rmSync(tmp, { recursive: true, force: true })
} catch (e) {
  console.error(e.message)
  console.error('Geçici test profili', tmp)
  process.exitCode = 1
}
