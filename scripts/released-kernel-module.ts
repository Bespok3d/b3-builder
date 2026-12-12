// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// A kernel module (tun.ko) is cross-built in Docker, which the gate never runs. The gate takes the
// module from the plugin's published release instead, and only while the module's sources at the
// pinned commit are exactly the ones that release was built from: the bake entry in the manifest, the
// Dockerfile and every file of its build context. When any of them moved, the release no longer
// matches the pin, and this stops with "a bake is needed" rather than lay a stale module in place.
//
//   node scripts/released-kernel-module.ts <pins-file> <pin-name> <plugin-dir>
//
// Run by node directly, so it imports only packages, never a relative .ts module.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { pinnedSource, readPinnedFile } from '@bespok3d/tooling/pinned-source.mjs'
import type { PinnedSource } from '@bespok3d/tooling/pinned-source.mjs'

const KERNEL_MODULE_BAKE_CLASS = 'docker-ko'
const MODULE_FILE_MODE = 0o644
const PACKAGE_MANIFEST = 'manifest.json'

export interface ReleaseAccess {
  repositoryUrl: string
  downloadAsset(tag: string, assetName: string): Promise<Buffer>
}

interface KernelModuleBake {
  dockerfile: string
  context: string
  variantDest: string
}

interface PluginRelease {
  name: string
  version: string
  bakes: KernelModuleBake[]
}

