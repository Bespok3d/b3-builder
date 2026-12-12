// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import AdmZip from 'adm-zip'
import { pinnedSource } from '@bespok3d/tooling/pinned-source.mjs'
import type { PinnedSource } from '@bespok3d/tooling/pinned-source.mjs'
import { afterEach, describe, expect, it } from 'vitest'
import { placeReleasedKernelModules } from '../scripts/released-kernel-module.js'
import type { ReleaseAccess } from '../scripts/released-kernel-module.js'

const PLUGIN_DIR = 'tun-module'
const RELEASE_TAG = 'tun-module-v0.1.1'
const RELEASE_ASSET = 'tun-module-0.1.1.b3'
const MODULE_DEST = 'files/modules/tun-6.1.99.ko'
const MODULE_BYTES = Buffer.from('a released tun.ko')
const COMMIT_IDENTITY = ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false']
const KERNEL_MODULE_BAKE = {
  class: 'docker-ko',
  dockerfile: 'toolchain/Dockerfile',
  context: 'toolchain',
  module: 'tun.ko',
  kernel: { release: '6.1.99', vermagic: '6.1.99 SMP preempt mod_unload aarch64' },
  variant_dest: MODULE_DEST,
}

type SourceChange = (repoDir: string) => void

interface RecordingRelease extends ReleaseAccess {
  requestedAssets: string[][]
}

interface PinnedFixture {
  source: PinnedSource
  networkingRemote: string
}

const createdDirs: string[] = []

afterEach(() => createdDirs.splice(0).forEach((createdDir) => rmSync(createdDir, { recursive: true, force: true })))

