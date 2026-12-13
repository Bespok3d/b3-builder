// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { TAG_PREFIX, consumerFixture, fixtureFile } from './consumer-rehearsal-fixtures.js'
import type { ConsumerFixture } from './consumer-rehearsal-fixtures.js'
import { consumerReleaseWorkflow } from './consumer-source.js'

export interface WorkflowStep { id?: string; name?: string; uses?: string; if?: string; with?: Record<string, unknown>; run?: string; env?: Record<string, string> }
export interface EventValues { inputs: Record<string, unknown>; github: Record<string, unknown>; steps: Record<string, { outputs: Record<string, unknown> }>; env?: Record<string, string> }
export function releaseSteps(repo: string): WorkflowStep[] {
  const document = parseDocument(consumerReleaseWorkflow(repo))
  if (document.errors.length) throw new Error(String(document.errors))
  return document.toJS().jobs['build-and-release'].steps as WorkflowStep[]
}
export function expression(value: unknown, values: EventValues): unknown {
  if (typeof value !== 'string' || !value.startsWith('${{')) return value
  const source = value.slice(3, -2).trim()
  if (source.includes('&&')) return source.split('&&').every((part) => Boolean(expression(`\${{ ${part.trim()} }}`, values)))
  const equality = /^(\S+) (==|!=) '([^']*)'$/.exec(source)
  if (equality) return equality[2] === '==' ? lookup(equality[1]!, values) === equality[3] : lookup(equality[1]!, values) !== equality[3]
  return lookup(source, values)
}
function lookup(path: string, values: EventValues): unknown {
  return path.split('.').reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], values) ?? ''
}
export function stepInputs(step: WorkflowStep, values: EventValues): Record<string, string> {
  return Object.fromEntries(Object.entries(step.with ?? {}).map(([name, value]) => [name, String(expression(value, values))]))
}
export function runs(step: WorkflowStep, values: EventValues): boolean { return step.if === undefined || Boolean(expression(step.if, values)) }
export function git(root: string, args: string[]): string { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim() }
export function consumerCheckout(repo: string, version = '1.0.0-pre'): { root: string; name: string; tag: string; commit: string; version: string; source: ConsumerFixture } {
  const family = repo === 'daemon' ? 'daemon' : 'adapter'
  const fixture = repo.startsWith('plugins/') ? pluginCheckout(repo) : consumerFixture(family)
  const manifest = readFileSync(join(fixture.root, fixture.manifest), 'utf8').replaceAll('1.0.0-pre', version)
  writeFileSync(join(fixture.root, fixture.manifest), manifest)
  if (repo === 'daemon') writeFileSync(join(fixture.root, 'version.py'), readFileSync(join(fixture.root, 'version.py'), 'utf8').replaceAll('1.0.0-pre', version))
  git(fixture.root, ['init', '-q'])
  git(fixture.root, ['config', 'user.name', 'Fixture'])
  git(fixture.root, ['config', 'user.email', 'fixture@example.invalid'])
  git(fixture.root, ['add', '.'])
  git(fixture.root, ['commit', '-qm', 'candidate source'])
  const prefix = repo.startsWith('plugins/') ? `plugin-${fixture.name}` : TAG_PREFIX[family]
  return { root: fixture.root, name: fixture.name, tag: `${prefix}-v${version}`, version, commit: git(fixture.root, ['rev-parse', 'HEAD']), source: fixture }
}
function pluginCheckout(repo: string): ConsumerFixture {
  const root = mkdtempSync(join(tmpdir(), 'plugin-event-'))
  fixtureFile(root, 'selected/manifest.json', JSON.stringify({ name: 'selected', version: '1.0.0-pre', publisher: 'PLACEHOLDER' }))
  fixtureFile(root, 'selected/files/payload', 'selected source')
  if (repo !== 'plugins/spoolman-klipper-helper') {
    fixtureFile(root, 'unrelated/manifest.json', JSON.stringify({ name: 'unrelated', version: '4.0.0', publisher: 'PLACEHOLDER' }))
    fixtureFile(root, 'unrelated/files/payload', 'unrelated source')
  }
  return { root, name: 'selected', manifest: 'selected/manifest.json', payload: {} }
}
// The adapters workflow's tag check writes RELEASE_ADAPTER, the tag without its -v<version> tail, into
// the job environment, and the release step reads its inputs from it.
function releaseJobEnvironment(values: EventValues): Record<string, string> {
  const releaseTag = String(values.inputs['prospective-tag'] || values.github.ref_name)
  return { RELEASE_ADAPTER: releaseTag.replace(/-v[0-9].*$/, '') }
}
export function eventEnvironment(repo: string, fixture: ReturnType<typeof consumerCheckout>, values: EventValues, ghPath?: string): NodeJS.ProcessEnv {
  const action = releaseSteps(repo).find((entry) => entry.id === 'release')!
  const push = values.github.event_name === 'push'
  const inputs = values.inputs
  const jobValues = { ...values, env: releaseJobEnvironment(values) }
  const configured = { B3D_BUILDER_COMMIT: action.uses!.split('@')[1]!, B3D_REGISTER_COMMIT: String(action.with?.['register-commit']), B3D_MANIFEST_PATH: String(expression(action.with?.['manifest-path'] ?? '', jobValues)), B3D_TAG_PREFIX: String(expression(action.with?.['tag-prefix'] ?? 'plugin-{unit}', jobValues)), B3D_PROSPECTIVE_TAG: String(inputs['prospective-tag'] ?? ''), B3D_SELECTED_IDS: String(inputs['selected-ids'] ?? ''), B3D_EXPECTED_SOURCE: String(inputs['expected-source-sha'] ?? ''), B3D_RELEASE_KIND: String(inputs['release-kind'] ?? ''), B3D_PUBLISH: String(push || inputs.publish === true), B3D_PREPARED_RECEIPT: String(inputs['prepared-receipt'] ?? '') }
  return { ...process.env, ...configured, PATH: ghPath ? `${ghPath}:${process.env.PATH}` : process.env.PATH, GITHUB_EVENT_NAME: String(values.github.event_name), GITHUB_REF_TYPE: String(values.github.ref_type), GITHUB_REF_NAME: String(values.github.ref_name), GITHUB_REPOSITORY: String(values.github.repository), GITHUB_SHA: fixture.commit, GITHUB_RUN_ID: '101', GITHUB_RUN_ATTEMPT: '1', GITHUB_OUTPUT: join(fixture.root, 'github-output') }
}

