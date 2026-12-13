// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { JsonObject } from '../src/core/types.js'
import { buildCollectionAtom, providerByService, resolveDeps, sharedEntryFields } from '../src/core/build/entry.js'

function pluginManifest(extra: JsonObject): JsonObject {
  return { name: 'fluidd', title: 'Fluidd', version: '0.1.4', requires: {}, provides: [], conflicts: [], ...extra }
}

describe('providerByService', () => {
  it('assigns the first provider of a service and ignores a later duplicate', () => {
    const providers = providerByService([
      { name: 'tun-module', provides: ['tun'] },
      { name: 'tailscale', provides: ['tailscale'] },
      { name: 'zerotier', provides: ['tun'] },
    ])
    expect(providers).toEqual({ tun: 'tun-module', tailscale: 'tailscale' })
  })
})

describe('resolveDeps', () => {
  it('resolves a required service to its provider id', () => {
    const providers = { tun: 'tun-module' }
    expect(resolveDeps('tailscale', ['tun'], providers)).toEqual(['tun-module'])
  })

  // The published list said `deps: ["rfid-service"]`, and no publisher will ever publish a package with
  // that id, so the app refused the entry and every plugin behind it. A name nothing provides is not a
  // dependency, and shipping it as one breaks the list for every user who reads it.
  it('stops the build, naming the plugin and the service, when nothing provides it', () => {
    expect(() => resolveDeps('rfid-anycubic', ['rfid-service'], {})).toThrow(/rfid-anycubic.*rfid-service.*--providers/s)
  })

  it('deduplicates a service required more than once', () => {
    const providers = { tun: 'tun-module' }
    expect(resolveDeps('tailscale', ['tun', 'tun'], providers)).toEqual(['tun-module'])
  })
})

describe('author and sw_version on atoms', () => {
  it('carries author and sw_version onto a plugin entry when the manifest declares them', () => {
    const entry = sharedEntryFields(pluginManifest({ author: 'bespoked', sw_version: '1.37.2' }))
    expect(entry.author).toBe('bespoked')
    expect(entry.sw_version).toBe('1.37.2')
  })

  it('omits both keys when the manifest declares neither (unchanged for legacy plugins)', () => {
    const entry = sharedEntryFields(pluginManifest({}))
    expect('author' in entry).toBe(false)
    expect('sw_version' in entry).toBe(false)
  })

  it('carries author onto a collection but never sw_version (a collection wraps no external software)', () => {
    const manifest = { name: 'u1-extras', title: 'U1 Extras', version: '0.2.0', kind: 'collection', members: [], author: 'bespoked', sw_version: '9.9.9' }
    const atom = buildCollectionAtom(manifest, 'u1-extras/doc.md')
    expect(atom.author).toBe('bespoked')
    expect('sw_version' in atom).toBe(false)
  })

  // The publisher says an installed plugin of this id is retiring into the set, from which versions,
  // and in which words. Dropping that here leaves the app with no way to tell a user their plugin is
  // about to be taken off, which is the one thing they must be told before it happens.
  it('carries the declared takeover onto a collection', () => {
    const migration = { from_version: '0.1.3', summary: 'The base layer owns the patching now.' }
    const manifest = { name: 'u1-extras', title: 'U1 Extras', version: '0.2.0', kind: 'collection', members: [], migration }
    const atom = buildCollectionAtom(manifest, 'u1-extras/doc.md')
    expect(atom.migration).toEqual(migration)
  })

  it('leaves a collection that declares no takeover without the key', () => {
    const manifest = { name: 'u1-extras', title: 'U1 Extras', version: '0.2.0', kind: 'collection', members: [] }
    expect('migration' in buildCollectionAtom(manifest, 'u1-extras/doc.md')).toBe(false)
  })
})

// A plugin whose service logs a setup link is unusable without that link, and the store decides whether
// to offer the captured output by reading the entry alone: an entry that dropped the block sends the
// reader to a tab that is not there.
describe('log source on atoms', () => {
  it('carries an empty log block (take the service wrapper log) onto a plugin entry', () => {
    const entry = sharedEntryFields(pluginManifest({ log: {} }))
    expect(entry.log).toEqual({})
  })

  it('carries a declared path and named captures through unchanged', () => {
    const entry = sharedEntryFields(pluginManifest({ log: { path: 'var/status/feed.log', captures: { token: 'tok_[a-z0-9]+' } } }))
    expect(entry.log).toEqual({ path: 'var/status/feed.log', captures: { token: 'tok_[a-z0-9]+' } })
  })

  it('omits log when the manifest declares none', () => {
    expect('log' in sharedEntryFields(pluginManifest({}))).toBe(false)
  })
})

