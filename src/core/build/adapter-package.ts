// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { join, relative, sep } from 'node:path'
import { ADAPTER_PAYLOAD_PREFIX, ADAPTER_SDK_VERSION, adapterDiscoveryOf, checkAdapterManifest } from '@bespok3d/contract/adapter-sdk'
import type { JsonObject } from '../types.js'
import { applyChangelogUrl, baseCatalogFields } from './entry.js'
import { walkPackedFiles } from './file-tree.js'
import { asString, copyIfPresent } from './json.js'

// An adapter package teaches the app one printer: the client bundle the app runs in its sandbox, the
// jinni it puts on the printer, and what the app shows before anything is downloaded (the picker entry,
// the discovery rules). It packs like any plugin, so its files are checksummed and
// its manifest signed, but it lands in the list's `adapters` section, never among the plugins.
// The step names the app shows come from adapter.steps in the package, so an older manifest's
// `step_labels` copy is left out of the entry: nothing reads it, and a second list could drift.
const ADAPTER_ENTRY_KEYS = ['icon', 'homepage', 'picker', 'discovery']

export function isAdapter(manifest: JsonObject): boolean {
  return asString(manifest.kind) === 'adapter'
}

// An adapter the app cannot run is refused at build time, where its author can still fix it: the app
// would otherwise download a signed package and only then refuse it. `client` is the packed path of
// the client bundle, under files/ like every payload file.
export function refuseIncompleteAdapter(manifest: JsonObject, pluginDir: string): void {
  const adapterName = asString(manifest.name)
  if (!Number.isInteger(manifest.sdk_version) || Number(manifest.sdk_version) < 1) {
    throw new Error(`${adapterName}: an adapter must name the SDK version it needs as a whole number in "sdk_version"`)
  }
  const clientPath = asString(manifest.client)
  if (!packedPayloadPaths(pluginDir).has(clientPath)) {
    throw new Error(`${adapterName}: "client" must name the client bundle under files/, and "${clientPath}" is not a file there`)
  }
  refuseUnreadableAdapter(manifest, adapterName)
}

// The rest of the manifest is checked by the contract this build carries, the check an app with the
// same contract runs on load. An adapter for a newer SDK than that contract knows may have a shape
// this build cannot judge, so the app it targets is left to judge it; its discovery rules are still
// checked, because they go into the published list every app reads.
function refuseUnreadableAdapter(manifest: JsonObject, adapterName: string): void {
  if (Number(manifest.sdk_version) > ADAPTER_SDK_VERSION) {
    if (adapterDiscoveryOf(manifest.discovery) === null) throw new Error(`${adapterName}: the app would refuse this adapter, because it has an unreadable discovery list`)
    return
  }
  const appLoadVerdict = checkAdapterManifest(manifest)
  if ('problem' in appLoadVerdict) throw new Error(`${adapterName}: the app would refuse this adapter, because it ${appLoadVerdict.problem}`)
}

// The client must be one of the members the packer actually puts in the .b3, by the name it gets there:
// a path that climbs out of files/, a symlink or a file the walk skips as junk would pass a check of the
// disk and still leave the signed package without a client.
function packedPayloadPaths(pluginDir: string): Set<string> {
  return new Set(walkPackedFiles(join(pluginDir, ADAPTER_PAYLOAD_PREFIX)).map((absPath) => relative(pluginDir, absPath).split(sep).join('/')))
}

// The atom keeps `kind` only so the list assembler can route it into adapters[]; the published entry
// drops it, because an entry's type is the array it sits in. `sdk_version` travels on the entry so the
// app can pass over an adapter it cannot serve without downloading it.
export function buildAdapterAtom(manifest: JsonObject, downloadUrl: string, docUrl: string): JsonObject {
  const entry = baseCatalogFields(manifest)
  entry.kind = 'adapter'
  entry.sdk_version = Number(manifest.sdk_version)
  entry.doc_url = docUrl
  entry.download_url = downloadUrl
  copyIfPresent(entry, manifest, ADAPTER_ENTRY_KEYS)
  applyChangelogUrl(entry, manifest)
  return entry
}
