const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  { Store, key, transaction } = require('../out/store'),
  { board, snapshot } = require('../out/board')
const dir = process.env.PM_OUTPUT || '.pm-release',
  screens = [],
  s = new Store(':memory:'),
  p = s.project(process.cwd(), 'Plan Manager'),
  sp = s.create(s.create(p, 'Altyapı'), 'Sprint 1')
for (const title of ['Bağlantıyı doğrula', 'Plan taslağını düzenle', 'Klavye ve dar panel desteği'])
  s.create(sp, title)
async function main() {
  fs.mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-precise-memory-info'],
  })
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const html = board(s, sp)
    for (const [theme, bg, ink] of [
      ['light', '#ffffff', '#222222'],
      ['dark', '#181a23', '#eef1fa'],
      ['hc', '#000000', '#ffffff'],
    ])
      for (const width of [320, 480, 1024]) {
        await page.setViewportSize({ width, height: 800 })
        await page.goto('about:blank')
        await page.setContent(
          '<body class="vscode-' +
            (theme === 'hc' ? 'high-contrast' : theme) +
            '" style="--vscode-editor-background:' +
            bg +
            ';--vscode-foreground:' +
            ink +
            ';--vscode-font-family:Arial"><main>' +
            html +
            '</main></body>',
        )
        await page.addStyleTag({ path: 'media/screen.css' })
        await page.addStyleTag({ path: 'media/compact.css' })
        await page.keyboard.press('Tab')
        const data = await page.evaluate(() => {
          const el = document.activeElement,
            style = getComputedStyle(el)
          const lum = (c) =>
            c
              .match(/\d+/g)
              .slice(0, 3)
              .reduce((n, v, j) => {
                const x = v / 255
                return (
                  n +
                  [0.2126, 0.7152, 0.0722][j] *
                    (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
                )
              }, 0)
          const css = getComputedStyle(document.body),
            a = lum(css.color),
            b = lum(css.backgroundColor)
          return {
            keyboard: el !== document.body,
            focus: style.outlineStyle !== 'none' || style.boxShadow !== 'none',
            overflow: document.documentElement.scrollWidth > innerWidth,
            motion: !document.getAnimations().length,
            contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          }
        })
        // Let Chromium paint the new viewport and keyboard focus before capture.
        await page.evaluate(async () => {
          await document.fonts.ready
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
        })
        const name = theme + '-' + width + '.png',
          file = dir + '/' + name,
          img = await page.screenshot({ path: file, fullPage: true }),
          baseline = (process.env.PM_REFERENCE || dir + '/baseline') + '/' + name
        const seen = new Set()
        const stops = await page.evaluate(
          () =>
            [...document.querySelectorAll('input,summary,button')].filter(
              (e) => e.checkVisibility() && !e.disabled,
            ).length,
        )
        for (let j = 0; j < stops; j++) {
          const index = await page.evaluate(() =>
            [...document.querySelectorAll('input,summary,button')].indexOf(document.activeElement),
          )
          if (index < 0 || seen.has(index)) break
          seen.add(index)
          await page.keyboard.press('Tab')
        }
        data.trap = seen.size !== stops
        data.keyboard = data.keyboard && !data.trap
        screens.push({
          theme,
          width,
          file,
          hash: key(img.toString('base64')),
          changed: fs.existsSync(baseline) ? !fs.readFileSync(baseline).equals(img) : null,
          ...data,
        })
      }
    const findings = screens.flatMap((r) =>
      Object.entries({
        keyboard: r.keyboard,
        focus: r.focus,
        contrast: r.contrast >= 4.5,
        trap: !r.trap,
        overflow: !r.overflow,
        motion: r.motion,
        baseline: r.changed === null ? null : !r.changed,
      })
        .filter(([, value]) => value !== true)
        .map(([check, value]) => ({
          screen: 'board',
          theme: r.theme,
          width: r.width,
          check,
          severity: value === null ? 'pending' : check === 'baseline' ? 'review' : 'high',
        })),
    )
    fs.writeFileSync(dir + '/audit.json', JSON.stringify({ screens, findings }, null, 2))
    if (findings.some((f) => f.severity === 'high')) process.exitCode = 1
    console.table(screens.map(({ hash, file, ...r }) => r))
    await graphTest(page, html)
    const stmt = s.db.prepare(
      "INSERT INTO items(id,project,parent,kind,title,created,updated,position) VALUES(?,?,?,'task',?,0,0,?)",
    )
    const results = {
      node: process.version,
      platform: process.platform,
      chrome: browser.version(),
      sizes: {},
    }
    let n = 3
    for (const size of [1000, 10000]) {
      transaction(s.db, () => {
        while (n < size) {
          stmt.run(String(n), p.id, sp.id, 'Task ' + n, n)
          n++
        }
      })
      const samples = []
      for (let k = 0; k < 5; k++) {
        const start = performance.now()
        snapshot(s, sp)
        const sql = performance.now() - start
        const view = board(s, sp)
        const stats = await page.evaluate((view) => {
          const main = document.querySelector('main'),
            start = performance.now()
          main.innerHTML = view
          void main.offsetHeight
          const render = performance.now()
          for (const node of main.querySelectorAll('.ticket'))
            node.hidden = !node.textContent.includes('99')
          void main.offsetHeight
          return [render - start, performance.now() - render, performance.memory?.usedJSHeapSize]
        }, view)
        samples.push([sql, ...stats])
      }
      const median = samples[0].map((_, j) => samples.map((r) => r[j]).sort((a, b) => a - b)[2])
      const reference = dir + '/performance.json'
      const prior = fs.existsSync(reference)
        ? JSON.parse(fs.readFileSync(reference)).sizes[size]?.median
        : undefined
      results.sizes[size] = {
        samples,
        median,
        over20: prior ? median.map((x, j) => x > 1.2 * prior[j]) : null,
      }
      console.log(
        size,
        'snapshot, DOM, filter ms, heap B',
        samples[0].map((_, j) => samples.map((r) => r[j]).sort((a, b) => a - b)[2]),
      )
    }
    fs.writeFileSync(dir + '/performance.json', JSON.stringify(results, null, 2))
    const compare = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    await compare.setContent(
      require('../out/screen').designPreview('current', 'proposed', [
        { type: 'button', label: 'Save' },
        { type: 'ticket', label: 'Test' },
      ]),
    )
    const width = () =>
      compare.locator('section').evaluate((el) => el.getBoundingClientRect().width)
    if ((await width()) <= 320) throw Error('Wide preview')
    await compare.locator('#narrow').check()
    if ((await width()) !== 320) throw Error('Narrow preview')
    console.log('Design comparison preview OK')
  } finally {
    await browser.close()
    s.dispose()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

async function graphTest(page, html) {
  const assert = require('node:assert/strict')
  await page.evaluate(() => {
    window.state = { layouts: [{ key: 'a', points: [['bad', { x: -1 }]], scale: 'bad' }] }
    window.calls = []
    window.acquireVsCodeApi = () => ({
      getState: () => state,
      setState: (x) => (window.state = x),
      postMessage: (x) => calls.push(x),
    })
  })
  await page.addScriptTag({ path: 'media/screen.js' })
  const frame = (key) =>
    page.evaluate(
      ({ key, html }) =>
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'frame', key, html } })),
      { key, html },
    )
  const open = async (key) => {
    await frame(key)
    await page.locator('#graph>summary').click()
    await page.locator('#graph svg g').first().waitFor()
  }
  await frame('selection')
  const tickets = page.locator('.ticket[aria-pressed]')
  await tickets.nth(1).click()
  const active = page.locator('[data-inspector]:not([hidden])')
  assert.equal(
    await active.getAttribute('data-inspector'),
    await tickets.nth(1).getAttribute('data-target'),
  )
  const filter = page.locator('input[type=search]')
  await filter.fill('Klavye')
  assert.equal(
    await active.getAttribute('data-inspector'),
    await tickets.nth(2).getAttribute('data-target'),
  )
  await filter.fill('no-such-task')
  assert.equal(await active.count(), 0)
  await filter.fill('')
  assert.equal(await active.count(), 1)
  await open('a')
  const svg = page.locator('#graph svg'),
    first = svg.locator('g').first()
  await first.press('Enter')
  await first.press('Escape')
  assert.equal(await svg.locator('.picked').count(), 0)
  await first.focus()
  await page.evaluate(
    (html) =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'frame', key: 'a', html: html + ' ' } }),
      ),
    html,
  )
  assert.equal(await first.evaluate((el) => el === document.activeElement), true)
  const original = await svg.getAttribute('width')
  await page.locator('[data-tool=plus]').click()
  const zoom = await svg.getAttribute('width')
  assert.notEqual(original, zoom)
  const box = await first.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 62, box.y + 28, { steps: 4 })
  await page.mouse.up()
  const moved = await first.getAttribute('transform')
  assert.notEqual(moved, 'translate(16 12)')
  await open('b')
  assert.equal(await svg.getAttribute('width'), original)
  await open('a')
  assert.equal(await svg.getAttribute('width'), zoom)
  assert.equal(await first.getAttribute('transform'), moved)
  await page.locator('[data-tool=reset]').click()
  assert.equal(await svg.getAttribute('width'), original)
  assert.equal(await first.getAttribute('transform'), 'translate(16 12)')
  await first.press('Enter')
  await svg.locator('g').nth(1).press('Enter')
  assert.equal(await page.evaluate(() => calls.at(-1).action), 'edge')
  console.log('Graph keyboard, Escape, drag, zoom, isolation, reset OK')
}
