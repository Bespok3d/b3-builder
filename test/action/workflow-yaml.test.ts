// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { expect, it } from 'vitest'
import { consumerSource } from './consumer-source.js'

it('parses the complete composite Action and propagates every declared release input', () => {
  const document = parseDocument(readFileSync(resolve(import.meta.dirname, '../../action.yml'), 'utf8'))
  expect(document.errors).toEqual([])
  const action = document.toJS() as { inputs: Record<string, unknown>; runs: { steps: { uses?: string; with?: Record<string, string>; run?: string; env?: Record<string, string> }[] } }
  expect(action.runs.steps[0]!.with).toEqual({ 'node-version': '${{ inputs.node-version }}' })
  action.runs.steps.filter((step) => /release-main\.js" (prepare|publish)/.test(step.run ?? '')).forEach((step) => {
    expect(step.env!.B3D_RELEASE_KIND).toBe('${{ steps.context.outputs.release-kind || steps.selection.outputs.release-kind }}')
    expect(step.env!.B3D_SELECTED_IDS).toBe('${{ steps.context.outputs.selected-ids || steps.selection.outputs.selected-ids }}')
    expect(step.env!.B3D_BUILDER_COMMIT).toBe('${{ github.action_ref }}')
  })
  expect(action.runs.steps.find((step) => step.run?.includes('release-main.js" preview'))).toMatchObject({
    env: { B3D_BAKE: '${{ inputs.bake }}' },
  })
  expect(action.runs.steps.find((step) => step.uses === 'actions/download-artifact@v8')?.with?.['artifact-ids']).toBe('${{ steps.context.outputs.prepared-artifact-id }}')
  expect(action.runs.steps.find((step) => step.uses === 'actions/upload-artifact@v7' && step.with?.name === 'verified-unit-receipt')).toBeDefined()
})
it.each(['daemon', 'adapters', 'plugins/networking', 'plugins/spoolman-klipper-helper'])('%s parses and permits only the read access needed for prepared outputs', (repo) => {
  const document = parseDocument(consumerSource(`${repo}/.github/workflows/release.yml`).toString('utf8'))
  expect(document.errors).toEqual([])
  const workflow = document.toJS() as { jobs: Record<string, { permissions: Record<string, string>; steps: { id?: string; with?: Record<string, string> }[] }> }
  const job = workflow.jobs['build-and-release']!
  expect(job.permissions.actions).toBe('read')
  expect(job.steps.find((step) => step.id === 'release')!.with).toMatchObject({ 'managed-release': 'true', 'require-signature': 'true' })
})
it('runs the published core whose version is the Action\'s own, never a source build', () => {
  const action = parseDocument(readFileSync(resolve(import.meta.dirname, '../../action.yml'), 'utf8')).toJS() as { runs: { steps: { name?: string; run?: string }[] } }
  const install = action.runs.steps.find((step) => step.name === 'Install the b3-builder core')!.run!
  expect(install).toContain('require(process.argv[1]).version\' "$B3D_ACTION_PATH/package.json"')
  expect(install).toContain('npm install --prefix "$B3D_INSTALL_PREFIX" --no-audit --no-fund "@bespok3d/builder@$builder_version"')
  expect(install).toContain('B3D_BUILDER_DIST=$B3D_INSTALL_PREFIX/node_modules/@bespok3d/builder/dist')
  expect(install).not.toMatch(/npm (ci|run build)/)
  const coreRuns = action.runs.steps.map((step) => step.run ?? '').filter((run) => /action\/release(-context)?-main\.js/.test(run))
  expect(coreRuns.length).toBeGreaterThan(0)
  coreRuns.forEach((run) => expect(run).not.toContain('$B3D_ACTION_PATH/dist'))
})
it('publishes to npm by OIDC only after the gate, Staging versions under the next dist-tag', () => {
  const workflow = parseDocument(readFileSync(resolve(import.meta.dirname, '../../.github/workflows/npm-publish.yml'), 'utf8')).toJS() as { on: { push: { tags: string[] } }; jobs: { gate: { uses: string }; publish: { needs: string; permissions: Record<string, string>; steps: { uses?: string; with?: Record<string, string>; run?: string }[] } } }
  expect(workflow.on.push.tags).toEqual(['v*'])
  expect(workflow.jobs.gate.uses).toBe('./.github/workflows/pr-gate.yml')
  expect(workflow.jobs.publish.needs).toBe('gate')
  expect(workflow.jobs.publish.permissions).toEqual({ 'id-token': 'write', contents: 'read' })
  expect(workflow.jobs.publish.steps.find((step) => step.uses?.startsWith('actions/setup-node@'))!.with).toEqual({ 'node-version': '26' })
  const publish = workflow.jobs.publish.steps.at(-1)!.run!
  expect(publish).toContain('*-pre*) dist_tag=next')
  expect(publish).toContain('npm publish --access public --tag "$dist_tag"')
})
