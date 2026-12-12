// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKey } from 'openpgp'
import { expect, it } from 'vitest'
import { publishList } from '../../src/action/publish-list.js'
import { mergePublishedList } from '../../src/action/published-baseline.js'
import type { ReleaseEvidence } from '../../src/action/release-evidence.js'
import { verifyDetached } from '../../src/core/build/sign-bytes.js'
import { FixtureHost } from './release-fixtures.js'

it('preserves unrelated published entries and their resolved dependencies verbatim', () => {
  const unrelated = { name: 'other', version: 'old', deps: ['base'], download_url: 'https://old.invalid/package' }
  const merged = mergePublishedList({ plugins: [{ name: 'selected', deps: ['dependency'] }], collections: [] }, [{ name: 'selected', version: 'new', download_url: 'https://new.invalid/package' }], { plugins: [unrelated] })
  expect(merged.plugins).toEqual([unrelated, { name: 'selected', deps: ['dependency'], version: 'new', download_url: 'https://new.invalid/package' }])
})

it('puts a selected adapter in adapters, keeps a live one and leaves plugins alone', () => {
  const liveAdapter = { name: 'live-printer', version: '1.0.0', download_url: 'https://old.invalid/live-printer.b3' }
  const built = { plugins: [], collections: [], adapters: [{ name: 'demo-printer', sdk_version: 1, download_url: 'demo-printer-0.1.0.b3' }] }
  const selected = [{ name: 'demo-printer', kind: 'adapter', version: '0.1.0', download_url: 'https://new.invalid/demo-printer.b3' }]
  const merged = mergePublishedList(built, selected, { plugins: [], adapters: [liveAdapter] })
  expect(merged.adapters).toEqual([{ name: 'demo-printer', sdk_version: 1, version: '0.1.0', download_url: 'https://new.invalid/demo-printer.b3' }, liveAdapter])
  expect(merged.plugins).toEqual([])
})

it('keeps a live adapter when only a plugin is released, and drops the unreleased built one', () => {
  const liveAdapter = { name: 'demo-printer', version: '0.0.9', download_url: 'https://old.invalid/demo-printer.b3' }
  const built = { plugins: [{ name: 'selected' }], collections: [], adapters: [{ name: 'demo-printer', download_url: 'demo-printer-0.1.0.b3' }] }
  const merged = mergePublishedList(built, [{ name: 'selected', version: '1.0.0' }], { plugins: [], adapters: [liveAdapter] })
  expect(merged.adapters).toEqual([liveAdapter])
})

it('writes no adapters section when the list has no adapter', () => {
  const merged = mergePublishedList({ plugins: [{ name: 'selected' }], collections: [] }, [{ name: 'selected', version: '1.0.0' }], { plugins: [] })
  expect(merged).not.toHaveProperty('adapters')
})

it('publishes exact signed merged list bytes on every selected release and a retry reuses signatures', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'publish-list-'))
  const { privateKey, publicKey } = await generateKey({ type: 'ecc', userIDs: [{ name: 'fixture' }], format: 'armored' })
  const host = new FixtureHost()
  host.create('selected-v1.0.0', '1'.repeat(40), 'live', 'fixture')
  const atom = { name: 'selected', version: '1.0.0', download_url: 'https://fixture.invalid/package' }
  const evidence: ReleaseEvidence = { repository: 'test/repo', sourceCommit: '1'.repeat(40), builderCommit: '2'.repeat(40), registerCommit: '3'.repeat(40), kind: 'live', baseline: { plugins: [] }, builtList: { plugins: [atom] }, units: [{ name: 'selected', version: '1.0.0', sourceDigest: '', atom, assets: {} }] }
  await publishList(evidence, [atom], directory, privateKey, host)
  const bytes = readFileSync(join(directory, 'index.json'))
  const signature = readFileSync(join(directory, 'index.json.sig'), 'utf8')
  expect(await verifyDetached(bytes, signature, publicKey)).toBe(true)
  const effects = [...host.effects]
  await publishList(evidence, [atom], directory, privateKey, host)
  expect(host.effects).toEqual(effects)
})
