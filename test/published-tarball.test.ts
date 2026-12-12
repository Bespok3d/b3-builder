// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

// A real npm child process: a cold CI runner can take longer than vitest's 5 second default.
const NPM_PACK_TIMEOUT_MS = 30_000

// npm installs the lockfile a dependency publishes as npm-shrinkwrap.json, dev entries included, so a
// published one hands every consumer the builder's own test and lint tools.
function publishedPaths(): string[] {
  const packOutput = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
  })
  const [tarball] = JSON.parse(packOutput) as { files: { path: string }[] }[]
  return tarball!.files.map((file) => file.path)
}

it('publishes no lockfile, so a consumer resolves only the runtime dependencies', () => {
  const paths = publishedPaths()
  expect(paths).toContain('package.json')
  expect(paths).not.toContain('npm-shrinkwrap.json')
}, NPM_PACK_TIMEOUT_MS)
