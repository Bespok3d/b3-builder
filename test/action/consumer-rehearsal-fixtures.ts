// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { JsonObject } from '../../src/core/types.js'
import { adapterGuideExample } from '../adapter-guide-example.js'

export function fixtureFile(root: string, path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), contents)
}
export type ConsumerFamily = 'daemon' | 'adapter'
// payload maps each path inside the staged package dir to the source path it is staged from. The
// consumer's own staging script is the consumer's to test; the builder starts from the staged dir.
export interface ConsumerFixture { root: string; name: string; manifest: string; runtime?: string; payload: Record<string, string> }
export const TAG_PREFIX: Record<ConsumerFamily, string> = { daemon: 'daemon', adapter: 'snapmaker-u1' }
const DAEMON_SOURCES = ['daemon.py', 'S99bespok3d', 's10bespok3d-daemon', 'requirements.txt', 'api/example.py', 'core/example.py', 'protocol/example.py']

function manifestFile(root: string, path: string, manifest: JsonObject): void {
  fixtureFile(root, path, `${JSON.stringify(manifest, null, 2)}\n`)
}
function sourceFile(root: string, path: string): void {
  fixtureFile(root, path, path.endsWith('.py') ? 'VALUE = 1\n' : 'fixture\n')
}
function daemonSource(root: string): ConsumerFixture {
  const name = 'bespok3d-daemon'
  manifestFile(root, 'manifest.json', { name, version: '1.0.0-pre', publisher: 'PLACEHOLDER' })
  fixtureFile(root, 'version.py', '# Runtime version\nDAEMON_VERSION: str = "1.0.0-pre"\nPROTOCOL_VERSION = 7\n')
  fixtureFile(root, 'wheels/fixture.whl', 'identical dependency fixture bytes\n')
  ;[...DAEMON_SOURCES, 'doc/README.md', 'doc/CHANGELOG.md'].forEach((path) => sourceFile(root, path))
  const files = Object.fromEntries(['version.py', ...DAEMON_SOURCES].map((path) => [`files/${path}`, path]))
  // The gate requires baked wheels when requirements.txt sits at the package root.
  const payload = { ...files, 'requirements.txt': 'requirements.txt', 'files/wheels/fixture.whl': 'wheels/fixture.whl', 'doc/README.md': 'doc/README.md', 'doc/CHANGELOG.md': 'doc/CHANGELOG.md' }
  return { root, name, manifest: 'manifest.json', runtime: 'version.py', payload }
}
function adapterSource(root: string): ConsumerFixture {
  const name = 'snapmaker-u1'
  const manifest = 'snapmaker-u1/manifest.json'
  manifestFile(root, manifest, { ...adapterGuideExample(), name, version: '1.0.0-pre', changelog: 'doc/CHANGELOG.md' })
  fixtureFile(root, 'snapmaker-u1/client/client.js', 'globalThis.fixtureClient = true\n')
  fixtureFile(root, 'snapmaker-u1/jinni/device.py', 'DEVICE = "fixture"\n')
  fixtureFile(root, 'klipper-jinni/jinni/runtime.py', 'RUNTIME = 1\n')
  fixtureFile(root, 'snapmaker-u1/doc/CHANGELOG.md', 'fixture\n')
  const payload = { 'files/client.js': 'snapmaker-u1/client/client.js', 'files/jinni/device.py': 'snapmaker-u1/jinni/device.py', 'files/jinni/jinni/runtime.py': 'klipper-jinni/jinni/runtime.py', 'doc/CHANGELOG.md': 'snapmaker-u1/doc/CHANGELOG.md' }
  return { root, name, manifest, payload }
}
export function consumerFixture(family: ConsumerFamily): ConsumerFixture {
  const root = mkdtempSync(join(tmpdir(), `${family}-consumer-`))
  return family === 'daemon' ? daemonSource(root) : adapterSource(root)
}
function stageFile(fixture: ConsumerFixture, stageDir: string, stagedPath: string, sourcePath: string): void {
  mkdirSync(dirname(join(stageDir, stagedPath)), { recursive: true })
  copyFileSync(join(fixture.root, sourcePath), join(stageDir, stagedPath))
}
export function stageConsumer(fixture: ConsumerFixture): void {
  const stageDir = join(fixture.root, 'dist/package', fixture.name)
  rmSync(join(fixture.root, 'dist/package'), { recursive: true, force: true })
  stageFile(fixture, stageDir, 'manifest.json', fixture.manifest)
  Object.entries(fixture.payload).forEach(([stagedPath, sourcePath]) => stageFile(fixture, stageDir, stagedPath, sourcePath))
}
