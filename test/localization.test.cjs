const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
function sources(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const file = dir + '/' + entry.name
    if (entry.isDirectory()) return sources(file)
    return entry.isFile() && /\.(?:ts|[cm]?js|html)$/.test(file) ? [file] : []
  })
}

const label = /^(?:title|name|category|displayName|description|markdownDescription|enumDescriptions|markdownEnumDescriptions|tooltip|label|message|prompt|placeHolder|placeholder|detail|ariaLabel|accessibilityInformation|textContent|innerText|welcome|contents)$/
const positions = new Map([
  ['node', 2], ['button', 1], ['createWebviewPanel', 1], ['showWarningMessage', 0],
  ['showInformationMessage', 0], ['showErrorMessage', 0], ['TreeItem', 0], ['Error', 0],
])

function collect(file, source, add) {
  const record = (pos, group, value, context) => {
    const loc = ts.getLineAndCharacterOfPosition(tree, pos)
    add({ file, group, line: loc.line + 1, column: loc.character + 1, value, context })
  }
  const manifest = file === 'package.json'
  const group = manifest ? 'manifest' : file.startsWith('media/') ? 'script' : 'host'
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  function markup(value, offset) {
    const pattern = /(?:^|>)([^<>]+)(?=<|$)|\b(?:title|aria-label|alt|placeholder)\s*=\s*["']([^"']+)["']/gi
    for (const match of value.matchAll(pattern)) {
      const part = match[1] ?? match[2]
      const text = part.trim()
      if (text) record(offset + match.index + match[0].indexOf(text), 'html', text, 'markup')
    }
  }
  if (file.endsWith('.html')) return markup(source, 0)
  function visit(n) {
    if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) {
      const pos = n.getStart(tree)
      const raw = source.slice(pos + 1, n.end - 1)
      const parent = n.parent
      if (ts.isPropertyAssignment(parent) && parent.name === n) return
      const prop = ts.isArrayLiteralExpression(parent) ? parent.parent : parent
      const key = ts.isPropertyAssignment(prop) ? prop.name.getText(tree).replace(/["']/g, '') : ''
      if (manifest && !label.test(key)) return
      if (/<\/?[a-z][\w-]*[\s>]/i.test(raw)) markup(raw, pos + 1)
      const fn = ts.isCallExpression(parent) ? parent.expression.getText(tree).split('.').pop() : ''
      if (ts.isStringLiteralLike(n) && (/^(title|prompt|placeHolder|tooltip|detail)$/.test(key) ||
          /^(showInformationMessage|showWarningMessage|showErrorMessage|tr|localText|displayText|textFor)$/.test(fn)))
        record(pos, group, n.text, 'control')
      if (raw.trim()) record(pos, group, raw, label.test(key) ? 'label' : 'literal')
    }
    let target
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const name = n.expression.getText(tree).split('.').pop()
      const index = positions.get(name)
      if (index !== undefined) target = n.arguments?.[index]
      if (name === 'setAttribute' && /^(aria-label|title|placeholder)$/.test(n.arguments[0]?.text))
        target = n.arguments[1]
    } else if (ts.isPropertyAssignment(n) && label.test(n.name.getText(tree))) {
      target = n.initializer
    } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        label.test(n.left.getText(tree).split('.').pop())) {
      target = n.right
    }
    if (!manifest && target && !ts.isStringLiteralLike(target))
      record(target.getStart(tree), group, target.getText(tree), 'expression')
    ts.forEachChild(n, visit)
  }
  visit(tree)
}