export function contextCli(root: string, operation: string, env: NodeJS.ProcessEnv): Record<string, string> {
  writeFileSync(env.GITHUB_OUTPUT!, '')
  execFileSync(process.execPath, [resolve(import.meta.dirname, '../../dist/action/release-context-main.js'), operation], { cwd: root, env, stdio: 'pipe' })
  return Object.fromEntries(readFileSync(env.GITHUB_OUTPUT!, 'utf8').trim().split('\n').filter(Boolean).map((line) => { const split = line.indexOf('='); return [line.slice(0, split), line.slice(split + 1)] }))
}
// A shell script, not a node one: every release-event scenario calls gh several times, and a node
// start per call made those tests slow enough to brush the test timeout on a loaded machine. It answers
// `gh api <endpoint>` with the recorded response for that endpoint; only an endpoint with no recorded
// response makes it fail, so a test records exactly the calls that should succeed.
const MOCK_GH_SCRIPT = '#!/bin/sh\nroot="${0%/*}"\nprintf \'%s\\n\' "$2" >> "$root/calls"\n[ -f "$root/responses/$2.json" ] || exit 1\ncat "$root/responses/$2.json"\n'

export function mockGithub(metadata: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'prepared-gh-'))
  recordGithubResponses(root, metadata)
  writeFileSync(join(root, 'gh'), MOCK_GH_SCRIPT)
  chmodSync(join(root, 'gh'), 0o755)
  return root
}
// Adds responses to a mock made by mockGithub; an endpoint already recorded is overwritten.
export function recordGithubResponses(mockRoot: string, metadata: Record<string, unknown>): void {
  Object.entries(metadata).forEach(([endpoint, response]) => fixtureFile(mockRoot, `responses/${endpoint}.json`, JSON.stringify(response)))
}
