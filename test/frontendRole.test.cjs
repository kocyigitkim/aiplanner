const test = require('node:test'),
  a = require('node:assert/strict'),
  { frontendOrder, visualReport, viewWidths } = require('../out/frontendRole')
test('PM-210 keep the UI scope and require rendering', () => {
  a.throws(() => frontendOrder({ 'migrations/one.sql': null }, ''), /UI files/)
  const o = frontendOrder({ 'ui/a.tsx': '<Menu/><button>Open</button> var(--ink)' }, 'Strict')
  a.deepEqual(o.tokens, ['--ink'])
  a.deepEqual(o.components, ['Menu', 'button'])
  a.equal(visualReport([]).ok, false)
  a.equal(visualReport([{ width: 390, overflow: false, keyboard: true }]).ok, false)
})
test('PM-210 render a keyboard control at both widths', async (t) => {
  const b = await require('playwright-core')
    .chromium.launch({ channel: 'chrome' })
    .catch((err) => {
      if (!process.env.PM_VISUAL && /not found|doesn.t exist/i.test(err.message)) {
        t.skip('Install Chrome.')
        return
      }
      throw err
    })
  if (!b) return
  try {
    const views = []
    for (const width of viewWidths) {
      const p = await b.newPage({ viewport: { width, height: 800 } })
      await p.setContent('<button onclick="this.textContent=123">Open</button>')
      await p.keyboard.press('Tab')
      await p.keyboard.press('Enter')
      views.push(
        await p.evaluate(() => ({
          width: innerWidth,
          overflow: document.documentElement.scrollWidth > innerWidth,
          keyboard: document.activeElement.textContent === '123',
        })),
      )
    }
    const report = visualReport(views)
    a.equal(report.ok, true)
    a.deepEqual(
      report.views.map((v) => v.width),
      [390, 1150],
    )
  } finally {
    await b.close()
  }
})
