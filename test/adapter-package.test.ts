// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { packPlugin } from '../src/core/build/archive.js'
import { assembleSubList } from '../src/core/build/co-repo-index.js'
import { runPipeline } from '../src/core/index.js'
import type { JsonObject } from '../src/core/index.js'
import { describeArchive } from './harness.js'
import { STUB_FINGERPRINT, stubPluginDir } from './stub-plugin.js'

const LIST_IDENTITY = { listName: 'Demo List', listPublisher: 'PLACEHOLDER' }

function adapterManifest(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'adapter',
    name: 'demo-printer',
    version: '0.1.0',
    title: 'Demo Printer',
    updated_at: '2026-12-10',
    sdk_version: 1,
    min_app_version: '0.7.8',
    client: 'files/client.js',
    picker: { label: 'Demo Printer', maker: 'Demo' },
    discovery: [{ model: 'demo printer' }],
    step_labels: { prepare: 'Preparing the printer' },
    ...overrides,
  }
}

function adapterDir(manifest: JsonObject, repoDir?: string): string {
  const pluginDir = stubPluginDir(manifest, repoDir)
  writeFileSync(join(pluginDir, 'files/client.js'), 'export function connect() {}\n')
  return pluginDir
}

function outputDir(): string {
  return mkdtempSync(join(tmpdir(), 'b3-adapter-out-'))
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

  it('carries the picker, discovery, step labels and SDK version on the published entry', async () => {
    const repoDir = mkdtempSync(join(tmpdir(), 'b3-adapter-repo-'))
    mkdirSync(repoDir, { recursive: true })
    adapterDir(adapterManifest(), repoDir)
    const destination = outputDir()

    await runPipeline({ unit: 'repo', sourceDir: repoDir, outputDir: destination, identity: { atomRepo: 'demo/demo-adapters', ...LIST_IDENTITY } })
    const published = JSON.parse(readFileSync(join(destination, 'index.json'), 'utf8')) as JsonObject
    const [entry] = published.adapters as JsonObject[]

    expect(published.plugins).toEqual([])
    expect(entry).toMatchObject({
      name: 'demo-printer',
      sdk_version: 1,
      min_app_version: '0.7.8',
      download_url: 'demo-printer-0.1.0.b3',
      picker: { label: 'Demo Printer', maker: 'Demo' },
      discovery: [{ model: 'demo printer' }],
      step_labels: { prepare: 'Preparing the printer' },
    })
    expect(Object.keys(entry ?? {})).not.toContain('kind')
  }, 30_000)
})
