// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Each consumer repo's release workflow, copied byte for byte into fixtures/consumers/<repo>/ so this
// repo gates on its own: reading the sibling checkouts made the tests fail in any clone or worktree
// without them, and drift with whatever those repos had checked out. A copy is refreshed by copying the
// consumer's current .github/workflows/release.yml over it in the change that moves the Action contract.
const CONSUMER_FIXTURES_DIR = resolve(import.meta.dirname, 'fixtures/consumers')

export function consumerReleaseWorkflow(repo: string): string {
  return readFileSync(resolve(CONSUMER_FIXTURES_DIR, repo, 'release.yml'), 'utf8')
}
