// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { JsonObject, JsonValue } from '../types.js'
import { DAEMON_SERVED_SERVICES } from './daemon-services.js'
import { asArray, asBool, asObject, asString, copyIfPresent, fieldPresent } from './json.js'
import { runasEntryFields } from './entry-runas.js'

// The generic catalog-entry helpers a plugin manifest is turned into a registry entry through: the
// service graph (requires/provides/deps), the shared base fields every entry carries, and the published
// atom. A published atom keeps its cross-plugin deps raw (`require`) for a later assembler and carries
// an injected doc_url/download_url. Flavors that resolve deps ahead of time or compute a disk-relative
// doc_url are caller-specific and live outside the generic core.

// `sw_version` is plugin-only: the upstream version a wrapper plugin packages (Fluidd, Mainsail,
// Tailscale...), distinct from the plugin's own `version`. A collection wraps no external software, so
// it never carries one.
// The two compatibility floors travel on the entry, not only inside the `.b3`, so a reader can tell
// whether a package fits a printer before downloading it: `min_daemon_version` is the oldest daemon the
// package runs against, `min_jinni_version` the oldest printer support package it will drive.
// `log` tells a store reader that this plugin's running service writes output worth surfacing (a setup
// link, a pairing code), so the store can offer it without downloading the package: an empty block takes
// the service's own wrapper log, a filled one names its own path and its own named captures.
const OPTIONAL_ENTRY_KEYS = ['icon', 'min_daemon_version', 'min_jinni_version', 'homepage', 'macros', 'config', 'sw_version', 'log', 'migration']
// `migration` is the publisher saying this id changes shape rather than just gaining a newer build:
// which installed versions the change was written for, and the sentence the user reads before it runs.
// A plugin declares it to change in place; a collection declares it to take over a retiring id. It must
// reach the published index or the app has no way to know a change is owed.
const COLLECTION_ENTRY_KEYS = ['icon', 'homepage', 'migration']
// `author` is the human/org display name behind the entry ("bespoked"), distinct from `publisher` (the
// signing-key fingerprint that PROVES the release): the two may name different parties. Every entry
// shape carries it, so it lives in the base fields both a plugin atom and a collection start from.
// `attributions` is the credits text the store shows for a plugin, carried on the entry itself so the
// store never has to download the .b3 to say whose work a plugin builds on.
// `min_app_version` is the oldest Bespok3d app that can handle the entry. Every shape carries it, so an
// app too old for a new entry kind or field can hide the entry and offer its own update instead of
// mis-reading it.
const BASE_OPTIONAL_KEYS = ['author', 'attributions', 'min_app_version']

export function serviceName(provided: JsonValue): string {
  return typeof provided === 'string' ? provided : asString(asObject(provided).service)
}

// The services this manifest needs ANOTHER PLUGIN to provide. A requirement the daemon itself serves
// is a floor on the daemon build, not a package to fetch, so it is dropped before it can be resolved
// into a store dependency on a plugin id that no publisher will ever publish.
export function requiredServiceNames(manifest: JsonObject): string[] {
  return asArray(manifest.require)
    .map((requirement) => asString(asObject(requirement).service))
    .filter((service) => !DAEMON_SERVED_SERVICES.has(service))
}

export function providedServiceNames(manifest: JsonObject): string[] {
  return asArray(manifest.provides).map(serviceName)
}

// Every service a source set provides, first provider wins (a name-keyed map so a later duplicate
// provider never overrides the first, matching the legacy providerByService for both callers).
export function providerByService(sources: { name: string; provides: string[] }[]): Record<string, string> {
  const providers: Record<string, string> = {}
  sources.forEach((source) => {
    source.provides.forEach((service) => {
      if (!(service in providers)) providers[service] = source.name
    })
  })
  return providers
}

// The catalog `deps` are store plugin ids, derived from the service graph: a requirement resolves to
// whichever id provides that service. A service NOTHING known provides has no id to resolve to, and
// the raw service name is not one: published as a dep it names a package no registry can serve, so the
// app refuses the entry and every plugin that depended on it. The build stops instead, naming what to
// pass, because a list that ships that name is broken for every user who reads it.
export function resolveDeps(pluginId: string, required: string[], providers: Record<string, string>): string[] {
  const resolved: string[] = []
  required.forEach((service) => {
    const providerId = providers[service]
    if (providerId === undefined) throw new Error(unprovidedServiceMessage(pluginId, service))
    if (!resolved.includes(providerId)) resolved.push(providerId)
  })
  return resolved
}

