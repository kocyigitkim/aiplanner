const test = require('node:test'),
  assert = require('node:assert/strict')
const { activity } = require('../out/roleMonitor')
test('PM-221 open the blocked check with the keyboard at three widths', async (t) => {
  const browser = await require('playwright-core')
    .chromium.launch({ channel: 'chrome' })
    .catch((e) => {
      if (!process.env.PM_VISUAL && /not found|doesn't exist/i.test(e.message))
        return t.skip('Install Chrome.')
      throw e
    })
  if (!browser) return
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(3000)
    await page.setContent('<main id="app"></main>')
    for (const name of ['compact', 'orchestrator'])
      await page.addStyleTag({ path: 'media/' + name + '.css' })
    await page.evaluate(
      () => (window.acquireVsCodeApi = () => ({ getState() {}, postMessage() {} })),
    )
    await page.addScriptTag({ path: 'media/orchestrator.js' })
    const j = {
      id: 'a',
      started: Date.now(),
      title: 'Verify the change',
      status: 'blocked',
      sprint: 'Sprint 1',
      attempts: 1,
      events: [],
      files: [],
      checks: [],
      blockingRole: 'tester',
      error: 'Check the test command.',
      assignments: [{ role: 'tester', files: ['a'.repeat(160)], skills: ['browser'] }],
      calls: [{ role: 'tester', provider: 'Codex', tokens: 10, selectedModel: 'sample' }],
    }
    const x = {
      jobs: [j],
      id: 'run',
      started: j.started,
      policy: 'Autonomous',
      phase: 'Paused',
      events: [],
      limit: 1,
      profiles: require('../out/agentProfiles').defaults(),
    }
    const a = activity(x, j)
    assert.match(a.requests[0], /Reported model · Unavailable/)
    await page.evaluate((data) => window.dispatchEvent(new MessageEvent('message', { data })), {
      kind: 'snapshot',
      x,
      roles: { a },
      progress: { done: 0, total: 1, percent: 0 },
      edges: [],
      reports: [{ ...x, results: [{ ...j, activity: a }] }],
      title: 'Project',
    })
    for (const width of [390, 720, 1150]) {
      await page.setViewportSize({ width, height: 800 })
      const tabs = await page.locator('nav button').all()
      assert.equal(tabs.length, 7)
      for (const b of tabs) {
        await b.click()
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await page.getByRole('button', { name: 'Agents', exact: true }).click()
      await page.getByRole('button', { name: 'Open checks for tester' }).focus()
      await page.keyboard.press('Enter')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.job), 'a')
      assert.match(await page.locator('.check-heading').textContent(), /tester/)
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    }
  } finally {
    await browser.close()
  }
})
