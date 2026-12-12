// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { extractPinnedTree, readPinnedFile, removePinnedTree } from '@bespok3d/tooling/pinned-source.mjs'
import { publisherRequest, runPipeline } from '../src/core/index.js'
import type { JsonObject } from '../src/core/index.js'
import { describePackages, goldenPath, loadGoldenPackages, loadJson, pinnedRepo, sortAtomsByName, withoutAssemblyStamp } from './harness.js'
import { subListWithoutBuildFingerprints, withoutBuildFingerprints } from './harness-fingerprint.js'

// The golden-equivalence rail for the PUBLISHER core: build a single plugin dir and a repo of plugin
// dirs via the clean pipeline (publisher/org identity passed in), and assert each reproduces the
// committed golden (the legacy generate-atom / assemble-list / pack.sh output) byte-for-byte.
// "byte-for-byte" means: the atoms and sub-list match by content (deep-equal, canonical JSON), and each
// .b3 matches by payload content hashes plus its parsed manifest (see harness ArchiveDescription).
//
// The golden is FROZEN. It was captured from the legacy scripts while they still existed, and those
// scripts are deleted repo by repo as each migrates onto this tool, so there is no recapture path and
// there must not be one: the rail's whole claim is "identical to what the legacy scripts produced",
// which a regenerated golden cannot make. The rail builds from the live sibling plugin trees, so a
// source change there (a version bump, an edited payload) turns it red. That is REAL information, not
// a cue to re-snapshot: never weaken the comparison, hand-edit a fixture, or fake output to green it.
// Reconciling a genuine source change against the frozen golden is a maintainer decision.
//
// Reconciled on 2026-08-05, on the maintainer's instruction, after two genuine source changes: fluidd
// moved (0.1.4 to 0.1.5, upstream 1.37.2 to 1.37.3, which had already turned this rail red on its own),
// and every plugin manifest gained the `license` and `attributions` keys the store reads to show what a
// plugin is licensed under. Say plainly what that costs: the networking and fluidd fixtures were
// re-captured from THIS tool, so they no longer carry the legacy claim. They still pin that the atom,
// the sub-list and the packed payload do not move unless someone means them to, which is what catches a
// regression from here on.
//
// Reconciled again on 2026-08-30, on the maintainer's instruction, after the live sources moved: fluidd
// went 0.1.5 to 0.1.6 (upstream 1.37.3 to 1.37.4, so its packed payload changed content), and the three
// networking plugins were released off the testing channel (zerotier 0.1.1 to 0.1.2, tailscale 0.1.1 to
// 0.1.2, tun-module 0.1.0 to 0.1.1, each now stable) with their payload hashes unchanged. Read the diff
// before trusting that: nothing outside a version, a channel, a download_url filename and fluidd's own
// upstream bundle moved, which is what a plugin release looks like and not what a core regression looks
// like. This costs nothing further than the 2026-08-05 reconciliation already cost: these two fixtures
// stopped carrying the legacy claim then, and they go on pinning that the output does not move unless
// someone means it to.
//
// Reconciled again on 2026-11-10, on the maintainer's instruction ("run the gate, fix every failure"),
// for the 0.7.7 release: fluidd went 0.1.6 to 0.1.9 (upstream 1.37.4 to 1.37.7). Only fluidd's own
// upstream bundle under files/fluidd/, its version, sw_version, tagline, attributions text, updated_at
// and download_url moved; the packed b3d-tool-buttons template and every other manifest key are
// unchanged. Networking did not move and was not touched.
//
// Reconciled again on 2026-11-19, on the maintainer's instruction ("fix it all"), after the sources
// went to pre-release builds: tailscale 0.1.2 to 0.1.3-pre and fluidd 0.1.9 to 0.1.9-pre. Only the
// version, the download_url filename, the packages.json key and the packed manifest version moved;
// every payload hash is unchanged. zerotier and tun-module did not move.
//
// Reconciled again on 2026-11-22, on the maintainer's instruction ("fix it"): fluidd went 0.1.9-pre to
// 0.2.0-pre (upstream 1.37.7 to 1.38.1). Only fluidd's own upstream bundle under files/fluidd/, its
// version, sw_version, tagline, attributions text, updated_at and download_url moved. The rail pins for
// networking, material-tags and fluidd moved to the trees the goldens were reconciled against; the
// 2026-11-19 reconciliation had left them behind, which is what kept CI red. The same change corrects
// tailscale's ts-run hash: the 2026-11-19 reconciliation read it from a stale local bake, while a clean
// bake copies tailscale/src/ts-run, which had gained the rejoin-at-boot fix.
//
// Reconciled again on 2026-12-01, under the maintainer's standing rule that a red gate in a touched repo
// is fixed: the plugin repos went live and dropped -pre (tailscale 0.1.3-pre to 0.1.3, fluidd and
// all-the-tags 0.2.0-pre to 0.2.0). Between the old rail pins and the go-live commits the only change
// in the three plugin trees is the manifest `version` and the repo-root README, so only the version,
// the download_url filename and the packages.json key moved here; every payload hash is unchanged.
//
// Reconciled again on 2026-12-12, on the maintainer's instruction: "if a plugin needs config values to
// be successfully installed and work, those values must be asked upfront instead of failing." The core
// now carries a plugin's `requires.variables` into its atom and sub-list entry, so the app can ask for
// them before install. This is the core changing its output on purpose, not a plugin release: the only
// thing that moved is the new `variables` list inside `requires` of the zerotier, tailscale and fluidd
// atoms and their networking sub-list entries, copied unchanged from each source manifest. tun-module
// declares none and did not move; no package, payload hash or other key moved.
//
// Reconciled again for the runas work, on the maintainer's instruction: "A printer that can't map a
// plugin's runas class only finds out at install, after the download. Refuse it before the download."
// The core now stamps `declares_root` and `runas_classes` on every plugin atom and sub-list entry, read
// from each source manifest's services, so the app can weigh a printer before it downloads. That is the
// only thing that moved: zerotier and tailscale run a service as root, every other plugin here runs no
// service. No package, payload hash or other key moved.

