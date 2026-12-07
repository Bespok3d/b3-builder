// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
// The importable surface of the build system. The CLI, the GitHub Action, and any downstream TARGET
// that consumes the build system as a library (the app dev tools, later) import from here and nothing
// deeper. Keeping the public surface to this one barrel is what lets those consumers depend on the core
// without reaching into its internals.
export { runPipeline } from './pipeline.js'
export { publisherRequest } from './request.js'
export { NotPortedError, describeError } from './errors.js'
export { packIfChanged } from './build/skip-unchanged.js'
export { builderVersion } from './version.js'
// The source fingerprint packIfChanged keys on, exported so a library consumer can tell whether a
// plugin's source changed since its last build without packing it first.
export { pluginFingerprint } from './build/fingerprint.js'
// The class-aware refuse-to-pack gate (R2) and the bake dispatcher (R1), exported so the app's bundle
// glue (a library consumer that packs via packIfChanged, not the full pipeline) enforces the same "was it
// baked?" invariant the pipeline's gate step does: it bakes a not-yet-baked payload then asserts.
export { assertBaked, bakedGaps } from './bake/assert-baked.js'
export { bakePlugin } from './bake/dispatch.js'
// The byte-generic signing primitive, exported so an external index assembler (main-index's
// assemble.mjs) can sign its own output bytes the same way steps/pack.ts signs a packed .b3's manifest.
export { signDetached, verifyDetached, publicKeyFingerprint, signingKeyFingerprint } from './build/sign-bytes.js'
// The same manifest signing pack.ts performs, exported for a library consumer that packs through
// packIfChanged instead of the full pipeline (the app's bundle glue) so both paths sign identically.
export { signManifestInPlace, stampManifestPublisherInPlace, unsignManifestInPlace } from './build/archive.js'
// The canonical catalog-entry primitives. An external index assembler that cannot import this built
// dist on its own pure path (the app bundler, whose test-time buildIndex loads without the sibling repo
// built) mirrors these and guards its copies against them with a cross-boundary drift test, per the
// single-source-of-truth rule for an unavoidable mirror.
export {
  sharedEntryFields,
  atomKey,
  latestUpdated,
  isCollection,
  serviceName,
  requiredServiceNames,
  providerByService,
  resolveDeps,
} from './build/entry.js'
// The service graph resolution, exported so the index-of-lists assembler runs THIS implementation
// instead of keeping a second one. A dep is a store plugin id, and an id fabricated from a service
// name names a package no registry can serve, so both assemblers have to agree on what resolves and
// on stopping when nothing does.
export { readProviderSource, readProviderSources } from './build/service-providers.js'
export type { ServiceProvider } from './build/service-providers.js'
export { isListIdentity } from './types.js'
export type { RawBuildInputs } from './request.js'
export type {
  AtomIdentity,
  BuildArtifacts,
  BuildRequest,
  BuildUnit,
  JsonObject,
  JsonValue,
  ListIdentity,
  PackedPackage,
  PipelineContext,
  PluginBuildRequest,
  RepoBuildRequest,
} from './types.js'
