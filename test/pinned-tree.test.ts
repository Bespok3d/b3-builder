// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { extractPinnedTree, removePinnedTree } from './pinned-tree.js'

function writeRepoFile(repoDir: string, relativePath: string, content: string): void {
  mkdirSync(dirname(join(repoDir, relativePath)), { recursive: true })
  writeFileSync(join(repoDir, relativePath), content)
}

function git(repoDir: string, args: string[]): string {
  return execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function bakedPluginClone(): { repoDir: string; commit: string } {
  const repoDir = mkdtempSync(join(tmpdir(), 'b3-pinned-clone-'))
  git(repoDir, ['init', '-q'])
  writeRepoFile(repoDir, '.gitignore', '*/files/bin/\nnode_modules/\n')
  writeRepoFile(repoDir, 'zerotier/manifest.json', '{"version":"0.1.0"}\n')
  git(repoDir, ['add', '-A'])
  git(repoDir, ['-c', 'user.name=rail', '-c', 'user.email=rail@example.invalid', 'commit', '-qm', 'pinned'])
  const commit = git(repoDir, ['rev-parse', 'HEAD'])
  writeRepoFile(repoDir, 'zerotier/files/bin/zerotier-one-aarch64', 'baked binary')
  execFileSync('chmod', ['0755', join(repoDir, 'zerotier/files/bin/zerotier-one-aarch64')])
  writeRepoFile(repoDir, 'zerotier/files/bin/caf\u00e9.so', 'baked library')
  writeRepoFile(repoDir, 'zerotier/files/wheels/dep.whl', 'baked wheel')
  writeRepoFile(repoDir, 'node_modules/some-dep/files/bin/tool', 'not a payload')
  writeRepoFile(repoDir, 'zerotier/manifest.json', '{"version":"9.9.9"}\n')
  return { repoDir, commit }
}

describe('extractPinnedTree', () => {
  const clone = bakedPluginClone()
  const treeDir = extractPinnedTree(clone.repoDir, clone.commit)
  afterAll(() => {
    removePinnedTree(treeDir)
    rmSync(clone.repoDir, { recursive: true, force: true })
  })

  it('lays the clone\'s baked payload over the pinned tree, mode included', () => {
    const payloadPath = join(treeDir, 'zerotier/files/bin/zerotier-one-aarch64')
    expect(readFileSync(payloadPath, 'utf8')).toBe('baked binary')
    expect(statSync(payloadPath).mode & 0o777).toBe(0o755)
  })

  it('copies a baked file whose name git would quote', () => {
    expect(readFileSync(join(treeDir, 'zerotier/files/bin/caf\u00e9.so'), 'utf8')).toBe('baked library')
  })

  it('copies baked output the clone does not ignore', () => {
    expect(readFileSync(join(treeDir, 'zerotier/files/wheels/dep.whl'), 'utf8')).toBe('baked wheel')
  })

  it('keeps tracked files at the pinned commit, not the checked-out edit', () => {
    expect(readFileSync(join(treeDir, 'zerotier/manifest.json'), 'utf8')).toBe('{"version":"0.1.0"}\n')
  })

  it('copies no ignored file outside a plugin\'s files folder', () => {
    expect(existsSync(join(treeDir, 'node_modules'))).toBe(false)
  })
})