// The source repos the rail builds: networking, a repo that publishes its own sub-list; all-the-tags,
// the one repo that publishes a collection; and fluidd, an atom repo that registers into someone
// else's index. Each tree is extracted once, at the commit its golden pins, never read from the
// owner's checkout.
const NETWORKING_TREE = extractPinnedTree(pinnedRepo('networking'))
const ALL_THE_TAGS_TREE = extractPinnedTree(pinnedRepo('all-the-tags'))
const FLUIDD_TREE = extractPinnedTree(pinnedRepo('fluidd-plugin'))

// The org's published index, read for the services plugins in OTHER repos provide. A repo only knows
// what it builds itself, so without this a requirement met elsewhere has no plugin id to resolve to.
// It is read at its pin like the trees, so a later publish to the index cannot move the rail.
function pinnedOrgIndexFile(): string {
  const indexFile = join(mkdtempSync(join(tmpdir(), 'b3-pinned-index-')), 'index.json')
  writeFileSync(indexFile, readPinnedFile(pinnedRepo('main-index'), 'index.json'))
  return indexFile
}

const ORG_INDEX_FILE = pinnedOrgIndexFile()

afterAll(() => [NETWORKING_TREE, ALL_THE_TAGS_TREE, FLUIDD_TREE, dirname(ORG_INDEX_FILE)].forEach(removePinnedTree))

const NETWORKING_IDENTITY = {
  atomRepo: 'Bespok3d/networking',
  listName: 'Bespok3d Networking',
  listPublisher: 'PLACEHOLDER',
}

function loadGoldenAtoms(): JsonObject[] {
  const dir = goldenPath('networking')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.atom.json'))
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as JsonObject)
}

function packageFilenameOf(pluginDir: string): string {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'manifest.json'), 'utf8')) as { name: string; version: string }
  return `${manifest.name}-${manifest.version}.b3`
}

