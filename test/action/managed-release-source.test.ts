// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fixtureFile } from './consumer-rehearsal-fixtures.js'
import { contextCli, git } from './release-event-fixtures.js'

const builderCommit = '2'.repeat(40)

function builtPluginCheckout(): { root: string; commit: string } {
  const root = mkdtempSync(join(tmpdir(), 'plugin-built-source-'))
  fixtureFile(root, 'build/selected/manifest.json', JSON.stringify({ name: 'selected', version: '1.0.0-pre', publisher: 'PLACEHOLDER' }))
  fixtureFile(root, 'build/selected/files/payload', 'built payload')
  git(root, ['init', '-q'])
  git(root, ['config', 'user.name', 'Fixture'])
  git(root, ['config', 'user.email', 'fixture@example.invalid'])
  git(root, ['add', '.'])
  git(root, ['commit', '-qm', 'candidate source'])
  return { root, commit: git(root, ['rev-parse', 'HEAD']) }
}

it('a managed release plans and stages from the source dir input, not the checkout root', () => {
  const checkout = builtPluginCheckout()
  const tag = 'plugin-selected-v1.0.0-pre'
  const env = { ...process.env, B3D_SOURCE: 'build', GITHUB_SHA: checkout.commit, GITHUB_REPOSITORY: 'fixture/consumer', GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'candidate', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_OUTPUT: join(checkout.root, 'github-output'), B3D_TAG_PREFIX: 'plugin-{unit}', B3D_MANIFEST_PATH: '', B3D_PROSPECTIVE_TAG: tag, B3D_SELECTED_IDS: 'selected', B3D_EXPECTED_SOURCE: checkout.commit, B3D_RELEASE_KIND: 'draft', B3D_PUBLISH: 'false', B3D_BUILDER_COMMIT: builderCommit, B3D_REGISTER_COMMIT: builderCommit }
  expect(contextCli(checkout.root, 'plan', env)).toMatchObject({ 'release-tag': tag, 'selected-ids': 'selected' })
  contextCli(checkout.root, 'stage-plugin-source', env)
  expect(existsSync(join(checkout.root, 'dist/package/selected/files/payload'))).toBe(true)
})
