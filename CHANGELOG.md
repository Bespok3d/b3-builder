# b3-builder changelog

What changed in the builder, for a publisher using the CLI or the GitHub Action.

---

## 0.2.0

### The index token stays out of clone addresses

The Action now hands its index token to git as a hidden sign-in header, never inside the address it
clones. Before, the token was written into the clone's settings and could show in an error line.

### The plugin list says who a plugin's services run as

Each plugin in the list now says whether root runs anything from it (a root service, a kernel
module, a `start` or `stop` command, a link into a system folder, a `system-bin` program), and the
kinds of user its services run as. The store shows the root permission from it before install, and the app turns a
printer away before the download when that printer has no user for one of those kinds. A build now
stops on a `runas` that names no kind of user.

### A release tag picks only the plugin it names

A pushed tag such as `plugin-runout-beep-v1.0.0` now picks only the plugin named `runout-beep`. Before,
a plugin whose name was the end of another one, such as `beep` at the same version, matched too and
the release stopped. The tag must now be exactly `plugin-<name>-v<version>` or `<name>-v<version>`.

### The publishing guide shows how to submit a plugin to the Bespok3d index

The publishing guide now has the full release workflow that opens a pull request to the Bespok3d
index from your own fork. It explains the token you need, the two places your public key can go,
and that you choose: a normal release goes to Live, a `-pre` release goes to Staging first. The
guides no longer say the app cannot check keys from other publishers.

### The manifest guide covers who a service runs as

The manifest guide now explains `runas` on a service: the kinds of user a service can ask for
instead of root, where such a service can write, and the Bespok3d version the printer needs for
it. It also says to ship a root part and a non-root part as separate plugins, because a plugin root
runs anything from stays root's whole. A service that is not root gets its own user's home folder
in `HOME`.

### The manifest guide says which data folders a non-root service owns

A `data` folder named like one of your non-root services now belongs to that service's user, even
in a plugin root runs something from. The guide also lists where a link counts as read by root (a
`..` step included), adds `kernel-module` and `web-location` files to what keeps a plugin root's,
and says the `data` name `daemon` is taken.

### The guides no longer list service keys that do nothing

The manifest guide's service keys and the Python guide's example no longer show `venv`, `env` and
`ports`, which nothing reads. A service built from the old Python guide, with `"venv": true` and
`"command": "python3"`, has always run on the printer's own Python, without your packages. Change its
`command` to `$PLUGIN_VENV/bin/python3`, as the Python guide now shows.

The Python guide also shows how the printer really installs your wheels, every one as shipped with
nothing resolved, and starts its example service by the full path to the script, since a service
does not start in the plugin's folder.

### An adapter's step names live in one place

The app shows each step's name from the step list in the adapter description (`adapter.steps`), so
the separate `step_labels` list is gone from the format and from the guide. An older adapter that
still carries `step_labels` builds as before; the list is left out of its entry, since nothing read
it.

### The build refuses an adapter the app would refuse

The build now checks an adapter with the same rules the app uses when it loads one: the client
bundle, the discovery rules and the `adapter` description of the printer. An
adapter that fails them stops the build with the reason, instead of being signed and then refused
by the app.

### The adapter guide's example is complete

The adapter guide's example now carries every field the app needs, including the `adapter`
description, so an adapter started from a copy of it builds and loads.

### The adapter guide shows the current discovery rules

The adapter guide's example and its `discovery` line now use the rules the app reads: text to find
in a device's vendor, model, host or service. The app refuses an adapter whose rules use any other
field, so an adapter copied from the old `mdns` example must change its rules before it ships.

The guide also explains how the app now compares words: case and accents the way they read on
screen, a word ending where one script meets another, a revision kept with its model, and the
`.local` ending of a host left out. The build now refuses a `discovery` list with more than 64
rules, a word longer than 64 characters, a host word that is only `.local`, or a service word naming
only `_tcp`, `_udp` or `local`, so an adapter that built before can stop at one of these.

### Plugins from a published list ask for their settings

A plugin's list entry now carries the settings it needs (`requires.variables`), so the app asks for
them before installing a plugin from a published list, just as it does for a local one. A plugin that
needs no settings gets the same entry as before.

### The builder's checks use the shared dash rule

The builder's own checks now use the same dash rule as every other Bespok3d repo, instead of a copy
of their own. Nothing changes for a publisher.

## 0.1.3

### The manifest guide covers secret settings

The manifest guide now explains `"secret": true` on a setting, for passwords, tokens and API keys:
the app types it in a password field and shows it masked. It also says what the app does with a
`requires.variables` name that has no matching `config` entry.

### Installing the builder no longer installs its own tools

The published package no longer carries the builder's lockfile, so installing it (by hand or through
the GitHub Action) brings in only what the builder needs to run, not its test and lint tools.

### The builder's checks keep their output apart

Two checks running at once no longer share one output file, so one run can no longer show another's
results. Each run gets its own file and removes it when it ends.

---

## 0.1.2

### Adapters build like plugins

