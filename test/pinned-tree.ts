// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A sibling plugin clone is a working tree its owner keeps moving, so the rail reads the pinned commit
// out of that clone's object store instead of whatever happens to be checked out. CI checks the same
// commit out at the same path, so every committed file is identical locally and in CI.
//
// A baked payload (a sha-pinned download, a cross-built kernel module) is never committed, so the
// archive carries none and the pack step would refuse the plugin. Baking needs the network and Docker,
// which a test run must not, so the payload comes from the clone's own bake (CI's bake step, or the
// owner's): every untracked file under a plugin's files/ is laid over the extracted tree. The golden
// pins every payload hash, so a bake made at another commit turns the rail red: re-bake at the pin.
const BAKED_PAYLOAD_PATHSPEC = ':(glob)*/files/**'
const LISTING_BUFFER_BYTES = 64 * 1024 * 1024

function assertCommitPresent(repoDir: string, commit: string): void {
  try {
    execFileSync('git', ['-C', repoDir, 'cat-file', '-e', `${commit}^{commit}`], { stdio: 'pipe' })
  } catch (cause) {
    throw new Error(
      `pinned commit ${commit} is not available in ${repoDir}; fetch it (git -C ${repoDir} fetch origin ${commit}) so the rail builds the tree its golden pins`,
      { cause },
    )
  }
}

function bakedPayloadPaths(repoDir: string): string[] {
  const listing = execFileSync(
    'git',
    ['-C', repoDir, 'ls-files', '-z', '--others', '--', BAKED_PAYLOAD_PATHSPEC],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: LISTING_BUFFER_BYTES },
  )
  return listing.split('\0').filter((relativePath) => relativePath !== '')
}

function overlayBakedPayloads(repoDir: string, treeDir: string): void {
  bakedPayloadPaths(repoDir).forEach((relativePath) => cpSync(join(repoDir, relativePath), join(treeDir, relativePath)))
}

export function extractPinnedTree(repoDir: string, commit: string): string {
  assertCommitPresent(repoDir, commit)
  const archiveDir = mkdtempSync(join(tmpdir(), 'b3-pinned-archive-'))
  const archivePath = join(archiveDir, 'pinned.tar')
  const treeDir = mkdtempSync(join(tmpdir(), 'b3-pinned-tree-'))
  execFileSync('git', ['-C', repoDir, 'archive', '--format=tar', `--output=${archivePath}`, commit], { stdio: 'pipe' })
  execFileSync('tar', ['-xf', archivePath, '-C', treeDir], { stdio: 'pipe' })
  rmSync(archiveDir, { recursive: true })
  overlayBakedPayloads(repoDir, treeDir)
  return treeDir
}

export function removePinnedTree(treeDir: string): void {
  rmSync(treeDir, { recursive: true, force: true })
}
