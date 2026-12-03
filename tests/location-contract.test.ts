import test from 'node:test'
import assert from 'node:assert/strict'
import { parseLocator, toLocator } from '../src/shared/contracts/location.ts'

test('document_location_locator_roundtrip', () => {
  const location = { bookId: 'book-1', chapterId: 'c001', offset: 42 }
  assert.equal(toLocator(location), 'book-1:c001:42')
  assert.deepEqual(parseLocator('book-1:c001:42'), location)
})

test('document_location_rejects_malformed_locators', () => {
  assert.equal(parseLocator('book-1:c001'), null)
  assert.equal(parseLocator('book-1:c001:-1'), null)
  assert.equal(parseLocator('book-1:c001:1.5'), null)
  assert.equal(parseLocator(':c001:1'), null)
  assert.throws(
    () => toLocator({ bookId: '', chapterId: 'c001', offset: 0 }),
    /invalid DocumentLocation/,
  )
})
