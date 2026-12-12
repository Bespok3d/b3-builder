// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { declaredRunasClasses, rootRunsPluginFiles, unknownRunasDeclarations } from '@bespok3d/contract'
import type { JsonObject } from '../types.js'
import { asArray, asObject, asString } from './json.js'

// Who a plugin's services run as travels on the entry, not only inside the `.b3`: the store shows the
// root permission before install, for anything root runs from the plugin, and the app refuses a
// printer that has no user for one of the classes before it downloads the package. A `runas` that names no class would be left off that list and slip
// past the app, so the build stops on it, where the publisher can still fix it.
export function runasEntryFields(manifest: JsonObject): JsonObject {
  const services = asArray(asObject(manifest.install).service)
  const unknownRunas = unknownRunasDeclarations(services)
  if (unknownRunas.length > 0) throw new Error(unknownRunasMessage(asString(manifest.name), unknownRunas))
  return { declares_root: rootRunsPluginFiles(manifest), runas_classes: declaredRunasClasses(services) }
}

function unknownRunasMessage(pluginId: string, unknownRunas: unknown[]): string {
  const written = unknownRunas.map((declared) => JSON.stringify(declared)).join(', ')
  return `${pluginId}: a service's "runas" must name a kind of user (see the manifest guide), and ${written} names none`
}
