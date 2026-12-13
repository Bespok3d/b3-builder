// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ADAPTER_SDK_VERSION, checkAdapterManifest } from '@bespok3d/contract/adapter-sdk'
import { describe, expect, it } from 'vitest'
import { packPlugin } from '../src/core/build/archive.js'
import { assembleSubList } from '../src/core/build/co-repo-index.js'
import { runPipeline } from '../src/core/index.js'
import type { JsonObject } from '../src/core/index.js'
import { adapterGuideExample } from './adapter-guide-example.js'
import { describeArchive } from './harness.js'
import { STUB_FINGERPRINT, stubPluginDir } from './stub-plugin.js'

const LIST_IDENTITY = { listName: 'Demo List', listPublisher: 'PLACEHOLDER' }

function adapterManifest(overrides: JsonObject = {}): JsonObject {
  return { ...adapterGuideExample(), ...overrides }
}

function adapterDescription(overrides: JsonObject): JsonObject {
  return { ...(adapterGuideExample().adapter as JsonObject), ...overrides }
}

function adapterDir(manifest: JsonObject, repoDir?: string): string {
  const pluginDir = stubPluginDir(manifest, repoDir)
  writeFileSync(join(pluginDir, 'files/client.js'), 'export function connect() {}\n')
  return pluginDir
}

function outputDir(): string {
  return mkdtempSync(join(tmpdir(), 'b3-adapter-out-'))
}

async function publishedList(manifest: JsonObject): Promise<JsonObject> {
  const repoDir = mkdtempSync(join(tmpdir(), 'b3-adapter-repo-'))
  adapterDir(manifest, repoDir)
  const destination = outputDir()

  await runPipeline({ unit: 'repo', sourceDir: repoDir, outputDir: destination, identity: { atomRepo: 'demo/demo-adapters', ...LIST_IDENTITY } })
  return JSON.parse(readFileSync(join(destination, 'index.json'), 'utf8')) as JsonObject
}

describe('an adapter packs like a plugin', () => {
  it('keeps the client bundle in the signed files list', () => {
    const manifest = adapterManifest()
    const packed = packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)
    const shipped = describeArchive(packed.path).manifest
    const listedPaths = (shipped.files as JsonObject[]).map((file) => file.path)

    expect(shipped.kind).toBe('adapter')
    expect(listedPaths).toContain('files/client.js')
  })

  it('refuses an adapter whose client bundle is missing', () => {
    const manifest = adapterManifest({ client: 'files/absent.js' })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/client bundle/)
  })

  it('refuses a client path outside files/', () => {
    const manifest = adapterManifest({ client: 'manifest.json' })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/client bundle/)
  })

  it('refuses a client path that climbs out of files/', () => {
    const manifest = adapterManifest({ client: 'files/../manifest.json' })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/client bundle/)
  })

  it('refuses a client the packer would leave out of the package', () => {
    const manifest = adapterManifest({ client: 'files/linked-client.js' })
    const pluginDir = adapterDir(manifest)
    symlinkSync(join(pluginDir, 'files/client.js'), join(pluginDir, 'files/linked-client.js'))
    expect(() => packPlugin(manifest, pluginDir, outputDir(), STUB_FINGERPRINT)).toThrow(/client bundle/)
  })

  it('refuses an adapter that names no SDK version', () => {
    const manifest = adapterManifest({ sdk_version: '1' })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/sdk_version/)
  })
})

