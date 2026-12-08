# WING parameter definitions

The WING parameter tree as data: every path with its type, range, steps, enum items and read-only flag. No values. The Emulator reads it, and the module schema will read it later. Nothing in `src/` imports it, and it is not part of the module build or the Companion package.

| File                     | Kept by                                      |
| ------------------------ | -------------------------------------------- |
| `wing-definitions.jsonl` | `generate.ts`. Don't edit by hand.           |
| `overlay.json`           | Hand. Corrections to the dump.               |
| `definitions.ts`         | `loadSchema()`, which reads both files.      |
| `generate.ts`            | Writes `wing-definitions.jsonl` from libwing |
| `native-node-ids.ts`     | Writes `src/native/node-ids.ts` from libwing |

## Attribution

`wing-definitions.jsonl` is derived from the parameter map (`propmap.jsonl` and `src/propmap.rs`) in [libwing](https://github.com/dannyfiresnake/libwing) 1.0.6 by dannyfiresnake. The crate ships the Apache License 2.0 as its `LICENSE` file, while its `Cargo.toml` declares MIT.

`src/native/node-ids.ts`, the node ids of the native protocol trial, comes from the same `propmap.jsonl`. Write it with `node schema/native-node-ids.ts libwing-1.0.6/propmap.jsonl`, using the crate from step 1 below.

## Regenerating `wing-definitions.jsonl`

The generator reads a local copy of the [libwing](https://github.com/dannyfiresnake/libwing) crate. It never downloads anything and CI does not run it.

1. Download the crate (version 1.0.6 gives the committed file) into an empty folder outside the repo and extract it:

   ```sh
   curl -L -o libwing-1.0.6.crate https://crates.io/api/v1/crates/libwing/1.0.6/download
   tar -xzf libwing-1.0.6.crate
   ```

2. From the repo root:

   ```sh
   node schema/generate.ts libwing-1.0.6/propmap.jsonl libwing-1.0.6/src/propmap.rs
   ```

The crate is data only; nothing in it needs to run. The generator takes paths, types and ranges from `propmap.jsonl` and the read-only bit from the raw records in `propmap.rs`, because the shipped `propmap.jsonl` lacks it. It drops the model-variant rows that libwing's `wingschema` invents for each `mdl` model (such as `/fx/1/GEQ/...`), which `propmap.rs` marks as fake. It fails if the two files disagree on a path or its type. The header comes from the crate itself: the version from `Cargo.toml`, the commit from `.cargo_vcs_info.json`, and the console and firmware from the README sentence "generated from a Wing Compact running 3.0.5 firmware".

With the same crate, the output is byte-for-byte the committed file.

## `wing-definitions.jsonl` format

```
{"format":1,"source":"libwing","libwingVersion":"1.0.6","libwingCommit":"36d713e…","firmware":"3.0.5","console":"Wing Compact"}
{"path":"/ch/1/fdr","type":"fader","unit":"dB"}
...
```

[JSON Lines](https://jsonlines.org/): the header object on the first line, then one definition per line, in dump order, nodes included. Each path appears once. `parseDefinitions()` in `definitions.ts` reads it.

| Field       | Types                      | Meaning                                                                    |
| ----------- | -------------------------- | -------------------------------------------------------------------------- |
| `path`      | all                        | The OSC path                                                               |
| `type`      | all                        | `node`, `linear`, `log`, `fader`, `integer`, `enum`, `floatEnum`, `string` |
| `min` `max` | `linear`, `log`, `integer` | Inclusive range                                                            |
| `steps`     | `linear`, `log`            | Number of positions from `min` to `max` inclusive, not a step size         |
| `items`     | `enum`, `floatEnum`        | Enum names (`enum`) or values (`floatEnum`), in index order. Can be empty. |
| `labels`    | `enum`, `floatEnum`        | Long names, parallel to `items`. Left out when each one equals its item.   |
| `maxLength` | `string`                   | Maximum string length                                                      |
| `unit`      | any leaf                   | libwing's unit text: `dB`, `%`, `Hz`, `ms`, `seconds`, `meters`            |
| `readOnly`  | any leaf                   | `true` when the console rejects sets. Left out otherwise.                  |

`fader` has no range in the dump. That is how the console defines it. Floats are written as the shortest decimal that gives the same single-precision value (`2000.0001`, not `2000.0001220703126`).

## `overlay.json` format

```json
{
	"definitions": [
		{
			"path": "/bus/{1..16}/send/{1..16}/pan",
			"type": "linear",
			"min": -100,
			"max": 100,
			"steps": 201,
			"source": "WRP V3.1.3-a p.NN"
		}
	]
}
```

Each entry is a definition as above plus a required `source` note saying where the path was confirmed. `{a..b}` in a path expands to every number from `a` to `b`. An overlay path that the dump already defines is an error. Add only paths confirmed on a real console or in a primary source.

An optional `writable` list clears `readOnly` on paths the dump defines, for flags the dump froze from the swept console's state:

```json
{
	"definitions": [],
	"writable": [{ "path": "/ch/{1..40}/send/{1..16}/pan", "source": "WRP V3.0.5-1 p.44" }]
}
```

Each entry needs a `source` note and accepts `{a..b}` ranges. A path the dump does not define is an error.

An optional `ranges` list replaces `min` and `max` on paths the dump defines with a range, for values the dump leaves out:

```json
{
	"definitions": [],
	"ranges": [{ "path": "/ch/{1..40}/send/{1..16}/plink", "max": 2, "source": "LINK REVERSED, assumed" }]
}
```

Each entry needs a `source` note and accepts `{a..b}` ranges. A bound left out keeps the dump's. A path the dump does not define, or defines without a range, is an error. An entry that rests on an assumption says so in its `source` and has an open check in `docs/console-verification.md`.

## Loading

```ts
import { loadSchema } from '../schema/definitions.ts'

const { header, definitions } = loadSchema()
definitions.get('/ch/1/fdr') // { path: '/ch/1/fdr', type: 'fader', unit: 'dB' }
```

`definitions` is a `Map` keyed by path, with the overlay merged in. Overlay entries keep their `source`. `loadSchema({ definitionsPath, overlayPath })` reads other files.
