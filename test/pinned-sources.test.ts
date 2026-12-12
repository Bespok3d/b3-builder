// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { describe, expect, it } from 'vitest'

interface WorkflowStep {
  name?: string
  run?: string
  with?: Record<string, string>
}

const PR_GATE_STEPS = (parseDocument(readFileSync(resolve(import.meta.dirname, '../.github/workflows/pr-gate.yml'), 'utf8')).toJS() as { jobs: { gate: { steps: WorkflowStep[] } } }).jobs.gate.steps
const BAKE_STEP_SCRIPT = PR_GATE_STEPS.find((step) => step.name === 'Bake the networking payloads')?.run ?? ''

// The rail reads each other repo at the commit pinned in pinned-sources.json, locally and in CI alike.
// A second pin in pr-gate.yml could drift from that file and make the rail build one tree on a laptop
// and another in CI.
describe('the other repos pr-gate.yml reads', () => {
  it('are never checked out at a pin of its own', () => {
    expect(PR_GATE_STEPS.filter((step) => step.with?.repository !== undefined)).toEqual([])
  })

  it('bake the networking tree at the commit pinned in pinned-sources.json', () => {
    expect(BAKE_STEP_SCRIPT).toContain('networking=$(npx --no-install b3d-pinned-source pinned-sources.json networking)')
    expect(BAKE_STEP_SCRIPT).toContain('--source "$networking"')
  })

  // The gate never runs Docker, so tun.ko is never cross-built here.
  it('take tun.ko from its release, checked against the pinned sources, instead of baking it', () => {
    expect(BAKE_STEP_SCRIPT).toContain('--exclude tun-module')
    expect(BAKE_STEP_SCRIPT).toContain('node scripts/released-kernel-module.ts pinned-sources.json networking tun-module')
  })
})