describe('the build refuses what the app would refuse', () => {
  it('accepts the guide example as the app does', () => {
    expect(checkAdapterManifest(adapterGuideExample())).toHaveProperty('checked')
  })

  it('refuses discovery rules the app cannot read', () => {
    const manifest = adapterManifest({ discovery: [{ mdns: 'demo printer' }] })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/unreadable discovery list/)
  })

  it('refuses a discovery word with no letter or digit', () => {
    const manifest = adapterManifest({ discovery: [{ model: '--' }] })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/unreadable discovery list/)
  })

  function demoModelRules(ruleCount: number): JsonObject[] {
    return Array.from({ length: ruleCount }, (_emptySlot, ruleNumber) => ({ model: `demo ${ruleNumber}` }))
  }

  it.each([
    ['more than 64 rules', demoModelRules(65)],
    ['a word longer than 64 characters', [{ model: 'd'.repeat(65) }]],
    ['a host word that is only .local', [{ host: '.local' }]],
    ['a service word naming only _tcp', [{ service: '_tcp' }]],
    ['a service word naming only local', [{ service: 'local' }]],
  ])('refuses a discovery list with %s', (_limit, discovery) => {
    const manifest = adapterManifest({ discovery })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/unreadable discovery list/)
  })

  it.each([
    ['exactly 64 rules', demoModelRules(64)],
    ['a word of exactly 64 characters', [{ model: 'd'.repeat(64) }]],
    ['a service that names its printer service', [{ service: '_moonraker._tcp' }]],
  ])('builds a discovery list with %s', (_limit, discovery) => {
    const manifest = adapterManifest({ discovery })
    expect(packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT).path).toBeTruthy()
  })

  it('leaves the description of an adapter for a newer SDK to the app it targets', () => {
    const { adapter: _describedPrinter, ...manifest } = adapterManifest({ sdk_version: ADAPTER_SDK_VERSION + 1 })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).not.toThrow()
  })

  it('still refuses unreadable discovery rules on an adapter for a newer SDK', () => {
    const manifest = adapterManifest({ sdk_version: ADAPTER_SDK_VERSION + 1, discovery: ['ender'] })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/unreadable discovery list/)
  })

  it('refuses an adapter with no description of its printer', () => {
    const { adapter: _describedPrinter, ...manifest } = adapterManifest()
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/adapter description/)
  })

  it('refuses an adapter whose description of its printer lacks a field', () => {
    const manifest = adapterManifest({ adapter: adapterDescription({ defaults: {} }) })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/adapter description/)
  })

  it('refuses a job that names a step the client does not serve', () => {
    const manifest = adapterManifest({ adapter: adapterDescription({ enroll_steps: ['prepare', 'flash'] }) })
    expect(() => packPlugin(manifest, adapterDir(manifest), outputDir(), STUB_FINGERPRINT)).toThrow(/step flash/)
  })
})

describe('a list routes adapters into their own section', () => {
  it('lists an adapter under adapters, never under plugins, without its kind', () => {
    const adapterAtom: JsonObject = { kind: 'adapter', name: 'demo-printer', version: '0.1.0', updated_at: '2026-12-10' }
    const pluginAtom: JsonObject = { name: 'fluidd', version: '0.1.0', provides: [], require: [], updated_at: '2026-07-23' }
    const list = assembleSubList([pluginAtom, adapterAtom], LIST_IDENTITY)

    expect((list.plugins as JsonObject[]).map((entry) => entry.name)).toEqual(['fluidd'])
    expect(list.adapters).toEqual([{ name: 'demo-printer', version: '0.1.0', updated_at: '2026-12-10' }])
    expect(list.updated).toBe('2026-12-10')
    expect(Object.keys(list)).toEqual(['schema_version', 'name', 'publisher', 'updated', 'assembled_at', 'plugins', 'adapters', 'lists'])
  })

  it('carries the picker, discovery and SDK version on the published entry', async () => {
    const published = await publishedList(adapterManifest())
    const [entry] = published.adapters as JsonObject[]

    expect(published.plugins).toEqual([])
    expect(entry).toMatchObject({
      name: 'demo-printer',
      sdk_version: 1,
      min_app_version: '0.7.8',
      download_url: 'demo-printer-0.1.0.b3',
      picker: { label: 'Demo Printer', maker: 'Demo' },
      discovery: [{ model: 'demo printer' }],
    })
    expect(Object.keys(entry ?? {})).not.toContain('kind')
  }, 30_000)

  it('still builds an older adapter that carries step_labels, and leaves that copy out of its entry', async () => {
    const published = await publishedList(adapterManifest({ step_labels: { prepare: 'Preparing the printer' } }))
    const [entry] = published.adapters as JsonObject[]

    expect(entry?.name).toBe('demo-printer')
    expect(Object.keys(entry ?? {})).not.toContain('step_labels')
  }, 30_000)
})
