import { describe, expect, it } from 'bun:test'
import {
  awaitRegistry,
  NotReadyError,
  PermanentRegistryError,
} from '../../scripts/await-registry.mjs'
import { releaseOutcome } from '../../scripts/release-outcome.js'

const publishInput = {
  prepare: 'success' as const,
  mode: 'publish',
  version: 'skipped' as const,
  pack: 'success' as const,
  publish: 'success' as const,
  published: 'true',
  publicationVerify: 'success' as const,
  createRelease: 'success' as const,
  verify: 'success' as const,
}

describe('release workflow helpers', () => {
  it('accepts no-release and version-only paths without publication jobs', () => {
    expect(
      releaseOutcome({
        prepare: 'success',
        mode: 'none',
        version: 'skipped',
        pack: 'skipped',
        publish: 'skipped',
        published: '',
        publicationVerify: 'skipped',
        createRelease: 'skipped',
        verify: 'skipped',
      })
    ).toBe('no-release')
    expect(
      releaseOutcome({
        prepare: 'success',
        mode: 'version',
        version: 'success',
        pack: 'skipped',
        publish: 'skipped',
        published: '',
        publicationVerify: 'skipped',
        createRelease: 'skipped',
        verify: 'skipped',
      })
    ).toBe('versioned')
  })

  it('waits for delayed package and provenance visibility', async () => {
    let versionAttempts = 0
    let attestationAttempts = 0
    const logs: string[] = []

    await expect(
      awaitRegistry({
        name: '@klnap/payload-slug',
        version: '0.2.10',
        deadlineMs: 100,
        requestTimeoutMs: 50,
        pollMs: 5,
        now: () => 0,
        sleep: async () => undefined,
        log: (message) => logs.push(message),
        probeVersionFn: async () => {
          versionAttempts += 1
          if (versionAttempts === 1) throw new NotReadyError('version delayed')
          return '0.2.10'
        },
        probeAttestationsFn: async () => {
          attestationAttempts += 1
          if (attestationAttempts === 1) throw new NotReadyError('provenance delayed')
          return 1
        },
      })
    ).resolves.toBeUndefined()

    expect(versionAttempts).toBe(3)
    expect(attestationAttempts).toBe(2)
    expect(logs.at(-1)).toContain('and its attestations are served')
  })

  it('stops immediately on permanent registry or provenance authorization failures', async () => {
    let sleeps = 0
    await expect(
      awaitRegistry({
        name: '@klnap/payload-slug',
        version: '0.2.10',
        sleep: async () => {
          sleeps += 1
        },
        probeVersionFn: async () => {
          throw new PermanentRegistryError('registry access denied')
        },
      })
    ).rejects.toThrow('registry access denied')
    expect(sleeps).toBe(0)

    await expect(
      awaitRegistry({
        name: '@klnap/payload-slug',
        version: '0.2.10',
        sleep: async () => {
          sleeps += 1
        },
        probeVersionFn: async () => '0.2.10',
        probeAttestationsFn: async () => {
          throw new PermanentRegistryError('attestation access denied')
        },
      })
    ).rejects.toThrow('attestation access denied')
    expect(sleeps).toBe(0)
  })

  it('fails a timed out post-publication verification with rerun guidance', async () => {
    let now = 0
    await expect(
      awaitRegistry({
        name: '@klnap/payload-slug',
        version: '0.2.10',
        deadlineMs: 12,
        requestTimeoutMs: 6,
        pollMs: 5,
        now: () => now,
        sleep: async (ms) => {
          now += ms
        },
        probeVersionFn: async () => {
          throw new NotReadyError('not visible yet')
        },
        log: () => undefined,
      })
    ).rejects.toThrow('This run already published; do not publish again')
  })

  it('accepts a fully published and verified release only', () => {
    expect(releaseOutcome(publishInput)).toBe('published')
    expect(() => releaseOutcome({ ...publishInput, pack: 'failure' })).toThrow()
    expect(() => releaseOutcome({ ...publishInput, publish: 'failure' })).toThrow()
    expect(() => releaseOutcome({ ...publishInput, publicationVerify: 'failure' })).toThrow(
      'npm publication and GitHub release metadata'
    )
    expect(() =>
      releaseOutcome({ ...publishInput, createRelease: 'failure', verify: 'skipped' })
    ).toThrow('npm publication and GitHub release metadata')
    expect(() => releaseOutcome({ ...publishInput, published: 'false' })).toThrow(
      'did not report a new npm publication'
    )
    // A failed tag/release-creation dependency skips verify-release; that cannot pass the outcome gate.
    expect(() => releaseOutcome({ ...publishInput, verify: 'skipped' })).toThrow(
      'independently verified'
    )
    expect(() => releaseOutcome({ ...publishInput, verify: 'failure' })).toThrow(
      'independently verified'
    )
  })
})
