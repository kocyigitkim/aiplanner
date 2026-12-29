const { test } = require('node:test')
const assert = require('node:assert/strict')
const { memoryReport } = require('../out/memoryReport')
const { chromium } = require('playwright-core')
const input = {
  title: 'Memory details',
  category: 'Task history',
  summary: ['Check <script>alert(1)</script> · Complete', 'Observed'],
  files: ['test.js'],
  related: ['Task A'],
  sections: [['Source', ['Source record']]],
  requirements: ['Acceptance criteria · First|Second'],
  evidence: ['First · test.js · OK', 'Passed · suite (28/28 on host) · 12734 ms'],
}
test('Results and evidence stay separate', () => {
  const html = memoryReport(input)
  assert.match(html, /28\/28/)
  assert.match(html, /1 \/ 2/)
  assert.doesNotMatch(html, /<script>alert/)
  assert.doesNotMatch(
    memoryReport({ ...input, evidence: ['Failed · test · 2 ms'] }),
    /All tests passed/,
  )
  assert.match(memoryReport({ ...input, evidence: [] }), /No test results/)
})
test('Report tabs, replay, actions, motion and layout', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const category of ['Task history', undefined]) {
    const page = await browser.newPage()
    await page.evaluate(
      () => (window.acquireVsCodeApi = () => ({ postMessage: (m) => (window.last = m) })),
    )
    await page.setContent(memoryReport({ ...input, category, alternate: 'Switch' }))
    await page.click('#replay')
    await page.waitForSelector('.stage:last-child[aria-pressed=true]', { timeout: 5000 })
    await page.click('nav button:nth-child(2)')
    await page.click('#pages [data-action=file0]', { timeout: 3000 })
    assert.equal(await page.evaluate(() => window.last), 'file0')
    await page.click('nav button:last-child')
    assert.ok(await page.isVisible('text=Source record'))
    await page.click('nav button:first-child')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await page.locator('circle').evaluate((e) => getComputedStyle(e).animationName),
      'none',
    )
    for (const [width, theme] of [
      [320, 'light'],
      [480, 'high-contrast'],
      [1024, 'dark'],
    ]) {
      await page.setViewportSize({ width, height: 800 })
      await page.evaluate((theme) => (document.body.className = 'vscode-' + theme), theme)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        theme,
      )
    }
  }
})
test('Show the shelf only for matching evidence', () => {
  const evidence = [
    'After the search for Lake, clearing the search kept the reading filter and restored Lake House and Forest.',
    'Selecting all statuses restored all four book titles in their original order.',
  ]
  for (const category of ['Task history', undefined]) {
    const html = memoryReport({ ...input, category, evidence })
    assert.deepEqual(
      [...html.matchAll(/<span class=books>(.*?)<\/span>/g)].map((m) => m[1].match(/<i>/g).length),
      [1, 2, 4],
    )
  }
  assert.doesNotMatch(memoryReport(input), /<span class=books>/)
})