function git(repoDir: string, args: string[]): string {
  return execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function requiredString(record: Record<string, unknown>, key: string, where: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${where} has no ${key}`)
  return value
}

function kernelModuleBake(bakeEntry: Record<string, unknown>, where: string): KernelModuleBake {
  return {
    dockerfile: requiredString(bakeEntry, 'dockerfile', where),
    context: requiredString(bakeEntry, 'context', where),
    variantDest: requiredString(bakeEntry, 'variant_dest', where),
  }
}

function kernelModuleBakeEntries(manifest: Record<string, unknown>): Record<string, unknown>[] {
  const bakeEntries = Array.isArray(manifest.bake) ? (manifest.bake as Record<string, unknown>[]) : []
  return bakeEntries.filter((bakeEntry) => bakeEntry.class === KERNEL_MODULE_BAKE_CLASS)
}

function pluginRelease(manifest: Record<string, unknown>, where: string): PluginRelease {
  return {
    name: requiredString(manifest, 'name', where),
    version: requiredString(manifest, 'version', where),
    bakes: kernelModuleBakeEntries(manifest).map((bakeEntry) => kernelModuleBake(bakeEntry, where)),
  }
}

function sourceLabel(source: PinnedSource, pluginDir: string): string {
  return `${source.repository} ${pluginDir} at ${source.commit}`
}

function manifestAt(source: PinnedSource, pluginDir: string): Record<string, unknown> {
  return JSON.parse(readPinnedFile(source, posix.join(pluginDir, PACKAGE_MANIFEST))) as Record<string, unknown>
}

// Every input the module is built from, as content hashes: the bake entries as the manifest declares
// them, and the git object id of each file under the Dockerfile and its build context.
function moduleSourceInputs(source: PinnedSource, pluginDir: string): string {
  const kernelBakes = kernelModuleBakeEntries(manifestAt(source, pluginDir))
  const buildPaths = kernelBakes
    .map((bakeEntry) => kernelModuleBake(bakeEntry, sourceLabel(source, pluginDir)))
    .flatMap((bake) => [posix.join(pluginDir, bake.context), posix.join(pluginDir, bake.dockerfile)])
  // ls-tree with no path lists the whole tree, which is not the module's sources.
  const buildObjects = buildPaths.length === 0 ? '' : git(source.cloneDir, ['ls-tree', '-r', source.commit, '--', ...buildPaths])
  return JSON.stringify({ kernelBakes, buildObjects })
}

function tagLineRef(tagLine: string): [string, string] {
  const [commit = '', ref = ''] = tagLine.split('\t')
  return [ref, commit]
}

// An annotated tag is listed twice; its peeled line (^{}) names the commit the tag points at.
function releaseTagCommit(repositoryUrl: string, tag: string): string {
  const tagLines = execFileSync('git', ['ls-remote', '--tags', repositoryUrl], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const commitByRef = new Map(tagLines.split('\n').filter((tagLine) => tagLine !== '').map(tagLineRef))
  const commit = commitByRef.get(`refs/tags/${tag}^{}`) ?? commitByRef.get(`refs/tags/${tag}`)
  if (commit === undefined) throw new Error(`${tag} is not released in ${repositoryUrl}: a bake is needed`)
  return commit
}

function hasCommit(repoDir: string, commit: string): boolean {
  try {
    git(repoDir, ['cat-file', '-e', `${commit}^{commit}`])
    return true
  } catch {
    return false
  }
}

// The released commit is read from a throwaway fetch when the pinned clone lacks it, so the owner's
// sibling checkout never gains objects or refs from this check.
function releasedCommitClone(source: PinnedSource, repositoryUrl: string, releasedCommit: string): string {
  if (hasCommit(source.cloneDir, releasedCommit)) return source.cloneDir
  const cloneDir = mkdtempSync(join(tmpdir(), 'b3-released-source-'))
  try {
    git(cloneDir, ['init', '-q'])
    git(cloneDir, ['fetch', '-q', '--depth', '1', '--no-write-fetch-head', repositoryUrl, releasedCommit])
  } catch (error) {
    rmSync(cloneDir, { recursive: true, force: true })
    throw error
  }
  return cloneDir
}

function releasedSourceInputs(source: PinnedSource, pluginDir: string, repositoryUrl: string, releasedCommit: string): string {
  const cloneDir = releasedCommitClone(source, repositoryUrl, releasedCommit)
  try {
    return moduleSourceInputs({ ...source, cloneDir, commit: releasedCommit }, pluginDir)
  } finally {
    if (cloneDir !== source.cloneDir) rmSync(cloneDir, { recursive: true, force: true })
  }
}

function assertSourcesUnchanged(source: PinnedSource, pluginDir: string, repositoryUrl: string, tag: string): void {
  const releasedCommit = releaseTagCommit(repositoryUrl, tag)
  if (releasedCommit === source.commit) return
  if (moduleSourceInputs(source, pluginDir) === releasedSourceInputs(source, pluginDir, repositoryUrl, releasedCommit)) return
  throw new Error(`the ${pluginDir} kernel module sources changed since its release ${tag}: a bake is needed`)
}

function sha256Hex(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

function listedSha256(packageManifest: Record<string, unknown>, variantDest: string): string | undefined {
  const listedFiles = Array.isArray(packageManifest.files) ? (packageManifest.files as Record<string, unknown>[]) : []
  const listed = listedFiles.find((listedFile) => listedFile.path === variantDest)
  return typeof listed?.sha256 === 'string' ? listed.sha256 : undefined
}

function moduleFromRelease(b3Bytes: Buffer, variantDest: string, assetName: string): Buffer {
  const archive = new AdmZip(b3Bytes)
  const manifestEntry = archive.getEntry(PACKAGE_MANIFEST)
  const moduleEntry = archive.getEntry(variantDest)
  if (manifestEntry === null || moduleEntry === null) throw new Error(`${assetName} carries no ${PACKAGE_MANIFEST} or no ${variantDest}`)
  const expectedSha256 = listedSha256(JSON.parse(manifestEntry.getData().toString('utf8')) as Record<string, unknown>, variantDest)
  const moduleBytes = moduleEntry.getData()
  if (sha256Hex(moduleBytes) !== expectedSha256) throw new Error(`${variantDest} in ${assetName} does not match the sha256 its manifest lists`)
  return moduleBytes
}

function placeModule(modulePath: string, moduleBytes: Buffer): string {
  mkdirSync(dirname(modulePath), { recursive: true })
  writeFileSync(modulePath, moduleBytes)
  chmodSync(modulePath, MODULE_FILE_MODE)
  return modulePath
}

async function downloadReleaseAsset(repository: string, tag: string, assetName: string): Promise<Buffer> {
  const assetUrl = `https://github.com/${repository}/releases/download/${tag}/${assetName}`
  const response = await fetch(assetUrl)
  if (!response.ok) throw new Error(`${assetUrl} answered ${response.status}: a bake is needed`)
  return Buffer.from(await response.arrayBuffer())
}

function githubRelease(repository: string): ReleaseAccess {
  return { repositoryUrl: `https://github.com/${repository}.git`, downloadAsset: downloadReleaseAsset.bind(undefined, repository) }
}

// Lays each kernel module the plugin bakes into the pinned clone, where a bake would have put it, and
// returns the paths it wrote.
export async function placeReleasedKernelModules(source: PinnedSource, pluginDir: string, release: ReleaseAccess = githubRelease(source.repository)): Promise<string[]> {
  const plugin = pluginRelease(manifestAt(source, pluginDir), sourceLabel(source, pluginDir))
  if (plugin.bakes.length === 0) return []
  const tag = `${plugin.name}-v${plugin.version}`
  assertSourcesUnchanged(source, pluginDir, release.repositoryUrl, tag)
  const assetName = `${plugin.name}-${plugin.version}.b3`
  const b3Bytes = await release.downloadAsset(tag, assetName)
  return plugin.bakes.map((bake) => placeModule(join(source.cloneDir, pluginDir, bake.variantDest), moduleFromRelease(b3Bytes, bake.variantDest, assetName)))
}

async function main(commandArgs: string[]): Promise<void> {
  const [pinsFile, pinName, pluginDir] = commandArgs
  if (commandArgs.length !== 3 || pinsFile === undefined || pinName === undefined || pluginDir === undefined) {
    process.stderr.write('usage: node scripts/released-kernel-module.ts <pins-file> <pin-name> <plugin-dir>\n')
    process.exitCode = 2
    return
  }
  const placedPaths = await placeReleasedKernelModules(pinnedSource(pinsFile, pinName), pluginDir)
  placedPaths.forEach((placedPath) => process.stdout.write(`placed ${placedPath}\n`))
}

// import.meta.url names the real file, while argv[1] keeps any symlink in the path it was run by.
function isRunAsCommand(): boolean {
  const scriptPath = process.argv[1]
  return scriptPath !== undefined && realpathSync(scriptPath) === fileURLToPath(import.meta.url)
}

if (isRunAsCommand()) await main(process.argv.slice(2))
