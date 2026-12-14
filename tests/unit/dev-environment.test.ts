import { afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertDisposableDataset,
  dualInstanceEnvironment,
  dualInstances,
  effectiveEnvironment,
  validateDualEnvironment,
} from '../../scripts/devEnvironment'
import { resolveNativeExecutables } from '../../src/native/executables'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const configured = {
  SANITY_PROJECT_ID: 'project',
  SANITY_API_TOKEN: 'token',
  SANITY_DATASET_BROWSER: 'dev-browser',
  SANITY_DATASET_SERVER: 'dev-server',
}

describe('environment precedence', () => {
  test('the process environment wins over the file and nothing is dropped', () => {
    expect(
      effectiveEnvironment(
        { FILE_ONLY: 'a', BOTH: 'file', PAYLOAD_SANITY_FFMPEG_DIR: '/from/file' },
        { BOTH: 'process', PAYLOAD_SANITY_FFMPEG_DIR: '/from/process', UNSET: undefined }
      )
    ).toEqual({
      FILE_ONLY: 'a',
      BOTH: 'process',
      PAYLOAD_SANITY_FFMPEG_DIR: '/from/process',
    })
  })

  test('a file value applies when the process does not set it', () => {
    expect(effectiveEnvironment({ PAYLOAD_SANITY_FFMPEG_DIR: '/from/file' }, {})).toEqual({
      PAYLOAD_SANITY_FFMPEG_DIR: '/from/file',
    })
  })
})

describe('disposable datasets', () => {
  test('rejects production, prod and any case of them, and a missing value', () => {
    for (const name of ['production', 'PRODUCTION', 'prod', ' Prod ']) {
      expect(() => assertDisposableDataset(name, 'SANITY_DATASET')).toThrow('not allowed')
    }
    expect(() => assertDisposableDataset(undefined, 'SANITY_DATASET')).toThrow('Set SANITY_DATASET')
    expect(assertDisposableDataset(' dev-1 ', 'SANITY_DATASET')).toBe('dev-1')
  })
})

describe('dev:dual validation runs before anything is created', () => {
  test('names exactly the missing configuration', () => {
    expect(() => validateDualEnvironment({})).toThrow(
      'dev:dual needs SANITY_PROJECT_ID, SANITY_API_TOKEN, SANITY_DATASET_BROWSER, SANITY_DATASET_SERVER'
    )
    const { SANITY_DATASET_SERVER: _omitted, ...partial } = configured
    expect(() => validateDualEnvironment(partial)).toThrow('dev:dual needs SANITY_DATASET_SERVER.')
  })

  test('rejects a production dataset on either instance and identical datasets', () => {
    expect(() =>
      validateDualEnvironment({ ...configured, SANITY_DATASET_BROWSER: 'production' })
    ).toThrow('SANITY_DATASET_BROWSER must be a disposable dataset')
    expect(() => validateDualEnvironment({ ...configured, SANITY_DATASET_SERVER: 'prod' })).toThrow(
      'SANITY_DATASET_SERVER must be a disposable dataset'
    )
    expect(() =>
      validateDualEnvironment({ ...configured, SANITY_DATASET_SERVER: 'dev-browser' })
    ).toThrow('must be different datasets')
  })

  test('accepts two distinct disposable datasets', () => {
    expect(validateDualEnvironment(configured)).toEqual({
      browser: 'dev-browser',
      server: 'dev-server',
    })
  })
})

describe('dev:dual propagation with the canonical resolver', () => {
  const datasets = { browser: 'dev-browser', server: 'dev-server' }

  test('the server instance receives the resolved directory, the browser instance none', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pss-dual-'))
    roots.push(dir)
    for (const tool of ['ffmpeg', 'ffprobe']) {
      writeFileSync(join(dir, tool), '#!/bin/sh\n')
      chmodSync(join(dir, tool), 0o755)
    }
    // Discovery through PATH, as a developer with a system installation has it.
    const native = await resolveNativeExecutables(
      { PATH: dir },
      { systemDirectory: '/nonexistent' }
    )
    const [browser, server] = dualInstances.map((instance) =>
      dualInstanceEnvironment(instance, {
        base: { PAYLOAD_SANITY_FFMPEG_DIR: '/ignored', KEEP: 'yes' },
        datasets,
        postgresPort: '55440',
        nativeDirectory: native.directory,
      })
    )
    expect(server?.PAYLOAD_SANITY_FFMPEG_DIR).toBe(dir)
    expect(browser?.PAYLOAD_SANITY_FFMPEG_DIR).toBe('')
    expect(browser?.KEEP).toBe('yes')
  })

  test('instances never share a database, dataset, port, origin or dist directory', () => {
    const [browser, server] = dualInstances.map((instance) =>
      dualInstanceEnvironment(instance, {
        base: {},
        datasets,
        postgresPort: '55440',
        nativeDirectory: '/bin',
      })
    )
    for (const key of [
      'DATABASE_URL',
      'SANITY_DATASET',
      'PAYLOAD_SANITY_PORT',
      'PAYLOAD_SERVER_URL',
      'NEXT_DIST_DIR',
    ]) {
      expect(browser?.[key]).toBeDefined()
      expect(browser?.[key]).not.toBe(server?.[key])
    }
    expect(browser?.PAYLOAD_SANITY_PROCESSING).toBe('browser')
    expect(server?.PAYLOAD_SANITY_PROCESSING).toBe('server')
    expect(server?.PAYLOAD_SERVER_URL).toBe(`http://127.0.0.1:${server?.PAYLOAD_SANITY_PORT}`)
    expect(browser?.SANITY_DATASET).toBe('dev-browser')
    expect(server?.SANITY_DATASET).toBe('dev-server')
  })

  test('can keep the Worker on the browser instance while comparing internal server uploads', () => {
    const [browser, server] = dualInstances.map((instance) =>
      dualInstanceEnvironment(instance, {
        base: {
          SANITY_UPLOAD_WORKER_URL: 'http://127.0.0.1:8787',
          SANITY_UPLOAD_SECRET: 'test-secret',
          PAYLOAD_SANITY_SERVER_INTERNAL_UPLOAD: '1',
        },
        datasets,
        postgresPort: '55440',
        nativeDirectory: '/bin',
      })
    )
    expect(browser?.SANITY_UPLOAD_WORKER_URL).toBe('http://127.0.0.1:8787')
    expect(browser?.SANITY_UPLOAD_SECRET).toBe('test-secret')
    expect(server?.SANITY_UPLOAD_WORKER_URL).toBe('')
    expect(server?.SANITY_UPLOAD_SECRET).toBe('')
  })
})