function classify({ context, value }) {
  if (context === 'expression' || value.includes('${')) return 'manual'
  if (/^pm\.[\w.]+$|^(?:node|npm|git) |^https?:\/\//.test(value)) return 'technical'
  if (context === 'markup' || context === 'label') return 'interface'
  // A literal can be a protocol value or stored content. Never translate it automatically.
  return 'unclassified'
}

function inventory() {
  const rows = []
  for (const file of ['package.json', ...sources('src'), ...sources('media')].sort()) {
    collect(file, fs.readFileSync(path.join(root, file), 'utf8'), row => {
      rows.push({ ...row, owner: classify(row) })
    })
  }
  return rows
}

test('PM-230 locate text in all four groups and keep the inventory stable', () => {
  const rows = inventory()
  assert.deepEqual(rows, inventory())
  for (const group of ['manifest', 'host', 'script', 'html']) {
    const items = rows.filter(row => row.group === group)
    assert.ok(items.length, group)
    assert.ok(items.every(row => row.line > 0 && row.column > 0 && row.file && row.owner))
    console.log(group, items.length)
  }
  if (process.env.PM_TEXT_INVENTORY) {
    fs.writeFileSync(process.env.PM_TEXT_INVENTORY, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' })
  }
})

test('PM-230 separate dynamic labels, markup and technical identifiers', () => {
  const rows = []
  collect('media/example.js', [
    'button(panel, task.title)',
    'const content = `<button title="Retry">Run</button>`',
    'const command = "pm.complete"',
    'view.textContent = result.summary',
  ].join('\n'), row => rows.push([row.line, classify(row), row.value]))
  assert.ok(rows.some(([line, owner, value]) => line === 2 && owner === 'interface' && value === 'Retry'))
  assert.ok(rows.some(([line, owner, value]) => line === 2 && owner === 'interface' && value === 'Run'))
  assert.ok(rows.some(([line, owner]) => line === 3 && owner === 'technical'))
  assert.deepEqual(rows.filter(row => row[1] === 'manual').map(row => row[2]), ['task.title', 'result.summary'])
})

const { translator } = require('../out/i18n')
test('PM-231 resolve known keys and retain English fallback', () => {
  const en = { run: 'Run {task}', stop: 'Stop', exit: 'Exit' }
  const tr = translator(en, { run: '{task} çalıştır', exit: ' ' })
  assert.equal(translator(en, {})('run', {task: 'A'}), 'Run A')
  assert.equal(tr('run', {task: '$&'}), '$& çalıştır')
  assert.equal(tr('stop'), 'Stop')
  assert.equal(tr('exit'), 'Exit')
  assert.equal(tr('constructor'), 'constructor')
})

const locale = require('../out/i18n/locale')
test('PM-232 apply the user preference once per effective change', () => {
  assert.equal(locale.resolveLocale('auto','tr-TR'),'tr')
  assert.equal(locale.resolveLocale('en','tr'),'en')
  assert.equal(locale.resolveLocale('auto','zh-CN'),'en')
  const events = []
  const subscription = locale.onLanguageChange(v => events.push(v))
  locale.setLanguage('auto','tr_TR')
  locale.setLanguage('tr','en')
  locale.setLanguage('en','tr')
  subscription.dispose()
  assert.deepEqual(events,['tr','en'])
})

function catalogs() {
  return [['l10n/bundle.l10n.json','l10n/bundle.l10n.tr.json'],['media/i18n/en.json','media/i18n/tr.json']]
    .map(files => files.map(file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'))))
}
test('PM-233 keep complete language pairs and literal identifiers', () => {
  for (const [en,tr] of catalogs()) {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort())
    assert.ok([...Object.values(en),...Object.values(tr)].every(s => typeof s==='string' && s.trim()))
    assert.equal(translator(en,tr)('Command: {name}',{name:'pm.complete'}),'Komut: pm.complete')
  }
})

test('PM-252 keep interface, conversation and project languages independent', () => {
  const settings = require('../package.json').contributes.configuration.properties
  for (const [key, value] of Object.entries({ language:'auto', conversationLanguage:'auto', projectLanguage:'en' }))
    assert.equal(settings['aiPlanner.'+key].default, value)
  assert.deepEqual(locale.languagePolicy({}, 'tr'), {ui:'tr',conversation:'auto',project:'en'})
  assert.deepEqual(locale.languagePolicy({language:'en',conversationLanguage:'tr',projectLanguage:'tr'}, 'tr'),
    {ui:'en',conversation:'tr',project:'en'})
})

test('PM-253 keep a single English project rule for both chat tools', t => {
  const {chatFiles,writeChatFiles,projectRule} = require('../out/chatGuidance')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-locale-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  for (const language of ['tr','en','auto']) {
    writeChatFiles(chatFiles(dir,language))
    const files = chatFiles(dir,language)
    assert.deepEqual(files.map(f=>f.name),['AGENTS.md','CLAUDE.md'])
    for (const file of files) {
      assert.equal(file.before,file.after)
      assert.equal(file.after.split(projectRule).length,2)
      assert.ok(file.after.includes(language==='tr'?'Use Turkish in chat.':language==='en'?'Use English in chat.':'Use the user language in chat.'))
    }
  }
})

test('PM-254 validate project prose independently of the interface', () => {
  const {checkEnglish} = require('../out/english')
  const original = locale.language
  try {
    for (const lang of ['tr','en']) {
      locale.setLanguage(lang, 'en')
      const title = 'Select “Görevi kaydet” to save the task.'
      assert.doesNotThrow(()=>checkEnglish(title,'title'))
      assert.throws(()=>checkEnglish('Yeni görev oluştur.','objective'), /STE-100/)
      assert.throws(()=>checkEnglish('Yeni görev oluştur. Select “Görevi kaydet”.','rules'), /STE-100/)
      assert.throws(()=>checkEnglish('Read '.repeat(26),'objective'), /shorter/)
    }
  } finally {
    locale.setLanguage(original, 'en')
  }
})

test('CR-233 include only regular runtime files in the approved folders', t => {
  const { inventory: list } = require('../out/buildIdentity')
  const files = list(root)
  for (const file of ['out/i18n/translator.js','media/i18n/en.json','media/i18n/tr.json',
    'l10n/bundle.l10n.json','l10n/bundle.l10n.tr.json']) assert.ok(files.includes(file))
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-catalog-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'out','i18n'),{recursive:true})
  fs.mkdirSync(path.join(dir,'media','i18n'),{recursive:true})
  fs.mkdirSync(path.join(dir,'l10n'))
  fs.mkdirSync(path.join(dir,'media','other'))
  assert.throws(()=>list(dir),/regular file/)
  fs.rmdirSync(path.join(dir,'media','other'))
  fs.symlinkSync(path.join(root,'package.json'),path.join(dir,'media','i18n','bad.json'))
  assert.throws(()=>list(dir),/regular file/)
})

test('PM-234 format visible metrics without changing raw values', () => {
  const {formatter} = require('../out/i18n/formatter')
  const en = formatter('en'), tr = formatter('tr')
  assert.equal(en.number(1234.5),'1,234.5')
  assert.equal(tr.number(1234.5),'1.234,5')
  assert.equal(tr.percent(.5),'%50')
  assert.notEqual(en.date(0),tr.date(0))
  assert.equal(tr.number(),'Kullanılamıyor')
  assert.equal(en.duration(0),'00:00:00')
  assert.equal(tr.duration(90061000),'25:01:01')
  assert.equal(en.count(1,'item','items'),'1 item')
  assert.equal(en.count(2,'item','items'),'2 items')
})

test('PM-235 require each parameter and allow a different order', () => {
  const {checkCatalog} = require('../out/i18n')
  const source = {status:'{task} in {project}'}, target = {status:'{project} / {task}'}
  for (const [i,[en,tr]] of catalogs().entries())
    assert.deepEqual(checkCatalog(en,tr,i?'media/i18n/tr.json':'l10n/bundle.l10n.tr.json'),[])
  assert.deepEqual(checkCatalog(source,target,'test'),[])
  assert.equal(translator(source,target)('status',{project:'A',task:'B'}),'A / B')
  assert.deepEqual(checkCatalog(source,{status:'{task}'},'tr.json'),['tr.json: invalid parameters for status'])
  assert.equal(checkCatalog(source,{other:'x'},'tr.json').length,2)
})

test('PM-255 keep database values, memory keys and protocol fields stable', t => {
  const {Store} = require('../out/store')
  const {toolSchemas, call} = require('../out/mcp')
  const {categories} = require('../out/memory')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-policy-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store = new Store(':memory:')
  const project = store.project(dir,'Okuma Rafı')
  const snapshot = () => ({
    items:store.all('SELECT * FROM items'),
    memory:[...categories],
    schema:toolSchemas(),
    title:call(store,project.id,'get_context',{}).project.title
  })
  const before = snapshot()
  assert.ok(before.schema.length>0 && before.items.length>0)
  assert.equal(before.title,'Okuma Rafı')
  const original = locale.language
  try {
    locale.setLanguage('tr','en')
    assert.deepEqual(snapshot(),before)
    locale.setLanguage('en','tr')
    assert.deepEqual(snapshot(),before)
  } finally { locale.setLanguage(original,'en') }
})

test('PM-236 resolve native labels without translating control identifiers', () => {
  const manifest = require('../package.json'), en = require('../package.nls.json'), tr = require('../package.nls.tr.json')
  assert.deepEqual(Object.keys(en).sort(),Object.keys(tr).sort())
  for (const [,key] of JSON.stringify(manifest).matchAll(/%([\w.-]+)%/g))
    assert.ok(en[key]?.trim() && tr[key]?.trim(),key)
  const c = manifest.contributes
  assert.ok(c.commands.every(item=>item.title.startsWith('%') && !item.command.includes('%')))
  assert.equal(JSON.stringify(c.menus).includes('%'),false)
  assert.ok(tr['pm.tree.welcome'].includes('command:workbench.action.files.openFolder'))
})

test('PM-241 update a mounted panel and preserve literal text on reconnect', async t => {
  const {bindLocale,localeScript} = require('../out/i18n')
  const messages = []
  const connection = bindLocale({postMessage: async data => { messages.push(data); return true }})
  t.after(()=>{connection.dispose();locale.setLanguage('en','en')})
  const browser = await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage()
  await page.setContent('<button data-i18n="Cancel"></button><input><output></output>')
  assert.doesNotThrow(() => new (require('node:vm').Script)(localeScript()))
  await page.addScriptTag({content:localeScript()})
  await page.fill('input','keep')
  locale.setLanguage('tr','en')
  connection.ready()
  assert.equal(messages.length,2)
  assert.equal(messages[1].language,'tr')
  await page.evaluate(data=>{
    window.dispatchEvent(new MessageEvent('message',{data}))
    document.querySelector('output').textContent = window.pmI18n.text('Command: {name}',{name:'<img src=x>'})
  },messages[0])
  assert.equal(await page.textContent('button'),'İptal')
  assert.equal(await page.inputValue('input'),'keep')
  assert.equal(await page.locator('img').count(),0)
  assert.equal(await page.textContent('output'),'Komut: <img src=x>')
})

test('PM-237 preserve tree identity on refresh', async t => {
  const {tr}=require('../out/i18n'), {statuses}=require('../out/store')
  const src=fs.readFileSync(path.join(root,'src/extension.ts'),'utf8')
  assert.match(src,/row.id = item.id/)
  assert.match(src,/new v.TreeItem\(item.title/)
  const items=['phase','sprint','task'].map((kind,i)=>({kind,id:String(i),title:'Complete',status:'done'}))
  const selected=items[2].id
  const render=()=>items.map(item=>({id:item.id,title:item.title,label:tr(statuses[item.status])}))
  const en=render()
  locale.setLanguage('tr','en')
  try {
    const rows=render()
    assert.deepEqual(rows.map(r=>r.id),en.map(r=>r.id))
    assert.deepEqual(rows.find(r=>r.id===selected),{id:'2',title:'Complete',label:'Tamamlandı'})
    assert.match(src,/onLanguageChange\(\(\) => \{[^]+?invalidate\(\)/)
  } finally {locale.setLanguage('en','en')}
})

test('PM-238 map localized choices to their original action', async t => {
  const {dialogs}=require('../out/i18n')
  let writes=0, selected
  const result = dialogs({showWarningMessage: async (text,options,...items)=>items.find(x=>x.title===selected)})
  for (const lang of ['tr','en']) {
    locale.setLanguage(lang, 'en')
    for (const [choice,id] of [[lang==='tr'?'Kabul et':'Accept','Accept'],[lang==='tr'?'İptal':'Cancel','Cancel'],[undefined,undefined]]) {
      selected=choice
      const answer=await result.showWarningMessage('Accept the task and its evidence?',{modal:true},'Accept','Cancel')
      assert.equal(answer,id)
      if(answer==='Accept') writes++
    }
  }
  assert.equal(writes,2)
})

test('PM-240 persist only an explicit language choice', async t => {
  const code = fs.readFileSync(path.join(root,'src/extension.ts'),'utf8')
  const block = code.slice(code.indexOf('  const syncLanguage'),code.indexOf('  context.subscriptions.push(v.workspace.onDidChangeConfiguration'))
  let saved='auto', choice=2, handler, writes=0
  const v={env:{language:'en'}, ConfigurationTarget:{Global:1},
    workspace:{getConfiguration:()=>({get:()=>saved,update:(key,value,scope)=>{assert.equal(scope,1);saved=value;writes++}})},
    commands:{registerCommand:(id,fn)=>{assert.equal(id,'pm.language');handler=fn}},
    window:{showQuickPick:items=>{assert.deepEqual(Array.from(items,x=>x.id),['auto','en','tr','de','es','it','fr']);return items[choice]},showInformationMessage:()=>{}}}
  const load=()=>require('node:vm').runInNewContext(block,{v,displayDialogs:require('../out/i18n').dialogs,context:{subscriptions:[]},setLanguage:locale.setLanguage,tr:s=>s})
  load()
  await handler()
  locale.setLanguage('en','en')
  load()
  assert.equal(locale.language,'tr')
  choice=-1
  await handler()
  assert.equal(writes,1)
  assert.equal(saved,'tr')
  locale.setLanguage('en','en')
})

test('PM-242 update field labels without modifying drafts', async t => {
  const fields = require('../out/planScope').planningInstructions.split('\n')
  const labels = ['Objective','Technical requirements','Decision','Reason','Alternative','Task rules','Design criteria','Expected files','Affected tasks','Change requests','Regression tests','Implementation steps','Constraints','Edge cases','Definition of done','Validation procedure','Rollback strategy']
  assert.ok(fields.length>1)
  const [en,tr]=catalogs()[1]
  for(const key of labels) assert.ok(en[key] && tr[key] && en[key]!==tr[key])
  const browser=await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.addInitScript(()=>{window.acquireVsCodeApi=()=>({postMessage(){}})})
  await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(require('../out/screen').documentHtml(false)))
  const actual=await page.evaluate(({tr,labels})=>{
    const main=document.querySelector('main')
    main.innerHTML='<textarea>Draft · Çalışma</textarea>'+labels.map(x=>'<b data-i18n="'+x+'">'+x+'</b>').join('')
    const area=main.firstChild
    area.focus()
    area.setSelectionRange(2,4)
    window.pmI18n.apply({type:'locale',language:'tr',labels:tr})
    return [area.value,area.selectionStart,area.selectionEnd,document.activeElement===area,...Array.from(main.querySelectorAll('b'),e=>e.textContent)]
  },{tr,labels})
  assert.deepEqual(actual,['Draft · Çalışma',2,4,true,...labels.map(k=>tr[k])])
})

test('PM-243 retain decision and file link in both memory views', async t => {
  const {memoryReport}=require('../out/memoryReport')
  const browser=await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.addInitScript(()=>{window.sent=[]; window.acquireVsCodeApi=()=>({postMessage:x=>window.sent.push(x)})})
  const html=memoryReport({category:'Decisions',summary:['Keep the original command.'],sections:[],files:['src/one.ts'],related:[],requirements:[],evidence:[]})
  await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(html))
  for (const [lang,labels] of [['en',catalogs()[1][0]],['tr',catalogs()[1][1]]]) {
    const data=await page.evaluate(data=>{
      window.pmI18n.apply(data)
      const link=document.querySelector('[data-action=file0]')
      link.click()
      return [document.querySelector('h1').textContent,link.textContent,window.sent.at(-1),document.querySelector('.results p').textContent]
    },{type:'locale',language:lang,labels})
    assert.deepEqual(data,['Keep the original command.','src/one.ts','file0',labels['No test results.']])
  }
})

test('PM-244 translate impact labels without changing the graph', async t => {
  const {memoryReport}=require('../out/memoryReport')
  const browser=await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.addInitScript(()=>{window.acquireVsCodeApi=()=>({postMessage(){}})})
  const html=memoryReport({summary:['Root'],sections:[],files:[],related:['A','B'],risk:'High',requirements:[],evidence:[]})
  await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(html))
  for(const [language,labels] of [['tr',catalogs()[1][1]],['en',catalogs()[1][0]]]) {
    const actual=await page.evaluate(data=>{
      window.pmI18n.apply(data)
      const risk=document.querySelector('[data-risk]')
      return [risk.dataset.risk,risk.textContent,...['.branches strong','.branches button','[data-action^=file]'].map(x=>document.querySelectorAll(x).length)]
    },{type:'locale',language,labels})
    assert.deepEqual(actual,['High',labels.High,1,2,0])
  }
})

test('PM-245 refresh local metrics from the same provider result', async t => {
  const {activity}=require('../out/roleMonitor'),{metric}=require('../out/usage')
  const job={calls:[{tokens:1234,provider:'Codex'},{tokens:0,provider:'Codex'}]}
  for(const lang of ['tr','en']) {
    locale.setLanguage(lang,'en')
    const view=()=>activity({profiles:{roles:{}}},job).requests
    assert.ok(view()[0].includes(metric(1234)))
    assert.ok(view()[1].includes('0 token'))
    assert.deepEqual(view(),view())
    assert.equal(job.calls.length,2)
  }
})

test('PM-246 keep policy keys and skill names stable', async t => {
  const {designOptions,skillNames,rules}=require('../out/design')
  const {tr}=require('../out/i18n')
  const names=[...skillNames]
  try {
    locale.setLanguage('tr','en')
    const entry=designOptions('Strict',tr).find(o=>o.description)
    assert.equal(entry.label,'Katı')
    assert.equal(entry.id,'Strict')
    assert.notEqual(entry.detail,rules.Strict)
    assert.deepEqual(skillNames.map(s=>tr(s)),names)
  } finally {locale.setLanguage('en','en')}
})

async function monitorPage(t) {
  const browser=await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<main id="app"></main>')
  await page.evaluate(()=>{window.calls=[];window.acquireVsCodeApi=()=>({getState(){},postMessage:m=>window.calls.push(m)})})
  await page.addScriptTag({content:require('../out/i18n').localeScript()})
  await page.addScriptTag({path:'media/orchestrator.js'})
  const data={kind:'snapshot',title:'Sample',reports:[],edges:[],progress:{done:0,total:1,percent:0},
    x:{id:'run',phase:'Running',policy:'Assisted',limit:1,started:Date.now(),events:[],jobs:[
      {id:'a',title:'History',status:'review',events:[],files:[],checks:[],attempts:0,sprint:'Sprint 1'}]}}
  await page.evaluate(data=>window.dispatchEvent(new MessageEvent('message',{data})),data)
  return page
}
async function switchLocale(page,language) {
  await page.evaluate(data=>window.pmI18n.apply(data),{type:'locale',language,labels:require('../media/i18n/'+language+'.json')})
}

test('PM-247 navigate all seven views with the keyboard in both languages', async t => {
  const page=await monitorPage(t)
  for (const language of ['tr','en']) {
    await switchLocale(page,language)
    const tabs=page.locator('nav button')
    const labels=catalogs()[1][language==='tr'?1:0]
    assert.deepEqual(await tabs.allTextContents(),['Overview','Execution','Agents','Reviews','Tests','Usage','History'].map(k=>labels[k]))
    await tabs.first().focus()
    for(let i=0;i<7;i++){
      if(i) await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      assert.equal(await tabs.nth(i).getAttribute('aria-pressed'),'true')
    }
    assert.ok((await page.textContent('main')).includes(labels['No saved runs.']))
  }
})

test('PM-248 keep model IDs and policy values stable', async t => {
  const {profileChoices}=require('../out/agentSettings')
  const {defaults}=require('../out/agentProfiles')
  const tr=catalogs()[0][1], profiles=defaults(), before=JSON.stringify(profiles)
  const choices=profileChoices('Select the role',Object.keys(profiles.roles),s=>tr[s]||s)
  assert.deepEqual(choices.map(x=>x.id),Object.keys(profiles.roles))
  assert.equal(JSON.stringify(profiles),before)
  assert.equal(profileChoices('Select the model',['Default','custom:v2.1-test'],s=>tr[s])[1].label,'custom:v2.1-test')
  const page=await monitorPage(t)
  await page.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{data:{kind:'snapshot',title:'Sample',reports:[]}})))
  await switchLocale(page,'tr')
  assert.deepEqual(await page.locator('option').evaluateAll(rows=>rows.map(x=>[x.value,x.textContent])),
    [['Supervised','Denetimli'],['Assisted','Destekli'],['Autonomous','Otonom']])
})

