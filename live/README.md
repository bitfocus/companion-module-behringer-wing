# Live Run

A command-line tool that presses the module's actions against a WING through the real module, reads every result back with its own OSC client, and puts the console back as it found it. It is not part of the Companion package.

## Run it

```sh
yarn live --emulator          # against a local Emulator; safe to try anywhere
yarn live --list              # the plan only; contacts no console
yarn live --host 192.168.1.10 # against a console, after you confirm the outputs are off
yarn live --restore           # after a hard kill: put back the snapshot the run left
```

Before a console run the tool warns that it switches solo, talkback and monitor levels and starts USB and card playback, and waits for Enter: disconnect or mute every output (speakers, headphones, in-ears, recorders) first. Ctrl-C aborts there. `--yes` skips the wait; without a terminal the tool refuses unless `--yes` is given. `--list` and `--emulator` do not ask.

Without `--host`, the tool broadcasts `WING?` on UDP 2222 and uses the console that answers. It refuses to start when several answer, when the model is not the one given with `--model`, or while a snapshot from an earlier run is not restored.

| Flag                 | Effect                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `--only <glob>`      | Case ids to run, such as `set-fader*`, `*@dca` or `*#toggle`; repeatable                        |
| `--category <name>`  | `common`, `osc`, `channel`, `matrix`, `usbplayer`, `cards`, `config`, `control`, `io` or `fx`   |
| `--sandbox <file>`   | A JSON file with any of the Sandbox fields below                                                |
| `--model <name>`     | `full`, `compact` or `rack`; refuses another model. Also the Emulator model (default `compact`) |
| `--port <n>`         | The console's OSC port, default 2223                                                            |
| `--pace <ms>`        | Wait after each Set of the tool's own client, default 50                                        |
| `--get-timeout <ms>` | Per Get try, default 300, with `--get-retries` more tries (default 3)                           |
| `--yes`              | Skips the Enter confirmation that the outputs are off                                           |
| `--update-doc`       | Writes the results into `docs/console-verification.md`; console runs only                       |

## What a run does

1. Plans Live Cases from the definitions: one per Sandbox strip kind the action's selector offers (one per source and destination kind for sends), each with a non-default value and fade 0. Adjust and its Undo run as one case, as do Store, a change and Restore. On the first strip, each fading Set gets one more case with a fade, and each action that offers Toggle gets a case that sets a known value and presses Toggle twice: the first Toggle must change the value, the second bring it back.
2. Presses every case on an Emulator to find the paths it sets.
3. Reads those paths on the target and writes the snapshot to `.scratch/live-runs/pending-restore.json` before the first change.
4. For each case: seeds the Emulator with the target's values and presses there for the expected values, then presses through the module on the target and reads each path back. A case passes when every read-back matches and the module logged no warning or error. The matching feedback, where one exists, is checked afterwards and reported apart. Each case's paths go back to the snapshot before the next.
5. Restores every path, reads each back, and removes the pending snapshot only when all match. Ctrl-C stops after the current case and restores; a second Ctrl-C quits at once and leaves the snapshot for `--restore`.

The report goes to `.scratch/live-runs/<date>/` as JSON and Markdown: the console model and firmware, the module commit, expected against actual per path, the skips with their reasons, and the restore check.

The tool's client only Gets and Sets on OSC port 2223. It never subscribes, so the module keeps the Subscription.

## Sandbox

```json
{
	"strips": ["/ch/40", "/aux/8", "/bus/16", "/mtx/8", "/main/4", "/dca/16"],
	"monitor": "1",
	"talkback": "A",
	"card": "1",
	"fx": "1",
	"gpio": "1"
}
```

## Case ids

| Id                       | Case                                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| `set-fader`              | The first Sandbox strip the selector offers: Ch 40 here, Mtx 8 for matrix        |
| `set-fader@dca`          | Another strip kind: `@aux`, `@bus`, `@mtx`, `@main`, `@dca`                      |
| `set-send-fader`         | The first send the Sandbox offers: Ch 40 to Bus 16                               |
| `set-send-fader@aux:mtx` | Another source and destination kind; pairs the WING has no send for are left out |
| `set-fader#fade`         | With a fade, on the first strip                                                  |
| `set-mute#toggle`        | Known value, Toggle, Toggle, on the first strip                                  |

With one strip per kind, a bus cannot send to another bus, so the `@bus:bus` cases are skipped until the Sandbox gets a second bus.

## Overrides

`src/overrides.ts` holds what generation cannot infer: the destructive actions, fixed options (OSC paths point into the Sandbox), preconditions the tool does not set up, and variant names that match rows of the verification table.

Destructive actions destroy what the snapshot cannot restore (scene recall, library actions, save, deleting sessions or markers, formatting the card). They are listed as skipped and no flag runs them. Actions whose leftovers the snapshot cannot remove, such as a recorded file or a new marker, are skipped with that reason. An action added to the module after the table was written is skipped until someone reviews it there.

## The verification table

With `--update-doc`, a passed case marks its row Verified, adds the console model and raises the latest firmware; a failed case marks it Known issue. Unverified and skipped cases leave rows alone. A row matches by action name and the variant text the case generates (strip kind or send, toggle, fade). Overrides map generated variants to existing rows; a row several variants map to, such as `Aux, bus, matrix, main`, changes only when every one of them ran: Verified when all passed, Known issue when one failed. An action's only row with no variant takes any case of it. Otherwise the tool adds a precise row and lists the action's other rows as unmatched in the report, for a person to merge.
