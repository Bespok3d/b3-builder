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
  "step_labels": { "prepare": "Preparing the printer" }
}
```

| Field | What it says |
| --- | --- |
| `kind` | `"adapter"`. This is what sends the package to the `adapters` section |
| `sdk_version` | The adapter SDK version the client was written against, a whole number. An app that does not serve it passes the adapter over without downloading it |
| `min_app_version` | The oldest app that can run it. An older app offers its user an update instead |
| `client` | The packed path of the client bundle. It must be a file under `files/` |
| `picker` | How the printer shows in the app's printer picker |
| `discovery` | How the app recognizes the printer on the network: a list of rules, each naming text to find, in any case, in the device's `vendor`, `model`, `host` or `service` (any service it announced). A device matches a rule when every field of the rule matches. It counts as a printer when a matching rule names its vendor, model or host, not only its service, and that rule also beats a generic adapter's service-only rule. The app refuses the adapter if a rule is empty, has an empty value or names any other field |
| `step_labels` | The words the app shows for each step while the client runs |

## What the build refuses

The build stops, rather than ship an adapter no app can run, when:

- `sdk_version` is missing or not a whole number of 1 or more;
- `client` is not under `files/`, or names a file that is not there.

## What to check before you publish

- The client bundle is one file, built with every import inlined.
- `step_labels` has a label for every step the client runs.
- You tested it end to end on the printer it is for.