test('PM-249 retain counters and elapsed time across live changes', async t => {
  const page=await monitorPage(t)
  const started=Date.now()-2000
  const report=passed=>page.evaluate(({passed,started})=>window.dispatchEvent(new MessageEvent('message',{data:{
    kind:'checks',id:'run',live:{a:{stage:'Task tests',started,command:'node --test',passed,failed:0,skipped:0}}
  }})),{passed,started})
  await report(1)
  const timer=page.locator('.liveSteps time')
  const before=await timer.textContent()
  await switchLocale(page,'tr')
  await report(2)
  assert.equal(await page.textContent('.liveResult'),'2 geçti  ·  0 başarısız  ·  0 atlandı')
  await switchLocale(page,'en')
  assert.equal(await page.textContent('.liveResult'),'2 passed  ·  0 failed  ·  0 skipped')
  assert.equal(await timer.getAttribute('data-start'),String(started))
  await page.waitForFunction(old=>document.querySelector('.liveSteps time').textContent>old,before,{timeout:4000})
})

test('PM-239 localize both provider diagnostics without changing CLI names', async t => {
  const {connections}=require('../out/diagnostics'), {tr}=require('../out/i18n')
  const {key}=require('../out/store')
  const real=fs.realpathSync(root)
  try {
    locale.setLanguage('tr','en')
    const states=await connections({root:real,project:key(real),trusted:()=>true,command:()=>{throw Error('not installed')}})
    for(const [i,name] of ['Codex','Claude Code'].entries()){
      assert.ok(states[i].includes(name+' kurulumunu'))
      assert.ok(states[i].includes('kullanılamıyor'))
    }
    for (const key of Object.keys(catalogs()[0][0]).filter(k=>k.includes('mcp get plan_manager')))
      assert.deepEqual(Buffer.from(tr(key).split('`')[1]),Buffer.from(key.split('`')[1]))
  } finally {locale.setLanguage('en','en')}
})

