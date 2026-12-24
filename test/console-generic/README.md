# Generic console checks

The console checks in `test/console/` have one hand-written case per action and strip type. This suite derives its checks from data instead. It presses every action of the module on the mock desk, records the paths each one sends, and sorts those paths into classes by schema kind, value shape and `$` twin. For each class it then proves the engine behaviour once on one Sandbox path, per protocol. It also sends a Get, never a Set, for every path the module can send or read.

The plan is `.scratch/console-test-redesign/design-generic.md` in the main checkout. "Built against the design" below lists what is built and what is not.

## Commands

| Command                     | Who has to be there | What it does                                                                                             |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| `yarn console:run`          | nobody              | The unattended run. It never waits for a person: it has no prompt and no stdin.                          |
| `yarn console:attended`     | a person            | The checks that need a person: cable, consent. It asks in the terminal.                                  |
| `yarn console:smoke`        | nobody              | `yarn console:run` against an in-process Emulator, quick timing, run files in `/tmp/wing-console-smoke`. |
| `yarn console:record`       | nobody              | Builds `docs/console-verification/generic.md` again from the ledger and the module's definitions.        |
| `yarn test:console:restore` | nobody              | Puts the Sandbox back from the snapshot an aborted run left (shared with `test/console/`).               |

Both console commands need `WING_HOST`:

```sh
WING_HOST=192.168.1.10 yarn console:run          # a WING Compact on the network
WING_HOST=emulator yarn console:run              # an Emulator in this process, on free ports
```

Before a run against a console, turn off the WING connection in Companion. Companion takes the Subscription back every 9 s. The run checks this at the start: if the module under test does not hear a change made over the native protocol, the run stops.

| Variable                 | Values                    | Default                                      | Effect                                                                                                              |
| ------------------------ | ------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `WING_HOST`              | an address, or `emulator` | none                                         | The console, or an in-process Emulator                                                                              |
| `WING_PROTOCOL`          | `osc`, `native`, `both`   | `both` (`osc` for the attended run)          | The protocol of the module under test. The runner's own reads stay on OSC                                           |
| `WING_TIMING`            | `full`, `quick`, `off`    | `full`                                       | `quick` takes fewer samples and does not restart the module (no T6 restarts, no T7). `off` skips the timing section |
| `WING_CONSOLE_RUNS`      | a folder                  | `.scratch/console-runs` of the main checkout | Where snapshots, run files and `timings.jsonl` go                                                                   |
| `WING_VERBOSE`           | `1`                       | unset                                        | Lists what the module sent under a failed action proof                                                              |
| `WING_PROMPT_TIMEOUT_MS` | ms                        | 120000                                       | How long the attended run waits for an answer before it skips the check                                             |

## What a run does

Per protocol, the run starts one module instance and goes through these sections:

1. **Startup**: the module reaches Ok, and it hears a probe change made over the native protocol.
2. **Sweep**: one Get for each of about 4,340 paths. A path that does not answer is a fault, unless it exists only in another model of its block (EQ bands, FX slots). An answer whose shape does not fit the schema kind is also a fault. Over native, each answered path must also be in the module's Node Map with the native type the schema predicts.
3. **Action classes**: one proof per class. The run presses the representative action with values picked from the kind, then polls the Get every 5 ms until the console shows the value. A toggle is pressed twice. A fade must show at least three values between start and end, and end no more than 200 ms early or 500 ms late. A float class also sets the end of its range. The module may set only the path of the current proof: any other set is blocked, and the proof fails.
4. **Feedback classes**: the run places the representative feedback, then changes its path twice, once from a second OSC client and once over the native protocol. The feedback must re-run, and its value or the variable of the path must change. Over OSC a console reports another client's set only on the `$` twin, so there only the native change is required.
5. **Module logic**: store, move and restore a fader and a pan; adjust a fader from -oo and undo it; Send OSC with a float and with a text on a fader; copy the EQ of Ch 39 (only read) to Ch 40, after which every EQ leaf of Ch 40 must read as on Ch 39.
6. **Timing**: see below.
7. **Restore**: the run stops the module, puts the Sandbox back and reads it back.