The builder now builds adapters: packages that teach the app a printer it does not know yet. An
adapter builds with the same command as a plugin, is signed the same way, and lands in its own
`adapters` section of the list. The build stops when the adapter names no client bundle under
`files/` or has no valid `sdk_version`. See `doc/kinds/adapter.md`.

### The oldest app a package needs

A manifest can set `min_app_version`: the oldest Bespok3d app that can show and install the package.
The builder copies it into the list, so an older app hides the package and offers its own update.

### The builder's tests stand on their own

The builder's own tests no longer keep copies of the daemon's and the adapters' packaging scripts.
Each script now lives only in its own repo. The tests that check other repos' release workflows read
copies kept in this repo, and every pull request checks each copy against the repo it came from.
Nothing changes for a publisher.

---

## 0.1.1

### A security fix in the zip library

The library that reads and writes package zips had known security holes. The builder now uses its
fixed version.

### The GitHub Action runs on Node 26

The Action now sets up Node 26 by default, on the newest GitHub Actions. A workflow that sets
`node-version` keeps its own choice.

---

## 0.1.0

The builder is now on npm: `npm install -g @bespok3d/builder`.

### A Staging version can carry a build number

A Staging version may now end in `-pre.N` (for example `1.2.3-pre.4`) as well as `-pre`. The builder
treats both as a Staging release, and promotion turns either into the plain `1.2.3`. Before, a
`-pre.N` version was refused, or taken for a Live one.

### A library consumer can read a plugin's source fingerprint

`pluginFingerprint` is now exported, so a tool that uses the builder as a library can tell whether a
plugin's source changed since its last build without packing it first.

### A managed release builds from the `source` input

A managed release used to look for plugin dirs at the repo root and ignore the `source` input. It now
reads `source` like every other step, so a plugin that builds its package into a folder (for example
`build/`) sets `source: build` and the release packs that folder.

### A rebuild at the same version is offered as an update

Every package now carries a `fingerprint` in its manifest, covered by the package signature on a
signed build, and its catalog entry carries the same value. The app compares what is installed with
what is published, so a package rebuilt without a version bump still reaches printers. The builder
version is part of the fingerprint: it moved to 0.1.0, so the first build with it repacks every
package once, even with skip-unchanged on, and every package rebuilt with a newer builder is offered
as an update.

### A plugin's own Python deps can use manylinux_2_28 wheels

Some packages publish their arm64 wheels for Python 3.11 only as `manylinux_2_28` (`python-gphoto2`
is one), so a `--bake` of a plugin that needed one failed with no matching distribution. A
`requirements.txt` bake now accepts `manylinux_2_28_aarch64` after `manylinux2014_aarch64`. Because pip
ranks by version before platform, a dependency can also move to a newer `manylinux_2_28`-only release
on a later build. That is fine on the Snapmaker U1 (glibc 2.38), and a printer with an older glibc
refuses the venv install cleanly. A `klipper_requirements.txt` bake is unchanged and stays
`manylinux2014` only, since those packages land in the system site-packages.

### A collection can be released on its own tag

A collection ships no `.b3`, so its tag used to publish no release at all, and with the managed
release path, which selects exactly one unit per tag, a collection could never reach a published list:
the run either refused with "selected list update has no package release to host it" or, on older
pins, finished green and published nothing. A collection is now released like any other selected
unit. Its tag cuts a release carrying the collection's documents, its entry and the signed list, with
the collection merged into `collections[]` and every other published entry kept as it was. Its entry
is still published as built: a collection has no download address to finalize.

### A published entry points at an address that survives a re-upload

Every catalog entry used to carry the release asset's API address
(`api.github.com/.../releases/assets/<id>`), and GitHub mints that id per upload. Re-uploading a
release asset, which `gh release upload --clobber` does on every rebuild of the same version, put the
file back at a new id and left the published entry pointing at an address that answers 404 forever.
Two plugins in the U1 Motion Tweaks feed were installable again only by republishing their entries.

A public publisher's entries now carry the tag-and-filename address
(`github.com/<owner>/<repo>/releases/download/<tag>/<filename>`), which is keyed on the release tag
and the asset name and therefore holds still across a re-upload. A private publisher keeps the API
asset address, because on a private repository the browser address answers 404 to a token request
too, and the API address is the one that redirects to a signed download. The choice is made in one
place, `src/action/published-asset-url.ts`, and a regression test fails if the asset-id form is ever
emitted for a public publisher again.

### A single plugin at the repository root can use the release path

`unit: plugin` used to build a root plugin and stop there: the Action's test and release steps only
ever looked inside `${source}/*/`, so a repository whose `manifest.json` and `files/` sit at the root
could produce a `.b3` but never release one. The same steps now handle both shapes: a root plugin's
tests run, its signed `.b3` is released, its declared document assets upload, and its root
`*.atom.json` is finalized with the release-asset download URLs. List assembly, list assets and index
registration stay `unit: repo` only.

### One publishing guide for both shapes

`doc/publishing-a-plugin.md` is now the single path from source to a registered atom: a walkthrough
for one plugin at the repository root and a walkthrough for a repository of plugin directories, each
with private-key setup, a local build to inspect before shipping, and the exact `register-atoms`
Action contract. `doc/signing-a-plugin.md` holds the signing details it links to.
