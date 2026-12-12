// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { configDefaults, defineConfig } from 'vitest/config'

// A repo fetched at its pin for the rail lands in .pinned-sources/, and its own tests are not ours.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '.pinned-sources/**'],
  },
})
