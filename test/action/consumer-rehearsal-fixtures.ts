// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { JsonObject } from '../../src/core/types.js'

import { consumerSource } from './consumer-source.js'
export function fixtureFile(root: string, path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), contents)
}
export type ConsumerFamily = 'daemon' | 'adapter'
export interface ConsumerFixture { root: string; name: string; manifest: string; runtime?: string }
const CONSUMER_REPO: Record<ConsumerFamily, string> = { daemon: 'daemon', adapter: 'adapters' }
const VERSION_GUARD: Record<ConsumerFamily, string> = { daemon: 'tag_version_guard.py', adapter: 'tag_version_guard.sh' }
export const TAG_PREFIX: Record<ConsumerFamily, string> = { daemon: 'daemon', adapter: 'snapmaker-u1' }
// The adapter's staging script bundles its client with esbuild. These tests rehearse the release around
// the staged package, not bundling, so the fixture's esbuild copies the entry file to --outfile: the
// fixture client and metadata modules are already plain JavaScript.
const COPYING_ESBUILD = '#!/bin/sh\nentry_file="$1"\nfor argument in "$@"; do case "$argument" in --outfile=*) out_file="${argument#--outfile=}" ;; esac; done\nmkdir -p "$(dirname "$out_file")"\ncp "$entry_file" "$out_file"\n'
const ADAPTER_METADATA = "export const ADAPTER_MANIFEST_METADATA = { sdk_version: 1, client: 'files/client.js' }\n"

function manifestFile(root: string, path: string, manifest: JsonObject): void {
  fixtureFile(root, path, `${JSON.stringify(manifest, null, 2)}\n`)
}
function daemonSource(root: string): ConsumerFixture {
  const name = 'bespok3d-daemon'
  manifestFile(root, 'manifest.json', { name, version: '1.0.0-pre', publisher: 'PLACEHOLDER' })
  fixtureFile(root, 'version.py', '# Runtime version\nDAEMON_VERSION: str = "1.0.0-pre"\nPROTOCOL_VERSION = 7\n')
  ;['daemon.py', 'S99bespok3d', 's10bespok3d-daemon', 'requirements.txt', 'api/example.py', 'core/example.py', 'protocol/example.py', 'doc/README.md', 'doc/CHANGELOG.md'].forEach((path) => fixtureFile(root, path, path.endsWith('.py') ? 'VALUE = 1\n' : 'fixture\n'))
  return { root, name, manifest: 'manifest.json', runtime: 'version.py' }
}
function adapterSource(root: string): ConsumerFixture {
  const name = 'snapmaker-u1'
  const manifest = 'snapmaker-u1/manifest.json'
  manifestFile(root, manifest, { name, kind: 'adapter', version: '1.0.0-pre', publisher: 'PLACEHOLDER', changelog: 'doc/CHANGELOG.md' })
  fixtureFile(root, 'snapmaker-u1/node_modules/.bin/esbuild', COPYING_ESBUILD)
  chmodSync(join(root, 'snapmaker-u1/node_modules/.bin/esbuild'), 0o755)
  fixtureFile(root, 'snapmaker-u1/tsconfig.json', '{}\n')
  fixtureFile(root, 'snapmaker-u1/client/snapmaker-u1.ts', 'globalThis.fixtureClient = true\n')
  fixtureFile(root, 'snapmaker-u1/client/metadata.ts', ADAPTER_METADATA)
  fixtureFile(root, 'snapmaker-u1/jinni/device.py', 'DEVICE = "fixture"\n')
  fixtureFile(root, 'klipper-jinni/jinni/runtime.py', 'RUNTIME = 1\n')
  fixtureFile(root, 'snapmaker-u1/doc/CHANGELOG.md', 'fixture\n')
  return { root, name, manifest }
}
export function consumerFixture(family: ConsumerFamily): ConsumerFixture {
  const root = mkdtempSync(join(tmpdir(), `${family}-consumer-`))
  const repo = CONSUMER_REPO[family]
  mkdirSync(join(root, 'scripts'))
  ;['stage-package.sh', VERSION_GUARD[family]].forEach((script) => writeFileSync(join(root, 'scripts', script), consumerSource(`${repo}/scripts/${script}`)))
  return family === 'daemon' ? daemonSource(root) : adapterSource(root)
}
export function stageConsumer(root: string): void {
  execFileSync('sh', ['scripts/stage-package.sh'], { cwd: root })
  if (root.includes('daemon-consumer-')) fixtureFile(root, 'dist/package/bespok3d-daemon/files/wheels/fixture.whl', 'identical dependency fixture bytes\n')
}
export function guardConsumer(root: string, family: ConsumerFamily, version: string): void {
  const command = family === 'daemon' ? 'python3' : 'sh'
  execFileSync(command, [`scripts/${VERSION_GUARD[family]}`, `${TAG_PREFIX[family]}-v${version}`], { cwd: root, stdio: 'pipe' })
}
