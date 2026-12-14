import { describe, expect, test } from 'bun:test'
import { tomlNames, wranglerNames } from './workerNameConflicts.js'

describe('tomlNames', () => {
  test('returns the top-level name and each environment name, ignoring other sections', () => {
    const source = `name = "app" # the base name
[env.staging]
name = 'custom-staging'
[env."prod"]
[other.section]
name = "ignored"
`
    expect(tomlNames(source)).toEqual(['app', 'custom-staging', 'app-prod'])
  })

  test('keeps # inside quoted strings', () => {
    expect(tomlNames('name = "app#1"\n')).toEqual(['app#1'])
  })

  test.each([
    ['[env.a]\nname = "x"\n', 'Wrangler config has no valid top-level name'],
    ['name = "app"\n[env.broken\n', 'Malformed TOML section'],
    ['name = "app\n', 'Unterminated TOML string'],
    ['name = 42\n', 'Wrangler name must be a string'],
  ])('rejects %j', (source, message) => {
    expect(() => tomlNames(source)).toThrow(message)
  })
})

describe('wranglerNames', () => {
  test('returns the top-level name and derived or configured environment names', () => {
    expect(wranglerNames({ name: 'app', env: { staging: {}, prod: { name: 'custom' } } })).toEqual([
      'app',
      'app-staging',
      'custom',
    ])
  })

  test('returns only the top-level name when no environments are declared', () => {
    expect(wranglerNames({ name: 'app' })).toEqual(['app'])
  })

  test('rejects a missing top-level name and an empty environment name', () => {
    expect(() => wranglerNames({})).toThrow('Wrangler config has no valid top-level name')
    expect(() => wranglerNames({ name: 'app', env: { staging: { name: '' } } })).toThrow(
      'Wrangler env.staging.name must be a non-empty string'
    )
  })
})
