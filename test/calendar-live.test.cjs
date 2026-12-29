const { test } = require('node:test')
const assert = require('node:assert/strict')
const { dateValue } = require('../out/roadmap')

test('accepts leap day in a leap year', () => {
  assert.equal(dateValue('2028-02-29'), Date.UTC(2028, 1, 29) / 86400000)
})

test('rejects February 29 in a non-leap year', () => {
  assert.throws(() => dateValue('2027-02-29'), /Geçerli tarih girin\./)
})
