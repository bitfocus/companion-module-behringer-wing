# Generic console checks

The console checks in `test/console/` have one hand-written case per action and strip type. This suite derives its checks from data instead. It presses every action of the module on the mock desk, records the paths each one sends, and sorts those paths into classes by schema kind, value shape, `$` twin and effect. For each class it then proves the engine behaviour once on one representative path, per protocol. Then it presses every action once on its own and reads the result back, so each action's own code is proved on the console too. It also sends a Get, never a Set, for every path the module can send or read.

## Watch a run on the Emulator

Both commands start a WING Emulator in this process on free ports. They never reach a console, never use the default ports 2222 and 2223, and never write to the record.

```sh
yarn console:emulator             # the unattended run, OSC and native, full timing (about 95 s)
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

Both console commands need `WING_HOST`. A run against a console also needs `COMPANION_VERSION`, the version of the Companion that runs this module at the desk; without it the run does not start:

```sh
WING_HOST=192.168.1.10 COMPANION_VERSION=5.1.3 yarn console:run   # a WING Compact on the network
WING_HOST=emulator yarn console:run                               # an Emulator in this process, on free ports
```

Before a run against a console, turn off the WING connection in Companion. Companion takes the Subscription back every 9 s. The run checks this at the start: if the module under test does not hear a change made over the native protocol, the run stops.

| Variable                 | Values                    | Default                                      | Effect                                                                                                              |
| ------------------------ | ------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `WING_HOST`              | an address, or `emulator` | none                                         | The console, or an in-process Emulator                                                                              |
| `COMPANION_VERSION`      | a version, e.g. `5.1.3`   | none (`emulator` for an Emulator run)        | The Companion version the run records. Required against a console                                                   |
| `WING_PROTOCOL`          | `osc`, `native`, `both`   | `both` (`osc` for the attended run)          | The protocol of the module under test. The runner's own reads stay on OSC                                           |
| `WING_TIMING`            | `full`, `quick`, `off`    | `full`                                       | `quick` takes fewer samples and does not restart the module (no T6 restarts, no T7). `off` skips the timing section |
| `WING_CONSOLE_RUNS`      | a folder                  | `.scratch/console-runs` of the main checkout | Where snapshots, run files and `timings.jsonl` go                                                                   |
| `WING_VERBOSE`           | `1`                       | unset                                        | Lists what the module sent under a failed action proof                                                              |
| `WING_PROMPT_TIMEOUT_MS` | ms                        | 120000                                       | How long the attended run waits for an answer before it skips the check                                             |

## What a run does

Per protocol, the run starts one module instance and goes through these sections:

1. **Startup**: the module reaches Ok, and it hears a probe change made over the native protocol.
2. **Sweep**: one Get for each of about 4,350 paths. A path that does not answer is a fault, unless it exists only in another model of its block (EQ bands, FX slots), it is a `$g` or `$vph` of a strip whose input has no headamp, or it is a command the schema lacks, such as `/$ctl/cfg/$savenow`, which answers no Get. The run prints each excused group with its reason. An answer whose shape does not fit the schema kind is also a fault. Over native, each answered path must also be in the module's Node Map with the native type the schema predicts.
3. **Action classes**: one proof per class. The run presses the representative action with values picked from the kind, then polls the Get every 5 ms until the console shows the value. A toggle is pressed twice. A fade must show at least three values between start and end, and end no more than 200 ms early or 500 ms late. A float class also sets the end of its range. The module may set only the path of the current proof: any other set is blocked, and the proof fails.
4. **ACTIONS — each pressed once**: every action that sets a plain value is pressed once, with one option set from the recorded presses, on the strip the plan prefers (Ch 40, the send to Bus 16, Mtx 8 …). See "Direct presses" below.
5. **Feedback classes**: the run places the representative feedback, then changes its path twice, once from a second OSC client and once over the native protocol. The feedback must re-run, and its value or the variable of the path must change. Over OSC a console reports another client's set only on the `$` twin, so there only the native change is required.
6. **Module logic**: store, move and restore a fader and a pan; adjust a fader from -oo and undo it; Send OSC with a float and with a text on a fader; copy the EQ of Ch 39 (only read) to Ch 40, after which every EQ leaf of Ch 40 must read as on Ch 39; the same with Copy Selected and Paste to Selected, with Ch 39 and then Ch 40 selected over the native protocol, as at the desk; copy the name and colour of AES50 A 47 to USB 47; tap tempo three times 300 ms apart on FX 4 with a delay model, after which its time must read 300 to 330 ms.
7. **Feedbacks the console drives**: changes made over the native protocol, which the console reports as changes at the desk. Signal Present on the Ch 40 input meter, threshold -40 dB: Ch 40's input goes off, then to oscillator 1 (`/io/in/OSC/1`) at -10 dB, then off again, and the feedback must read false, true, false. Strip Selected for Ch 40: `/$ctl/$stat/selidx` goes to 40 and back, and the feedback must follow. Each step has 3 s. The case sets the leaves back when it ends; the snapshot also covers them. The Emulator carries no audio, so there Signal Present is a known gap.
8. **Timing**: see below.
9. **Restore**: the run stops the module, puts the snapshot back and reads it back.

The first lines name the console, its firmware, the Companion version, the module version and commit, and the fake host's `@companion-module/base` version. At the end there is a summary table per protocol, the timing medians and p95, per protocol the direct presses (✓, ✗, Emulator gap, skipped, with the reason for each one not pressed, and the time of the section), the coverage of action and feedback ids, and the row counts for the record (direct and by class).

### Direct presses

Each line names the protocol, the action, its path and the change, such as `✓ OSC  set-fader  /ch/40/fdr  -6.0 → 0  155 ms`; a failure shows want and got, and got ends with the last set the module sent on the path, such as `got 80.2 (80.196) after the module sent i 5015`. A class proof shows the same. The plan (`directPresses` in `plan.ts`, the `press` lines of `classes.snap`) takes, per action, the recorded presses that set the paths it prefers, and the check (`presses.ts`) reads each path before the press:

- **A set** (`recorded`): the console must show the value the mock desk got. Of up to four recorded option sets, the run takes the first whose values all differ from what the console shows. If none does, the runner first sets the path to another value of its kind. A toggle option is pressed after it, and the value must flip.
- **An adjust** (`sent`): the step is small and points to the middle of the range (3 dB on a fader, a tenth of the range otherwise). The run waits until the module's state shows the console's value, presses, and the console must show the value the module sent, which must differ from the value before.
- **A restore and an undo** (`before`): the run presses the store or the adjust first, then moves the value (the runner, after a store), then presses the restore or the undo, and the console must show the value from before.
- **A fade** runs 150 ms, and only its end value is checked; the class proofs prove the fade itself once per kind. The press counts for the fade class of its row too.
- A send's pan is set only after its pan link is 0, because the console ignores the pan while the link is on. The restore puts the link back after the pan.
- Before any check on a `$g` or `$vph` (class proof, press or feedback), the runner puts the strip's input on local input 24 (`LCL 24`). A strip has a `$g` only while its input has a headamp, and an earlier press, such as Set Main Connection, may have patched another source. The snapshot holds the headamp of `LCL 24`, and the restore puts the source back. If the strip has no `$g` even then, the check is skipped with the reason.

Presses that set different leaves, and none of them in a node another switches (`mdl`, `mode`), run in batches of up to 12 at once; the module may set the paths of the batch only. A press of the selected strip or Sends on Fader, or of more than 8 paths, runs alone. A press whose paths the snapshot does not hold is not made and is listed as skipped. On the Emulator, the known gaps are `·` lines: no `$g` gain twin, no EQ band leaves, and over native a send's pan that is read-only in the Emulator's native tree.

A direct press says something only about its own row: its pass makes the row `direct`, its failure fails only that row. A row of another strip type stays `by class`.

### Coverage

Of the module's 116 actions, 97 are pressed directly on the console in an unattended run: 84 in the ACTIONS section, 6 only in a module-logic case (Send OSC, Copy Strip Settings, Copy Selected Strip Settings, Paste Strip Settings to Selected, Copy Source Names, FX Tap Tempo) and 7 stores as the partner of their restore. 7 are attended (scene recalls, Send Library Action, Save, the deletes), 11 need media or a GPIO and have no check yet, and 1 is exempt (Read OSC Value only reads into a variable). The run summary lists any other action as a gap; today there is none. Of the 230 action rows (an action on one strip type) of a WING Compact, the 84 presses make one row each direct; the other rows of the same actions are `by class`.

### Representatives

An unattended run may set any plain value on any strip, DCA 16 included. Among the presses that set only one path, the plan takes Ch 40 first, then a send to Bus 16 or Mtx 8 over other sends, then Bus 16, Mtx 8, FX 4 and the selected strip, then the shortest path. So the gain of Ch 40 (`$g`, on local input 24 for the run), the sends of Ch 40, and Sends on Fader are checked unattended now.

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

- `runs/<run id>.json`: the software combination. That is the console model and firmware, the Companion version from `COMPANION_VERSION`, the module version and commit, the fake host with its `@companion-module/base` and Node versions, and the class manifest hash.
- `ledger.jsonl`: one line per variant row, protocol and model, appended. A row is one action or feedback on one strip family, such as `set-fader/ch`.
- `generic.md`: the table, built from the ledger by `yarn console:record`. It has separate OSC and native columns, and a Run column that names the command that proves the row: `unattended` (`yarn console:run`) or `attended` (`yarn console:attended`). Scene recalls, saves and deletes are attended rows: they stay empty until an attended run on a console fills them. `yarn test` fails when the table is out of date.

A row gets an entry only when the run covered all of its classes. An attended run has no sweep, so it fills only the rows whose classes its checks prove. No entry means not verified. There is no "Not verified" status. Per protocol, the table shows whether a row passed on all the models on which it exists (`●`), on some (`◐ n/m`), only by class (`· n/m`), or failed on some model (`✗`). The detail cell lists each model's result next to the others. A row counts as direct only when each of its classes was proved with the row's own action on the row's strip type. The entry of the newest run per row, protocol and model wins, by run date, so a newer fault replaces an older pass.

`docs/console-verification.md` is unchanged. The new record sits next to it, and no status has been migrated yet (see the decisions below).

## Snapshot and restore

- The run refuses any console that is not a `wing-compact`, and it does not start while an unrestored marker of either suite exists (`UNRESTORED-generic.json`, or `UNRESTORED.json` of `test/console/`).
- Before the first check it snapshots every path the run may set: the representatives and their alternatives, the paths of the direct presses, the feedback paths, the module-logic paths, the leaves of the feedbacks the console drives, the timing paths and the model leaves. For each path on a strip or in a model block it dumps the whole strip (`/ch/40`, `/bus/16`, `/dca/16` …), so model-swap slots, fades and sends all go back. A `$` leaf is not in a dump: it is read on its own and does not dump its strip, so Clear Solo's 76 `$solo` leaves add 76 leaves, not 76 strips. On the Emulator that is about 1,300 leaves in 13 nodes.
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
2. **A dirty working tree never writes to the record.** The run says so and writes nothing. Changes under `docs/console-verification/` do not count, so a second run after the first one still records.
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
| Module-logic list (13 cases)                                            | partial. 8 cases                                                                                                                                        |
| Every action pressed directly                                           | done. 84 in the ACTIONS section, 6 more in module-logic cases, 7 stores with their restore                                                              |
| Timing T1–T6, T8, history, warnings                                     | done. T7 here is startup with prefetch; the native walk is part of T6. T9 (scene) is not done                                                           |
| Results record: run files, ledger, derivation, table, CI check          | done. `--manual` entries and the migration are not done                                                                                                 |
| Attended session: types, grouping, prompts, timeout                     | done for cable, scenes, Save and the deletes (typed confirmation). Media, GPIO and Companion UI are not done                                            |
| Terminal output as in the mock-up                                       | done. `WING_VERBOSE=1` in place of `--verbose`                                                                                                          |
