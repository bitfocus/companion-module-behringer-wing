# Generic console checks

The console checks in `test/console/` have one hand-written case per action and strip type. This suite derives its checks from data instead. It presses every action of the module on the mock desk, records the paths each one sends, and sorts those paths into classes by schema kind, value shape, `$` twin and effect. For each class it then proves the engine behaviour once on one representative path, per protocol. It also sends a Get, never a Set, for every path the module can send or read.

## Watch a run on the Emulator

Both commands start a WING Emulator in this process on free ports. They never reach a console, never use the default ports 2222 and 2223, and never write to the record.

```sh
yarn console:emulator             # the unattended run, OSC and native, full timing (about 80 s)
yarn console:attended:emulator    # the attended session: the scene prompt, the save prompt and the delete confirmations
```

The attended Emulator session starts with a show of three scenes and an SD card with three sessions and two markers, so you see every prompt. The Emulator has no cable, audio or surface, so those checks skip without a prompt and say why. It recalls no scene and has no flash or card, so the recall, save and delete checks end with a `·` line that names the gap once the set went out. Piped answers work too: `printf '\ny\nDELETE MARKER 2 SD1\nn\nn\n' | yarn console:attended:emulator`.

The plan is `.scratch/console-test-redesign/design-generic.md` in the main checkout. "Built against the design" below lists what is built and what is not.

## Commands

| Command                          | Who has to be there | What it does                                                                                                                        |
| -------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `yarn console:run`               | nobody              | The unattended run. It never waits for a person: it has no prompt and no stdin. It never saves, stores, deletes or recalls a scene. |
| `yarn console:attended`          | a person            | The checks that need a person: scene recalls, Save, the deletes, cable.                                                             |
| `yarn console:emulator`          | nobody              | `yarn console:run` against an in-process Emulator, full timing, run files in `/tmp/wing-console-emulator`.                          |
| `yarn console:attended:emulator` | you, to watch       | `yarn console:attended` against an in-process Emulator.                                                                             |
| `yarn console:smoke`             | nobody              | `yarn console:emulator` with quick timing, run files in `/tmp/wing-console-smoke`.                                                  |
| `yarn console:record`            | nobody              | Builds `docs/console-verification/generic.md` again from the ledger and the module's definitions.                                   |
| `yarn console:restore`           | nobody              | Puts the console back from the snapshot an aborted run left.                                                                        |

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
2. **Sweep**: one Get for each of about 4,350 paths. A path that does not answer is a fault, unless it exists only in another model of its block (EQ bands, FX slots). An answer whose shape does not fit the schema kind is also a fault. Over native, each answered path must also be in the module's Node Map with the native type the schema predicts.
3. **Action classes**: one proof per class. The run presses the representative action with values picked from the kind, then polls the Get every 5 ms until the console shows the value. A toggle is pressed twice. A fade must show at least three values between start and end, and end no more than 200 ms early or 500 ms late. A float class also sets the end of its range. The module may set only the path of the current proof: any other set is blocked, and the proof fails.
4. **Feedback classes**: the run places the representative feedback, then changes its path twice, once from a second OSC client and once over the native protocol. The feedback must re-run, and its value or the variable of the path must change. Over OSC a console reports another client's set only on the `$` twin, so there only the native change is required.
5. **Module logic**: store, move and restore a fader and a pan; adjust a fader from -oo and undo it; Send OSC with a float and with a text on a fader; copy the EQ of Ch 39 (only read) to Ch 40, after which every EQ leaf of Ch 40 must read as on Ch 39.
6. **Timing**: see below.
7. **Restore**: the run stops the module, puts the snapshot back and reads it back.

The first lines name the console, its firmware, the module version and commit, and the fake host's `@companion-module/base` version. At the end there is a summary table per protocol, the timing medians and p95, the coverage of action and feedback ids (unattended, attended, not covered, exempt), and the row counts for the record.

### Representatives

An unattended run may set any plain value on any strip, DCA 16 included. Among the presses that set only one path, the plan takes Ch 40 first, then a send to Bus 16 or Mtx 8 over other sends, then Bus 16, Mtx 8, FX 4 and the selected strip, then the shortest path. So the gain of Ch 40 (`$g`, shared with AES50 A 45), the sends of Ch 40, and Sends on Fader are checked unattended now.

## What never runs unattended

Each recorded set gets an effect from its path (`effects.ts`): `set`, `scene` (`/$ctl/lib/…`), `save` (`/$ctl/cfg/$savenow`), `delete` (Delete Session, Delete Marker, Format Card), `media` (card and USB transport, sessions, markers) or `gpio`. A path with `delete`, `format`, `erase` or `clear` at its end counts as `delete`, and one with `save` or `store` as `save`, even when the list does not know it yet. This is structural:

- A class whose effect is not `set` gets its own key, such as `int number $ delete`, and is attended. It never has a representative.
- An action that sets anything but a plain value with any of its options is never a representative or an alternative, and no module-logic case presses it. `plan.spec.ts` checks this.
- In the unattended run, the module under test and the runner's own clients drop every set whose effect is not `set`, whatever the check allows. A dropped set fails the run and keeps it out of the record.

Stores into the module's memory (Store Fader and the like) are not stores on the console; they stay exempt and ride on their restore partner.

## The attended session

`yarn console:attended` asks in the terminal and works through these groups, in this order, so each physical step happens once and the deletes come last:

| Group  | Checks                                                                                                                  | Confirmation                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| cable  | Connection State follows the network cable                                                                              | Enter when done                                |
| scene  | a show with two scenes is open; Recall Scene by Number; Recall Scene by Name back; Active Scene and its variable follow | Enter when the show is open                    |
| save   | Save                                                                                                                    | `y` or `yes`; anything else skips              |
| delete | Delete Marker, Delete Session, Format Card on SD card 1                                                                 | the target typed in full, such as `FORMAT SD1` |

Each prompt has two lines: what to do and what to press when done, then what the step checks. A wait of more than 3 s shows its elapsed time and what it has seen so far, and each step ends with one result line: `✓`, `✗` or `–` and the reason. `s` skips a check, `g` the rest of its group, and a timeout skips the check.

- **Scenes.** The session first asks you to open a show with at least two scenes, then reads the scene list (`/$ctl/lib ?`) and the active scene (`/$ctl/lib/$actidx`). With fewer than two scenes, the scene checks skip with "no show with two scenes open". It recalls another scene by number, checks that the console, the Active Scene feedback and the `active_scene_number` variable follow, and then recalls the scene that was active by name. Before that recall it waits until no `/$ctl/lib` event has come for 500 ms, at most 5 s, because the console drops a GO while an earlier recall still runs. A show that holds the active scene's name twice fails the by-name check. Unsaved changes of the show are lost, so save it first.
- **Restore after a recall.** A recall loads a whole scene; a full restore would need a snapshot of the whole console, which the run does not take. The check recalls the starting scene again, so the console ends in that scene as it was last stored. Then the restore puts back every snapshot leaf as it was before the run: the strips and model blocks the run's checks set in, and the single leaves outside them. Anything else the scene holds stays as the recall left it.
- **Save** writes the console data to its flash after an explicit `y`. The console confirms nothing; the check passes when the set went out and the console still answers.
- **Deletes.** Each delete has its own confirmation, apart from the normal prompts. The prompt says what will be deleted, such as "Delete session 3 on SD card 1", and you must type the target in full, such as `DELETE SESSION 3 SD1`. `y` does not count, there is no yes-to-all, and a wrong or empty answer or a timeout skips that delete. Delete Marker and Delete Session take the last marker and session on SD card 1; without a ready card, a marker or a session, the check skips without a prompt. Each passes when the count on the card drops by one, Format Card when the card is ready again and empty.
- The checks that need media (card and USB transport), a GPIO or the real Companion UI are not built yet; they show as not covered.

At a terminal, a line typed before its prompt is dropped. Piped input is read in order.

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
- `generic.md`: the table, built from the ledger by `yarn console:record`. It has separate OSC and native columns, and a Run column that names the command that proves the row: `unattended` (`yarn console:run`) or `attended` (`yarn console:attended`). Scene recalls, saves and deletes are attended rows: they stay empty until an attended run on a console fills them. `yarn test` fails when the table is out of date.

A row gets an entry only when the run covered all of its classes. An attended run has no sweep, so it fills only the rows whose classes its checks prove. No entry means not verified. There is no "Not verified" status. Per protocol, the table shows whether a row passed on all the models on which it exists (`●`), on some (`◐ n/m`), only by class (`· n/m`), or failed on some model (`✗`). The detail cell lists each model's result next to the others. A row counts as direct only when each of its classes was proved with the row's own action on the row's strip type. The entry of the newest run per row, protocol and model wins, by run date, so a newer fault replaces an older pass.

`docs/console-verification.md` is unchanged. The new record sits next to it, and no status has been migrated yet (see the decisions below).

## Snapshot and restore