function git(repoDir: string, args: string[]): string {
  return execFileSync('git', [...COMMIT_IDENTITY, '-C', repoDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function writeRepoFile(repoDir: string, relativePath: string, content: string): void {
  mkdirSync(dirname(join(repoDir, relativePath)), { recursive: true })
  writeFileSync(join(repoDir, relativePath), content)
}

function writeManifest(repoDir: string, version: string, bake: object): void {
  writeRepoFile(repoDir, `${PLUGIN_DIR}/manifest.json`, JSON.stringify({ name: 'tun-module', version, bake: [bake] }))
}

function commitAll(repoDir: string, message: string): string {
  git(repoDir, ['add', '-A'])
  git(repoDir, ['commit', '-q', '-m', message])
  return git(repoDir, ['rev-parse', 'HEAD']).trim()
}

// The networking repo as its release left it: the module's toolchain and docs, tagged as released.
function releasedNetworkingRepo(remotesDir: string): string {
  const repoDir = join(remotesDir, 'Bespok3d', 'networking.git')
  mkdirSync(repoDir, { recursive: true })
  git(repoDir, ['init', '-q'])
  writeManifest(repoDir, '0.1.1', KERNEL_MODULE_BAKE)
  writeRepoFile(repoDir, `${PLUGIN_DIR}/toolchain/Dockerfile`, 'FROM debian\n')
  writeRepoFile(repoDir, `${PLUGIN_DIR}/toolchain/junior-6.1.99.config`, 'CONFIG_TUN=m\n')
  writeRepoFile(repoDir, `${PLUGIN_DIR}/doc/README.md`, 'tun module\n')
  commitAll(repoDir, 'release tun-module 0.1.1')
  git(repoDir, ['tag', '-a', '-m', 'tun-module 0.1.1', RELEASE_TAG])
  return repoDir
}

// The networking repo pinned the way a consumer repo pins it, at the release itself or at a later
// commit with one change. With a sibling, the pin reads that full clone; without, a shallow fetch.
function pinnedNetworking(change: SourceChange | undefined, withSibling: boolean): PinnedFixture {
  const workDir = mkdtempSync(join(tmpdir(), 'b3-released-module-test-'))
  createdDirs.push(workDir)
  const repoDir = releasedNetworkingRepo(join(workDir, 'remotes'))
  change?.(repoDir)
  const pinnedCommit = change === undefined ? git(repoDir, ['rev-parse', 'HEAD']).trim() : commitAll(repoDir, 'a change after the release')
  const sibling = withSibling ? { sibling: '../remotes/Bespok3d/networking.git' } : {}
  const pinsFile = join(workDir, 'consumer', 'pinned-sources.json')
  writeRepoFile(dirname(pinsFile), 'pinned-sources.json', JSON.stringify({ networking: { repository: 'Bespok3d/networking', commit: pinnedCommit, ...sibling } }))
  const source = pinnedSource(pinsFile, 'networking', pathToFileURL(join(workDir, 'remotes')).href + '/')
  return { source, networkingRemote: pathToFileURL(repoDir).href }
}

function pinnedAfter(change: SourceChange): PinnedFixture {
  return pinnedNetworking(change, false)
}

function releasedPackage(listedSha256: string): Buffer {
  const archive = new AdmZip()
  archive.addFile('manifest.json', Buffer.from(JSON.stringify({ name: 'tun-module', files: [{ path: MODULE_DEST, sha256: listedSha256, mode: '644' }] })))
  archive.addFile(MODULE_DEST, MODULE_BYTES)
  return archive.toBuffer()
}

function recordingRelease(fixture: PinnedFixture, b3Bytes: Buffer): RecordingRelease {
  const requestedAssets: string[][] = []
  return {
    requestedAssets,
    repositoryUrl: fixture.networkingRemote,
    downloadAsset: async (tag, assetName) => {
      requestedAssets.push([tag, assetName])
      return b3Bytes
    },
  }
}

const MODULE_SHA256 = createHash('sha256').update(MODULE_BYTES).digest('hex')

function changeDocs(repoDir: string): void {
  writeRepoFile(repoDir, `${PLUGIN_DIR}/doc/README.md`, 'tun module, now with more words\n')
}

describe('the gate takes a kernel module from its release', () => {
  it('when only files outside its sources changed since the release, the released module is laid where a bake puts it', async () => {
    const fixture = pinnedAfter(changeDocs)
    const { source } = fixture
    const release = recordingRelease(fixture, releasedPackage(MODULE_SHA256))
    const modulePath = join(source.cloneDir, PLUGIN_DIR, MODULE_DEST)
    expect(await placeReleasedKernelModules(source, PLUGIN_DIR, release)).toEqual([modulePath])
    expect(readFileSync(modulePath)).toEqual(MODULE_BYTES)
    expect(statSync(modulePath).mode & 0o777).toBe(0o644)
    expect(release.requestedAssets).toEqual([[RELEASE_TAG, RELEASE_ASSET]])
  })

  it('when the pin is the release commit itself, the released module is laid in place', async () => {
    const fixture = pinnedNetworking(undefined, false)
    const release = recordingRelease(fixture, releasedPackage(MODULE_SHA256))
    expect(await placeReleasedKernelModules(fixture.source, PLUGIN_DIR, release)).toEqual([join(fixture.source.cloneDir, PLUGIN_DIR, MODULE_DEST)])
    expect(release.requestedAssets).toEqual([[RELEASE_TAG, RELEASE_ASSET]])
  })

  it('reads the released commit from a sibling clone that holds it, and leaves that clone in place', async () => {
    const fixture = pinnedNetworking(changeDocs, true)
    const release = recordingRelease(fixture, releasedPackage(MODULE_SHA256))
    expect(fixture.source.cloneDir).toBe(fileURLToPath(fixture.networkingRemote))
    expect(await placeReleasedKernelModules(fixture.source, PLUGIN_DIR, release)).toEqual([join(fixture.source.cloneDir, PLUGIN_DIR, MODULE_DEST)])
    expect(existsSync(join(fixture.source.cloneDir, '.git'))).toBe(true)
  })

  it.each<[string, SourceChange]>([
    ['the Dockerfile', (repoDir) => writeRepoFile(repoDir, `${PLUGIN_DIR}/toolchain/Dockerfile`, 'FROM debian:13\n')],
    ['a file of the build context', (repoDir) => writeRepoFile(repoDir, `${PLUGIN_DIR}/toolchain/junior-6.1.99.config`, 'CONFIG_TUN=y\n')],
    ['a new file in the build context', (repoDir) => writeRepoFile(repoDir, `${PLUGIN_DIR}/toolchain/patch.diff`, '+tun\n')],
    ['the bake entry', (repoDir) => writeManifest(repoDir, '0.1.1', { ...KERNEL_MODULE_BAKE, kernel: { release: '6.1.100', vermagic: '6.1.100 SMP preempt mod_unload aarch64' } })],
  ])('when %s changed since the release, it asks for a bake and downloads nothing', async (_changed, change) => {
    const fixture = pinnedAfter(change)
    const release = recordingRelease(fixture, releasedPackage(MODULE_SHA256))
    await expect(placeReleasedKernelModules(fixture.source, PLUGIN_DIR, release)).rejects.toThrow(`the ${PLUGIN_DIR} kernel module sources changed since its release ${RELEASE_TAG}: a bake is needed`)
    expect(release.requestedAssets).toEqual([])
  })

  it('when the pinned version has no release, it asks for a bake', async () => {
    const fixture = pinnedAfter((repoDir) => writeManifest(repoDir, '0.1.2', KERNEL_MODULE_BAKE))
    const release = recordingRelease(fixture, releasedPackage(MODULE_SHA256))
    await expect(placeReleasedKernelModules(fixture.source, PLUGIN_DIR, release)).rejects.toThrow('tun-module-v0.1.2 is not released')
    expect(release.requestedAssets).toEqual([])
  })

  it('refuses a released module that does not match the sha256 its package lists', async () => {
    const fixture = pinnedAfter(changeDocs)
    const release = recordingRelease(fixture, releasedPackage('0'.repeat(64)))
    await expect(placeReleasedKernelModules(fixture.source, PLUGIN_DIR, release)).rejects.toThrow(`${MODULE_DEST} in ${RELEASE_ASSET} does not match the sha256 its manifest lists`)
  })
})