describe('publisher equivalence rail', () => {
  it('one plugin dir: the .b3 and atom reproduce the golden, no sub-list', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-plugin-'))
    const zerotierDir = join(NETWORKING_TREE, 'zerotier')
    const artifacts = await runPipeline({
      unit: 'plugin',
      sourceDir: zerotierDir,
      outputDir,
      identity: { atomRepo: NETWORKING_IDENTITY.atomRepo },
    })
    const goldenPackages = loadGoldenPackages(goldenPath('networking', 'packages.json'))
    const zerotierFile = packageFilenameOf(zerotierDir)
    expect(artifacts.subList).toBeNull()
    expect(withoutBuildFingerprints(artifacts.atoms)).toEqual([loadJson(goldenPath('networking', 'zerotier.atom.json'))])
    expect(describePackages(artifacts.packages)).toEqual({ [zerotierFile]: goldenPackages[zerotierFile] })
  }, 60_000)

  it('a repo of plugin dirs: per-plugin .b3 + atoms + assembled sub-list reproduce the golden', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-repo-'))
    const artifacts = await runPipeline({
      unit: 'repo',
      sourceDir: NETWORKING_TREE,
      outputDir,
      identity: NETWORKING_IDENTITY,
    })
    expect(sortAtomsByName(withoutBuildFingerprints(artifacts.atoms))).toEqual(sortAtomsByName(loadGoldenAtoms()))
    expect(subListWithoutBuildFingerprints(withoutAssemblyStamp(artifacts.subList as JsonObject))).toEqual(loadJson(goldenPath('networking', 'index.json')))
    expect(describePackages(artifacts.packages)).toEqual(loadGoldenPackages(goldenPath('networking', 'packages.json')))
  }, 60_000)

  // The one repo that publishes a collection alongside its plugins, and the only rail case covering the
  // collection axis. A collection dir holds a manifest like any other source, so it is discovered and it
  // reaches the list, but it has no payload: no .b3 is packed for it and its entry carries no
  // download_url. The golden is the index.json the legacy assemble-list committed into that repo, frozen
  // here BEFORE the migration replaces that file with this tool's own output (asserting against a file
  // this tool later writes would prove nothing).
  //
  // Scoped to collections[] on purpose. That repo's committed index.json predates a version bump in its
  // own source (rfid-openprinttag 0.1.0 to 0.1.1), so its plugins[] is real legacy output of an OLDER
  // tree and asserting today's build against it would be asserting the bump away. The plugin-entry path
  // is the same code the networking and fluidd cases above already pin against a golden that IS current.
  //
  // The collections[] array of this one fixture was reconciled on 2026-07-28, on the maintainer's
  // instruction, after the source moved under it three ways: the all-the-tags collection went 0.1.0 to
  // 0.1.1 (its rfid-bambu member floor 0.1.0 to 0.2.0, updated_at 2026-06-30 to 2026-07-26) and a second
  // collection, materials-tracker-plus, was published on 2026-07-27. Say plainly what that costs: for
  // collections[] alone this fixture no longer carries the legacy claim, because the entries in it were
  // captured from this tool. It still catches unintended movement in the collection path, and the legacy
  // claim for the plugin-entry and package paths is untouched, carried by the networking and fluidd cases
  // above. Nothing else in the file was regenerated: its plugins[] is still the frozen legacy capture.
  //
  // collections[] was reconciled again on 2026-08-30, on the same terms, after both collections took a new
  // rfid-qidi member: all-the-tags went 0.1.2 to 0.1.3 (rewritten description, testing to stable,
  // updated_at 2026-07-26 to 2026-08-15) and materials-tracker-plus went 0.1.1 to 0.1.2 (updated_at
  // 2026-07-27 to 2026-08-13). plugins[] was left alone again.
  //
  // collections[] was reconciled a third time on 2026-09-25, on the same terms, after both collections
  // released to describe the Anycubic and Creality decoders now reading real tags: all-the-tags went
  // 0.1.3 to 0.1.7 and materials-tracker-plus 0.1.2 to 0.1.5 (both updated_at to 2026-09-13, the
  // rfid-ntag member floor 0.1.6 to 0.1.15, and the rfid-anycubic, rfid-creality and rfid-elegoo floors
  // 0.1.0, 0.1.0 and 0.1.2 to 0.2.2, 0.2.2 and 0.1.5). Only values moved, inside keys the old entries
  // already carried. plugins[] was left alone again.
  //
  // collections[] was reconciled a fourth time on 2026-11-10, on the same terms, for the 0.7.7 release:
  // all-the-tags went 0.1.7 to 0.1.8 and materials-tracker-plus 0.1.5 to 0.1.6, the rfid-bambu member
  // floor 0.2.0 to 0.2.2 and the spoolman floor 0.1.11 to 0.1.39. Only values moved, inside keys the
  // old entries already carried. plugins[] was left alone again.
  //
  // collections[] was reconciled a fifth time on 2026-11-10, on the same terms, after the tag follow-ups:
  // both collections went to 0.2.0, the rfid-generic-ndef, rfid-opentag, rfid-openprinttag and
  // rfid-tigertag floors 0.1.0 to 0.2.0, rfid-bambu 0.2.2 to 0.3.0, rfid-creality 0.2.2 to 0.2.3 and
  // spoolman 0.1.39 to 0.1.40. Only values moved. plugins[] was left alone again.
  //
  // collections[] was reconciled a sixth time on 2026-11-19, on the same terms, on the maintainer's
  // instruction ("fix it all"): both collections went 0.2.0 to 0.2.0-pre. Only the version moved.
  //
  // This repo needs the org index passed in, and that is the point of the case. Its rfid plugins require
  // `rfid-service`, which rfid-ntag provides from ANOTHER repo, so a build that only knows what it builds
  // itself cannot name a provider. The legacy scripts wrote the service name into deps instead, which is
  // what this fixture's plugins[] still pins and what shipped a list naming a package no registry can
  // serve. Say plainly what that costs: today's build resolves the same requirement to `rfid-ntag`, so
  // plugins[] deps now diverge from the frozen capture ON PURPOSE. It is the defect the capture recorded,
  // not a port bug, and this case never asserted plugins[] (see above), so the legacy claim carried by
  // the networking and fluidd cases is untouched.
  it('a repo with a collection: the collection entry reproduces the golden and packs no .b3', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-collections-'))
    const artifacts = await runPipeline({
      unit: 'repo',
      sourceDir: ALL_THE_TAGS_TREE,
      outputDir,
      identity: { atomRepo: 'Bespok3d/material-tags', listName: 'Material Tags', listPublisher: 'PLACEHOLDER' },
      providerSources: [ORG_INDEX_FILE],
    })
    const golden = loadJson(goldenPath('all-the-tags', 'index.json'))
    const subList = artifacts.subList as JsonObject
    const packedNames = artifacts.packages.map((packed) => packed.filename)
    expect(subList.collections).toEqual(golden.collections)
    expect(packedNames.filter((filename) => filename.startsWith('all-the-tags-'))).toEqual([])
    expect(packedNames).toHaveLength((subList.plugins as JsonObject[]).length)
  }, 60_000)

  // A repo that publishes no list of its own builds its atoms and .b3 files and stops there: the atoms
  // are identical to the sub-list repo's, only the assembled index.json is absent. That is what lets an
  // atom repo register into someone else's index-of-lists instead of owning a list.
  it('a repo of plugin dirs without a list identity: atoms only, no index.json', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-atoms-only-'))
    const artifacts = await runPipeline({
      unit: 'repo',
      sourceDir: NETWORKING_TREE,
      outputDir,
      identity: { atomRepo: NETWORKING_IDENTITY.atomRepo },
    })
    expect(sortAtomsByName(withoutBuildFingerprints(artifacts.atoms))).toEqual(sortAtomsByName(loadGoldenAtoms()))
    expect(artifacts.subList).toBeNull()
    expect(existsSync(join(outputDir, 'index.json'))).toBe(false)
    expect(describePackages(artifacts.packages)).toEqual(loadGoldenPackages(goldenPath('networking', 'packages.json')))
  }, 60_000)

  // A real atom repo, on its own legacy golden: fluidd publishes no list, so this is the atoms-only
  // shape end to end. `fluidd-bleeding-edge` is caller curation, not a variant the tool knows about: it
  // carries a manifest but its payload is local-only and gitignored, so the legacy CI never packed it
  // and the migrated release.yml passes it as exclude-dirs. Excluding it here is what that caller does.
  it('the fluidd atom repo: its .b3 and atom reproduce the golden, no sub-list', async () => {
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-fluidd-'))
    const artifacts = await runPipeline({
      unit: 'repo',
      sourceDir: FLUIDD_TREE,
      outputDir,
      identity: { atomRepo: 'Bespok3d/fluidd-plugin' },
      exclude: ['fluidd-bleeding-edge'],
    })
    expect(withoutBuildFingerprints(artifacts.atoms)).toEqual([loadJson(goldenPath('fluidd', 'fluidd.atom.json'))])
    expect(artifacts.subList).toBeNull()
    expect(existsSync(join(outputDir, 'index.json'))).toBe(false)
    expect(describePackages(artifacts.packages)).toEqual(loadGoldenPackages(goldenPath('fluidd', 'packages.json')))
  }, 60_000)

  // A repo build that discovers no plugin dirs must not throw ENOENT writing index.json into an output
  // dir the packer never created (nothing was packed). It produces an empty sub-list cleanly.
  it('a repo of zero plugin dirs: empty atoms + empty sub-list, no crash', async () => {
    const emptyRepo = mkdtempSync(join(tmpdir(), 'b3-empty-repo-'))
    const outputDir = mkdtempSync(join(tmpdir(), 'b3-empty-out-'))
    const artifacts = await runPipeline({
      unit: 'repo',
      sourceDir: emptyRepo,
      outputDir,
      identity: NETWORKING_IDENTITY,
    })
    expect(artifacts.packages).toEqual([])
    expect(artifacts.atoms).toEqual([])
    expect((artifacts.subList as JsonObject).plugins).toEqual([])
    expect(existsSync(join(outputDir, 'index.json'))).toBe(true)
  })
})

