// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { assertReleaseVersion, isCandidateVersion, liveVersionOf, releaseKind, selectedAtoms } from '../src/core/build/release-kind.js'

it.each(['draft', 'prerelease', 'live'] as const)('enforces terminal -pre pairing for %s', (kind) => {
  const accepted = kind === 'live' ? '1.0.0' : '1.0.0-pre'
  const refused = kind === 'live' ? '1.0.0-pre' : '1.0.0'
  expect(() => assertReleaseVersion(accepted, kind)).not.toThrow()
  expect(() => assertReleaseVersion(refused, kind)).toThrow('terminal -pre')
})
it('accepts a Staging build number -pre.N and promotes it to the plain version', () => {
  expect(() => assertReleaseVersion('1.0.0-pre.3', 'prerelease')).not.toThrow()
  expect(() => assertReleaseVersion('1.0.0-pre.3', 'draft')).not.toThrow()
  expect(() => assertReleaseVersion('1.0.0-pre.3', 'live')).toThrow('terminal -pre')
  expect(isCandidateVersion('1.0.0-pre.0')).toBe(false)
  expect(isCandidateVersion('1.0.0-dev.3')).toBe(false)
  expect(liveVersionOf('1.0.0-pre.12')).toBe('1.0.0')
  expect(liveVersionOf('1.0.0-pre')).toBe('1.0.0')
  expect(() => liveVersionOf('1.0.0')).toThrow('-pre or -pre.N')
})
it('defaults to Live, refuses unknown kinds and invalid selected sets', () => {
  expect(releaseKind()).toBe('live')
  expect(() => releaseKind('beta')).toThrow('invalid release kind')
  expect(() => selectedAtoms([{ name: 'one' }], ['missing'])).toThrow('missing')
  expect(() => selectedAtoms([{ name: 'one' }], ['one', 'one'])).toThrow('unique')
})
