// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JsonObject } from '../src/core/index.js'

const ADAPTER_GUIDE = join(dirname(dirname(fileURLToPath(import.meta.url))), 'doc', 'kinds', 'adapter.md')
const FIRST_JSON_BLOCK = /```json\r?\n([\s\S]*?)\r?\n```/

// The adapter tests build from the guide's own example, so an example a publisher copies is one the
// build packs and the app accepts.
export function adapterGuideExample(): JsonObject {
  const exampleJson = FIRST_JSON_BLOCK.exec(readFileSync(ADAPTER_GUIDE, 'utf8'))?.[1]
  if (exampleJson === undefined) throw new Error(`${ADAPTER_GUIDE} has no JSON example`)
  return JSON.parse(exampleJson) as JsonObject
}
