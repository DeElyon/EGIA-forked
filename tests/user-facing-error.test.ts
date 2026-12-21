import test from 'node:test'
import assert from 'node:assert/strict'
import { safeErrorMessage } from '../lib/user-facing-error'

test('database diagnostics are replaced with safe user copy', () => {
  const fallback = 'Please try again.'
  const messages = [
    'Failed query: select * from student where id = $1 params: secret-id',
    'relation "private_table" does not exist',
    'duplicate key value violates unique constraint "user_email_key"',
    'Invalid input syntax for type uuid: "not-an-id"',
    'password authentication failed for user "service_role"',
  ]

  for (const message of messages) {
    assert.equal(safeErrorMessage(new Error(message), fallback), fallback)
  }
})

test('clear validation messages remain useful and unknown failures use the fallback', () => {
  assert.equal(
    safeErrorMessage(new Error('Enter a valid school code.'), 'Try again.'),
    'Enter a valid school code.',
  )
  assert.equal(safeErrorMessage(new Error(''), 'Try again.'), 'Try again.')
})
