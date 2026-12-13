# An adapter

An adapter is not a plugin. A plugin adds something to a printer the app already knows; an adapter
teaches the app a printer it does not know yet. It carries:

- the **client bundle**: one JavaScript module the app runs in its sandbox to set the printer up. It
  imports nothing: no Node, no file system, no network of its own. Everything it does to the printer
  goes through the steps the app hands it;
- the **jinni**: what the client puts on the printer, with its own copy of the jinni base;
- what the app shows **before** it downloads anything: the picker entry, the discovery rules and the
  label of every step.

It builds with the same command as a plugin, packs into the same kind of `.b3`, and is signed the same
way. The difference is where it lands: the list puts it in its own `adapters` section, never among the
plugins.

## A worked example

```text
demo-printer/
  manifest.json
  files/
    client.js
    jinni/...
  doc/README.md
```

```json
{
  "kind": "adapter",
  "name": "demo-printer",
  "title": "Demo Printer",
  "version": "0.1.0",
  "updated_at": "2026-12-10",
  "publisher": "PLACEHOLDER",
  "sdk_version": 1,
  "min_app_version": "0.7.8",
  "client": "files/client.js",
  "picker": { "label": "Demo Printer", "maker": "Demo" },
  "discovery": [{ "model": "demo printer" }],
  "adapter": {
    "vendor": "Demo",
    "description": "Sets Bespok3d up on a Demo Printer over SSH.",
    "restart_seconds": 30,
    "defaults": { "ssh_user": "root", "ssh_port": 22, "ssh_password_hint": "the printer's root password", "runtime_user": "root" },
    "env_vars": [],
    "jinni_package": "demo-printer-jinni",
    "jinni_version": "0.1.0",
    "workspace_root": "/opt/bespok3d",
    "daemon_log": "/opt/bespok3d/var/log/daemon.log",
    "steps": [
      { "id": "prepare", "label": "Preparing the printer", "detail": "Copies the jinni and starts the daemon." },
      { "id": "remove", "label": "Removing Bespok3d", "detail": "Stops the daemon and deletes its files." }
    ],
    "enroll_steps": ["prepare"],
    "lifecycle": { "deactivate": [], "reactivate": [], "remove": ["remove"], "reboot": [] }
  }
}
```

| Field | What it says |
| --- | --- |
| `kind` | `"adapter"`. This is what sends the package to the `adapters` section |
| `sdk_version` | The adapter SDK version the client was written against, a whole number. An app that does not serve it passes the adapter over without downloading it |
| `min_app_version` | The oldest app that can run it. An older app offers its user an update instead |
| `client` | The packed path of the client bundle. It must be a file under `files/` |
| `picker` | How the printer shows in the app's printer picker |
| `discovery` | How the app recognizes the printer on the network: a list of rules, each naming a word to find in the device's `vendor`, `model`, `host` or `service` (any service it announced). A word matches as a whole word, so `ender` matches `Ender-3` and never `extender`. Text is compared as it reads on screen: case is folded fully (`straße` matches `STRASSE`), and an accent matches whether it was typed as one letter or as a letter and a mark. A sign inside the word must be the sign the device announces, so `ender-3` does not match `Ender 3`. A word also ends where one script meets another, so `ender` matches `创想Ender-3`, and a revision (an `r` and a number right after a word that ends in a digit) stays with that word, so `voron 2.4` matches `Voron 2.4r2`. The full rules are in the adapters repo's publishing guide. The `.local` ending of a host or a service is not part of it, so it never counts as the word `local`. A device matches a rule when every field of the rule matches. It counts as a printer when a matching rule names its vendor, model or host, not only its service, and that rule also beats a generic adapter's service-only rule. Without `discovery` the app never recognizes the printer on the network. The app refuses the adapter if `discovery` is there but not a list, or a rule is not an object like `{ "model": "ender" }`, is empty, names any other field, or has a word that is not text, has no letter or digit, or opens on an accent mark. It also refuses a host word that is only `.local` or a service word naming only `_tcp`, `_udp` or `local`, since either would claim every device, and more than 64 rules or a word longer than 64 characters once its case is folded and its ligatures spelled out (`ß` counts as two), since either would slow down every scan |
| `adapter` | What the app needs before the client runs: the maker, the SSH defaults the add-printer screen shows, where the daemon lives on the printer, every step the client serves (`steps`), the ones that set a printer up (`enroll_steps`) and the ones each later job runs (`lifecycle`). Every field in the example is needed: `vendor`, `description`, `jinni_package`, `jinni_version`, `workspace_root` and `daemon_log` are text, `restart_seconds` is a number, `defaults` holds `ssh_user`, `ssh_port` (a number), `ssh_password_hint` and `runtime_user`, each `env_vars` item has `name`, `value` and `description`, each step has `id`, `label` and `detail`, `enroll_steps` is a list of step ids and `lifecycle` holds the four lists `deactivate`, `reactivate`, `remove` and `reboot`. Every step a job names must be in `steps` |

## What the build refuses

The build stops, rather than sign an adapter the app would refuse, when the manifest fails the check
the app itself runs when it loads an adapter:

- `sdk_version` is not a whole number of 1 or more (whether the app serves that SDK is the app's call,
  and an adapter for an SDK newer than the build knows is checked only for its client and discovery);
- `client` is not under `files/`, or names a file that is not there;
- `discovery` is not a readable list of rules, has more than 64 rules, has a word longer than 64
  characters, or has a host word that is only `.local` or a service word naming only `_tcp`, `_udp`
  or `local`;
- `adapter` is missing, a field of it is missing or of the wrong type (`ssh_port: "22"` instead of
  `22`), or a job names a step that is not in `steps`.

## What to check before you publish

- The client bundle is one file, built with every import inlined.
- Each step's `label` in `adapter.steps` reads plainly to a user: the app shows it while the client runs
  that step.
- You tested it end to end on the printer it is for.