test('PM-250 require approval and retain raw evidence', async t => {
  const {permissions}=require('../out/orchestrator')
  const {dialogs}=require('../out/i18n')
  const detail='node --test · exit 0 · 21/21'
  for (const language of ['tr','en']) {
    locale.setLanguage(language,'en')
    for(const risk of ['high','critical'])
      assert.equal(permissions({policy:'Autonomous',automatic:true},risk).accept,false)
    const ui=dialogs({showWarningMessage:async(title,options)=>{
      assert.equal(options.detail,detail)
      assert.equal(title,catalogs()[0][language==='tr'?1:0]['Review the task evidence.'])
      return undefined
    }})
    assert.equal(await ui.showWarningMessage('Review the task evidence.',{modal:true,detail},'Continue'),undefined)
  }
})

test('PM-251 keep the current run, scroll and keyboard focus after reconnect', async t => {
  const page=await monitorPage(t)
  await page.addStyleTag({content:'main{min-height:2200px}'})
  await page.locator('nav button').nth(3).click()
  await page.evaluate(()=>window.scrollTo(0,300))
  const snapshot=()=>page.evaluate(()=>[
    document.querySelector('nav [aria-pressed=true]').dataset.control,
    document.activeElement.dataset.control, window.scrollY])
  assert.deepEqual(await snapshot(),['Reviews','Reviews',300])
  for(const lang of ['tr','en']){
    await switchLocale(page,lang)
    assert.deepEqual(await snapshot(),['Reviews','Reviews',300])
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  }
  const messages=await page.evaluate(()=>window.calls)
  assert.ok(messages.filter(x=>x.run==='run' && x.action==='sync').length>=2)
  assert.equal(messages.filter(x=>x.action==='start').length,0)
  assert.deepEqual([...new Set(messages.map(m=>m.run).filter(Boolean))],['run'])
})