The first lines name the console, its firmware, the module version and commit, and the fake host's `@companion-module/base` version. At the end there is a summary table per protocol, the timing medians and p95, the coverage of action and feedback ids, and the row counts for the record.

## Timing

Timing never fails a run. A value above its threshold prints `▲` with the reason. A value also gets `▲` when its median is more than 1.5 times the median of the last five runs on the same combination (`timings.jsonl` in the runs folder). The first sample of each metric is a warm-up and is dropped.

| Metric | Measures                                                                                       | Warn above (median / p95) |
| ------ | ---------------------------------------------------------------------------------------------- | ------------------------- |
| T1     | Set Fader press on Ch 40 until the Get shows the value                                         | 30 / 100 ms               |
| T2     | native change of Ch 40 mute until the Mute feedback changes                                    | 50 / 150 ms               |
| T3     | the same change until the mute variable changes                                                | 50 / 150 ms               |
| T4     | one Get round trip                                                                             | 5 / 20 ms                 |
| T5     | 500 Gets at once                                                                               | 50 / 100 ms               |
| T6     | module start until Ok (over native this includes the walk of the tree)                         | 3 / 6 s                   |
| T7     | module start with prefetch until the variables stop filling for 500 ms, and how many it filled | 6 / 8 s                   |
| T8     | end of a 1 s fade against its planned end                                                      | 100 / 200 ms              |

The thresholds are the design's starting values. Set them from the first run on a console.

## Results record

A run on a console writes to `docs/console-verification/`:

- `runs/<run id>.json`: the software combination. That is the console model and firmware, the module version and commit, the fake host with its `@companion-module/base` and Node versions, and the class manifest hash.
- `ledger.jsonl`: one line per variant row, protocol and model, appended. A row is one action or feedback on one strip family, such as `set-fader/ch`.
- `generic.md`: the table, built from the ledger by `yarn console:record`. It has separate OSC and native columns. `yarn test` fails when the table is out of date.

A row gets an entry only when the run covered all of its classes. No entry means not verified. There is no "Not verified" status. Per protocol, the table shows whether a row passed on all the models on which it exists (`●`), on some (`◐ n/m`), only by class (`· n/m`), or failed on some model (`✗`). The detail cell lists each model's result next to the others. A row counts as direct only when each of its classes was proved with the row's own action on the row's strip type. The entry of the newest run per row, protocol and model wins, by run date, so a newer fault replaces an older pass.

`docs/console-verification.md` is unchanged. The new record sits next to it, and no status has been migrated yet (see the decisions below).

## Safety

- The run refuses any console that is not a `wing-compact`, and it does not start while an `UNRESTORED.json` marker exists.
- Of the sends of a Sandbox strip, only those to Bus 16 and Mtx 8 are set: a send to another bus or matrix changes that mix. The runner's own clients drop every other set, over native too.
- It snapshots the Sandbox (`/ch/40`, `/dca/16`, `/bus/16`, `/mtx/8`, `/fx/4`, `/$ctl/$stat/selidx`) and restores it after each protocol and at the end.
- If a leaf does not go back, it tries the integer argument and then the integer plus one. If the leaf still does not go back, it is quarantined: later checks on it are skipped, and the run goes on. The marker stays until a restore succeeds.
- Ctrl-C stops the module, starts `test/console/restore.ts` in a separate process and ends the run. The restore writes its result to `<snapshot>.restore.log` next to the snapshot, and it leaves DCA 16 alone as the run does. Against the Emulator there is nothing to restore: the Emulator ends with the run.
- Before the first check the snapshot also takes every leaf a check sets that no node dump carries, such as `/ch/40/$solo`.
- A native set without an answer fails after 3 s and closes the runner's native client, so the set cannot go out late, after the restore. Later native sets of the run fail at once.
- A run that was stopped, did not restore, or saw a blocked or refused set writes nothing to the record.
- **DCA 16 is read-only.** On the test console it is "ALL DCA" with 39 members, so no check sets anything under `/dca/16`, in either run. The runner's own clients drop any set under `/dca/16`, the restore included: a DCA 16 that differs from the snapshot is reported unrestored, and the marker stays.
- The shared preamp of Ch 40 (`/ch/40/in/set/$…`, shared with AES50 A 45) is set only in the attended run, after a person types `y`. Any other answer skips.