// Which identity a repo build gets is decided once, when the raw invocation becomes a BuildRequest: a
// repo that names its list gets a ListIdentity and assembles one, a repo that names neither builds atoms
// only. Half a list identity is a publisher mistake worth failing on, not a shape to guess at.
describe('publisherRequest repo identity', () => {
  const baseInputs = {
    unit: 'repo' as const,
    sourceDir: '/src',
    outputDir: '/out',
    atomRepo: 'someone/some-repo',
    exclude: [],
    providerSources: [],
    skipUnchanged: false,
    bake: false,
  }

  it('both list inputs present: a full sub-list identity', () => {
    const request = publisherRequest({ ...baseInputs, listName: 'Some List', listPublisher: 'Someone' })
    expect(request.identity).toEqual({
      atomRepo: 'someone/some-repo',
      listName: 'Some List',
      listPublisher: 'Someone',
    })
  })

  it('neither list input present: an atoms-only identity', () => {
    expect(publisherRequest(baseInputs).identity).toEqual({ atomRepo: 'someone/some-repo' })
  })

  // An Action passes every input it declares, so an unset list input arrives as '' rather than absent.
  it('empty-string list inputs count as absent: an atoms-only identity', () => {
    const request = publisherRequest({ ...baseInputs, listName: '', listPublisher: '' })
    expect(request.identity).toEqual({ atomRepo: 'someone/some-repo' })
  })

  it('only a list name: refuses the half identity', () => {
    expect(() => publisherRequest({ ...baseInputs, listName: 'Some List' })).toThrow(/BOTH/)
  })

  it('only a list publisher: refuses the half identity', () => {
    expect(() => publisherRequest({ ...baseInputs, listPublisher: 'Someone' })).toThrow(/BOTH/)
  })
})