test('PM-256 check static control labels and translation coverage', async t => {
  const examples = new Set(['npm ci --ignore-scripts --no-audit --no-fund', '{"Codex/model":{"input":0,"cached":0,"output":0}}'])
  function scan(file, source, en, tr) {
    const errors = []
    collect(file, source, row => {
      const key = row.value
      if (row.context !== 'control' || !/[a-zA-Z]{2}/.test(key) || examples.has(key)) return
      if (!Object.hasOwn(en,key) || !tr[key]?.trim()) errors.push(file + ':' + row.line + ' ' + key)
    })
    return errors
  }
  const host = require('../l10n/bundle.l10n.json')
  const translated = require('../l10n/bundle.l10n.tr.json')
  const fixture = '\nconst option = {title: "Accept"}'
  assert.deepEqual(scan('host.ts',fixture,host,{ ...translated, Accept: undefined }),['host.ts:2 Accept'])
  assert.deepEqual(scan('host.ts',fixture.replace('Accept','New control'),host,translated),['host.ts:2 New control'])
  const errors = []
  for (const file of [...sources('src'), ...sources('media')]) {
    const source = fs.readFileSync(path.join(root,file),'utf8')
    if (file.startsWith('media/')) errors.push(...scan(file,source,require('../media/i18n/en.json'),require('../media/i18n/tr.json')))
    else if (source.includes("from 'vscode'")) errors.push(...scan(file,source,host,translated))
  }
  assert.deepEqual(errors,[])
})

