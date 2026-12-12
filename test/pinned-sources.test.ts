// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { describe, expect, it } from 'vitest'
import { PINNED_SOURCES } from './harness.js'

interface WorkflowStep {
  with?: Record<string, string>
}

const PR_GATE_STEPS = (parseDocument(readFileSync(resolve(import.meta.dirname, '../.github/workflows/pr-gate.yml'), 'utf8')).toJS() as { jobs: { gate: { steps: WorkflowStep[] } } }).jobs.gate.steps

function checkoutRefAt(checkoutPath: string): string | undefined {
  return PR_GATE_STEPS.find((step) => step.with?.path === checkoutPath)?.with?.ref
}

// The rail reads each plugin repo at a pinned commit, locally and in CI alike; the two pins drifting
// apart would make the rail build one tree on a laptop and another in CI.
describe('the plugin trees the rail builds', () => {
  it.each(PINNED_SOURCES.map((source) => [source.checkoutPath, source.commit]))('read %s at the commit pr-gate.yml checks out', (checkoutPath, commit) => {
    expect(checkoutRefAt(checkoutPath)).toBe(commit)
  })

  it('cover every plugin repo pr-gate.yml checks out', () => {
    const pluginCheckouts = PR_GATE_STEPS.map((step) => step.with?.path ?? '').filter((checkoutPath) => checkoutPath.startsWith('plugins/'))
    expect(PINNED_SOURCES.map((source) => source.checkoutPath).sort()).toEqual(pluginCheckouts.sort())
  })
})
