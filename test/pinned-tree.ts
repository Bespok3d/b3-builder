// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A sibling plugin clone is a working tree its owner keeps moving, so the rail reads the pinned commit
// out of that clone's object store instead of whatever happens to be checked out. CI checks the same
// commit out at the same path, so the extracted tree is identical locally and in CI.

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

export function extractPinnedTree(repoDir: string, commit: string): string {
  assertCommitPresent(repoDir, commit)
  const archivePath = join(mkdtempSync(join(tmpdir(), 'b3-pinned-archive-')), 'pinned.tar')
  const treeDir = mkdtempSync(join(tmpdir(), 'b3-pinned-tree-'))
  execFileSync('git', ['-C', repoDir, 'archive', '--format=tar', `--output=${archivePath}`, commit], { stdio: 'pipe' })
  execFileSync('tar', ['-xf', archivePath, '-C', treeDir], { stdio: 'pipe' })
  return treeDir
}
