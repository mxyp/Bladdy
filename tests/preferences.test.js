import { expect, test } from 'bun:test'
import { preferences, subtitleStyle } from '../extension/preferences.ts'

test('session secrets are excluded from playback preferences', () => {
  expect(preferences({ key: 'dummy', translate: true })).toEqual(preferences())
})

test('subtitle settings preserve transparent backgrounds and validate saved values', () => {
  const values = { opacity: 0, position: 75, color: '#ff00AA', size: 160 }
  expect(subtitleStyle(values)).toEqual(values)
  expect(subtitleStyle({ opacity: -1, position: 100, color: 'bad', size: Infinity })).toEqual(subtitleStyle())
})