- The run refuses any console that is not a `wing-compact`, and it does not start while an unrestored marker of either suite exists (`UNRESTORED-generic.json`, or `UNRESTORED.json` of `test/console/`).
- Before the first check it snapshots every path the run may set: the representatives and their alternatives, the feedback paths, the module-logic paths, the timing paths and the model leaves. For each path on a strip or in a model block it dumps the whole strip (`/ch/40`, `/bus/16`, `/dca/16` …), so `$` twins named on their own, model-swap slots, fades and sends all go back. On the Emulator that is about 1,200 leaves in 13 nodes.
- A check that sets something else must `remember` it first: `allow` throws for a path the snapshot does not cover, and the runner's own clients and the module under test drop such a set.
- It restores after each protocol and at the end: model switches first, then the other leaves, pan links last, then a read-back of every leaf. If a leaf does not go back, it tries the integer argument and then the integer plus one. If it still does not go back, it is quarantined: later checks on it are skipped, and the run goes on. The marker stays until a restore succeeds.
- Ctrl-C stops the module, starts `restore-cli.ts` (`yarn console:restore`) in a separate process and ends the run. The restore writes its result to `<snapshot>.restore.log` next to the snapshot. Against the Emulator there is nothing to restore: the Emulator ends with the run.
- A native set without an answer fails after 3 s and closes the runner's native client, so the set cannot go out late, after the restore. Later native sets of the run fail at once.
- A run that was stopped, did not restore, or saw a blocked or refused set writes nothing to the record.

## What it does not catch

- Path-specific meaning. A class proof on `/ch/40/mute` says nothing about an inverted mute on another path, such as issue 02. When a fault like that turns up, add that path as an extra representative.
- Interactions between parameters, apart from the model switches that the sweep and the proofs handle.
- Only two or three values per class.
- Feedback option logic (comparison operators, include options). The unit tests cover it.
- A pass by class is an inference. The ledger keeps `basis: class` so this stays visible.
- The computed `$mute` and `$fdr` of a DCA member (design F8) are not checked yet.
- The checks that need media, GPIO or the real Companion UI are not built (see below).

## Decisions for the owner

These defaults were chosen while you were away. Each one can change.

1. **A pass by class is its own status.** It shows as `✓·` and `· n/m`, never as a direct verification.
2. **A dirty working tree never writes to the record.** The run says so and writes nothing.
3. **A run against the Emulator never writes to the record.** It prints what it would record, and it reports known Emulator gaps as `·` lines, not as faults. On a console the same checks fail. The gaps are text longer than the leaf takes, no low band frequency or Q in the EQ, no `$g` gain twin on most strips (none in the native tree), no scene recall, no flash and no SD card. Some paths are in neither schema (`/$ctl/cfg/$savenow`, `/bus/#/eq/lg`).
4. **The old doc is not migrated.** Turning today's statuses into ledger lines needs model and firmware facts per row that the doc does not always give, so it is left for you.
5. **An int-min1 leaf passes on either reading.** Colours, connections, the selected strip and Sends on Fader read one apart as text and as integer. A proof passes when either shows the value sent, and the disagreement prints as `▲`. A module that is off by one therefore still passes. Decide whether the ledger should record that as a fault.
6. **Delete targets.** Delete Marker and Delete Session take the last marker and session on SD card 1, and only card 1 is used. Say if you want to pick the target at the prompt.

## Built against the design

| Design part                                                             | State                                                                                                                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mock recorder, classes, plan, class manifest (`classes.snap`)           | done. 33 action classes (15 attended: by effect, or not in the schema) and 15 feedback classes from data                                                |
| Socket recorder of wire tags and native ids                             | partial. `yarn test` presses every representative on the Emulator in both protocols and checks that it sets only its path. Wire tags are not classified |
| Classes A19 (wire coercion), A21 (node set / paste)                     | not done                                                                                                                                                |
| Sweep with schema shape check                                           | done                                                                                                                                                    |
| Class proofs, feedback proofs, one module per protocol, no fixed sleeps | done                                                                                                                                                    |
| Module-logic list (13 cases)                                            | partial. 5 cases                                                                                                                                        |
| Timing T1–T6, T8, history, warnings                                     | done. T7 here is startup with prefetch; the native walk is part of T6. T9 (scene) is not done                                                           |
| Results record: run files, ledger, derivation, table, CI check          | done. `--manual` entries and the migration are not done                                                                                                 |
| Attended session: types, grouping, prompts, timeout                     | done for cable, scenes, Save and the deletes (typed confirmation). Media, GPIO and Companion UI are not done                                            |
| Terminal output as in the mock-up                                       | done. `WING_VERBOSE=1` in place of `--verbose`                                                                                                          |