test('PM-257 keep controls accessible in three themes and two widths', async t => {
  const page=await monitorPage(t)
  await page.addStyleTag({path:'media/orchestrator.css'})
  await page.emulateMedia({reducedMotion:'reduce'})
  let reference
  for(const width of [320,1440]) for(const theme of ['light','dark','high-contrast']) {
    await page.setViewportSize({width,height:800})
    await page.evaluate(theme=>{
      document.body.className='vscode-'+theme
      document.body.style.cssText='--vscode-font-family:system-ui;--vscode-font-size:14px;--vscode-focusBorder:currentColor;--vscode-foreground:'+(theme==='light'?'black':'white')
    },theme)
    for(const lang of ['en','tr']){
      await switchLocale(page,lang)
      const controls=await page.locator('button').evaluateAll(buttons=>buttons.map(b=>{
        const box=b.getBoundingClientRect()
        return [b.dataset.control,box.width>0 && box.left>=0 && box.right<=innerWidth+1 &&
          b.scrollWidth<=b.clientWidth+1 && b.scrollHeight<=b.clientHeight+1,getComputedStyle(b).transitionDuration]
      }))
      const ids=controls.map(c=>c[0])
      reference ??= ids
      assert.ok(ids.length>=7)
      assert.deepEqual(ids,reference)
      assert.deepEqual(controls.filter(c=>!c[1]||c[2]!=='0s'),[],theme+' '+width+' '+lang)
      await page.locator('nav button').first().focus()
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.control),'Execution')
      assert.deepEqual(await page.evaluate(()=>document.getAnimations().map(a=>a.animationName)),[])
    }
  }
})

