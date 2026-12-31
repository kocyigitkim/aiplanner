const test = require('node:test'),
  assert = require('node:assert/strict')
const { locate } = require('../out/sourceContext')
test('Index local functions and reject false targets', () => {
  const code =
    'function other() {}\nfunction show(){ if(ok){other()} obj.show(); /* hidden() */ }\nfunction hidden(){}'
  assert.deepEqual(locate(code, 'show').calls, [{ name: 'other', line: 1 }])
  assert.equal(locate(code, 'sho').incomplete, true)
  assert.equal(locate(code + '\nfunction show(){}', 'show').incomplete, true)
})

test('Find the body after destructured parameters and default values', () => {
  const text = [
    'function show({ title }, options = make({ size: 1 })) {',
    '  return other(title)',
    '}',
    'function other() {}',
  ].join('\n')
  const result = locate(text, 'show')
  assert.equal(result.end, 3)
  assert.deepEqual(result.calls, [{ name: 'other', line: 4 }])
  assert.equal(
    locate('function show(x: string): void;\nfunction next() {}', 'show').incomplete,
    true,
  )
})