## What it does not catch

- Path-specific meaning. A class proof on `/ch/40/mute` says nothing about an inverted mute on another path, such as issue 02. When a fault like that turns up, add that path as an extra representative.
- Strips outside the Sandbox (aux, main, monitor) get the Get sweep only.
- Interactions between parameters, apart from the model switches that the sweep and the proofs handle.
- Only two or three values per class.
- Feedback option logic (comparison operators, include options). The unit tests cover it.
- A pass by class is an inference. The ledger keeps `basis: class` so this stays visible.
- The checks that need media, GPIO or the real Companion UI are not built (see below).

## Decisions for the owner

These defaults were chosen while you were away. Each one can change.

1. **A pass by class is its own status.** It shows as `✓·` and `· n/m`, never as a direct verification.
2. **No consent flag for unattended runs.** Checks that need consent run only in `yarn console:attended`.
3. **A dirty working tree never writes to the record.** The run says so and writes nothing.
4. **DCA 16 stays read-only** until you decide what to do with it. Options: move the Sandbox DCA to a DCA with no members, or empty DCA 16 on the test console. Until then, the computed `$mute` and `$fdr` of a DCA member (design F8) are not checked.
5. **A run against the Emulator never writes to the record.** It prints what it would record, and it reports known Emulator gaps as `·` lines, not as faults. On a console the same checks fail. The gaps are text longer than the leaf takes, no low band frequency or Q in the EQ, and no `$g` gain twin (no `$vph` twin in the native tree). Some paths are in neither schema (`/$ctl/cfg/$savenow`, `/bus/#/eq/lg`).
6. **The old doc is not migrated.** Turning today's statuses into ledger lines needs model and firmware facts per row that the doc does not always give, so it is left for you.
7. **An int-min1 leaf passes on either reading.** Colours, connections and the selected strip read one lower as an integer than as text. A proof passes when either the text or the integer shows the value sent, and the disagreement prints as `▲`. A module that is off by one therefore still passes. Decide whether the ledger should record that as a fault.

## Built against the design

| Design part                                                             | State                                                                                                                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mock recorder, classes, plan, class manifest (`classes.snap`)           | done. 23 action classes and 15 feedback classes from data                                                                                               |
| Socket recorder of wire tags and native ids                             | partial. `yarn test` presses every representative on the Emulator in both protocols and checks that it sets only its path. Wire tags are not classified |
| Classes A19 (wire coercion), A21 (node set / paste)                     | not done                                                                                                                                                |
| Sweep with schema shape check                                           | done                                                                                                                                                    |
| Class proofs, feedback proofs, one module per protocol, no fixed sleeps | done                                                                                                                                                    |
| Module-logic list (13 cases)                                            | partial. 5 cases                                                                                                                                        |
| Timing T1–T6, T8, history, warnings                                     | done. T7 here is startup with prefetch; the native walk is part of T6. T9 (scene) is not done                                                           |
| Results record: run files, ledger, derivation, table, CI check          | done. `--manual` entries and the migration are not done                                                                                                 |
| Attended session: types, grouping, prompts, timeout                     | done for cable and consent. Media, GPIO and Companion UI are not done                                                                                   |
| Terminal output as in the mock-up                                       | done. `WING_VERBOSE=1` in place of `--verbose`                                                                                                          |