// The store shows what a plugin is licensed under and whose work it carries by reading the index entry
// alone, so a release that dropped these two would silently empty the plugin's Licence tab.
describe('licence and attributions on atoms', () => {
  it('carries the licence link and the credits text onto a plugin entry', () => {
    const entry = sharedEntryFields(pluginManifest({ license: 'https://github.com/Bespok3d/example/blob/main/demo/doc/LICENSE', attributions: '# Attributions\n\nUpstream: Example.\n' }))
    expect(entry.license_url).toBe('https://github.com/Bespok3d/example/blob/main/demo/doc/LICENSE')
    expect(entry.attributions).toBe('# Attributions\n\nUpstream: Example.\n')
  })

  it('omits both when the manifest declares neither', () => {
    const entry = sharedEntryFields(pluginManifest({}))
    expect('license_url' in entry).toBe(false)
    expect('attributions' in entry).toBe(false)
  })

  it('carries both onto a collection too', () => {
    const manifest = { name: 'u1-extras', title: 'U1 Extras', version: '0.2.0', kind: 'collection', members: [], license: 'https://github.com/Bespok3d/u1-extras/blob/main/u1-extras/doc/LICENSE', attributions: '' }
    const atom = buildCollectionAtom(manifest, 'u1-extras/doc.md')
    expect(atom.license_url).toBe('https://github.com/Bespok3d/u1-extras/blob/main/u1-extras/doc/LICENSE')
    expect(atom.attributions).toBe('')
  })
})

// A plugin installed from a published list asks for its required variables before install only if
// the entry carries them; the app never reads the manifest inside the .b3 for this.
describe('required variables on atoms', () => {
  it('carries requires.variables onto a plugin entry, each object unchanged', () => {
    const variables = [{ name: 'SERVER', description: 'Where the server is.', required: true, default: 'host.local', secret: false }]
    const requires = { capabilities: ['klipper-generic'], variables }
    expect(sharedEntryFields(pluginManifest({ requires })).requires).toEqual(requires)
  })

  it('keeps the capabilities-only shape when the manifest declares no variables', () => {
    const requires = { capabilities: ['klipper-generic'], variables: [] }
    expect(sharedEntryFields(pluginManifest({ requires })).requires).toEqual({ capabilities: ['klipper-generic'] })
  })
})

// An app too old for an entry decides to hide it by reading the entry alone, before any download. An
// entry that dropped the floor would be offered to that app and mis-read by it.
describe('app floor on atoms', () => {
  it('carries min_app_version onto a plugin entry', () => {
    expect(sharedEntryFields(pluginManifest({ min_app_version: '0.7.8' })).min_app_version).toBe('0.7.8')
  })

  it('carries min_app_version onto a collection', () => {
    const manifest = { name: 'u1-extras', title: 'U1 Extras', version: '0.2.0', kind: 'collection', members: [], min_app_version: '0.7.8' }
    expect(buildCollectionAtom(manifest, 'u1-extras/doc.md').min_app_version).toBe('0.7.8')
  })

  it('omits the key when the manifest declares no floor', () => {
    expect('min_app_version' in sharedEntryFields(pluginManifest({}))).toBe(false)
  })
})

describe('who the services run as, on the entry', () => {
  function withServices(services: JsonObject[]): JsonObject {
    return pluginManifest({ install: { service: services } })
  }

  it('says a plugin runs nothing as root when every service names a kind no printer maps to root', () => {
    const entry = sharedEntryFields(withServices([{ name: 'agent', runas: 'web' }]))
    expect(entry.declares_root).toBe(false)
    expect(entry.runas_classes).toEqual(['web'])
  })

  // The store cannot tell which printer a plugin lands on, and some printers run Klipper as root.
  it('says a Klipper-user service may run as root', () => {
    const entry = sharedEntryFields(withServices([{ name: 'agent', runas: 'klipper' }]))
    expect(entry.declares_root).toBe(true)
    expect(entry.runas_classes).toEqual(['klipper'])
  })

  it('says a service with no runas runs as root, as the daemon runs it', () => {
    const entry = sharedEntryFields(withServices([{ name: 'agent' }, { name: 'web', runas: 'web' }]))
    expect(entry.declares_root).toBe(true)
    expect(entry.runas_classes).toEqual(['root', 'web'])
  })

  // A kernel module or a udev rule runs as root too, though no service asks for it.
  it('says root runs a plugin that loads a kernel module or links into a system folder', () => {
    const kernelModule = sharedEntryFields(pluginManifest({ install: { kmodule: 'tun.ko' } }))
    const udevRule = sharedEntryFields(
      pluginManifest({ install: { symlinks: [{ from: 'files/99.rules', to: '/etc/udev/rules.d/99.rules' }] } }),
    )
    expect(kernelModule.declares_root).toBe(true)
    expect(udevRule.declares_root).toBe(true)
    expect(kernelModule.runas_classes).toEqual([])
  })

  it('says a plugin with no service runs nothing as root and needs no kind of user', () => {
    const entry = sharedEntryFields(pluginManifest({}))
    expect(entry.declares_root).toBe(false)
    expect(entry.runas_classes).toEqual([])
  })

  // A runas that names no kind would be left off the entry's list, so the app would let a printer
  // download a plugin its daemon then refuses.
  it('stops the build, naming the plugin and the value, when a runas names no kind of user', () => {
    expect(() => sharedEntryFields(withServices([{ name: 'agent', runas: 'lava' }]))).toThrow(/fluidd.*"lava"/s)
  })
})
