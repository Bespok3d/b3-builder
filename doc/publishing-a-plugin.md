# Publish a plugin to the Bespok3d index

This is the canonical path for submitting signed plugin atoms to `Bespok3d/main-index`. Choose the section that matches your source repository. `b3-builder` builds and releases packages and atoms; the separate `main-index` Action submits the atoms. Neither Action grants a contributor write access to the upstream index.

The app verifies your plugin with your own public key, found under the GitHub account that released it. Publish that key in one of two places:

- a public repository named `bespok3d-publisher` in your account, holding it at `keys/<fingerprint in lowercase>/key.asc`. Publish key in the app's development build writes it there for you;
- or the key bucket in `Bespok3d/main-index`: commit your public key to your plugin repository and pass its path as `publisher-key-file`. Your first pull request then adds it as `keys/<your account in lowercase>-publisher.pub.asc`.

The main-index [contributing guide](https://github.com/Bespok3d/main-index/blob/main/CONTRIBUTING.md#submit-a-plugin) walks the whole path from the index side, including what the pull request check refuses.

## One plugin at the repository root

Use this path when `manifest.json` and `files/` are at the repository root. Keep the source manifest's `publisher` as `PLACEHOLDER`; a signed build stamps the actual key fingerprint into the packed manifest and atom.

```text
fixture-root/
  manifest.json
  files/
  doc/README.md
  .github/workflows/release.yml
```

1. Make a signing key, either with `gpg` as the [signing guide](signing-a-plugin.md) shows, or in the app's development build: connect your GitHub account, create a publishing key in Settings, and use Publish key. Publish the public half in one of the two places above. For `bespok3d-publisher`, download `keys/<fingerprint in lowercase>/key.asc` from GitHub and run `gpg --show-keys --with-colons key.asc`; its `fpr` record must match your key. Export the public half too (Settings, Download, Public key, or `gpg --armor --export <fingerprint>`) for local signature checks.
2. Export the private key to a temporary `.priv.asc` file (Settings, Keys, Download, Private key, or the signing guide). Store its entire armored text as the repository's Actions secret `REGISTRY_SIGNING_KEY`, then delete that export. Never commit it or pass the private key itself on a command line. [Signing details](signing-a-plugin.md).
3. Build locally with a reference to that key, then inspect the package and raw atom:

   ```sh
   PUBLISHER_REPO=your-account/your-repo
   SIGNING_KEY_FILE=/path/to/exported.priv.asc
   PUBLIC_KEY_FILE=/path/to/exported.pub.asc
   PLUGIN_NAME=$(jq -r .name manifest.json)
   PLUGIN_VERSION=$(jq -r .version manifest.json)
   PACKAGE="dist/${PLUGIN_NAME}-${PLUGIN_VERSION}.b3"
   gpg --import "$PUBLIC_KEY_FILE"
   b3-builder build --unit plugin --source . --out dist --atom-repo "$PUBLISHER_REPO" --sign "$SIGNING_KEY_FILE"
   unzip -l "$PACKAGE" | grep -E 'manifest.json(\.sig)?$'
   unzip -p "$PACKAGE" manifest.json | jq -r .publisher
   unzip -p "$PACKAGE" manifest.json > /tmp/published-manifest.json
   unzip -p "$PACKAGE" manifest.json.sig > /tmp/published-manifest.json.sig
   gpg --verify /tmp/published-manifest.json.sig /tmp/published-manifest.json
   jq '{name, publisher, require, download_url}' "dist/${PLUGIN_NAME}.atom.json"
   ```

   The stamped `publisher` and atom `publisher` must match your key fingerprint. The raw atom keeps `require`; its local `download_url` is only a filename until the release Action uploads the package.
4. Add this workflow, triggered by a tag `plugin-<name>-v<version>`. Replace each `<...-sha>` with a full commit SHA you reviewed, and use the same `main-index` commit in both places. The builder creates a release for the root `.b3`, attaches declared documents, and finalizes its atom with the release asset URL. It does not assemble a sub-list.

   ```yaml
   name: release
   on:
     push:
       tags: ['plugin-*-v*']

   jobs:
     release:
       runs-on: ubuntu-latest
       permissions:
         contents: write
       steps:
         - uses: actions/checkout@<checkout-sha>
           with:
             fetch-depth: 0
         - id: kind
           run: |
             if [[ "$GITHUB_REF_NAME" =~ -pre(\.[1-9][0-9]*)?$ ]]; then kind=prerelease; else kind=live; fi
             echo "kind=$kind" >> "$GITHUB_OUTPUT"
         - id: release
           uses: Bespok3d/b3-builder@<builder-sha>
           with:
             unit: plugin
             atom-repo: ${{ github.repository }}
             signing-key: ${{ secrets.REGISTRY_SIGNING_KEY }}
             selected-ids: ''
             release-kind: ${{ steps.kind.outputs.kind }}
             register-commit: <main-index-sha>
         - uses: Bespok3d/main-index/.github/actions/register-atoms@<main-index-sha>
           if: ${{ steps.release.outputs.publish == 'true' }}
           with:
             submission: pull-request
             contributor-token: ${{ secrets.CONTRIBUTOR_TOKEN }}
             selected-ids: ${{ steps.release.outputs.selected-ids }}
             release-kind: ${{ steps.release.outputs.release-kind }}
             atoms-dir: dist
             # Only with the key bucket, on your first submission:
             # publisher-key-file: keys/publisher.pub.asc
   ```

   `selected-ids` stays empty: the builder reads the plugin from the tag. The `kind` step makes a version ending in `-pre` or `-pre.N` a prerelease and any other version Live. Without it, the builder would make a `-pre` version a draft, which a pull request cannot submit.

5. Create a personal access token (classic) with the `public_repo` and `workflow` scopes and save it as the Actions secret `CONTRIBUTOR_TOKEN`. A fine-grained token cannot open a pull request on a repository you do not own. `public_repo` lets it create your fork and open the pull request; `workflow` lets it push a branch cut from `Bespok3d/main-index`, which can carry workflow files newer than your fork has. It never gets write access to `Bespok3d/main-index`. Do not pass the Action's maintainer `token` or the builder's `main-index-token` and `main-index-repo` inputs. After the release Action finishes, inspect the released `.b3` and the finalized `dist/<name>.atom.json`: its `download_url` must be the uploaded release asset API URL. The registration Action submits only `*.atom.json` to your fork.

## A repository of plugin directories

Use this path when each sibling directory contains its own `manifest.json` and payload. Keep `publisher: "PLACEHOLDER"` in every source manifest. This official-index path submits raw atoms as a set; leave `list-name`, `list-publisher`, `list-ref-name`, `main-index-repo`, and `main-index-token` unset. Those inputs publish a separately owned sub-list and are not part of this atom PR flow.

```text
fixture-plugins/
  fixture-provider/manifest.json
  fixture-provider/files/
  fixture-consumer/manifest.json
  fixture-consumer/files/
  .github/workflows/release.yml
```

1. Make a signing key and publish its public half, as in steps 1 and 2 of the root path, and store the private key as the Actions secret `REGISTRY_SIGNING_KEY`.
2. Build and inspect **each** plugin locally:

   ```sh
   PUBLISHER_REPO=your-account/your-repo
   SIGNING_KEY_FILE=/path/to/exported.priv.asc
   PUBLIC_KEY_FILE=/path/to/exported.pub.asc
   gpg --import "$PUBLIC_KEY_FILE"
   b3-builder build --unit repo --source . --out dist --atom-repo "$PUBLISHER_REPO" --sign "$SIGNING_KEY_FILE"
   for package in dist/*.b3; do
     unzip -l "$package" | grep -E 'manifest.json(\.sig)?$'
     unzip -p "$package" manifest.json > /tmp/published-manifest.json
     unzip -p "$package" manifest.json.sig > /tmp/published-manifest.json.sig
     gpg --verify /tmp/published-manifest.json.sig /tmp/published-manifest.json
     jq -r .publisher /tmp/published-manifest.json
   done
   for atom in dist/*.atom.json; do jq '{name, publisher, require, download_url}' "$atom"; done
   ```

   Every packed `publisher` and raw atom `publisher` must match the same key fingerprint. A raw atom retains its service `require` entries for `main-index` to resolve.
3. Add the workflow, triggered by a tag `plugin-<name>-v<version>` for the one plugin you release. Replace each `<...-sha>` with a full commit SHA you reviewed, and use the same `main-index` commit in both places. The builder releases that plugin's `.b3`, attaches its declared documents, and finalizes its atom; no sub-list is assembled or registered.

   ```yaml
   name: release
   on:
     push:
       tags: ['plugin-*-v*']

   jobs:
     release:
       runs-on: ubuntu-latest
       permissions:
         contents: write
       steps:
         - uses: actions/checkout@<checkout-sha>
           with:
             fetch-depth: 0
         - id: kind
           run: |
             if [[ "$GITHUB_REF_NAME" =~ -pre(\.[1-9][0-9]*)?$ ]]; then kind=prerelease; else kind=live; fi
             echo "kind=$kind" >> "$GITHUB_OUTPUT"
         - id: release
           uses: Bespok3d/b3-builder@<builder-sha>
           with:
             unit: repo
             bake: 'true'
             atom-repo: ${{ github.repository }}
             signing-key: ${{ secrets.REGISTRY_SIGNING_KEY }}
             selected-ids: ''
             release-kind: ${{ steps.kind.outputs.kind }}
             register-commit: <main-index-sha>
         - uses: Bespok3d/main-index/.github/actions/register-atoms@<main-index-sha>
           if: ${{ steps.release.outputs.publish == 'true' }}
           with:
             submission: pull-request
             contributor-token: ${{ secrets.CONTRIBUTOR_TOKEN }}
             selected-ids: ${{ steps.release.outputs.selected-ids }}
             release-kind: ${{ steps.release.outputs.release-kind }}
             atoms-dir: dist
             # Only with the key bucket, on your first submission:
             # publisher-key-file: keys/publisher.pub.asc
   ```

   Use `bake: 'true'` when the manifests declare payloads built from source; plain pre-staged files need no bake. Set `CONTRIBUTOR_TOKEN` as in step 5 of the root path. Inspect the released package and finalized atom. The atom's `download_url` must name its uploaded release asset API URL. The registration Action submits only the selected plugin's atom.

## Live or Staging

Both lists carry every channel (`lts`, `stable`, `rc`, `testing`, `experiment`). The channel says how stable the plugin is. The list says where it can run.

- Live: the plugin needs only you and its users. An experiment goes here too. A normal release (any version without `-pre`) opens its pull request against `main`.
- Staging: the plugin needs something Live does not support yet, for example a service that runs as root or a patched binary. A version ending in `-pre` or `-pre.N` opens its pull request against `dev`. It is built and checked in the Staging app. When the Staging release goes live, release the plugin again with a plain version to move it to Live.
- Do not use a draft release. GitHub shows drafts only to people with write access to your repository, so nobody else can download it. The Action refuses to submit one.

## What the pull request carries

The Action creates your fork of `Bespok3d/main-index` the first time, or reuses the one you have, whatever its name. It copies only the selected `*.atom.json`, runs an unsigned prospective `scripts/assemble.mjs` before any fork write, signs off the atom commit, and pushes only to your fork, on a branch `atom-submission/<source-owner>-<source-repo>-<release-kind>-<plugins>`. It opens a pull request against `main` for a Live release or `dev` for a Staging release, titled `Submit atoms from <source-owner>/<source-repo>`. Running it again for the same release updates the same branch and pull request instead of opening another one. An unchanged atom set opens no pull request.

The pull request contains only `atoms/<name>.atom.json`, plus your key file on a first submission through the key bucket; never a `.b3`, `index.json`, or signature. The `submission-check` workflow in `Bespok3d/main-index` then downloads your package and checks it is signed by the key the atom names, found under the account that released it, and that the version is newer than the one listed. The contributing guide lists everything it refuses. A maintainer reviews the plugin and merges; the signed index is rebuilt after the merge.

Stuck? Ask on the [Bespok3d Discord](https://discord.gg/ErHMzNCHrE). Botspok3d there knows all the docs and answers questions.