test('PM-258 stream a real test process through both panel locales', async t => {
  const page=await monitorPage(t)
  const o=require('../out/orchestrator')
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-bilingual-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.writeFileSync(path.join(dir,'test.test.cjs'),"const t=require('node:test');t('one',()=>{});t('two',()=>new Promise(r=>setTimeout(r,400)))")
  const seen=[]
  let chain=Promise.resolve()
  const result=await o.checkScript(dir,o.scripts(dir)[0],new AbortController().signal,true,dir,c=>{
    const step=c && {...c,stage:'Task tests'}
    chain=chain.then(async()=>{
      if(step?.passed===1) await switchLocale(page,'tr')
      await page.evaluate(step=>window.dispatchEvent(new MessageEvent('message',{data:{
        kind:'checks',id:'run',live:step?{a:step}:{}
      }})),step)
      seen.push(await page.locator('.liveResult').allTextContents())
    })
    chain.catch(()=>{})
  })
  await chain
  assert.ok(result.ok,result.summary)
  assert.match(result.summary,/2 passed, 0 failed, 0 skipped/)
  assert.deepEqual(seen.map(x=>x[0]?.split('  ·')[0]),['0 passed','1 geçti','2 geçti',undefined])
  assert.equal(await page.evaluate(()=>window.calls.some(m=>m.action==='start')),false)
})

test('PM-259 verify links and image paths in both guide pairs', async t => {
  for(const name of ['README','INSTALL']) for(const suffix of ['','.tr']) {
    const file=name+suffix+'.md'
    const body=fs.readFileSync(path.join(root,file),'utf8')
    assert.ok(body.includes(']('+name+(suffix?'':'.tr')+'.md)'))
    for(const [,target] of body.matchAll(/\]\(([^)]+)\)/g)){
      if (/^https?:/.test(target)) continue
      const [local,fragment]=target.split('#')
      const dest=path.join(root,local||file)
      assert.ok(fs.statSync(dest).isFile(),target)
      if (!fragment) continue
      const headers=fs.readFileSync(dest,'utf8').split('\n').filter(s=>/^#+ /.test(s))
        .map(s=>s.toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu,'').trim().replaceAll(' ','-'))
      assert.ok(headers.includes(decodeURIComponent(fragment)),file+' '+target)
    }
  }
})