function unprovidedServiceMessage(pluginId: string, service: string): string {
  return `${pluginId} requires the service "${service}", which no plugin in this build provides. Name the published index that carries its provider with --providers (repeatable, a path or a URL).`
}

export function atomKey(manifest: JsonObject): string {
  return `${asString(manifest.name)}@${asString(manifest.version)}`
}

export function latestUpdated(entries: JsonObject[]): string {
  return entries.reduce((latest, entry) => {
    const updatedAt = asString(entry.updated_at)
    return updatedAt > latest ? updatedAt : latest
  }, '')
}

// The catalog fields every entry carries regardless of shape: a plugin atom and a collection entry both
// start here. A plugin-only entry (requires/provides/conflicts/endpoints) and a collection-only entry
// (members) each add their own fields on top.
export function baseCatalogFields(manifest: JsonObject): JsonObject {
  const entry: JsonObject = {
    name: asString(manifest.name),
    title: asString(manifest.title),
    version: asString(manifest.version),
    description: asString(manifest.description),
    tagline: asString(manifest.tagline),
    category: asString(manifest.category),
    channel: asString(manifest.channel),
    publisher: asString(manifest.publisher),
    printer_specific: asBool(manifest.printer_specific, false),
    published_at: asString(manifest.published_at),
    updated_at: asString(manifest.updated_at),
  }
  copyIfPresent(entry, manifest, BASE_OPTIONAL_KEYS)
  applyLicenseUrl(entry, manifest)
  return entry
}

// Unlike the changelog, a licence file is never a release asset: it lives in the plugin's own repo and
// the store only ever links out to it. So the manifest carries the link and the entry passes it
// through, rather than a source-relative placeholder something downstream has to finalize.
export function applyLicenseUrl(entry: JsonObject, manifest: JsonObject): void {
  if (fieldPresent(manifest, 'license')) entry.license_url = asString(manifest.license)
}

export function applyChangelogUrl(entry: JsonObject, manifest: JsonObject): void {
  if (fieldPresent(manifest, 'changelog')) entry.changelog_url = `${asString(manifest.name)}/${asString(manifest.changelog)}`
}

// The app asks for the required variables before install, reading them off the entry alone. An entry
// with none keeps the plain capabilities shape, the same rule the app's own local index follows.
function entryRequires(manifest: JsonObject): JsonObject {
  const requires = asObject(manifest.requires)
  const capabilities = asArray(requires.capabilities)
  const variables = asArray(requires.variables)
  return variables.length > 0 ? { capabilities, variables } : { capabilities }
}

export function sharedEntryFields(manifest: JsonObject): JsonObject {
  const entry = { ...baseCatalogFields(manifest), ...runasEntryFields(manifest) }
  entry.requires = entryRequires(manifest)
  entry.provides = providedServiceNames(manifest)
  entry.conflicts = asArray(manifest.conflicts)
  copyIfPresent(entry, manifest, OPTIONAL_ENTRY_KEYS)
  applyChangelogUrl(entry, manifest)
  const endpoints = asArray(manifest.endpoints)
  if (endpoints.length > 0) entry.endpoints = endpoints
  return entry
}

export function buildAtomEntry(manifest: JsonObject, downloadUrl: string, docUrl: string): JsonObject {
  const entry = sharedEntryFields(manifest)
  entry.require = asArray(manifest.require)
  entry.doc_url = docUrl
  entry.download_url = downloadUrl
  return entry
}

export function isCollection(manifest: JsonObject): boolean {
  return asString(manifest.kind) === 'collection'
}

// A collection is install-orchestration metadata: it names member plugin ids plus version constraints,
// ships no files/ to pack and therefore no .b3, so it carries no download_url and none of the
// plugin-only catalog fields (requires/provides/conflicts/endpoints, and the payload-shaped
// min_daemon_version/macros/config). The atom keeps `kind` purely so the list assembler can route it
// into collections[]; the published entry drops it again.
export function buildCollectionAtom(manifest: JsonObject, docUrl: string): JsonObject {
  const entry = baseCatalogFields(manifest)
  entry.kind = 'collection'
  entry.members = asArray(manifest.members)
  entry.doc_url = docUrl
  copyIfPresent(entry, manifest, COLLECTION_ENTRY_KEYS)
  applyChangelogUrl(entry, manifest)
  return entry
}