test('PM-260 reject an incomplete extension before packaging', async t => {
  const { inventory: list } = require('../out/buildIdentity')
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-vsix-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const files=list(root)
  for(const file of files) {
    fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true})
    fs.copyFileSync(path.join(root,file),path.join(dir,file))
  }
  assert.deepEqual(list(dir),files)
  const resources=files.filter(name=>/^(package\.nls|l10n\/|media\/i18n|out\/i18n\/)/.test(name))
  assert.ok(resources.length>=11)
  for(const file of resources){
    fs.unlinkSync(path.join(dir,file))
    assert.throws(()=>list(dir),e=>e.message.includes(file.replace(/^out\//,'').replace(/\.js$/,'')))
    fs.copyFileSync(path.join(root,file),path.join(dir,file))
  }
})

test('PM-261 preserve record names and action IDs across language changes', async t => {
  const browser=await require('playwright-core').chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:320,height:800}})
  await page.addInitScript(()=>{window.acquireVsCodeApi=()=>({postMessage(){}})})
  await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(require('../out/screen').documentHtml(false)))
  await page.evaluate(()=>{
    document.querySelector('main').innerHTML='<header><span class="status">In progress</span><span class="count">28/29 tasks complete</span><nav aria-label="Actions"><button data-action="details" aria-label="Open details"><span>Open details</span></button></nav></header><button data-action="details" class="child"><span class="child-title">History</span><span class="child-state">Complete</span></button><h2>Acceptance criteria <span>0/2</span></h2><details id="graph"><summary>Dependency graph · 0 links</summary></details>'
  })
  for(const lang of ['tr','en','tr']){
    await switchLocale(page,lang)
    assert.equal(await page.textContent('#graph summary'),lang==='tr'?'Bağımlılık grafiği · 0 bağlantı':'Dependency graph · 0 links')
    const actual=await page.evaluate(()=>[...['.status','.count','button span','.child-title','.child-state','h2'].map(q=>document.querySelector(q).textContent),document.querySelector('button').dataset.action])
    assert.deepEqual(actual,lang==='tr'?['Devam ediyor','28/29 görev tamamlandı','Ayrıntıları aç','History','Tamamlandı','Kabul kriterleri 0/2','details']:['In progress','28/29 tasks complete','Open details','History','Complete','Acceptance criteria 0/2','details'])
  }
  const {memoryReport}=require('../out/memoryReport')
  await page.goto('data:text/html;charset=utf-8,'+encodeURIComponent(memoryReport({summary:['History','Risk · Medium'],sections:[],files:[],related:[],risk:'Medium',alternate:'Project Memory',requirements:[],evidence:[]})))
  await switchLocale(page,'tr')
  assert.equal(await page.textContent('header small'),'Risk · Orta')
  assert.equal(await page.textContent('[data-action=switch]'),'Proje Hafızası ↗')
  await switchLocale(page,'en')
  assert.equal(await page.textContent('[data-action=switch]'),'Project Memory ↗')
})

test('PM-261 localize the monitor status, empty sessions and token limit', async t => {
  const page=await monitorPage(t)
  for(const lang of ['tr','en']){
    await switchLocale(page,lang)
    const tabs=page.locator('nav button')
    await tabs.first().click()
    assert.equal(await page.locator('.task small').first().textContent(),lang==='tr'?'◇ İnceleme':'◇ Review')
    assert.equal(await page.locator('.task span').first().textContent(),'History')
    await tabs.nth(2).click()
    assert.ok((await page.textContent('main')).includes(lang==='tr'?'Etkin oturum yok.':'No active sessions.'))
    await tabs.nth(5).click()
    assert.ok((await page.textContent('main')).includes(lang==='tr'?'Sınır yok':'No limit'))
  }
})

test('PM-262 validate each catalog and keep the project language fixed', t => {
  const {checkCatalog, tr} = require('../out/i18n')
  const {formatter} = require('../out/i18n/formatter')
  const {chatRule, projectRule} = require('../out/chatGuidance')
  const settings = require('../package.json').contributes.configuration.properties
  for (const name of ['aiPlanner.language','aiPlanner.conversationLanguage'])
    assert.deepEqual(settings[name].enum, locale.choices)
  assert.deepEqual(settings['aiPlanner.projectLanguage'].enum, ['en'])
  t.after(() => locale.setLanguage('en','en'))
  for (const [lang, host, name, action, region] of [
    ['de','de-AT','German','Akzeptieren','de-DE'],
    ['es','ES_mx','Spanish','Aceptar','es-ES'],
    ['it','it-CH','Italian','Accetta','it-IT'],
    ['fr','fr-CA','French','Accepter','fr-FR'],
  ]) {
    for (const [base, target] of [
      ['package.nls.json','package.nls.'+lang+'.json'],
      ['l10n/bundle.l10n.json','l10n/bundle.l10n.'+lang+'.json'],
      ['media/i18n/en.json','media/i18n/'+lang+'.json'],
    ]) assert.deepEqual(checkCatalog(require('../'+base),require('../'+target),target),[])
    locale.setLanguage('auto',host)
    assert.equal(locale.language,lang)
    assert.equal(tr('Accept'),action)
    assert.equal(locale.regional(),region)
    assert.equal(formatter(lang).number(23456.7),new Intl.NumberFormat(region).format(23456.7))
    assert.equal(chatRule(lang),'Use '+name+' in chat. '+projectRule)
    assert.deepEqual(locale.languagePolicy({language:lang,conversationLanguage:lang,projectLanguage:lang},'en'),
      {ui:lang,conversation:lang,project:'en'})
  }
  locale.setLanguage('../fr','tr')
  assert.equal(tr('Accept'),'Accept')
})

test('PM-262 change all seven monitor tabs without a reload', async t => {
  const page = await monitorPage(t)
  for (const lang of ['de','es','it','fr','tr','en']) {
    await switchLocale(page,lang)
    const labels = require('../media/i18n/'+lang+'.json')
    assert.equal(await page.locator('html').getAttribute('lang'),lang)
    assert.deepEqual(await page.locator('nav button').allTextContents(),
      ['Overview','Execution','Agents','Reviews','Tests','Usage','History'].map(key=>labels[key]))
  }
})
