# Console verification

This file records which actions and feedbacks have been checked on a real WING, and which have not. Last updated: 2026-12-07.

## What counts as verified

A row is **Verified** when someone pressed the action through this module on a real console and saw the result: on the console, or read back over OSC. For a feedback, the feedback followed a change made on a real console by something other than the module: at the desk, by a second OSC client or over the native protocol; when only the module's own actions changed the value, the feedback row is **Partly**. Unit tests, integration tests and checks against the WING Emulator do not count.

- **Verified**: a console check showed the expected result.
- **Partly**: a console check confirmed part of it, for example the path or the value format with a plain OSC probe, but nobody pressed the action through the module.
- **Not verified**: no console check is known.
- **Known issue**: a console check showed a fault, and no later check shows the fix working.

A variant is an option choice that sends a different path or value: the strip type, on/off against toggle, with or without a fade, or the send destination type. Variants that send the same path with a different number share a row.

**Tested consoles** lists the WING models (Full, Compact, Rack) a check ran on. **Latest firmware** is the newest firmware a check ran on.

## How to update a row

After a check on a real console, set the Status, add the model to Tested consoles if it is missing, and raise Latest firmware if the console ran a newer one. Add a row if the variant is missing.

This file tracks only what is still to be checked. When a check has run, delete it from Open console checks, or the part of it that ran; its result goes into the Status, not into this file.

The feedback console runs update the feedback rows themselves. `WING_HOST=<console address> WING_TIERS=disruptive yarn test:console` makes each change the runner can make itself, checks the feedback, its variable and the log, then undoes the change and checks again. The change comes from a second OSC client where the module hears it, such as a mute of Bus 16, and otherwise over the native protocol, as WING Edit makes it. `WING_TIERS=scene` adds the Active Scene case, which recalls another scene and back and so loses unsaved changes on the console. `WING_HOST=<console address> yarn test:console:guided` prompts a person for the rest, one change at a time, and waits without a time limit until the module receives it. The terminal shows only the finished cases and the current prompt; press `s` to skip a case, or create the file `.scratch/console-runs/guided-skip`. Disable the WING connection in Companion for both runs. A row whose checks all passed becomes Verified, a row with a failed check a Known issue; a run against the Emulator changes no row. `WING_ONLY=<part of a case name>` picks cases. The run report in `.scratch/console-runs/` lists every check and the changed rows; review the diff of this file before committing it.

## Actions

### Cards

| Action                 | Variant                        | Status       | Tested consoles | Latest firmware |
| ---------------------- | ------------------------------ | ------------ | --------------- | --------------- |
| WLive: Add Marker      |                                | Not verified |                 |                 |
| WLive: Card Action     | Each control (play, stop, ...) | Not verified |                 |                 |
| WLive: Delete Marker   |                                | Not verified |                 |                 |
| WLive: Delete Session  |                                | Not verified |                 |                 |
| WLive: Edit Marker     |                                | Not verified |                 |                 |
| WLive: Format Card     |                                | Not verified |                 |                 |
| WLive: Goto Marker     |                                | Not verified |                 |                 |
| WLive: Name Session    |                                | Not verified |                 |                 |
| WLive: Open Session    |                                | Not verified |                 |                 |
| WLive: Set Auto Input  |                                | Verified     | Compact         | 3.1.1           |
| WLive: Set Auto Play   |                                | Verified     | Compact         | 3.1.1           |
| WLive: Set Auto Record |                                | Verified     | Compact         | 3.1.1           |
| WLive: Set Auto Stop   |                                | Verified     | Compact         | 3.1.1           |
| WLive: Set Link        |                                | Verified     | Compact         | 3.1.1           |
| WLive: Set Position    |                                | Not verified |                 |                 |

### Channel

| Action                    | Variant      | Status   | Tested consoles | Latest firmware |
| ------------------------- | ------------ | -------- | --------------- | --------------- |
| Set Channel EQ Model      | Mach EQ4     | Partly   | Compact         | 3.1.1           |
| Set Channel EQ Model      | Other models | Verified | Compact         | 3.1.1           |
| Set Channel Filter Model  |              | Verified | Compact         | 3.1.1           |
| Set Channel Process Order |              | Verified | Compact         | 3.1.1           |

### Common

| Action                           | Variant                             | Status       | Tested consoles | Latest firmware |
| -------------------------------- | ----------------------------------- | ------------ | --------------- | --------------- |
| Set Mute                         | Strip type not stated               | Verified     | Rack            | 3.1             |
| Set Mute                         | Channel, mute/unmute                | Verified     | Compact         | 3.1.1           |
| Set Mute                         | Channel, toggle                     | Verified     | Compact         | 3.1.1           |
| Set Mute                         | Bus, matrix                         | Verified     | Compact         | 3.1.1           |
| Set Mute                         | Aux, main                           | Not verified |                 |                 |
| Set Mute                         | DCA                                 | Verified     | Compact         | 3.1.1           |
| Set Mute                         | Mute group                          | Known issue  | Compact         | unknown         |
| Set Level                        | Strip type not stated               | Verified     | Rack            | 3.1             |
| Set Level                        | Channel, no fade                    | Verified     | Compact         | 3.1.1           |
| Set Level                        | Channel, with fade                  | Verified     | Compact         | 3.1.1           |
| Set Level                        | Bus, matrix                         | Verified     | Compact         | 3.1.1           |
| Set Level                        | Aux, main                           | Not verified |                 |                 |
| Set Level                        | DCA                                 | Verified     | Compact         | 3.1.1           |
| Store Level                      |                                     | Verified     | Compact         | 3.1.1           |
| Restore Level                    | No fade, with fade                  | Verified     | Compact         | 3.1.1           |
| Adjust Fader Level               | No fade                             | Verified     | Compact         | 3.1.1           |
| Adjust Fader Level               | With fade                           | Not verified |                 |                 |
| Undo Level Adjust                |                                     | Verified     | Compact         | 3.1.1           |
| Set Gain                         | Channel                             | Known issue  | Rack            | 3.1             |
| Set Gain                         | Aux                                 | Not verified |                 |                 |
| Store Gain                       |                                     | Not verified |                 |                 |
| Restore Gain                     |                                     | Not verified |                 |                 |
| Adjust Gain                      |                                     | Not verified |                 |                 |
| Undo Gain Adjust                 |                                     | Not verified |                 |                 |
| Set Panorama                     | Channel, no fade, with fade         | Verified     | Compact         | 3.1.1           |
| Set Panorama                     | Bus, matrix                         | Verified     | Compact         | 3.1.1           |
| Set Panorama                     | Aux, main                           | Not verified |                 |                 |
| Store Panorama                   |                                     | Verified     | Compact         | 3.1.1           |
| Restore Panorama                 |                                     | Verified     | Compact         | 3.1.1           |
| Adjust Panorama                  |                                     | Verified     | Compact         | 3.1.1           |
| Undo Panorama Adjust             |                                     | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Channel or aux to bus               | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Channel or aux to matrix            | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Channel or aux to main              | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Bus to matrix                       | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Bus to bus or main                  | Not verified |                 |                 |
| Set Send Level                   | Main to matrix                      | Verified     | Compact         | 3.1.1           |
| Set Send Level                   | Several sources                     | Verified     | Compact         | 3.1.1           |
| Store Send Level                 |                                     | Verified     | Compact         | 3.1.1           |
| Restore Send Level               |                                     | Verified     | Compact         | 3.1.1           |
| Adjust Send Level                | Up from -oo                         | Verified     | Compact         | 3.1.1           |
| Adjust Send Level                | Other levels                        | Verified     | Compact         | 3.1.1           |
| Undo Send Level Adjust           |                                     | Verified     | Compact         | 3.1.1           |
| Set Send Panorama                | Channel or aux to bus               | Partly       | Compact         | 3.1.1           |
| Set Send Panorama                | Channel or aux to matrix            | Verified     | Compact         | 3.1.1           |
| Store Send Panorama              |                                     | Verified     | Compact         | 3.1.1           |
| Restore Send Panorama            |                                     | Verified     | Compact         | 3.1.1           |
| Adjust Send Panorama             |                                     | Verified     | Compact         | 3.1.1           |
| Undo Send Panorama Adjust        |                                     | Verified     | Compact         | 3.1.1           |
| Set Send Pan Link                | Linked reversed                     | Verified     | Compact         | 3.1.1           |
| Set Send Pan Link                | Off, linked                         | Not verified |                 |                 |
| Set Send Pre Always On           | Toggle                              | Verified     | Compact         | 3.1.1           |
| Set Send Pre Always On           | On/off                              | Not verified |                 |                 |
| Set Send Mute                    | Source and destination not stated   | Verified     | Rack            | unknown         |
| Set Send Mute                    | Channel or aux to bus, mute/unmute  | Verified     | Compact         | 3.1.1           |
| Set Send Mute                    | Toggle                              | Verified     | Compact         | 3.1.1           |
| Set Send Mute                    | To matrix, to main                  | Verified     | Compact         | 3.1.1           |
| Set Send Mute                    | Bus source                          | Verified     | Compact         | 3.1.1           |
| Set Send Mute                    | Main source                         | Not verified |                 |                 |
| Set Send Tap                     | Channel or aux to bus or matrix     | Verified     | Compact         | 3.1.1           |
| Set Send Tap                     | Other sends (pre switch)            | Verified     | Compact         | 3.1.1           |
| Set Solo                         | Strip type not stated               | Verified     | Rack            | 3.1             |
| Set Solo                         | On/off                              | Verified     | Compact         | 3.1.1           |
| Set Solo                         | Toggle                              | Not verified |                 |                 |
| Clear Solo                       |                                     | Verified     | Compact         | 3.1.1           |
| Set Name                         | Channel, DCA                        | Verified     | Compact         | 3.1.1           |
| Set Name                         | Aux, bus, matrix, main              | Not verified |                 |                 |
| Set Name                         | On a WING Rack                      | Known issue  | Rack            | 3.1             |
| Set Name                         | Mute group                          | Not verified |                 |                 |
| Set Scribble Light               | On/off, toggle                      | Verified     | Compact         | 3.1.1           |
| Set Scribble Light Color         | Any strip                           | Verified     | Compact         | 3.1.1           |
| Set Scribble Light Color         | On a WING Rack                      | Known issue  | Rack            | 3.1             |
| Set Channel Icon                 |                                     | Verified     | Compact         | 3.1.1           |
| Set Channel/Aux Main Connection  |                                     | Verified     | Compact         | 3.1.1           |
| Set Channel/Aux Alt Connection   |                                     | Verified     | Compact         | 3.1.1           |
| Set Auto Source Switch           | On/off                              | Verified     | Compact         | 3.1.1           |
| Set Auto Source Switch           | Toggle                              | Not verified |                 |                 |
| Set Channel/Aux Main/Alt         | Main/alt, toggle                    | Verified     | Compact         | 3.1.1           |
| Set Delay                        | Channel                             | Verified     | Compact         | 3.1.1           |
| Set Delay                        | Bus, matrix                         | Verified     | Compact         | 3.1.1           |
| Set Delay                        | Main                                | Not verified |                 |                 |
| Set Delay Mode                   | Channel                             | Verified     | Compact         | 3.1.1           |
| Set Delay Mode                   | Bus, matrix                         | Verified     | Compact         | 3.1.1           |
| Set Delay Mode                   | Main                                | Not verified |                 |                 |
| Set Gate On                      | On/off                              | Verified     | Compact         | 3.1.1           |
| Set Gate On                      | Toggle                              | Not verified |                 |                 |
| Set EQ On                        | On/off, toggle                      | Verified     | Compact         | 3.1.1           |
| Copy Strip Settings              | Channel to channel, EQ and dynamics | Verified     | Compact         | 3.1.1           |
| Copy Selected Strip Settings     | Channel, EQ                         | Not verified |                 |                 |
| Paste Strip Settings to Selected | Channel to channel, EQ              | Not verified |                 |                 |
| Set Dynamics On                  | On/off                              | Verified     | Compact         | 3.1.1           |
| Set Dynamics On                  | Toggle                              | Not verified |                 |                 |
| Set EQ Band                      | Channel or aux                      | Known issue  | Compact         | 3.1.1           |
| Set EQ Band                      | Bus, matrix, main                   | Known issue  | Compact         | 3.1.1           |
| Adjust EQ Band                   | Gain, frequency, Q                  | Known issue  | Compact         | 3.1.1           |
| Set Insert On                    | Pre insert                          | Verified     | Compact         | 3.1.1           |
| Set Insert On                    | Post insert                         | Verified     | Compact         | 3.1.1           |

### Configuration

| Action                     | Variant      | Status       | Tested consoles | Latest firmware |
| -------------------------- | ------------ | ------------ | --------------- | --------------- |
| Set Solo Dim               | On/off       | Verified     | Compact, Rack   | 3.1.1           |
| Set Solo LR Swap           | On/off       | Verified     | Compact, Rack   | 3.1.1           |
| Set Solo Mono              | On/off       | Verified     | Compact, Rack   | 3.1.1           |
| Set Solo Mute              | On/off       | Verified     | Compact         | 3.1.1           |
| Set Solo Mute              | Toggle       | Not verified |                 |                 |
| Set Monitor Source Level   |              | Verified     | Compact         | 3.1.1           |
| Set Monitor PFL Dim        |              | Verified     | Compact         | 3.1.1           |
| Set Monitor Level          | Rack only    | Not verified |                 |                 |
| Talkback On                | Toggle       | Verified     | Rack            | unknown         |
| Talkback On                | On/off       | Verified     | Compact         | 3.1.1           |
| Talkback Mode              |              | Verified     | Compact         | 3.1.1           |
| Talkback Monitor Dim       |              | Verified     | Compact         | 3.1.1           |
| Talkback Bus Dim           |              | Verified     | Compact         | 3.1.1           |
| Talkback Assign            | Bus          | Verified     | Compact         | 3.1.1           |
| Talkback Assign            | Matrix, main | Not verified |                 |                 |
| Talkback Assign            | Toggle       | Not verified |                 |                 |
| Talkback Individual Levels |              | Verified     | Compact         | 3.1.1           |

### Control

| Action                 | Variant                        | Status       | Tested consoles | Latest firmware |
| ---------------------- | ------------------------------ | ------------ | --------------- | --------------- |
| Recall Scene by Name   |                                | Not verified |                 |                 |
| Recall Scene by Number |                                | Not verified |                 |                 |
| Send Library Action    |                                | Not verified |                 |                 |
| Set GPIO Mode          |                                | Verified     | Compact         | 3.1.1           |
| Set GPIO State         | On/off                         | Verified     | Compact         | 3.1.1           |
| Set GPIO State         | Toggle                         | Not verified |                 |                 |
| Save                   |                                | Not verified |                 |                 |
| Set SOF                | Strip, toggle                  | Verified     | Compact         | 3.1.1           |
| Set Selected           |                                | Verified     | Compact         | 3.1.1           |
| Set Light Intensities  | Lights Bright and Dark presets | Verified     | Compact         | 3.1.1           |
| Set Light Intensities  | Other values                   | Verified     | Compact         | 3.1.1           |
| Set Light Intensities  | With fade                      | Not verified |                 |                 |

### FX

| Action       | Variant | Status   | Tested consoles | Latest firmware |
| ------------ | ------- | -------- | --------------- | --------------- |
| FX Tap Tempo |         | Verified | Compact         | 3.1.1           |

### IO

| Action              | Variant          | Status      | Tested consoles | Latest firmware |
| ------------------- | ---------------- | ----------- | --------------- | --------------- |
| Set Global Main/Alt | Main, Alt        | Verified    | Compact, Rack   | 3.1.1           |
| Set Global Main/Alt | Toggle           | Verified    | Compact         | 3.1             |
| Route Outputs       |                  | Verified    | Compact         | 3.1.1           |
| Set Source Name     |                  | Verified    | Compact         | 3.1.1           |
| Set Source Colour   |                  | Known issue | Compact         | 3.1.1           |
| Set Source Icon     |                  | Verified    | Compact         | 3.1.1           |
| Set Source Tags     |                  | Verified    | Compact         | 3.1.1           |
| Copy Source Names   | Name, icon, tags | Verified    | Compact         | 3.1.1           |
| Copy Source Names   | Colour           | Known issue | Compact         | 3.1.1           |

### Matrix

| Action                             | Variant        | Status      | Tested consoles | Latest firmware |
| ---------------------------------- | -------------- | ----------- | --------------- | --------------- |
| Set Direct Input Level             |                | Verified    | Compact         | 3.1.1           |
| Store Direct Input Level           |                | Verified    | Compact         | 3.1.1           |
| Recall Direct Input Level          |                | Verified    | Compact         | 3.1.1           |
| Adjust Direct Input Level          |                | Verified    | Compact         | 3.1.1           |
| Undo Direct Input Level Adjustment |                | Verified    | Compact         | 3.1.1           |
| Set Direct Input Mute              | On/off, toggle | Known issue | Compact         | 3.1.1           |
| Set Direct Input Source            |                | Verified    | Compact         | 3.1.1           |
| Invert Direct Input                |                | Verified    | Compact         | 3.1.1           |

### OSC

| Action            | Variant            | Status       | Tested consoles | Latest firmware |
| ----------------- | ------------------ | ------------ | --------------- | --------------- |
| Send OSC          | None (get)         | Verified     | Compact         | 3.1.1           |
| Send OSC          | Auto               | Verified     | Compact         | 3.1.1           |
| Send OSC          | Integer            | Verified     | Compact         | 3.1.1           |
| Send OSC          | Float              | Verified     | Compact         | 3.1.1           |
| Send OSC          | String             | Verified     | Compact         | 3.1.1           |
| Read OSC Value    |                    | Verified     | Compact         | 3.1.1           |
| Set OSC Value     | No fade            | Verified     | Compact         | 3.1.1           |
| Set OSC Value     | With fade          | Not verified |                 |                 |
| Adjust OSC Value  |                    | Verified     | Compact         | 3.1.1           |
| Undo OSC Adjust   |                    | Verified     | Compact         | 3.1.1           |
| Store OSC Value   |                    | Verified     | Compact         | 3.1.1           |
| Restore OSC Value | No fade, with fade | Verified     | Compact         | 3.1.1           |

### USB Player

| Action               | Variant    | Status       | Tested consoles | Latest firmware |
| -------------------- | ---------- | ------------ | --------------- | --------------- |
| USB: Playback Action |            | Not verified |                 |                 |
| USB: Record Action   | Not stated | Verified     | unknown         | unknown         |
| USB: Set Repeat      |            | Verified     | Compact         | 3.1.1           |

## Feedbacks

### Cards

| Feedback             | Variant | Status       | Tested consoles | Latest firmware |
| -------------------- | ------- | ------------ | --------------- | --------------- |
| WLive SD State       |         | Not verified |                 |                 |
| WLive Playback State |         | Not verified |                 |                 |

### Common

| Feedback             | Variant                                  | Status       | Tested consoles | Latest firmware           |
| -------------------- | ---------------------------------------- | ------------ | --------------- | ------------------------- |
| Mute                 | Channel, own mute changed on the console | Verified     | Compact         | 3.1.1                     |
| Mute                 | Include DCA and mute group mutes         | Partly       | Compact         | 3.1.1                     |
| Mute                 | Bus, matrix, DCA                         | Verified     | Compact         | 3.1.1                     |
| Mute                 | Aux, main, mute group                    | Not verified |                 |                           |
| Mute                 | Change made by another OSC client        | Verified     | Compact         | 3.1.1-0-g054c7f4b:release |
| Send Mute            |                                          | Known issue  | Compact         | 3.1                       |
| Fader Level          | Strip                                    | Verified     | Compact         | 3.1.1                     |
| Fader Level          | Matrix direct input                      | Verified     | Compact         | 3.1.1                     |
| Fader Level          | Monitor                                  | Not verified |                 |                           |
| Fader Level          | At unity, at -oo                         | Partly       | Compact         | 3.1.1                     |
| Send Level           |                                          | Verified     | Compact         | 3.1.1                     |
| Solo                 |                                          | Verified     | Compact         | 3.1.1                     |
| Insert On            | Pre insert                               | Partly       | Compact         | 3.1.1                     |
| Insert On            | Post insert                              | Partly       | Compact         | 3.1.1                     |
| Send Tap             |                                          | Verified     | Compact         | 3.1.1                     |
| Send Pan Link        |                                          | Verified     | Compact         | 3.1.1                     |
| Send Pre Always On   |                                          | Verified     | Compact         | 3.1.1                     |
| Fade Running         | Fader, send                              | Verified     | Compact         | 3.1.1                     |
| Changed Since Stored | Fader                                    | Verified     | Compact         | 3.1.1                     |
| Changed Since Stored | Gain, OSC                                | Not verified |                 |                           |

### Configuration

| Feedback        | Variant      | Status       | Tested consoles | Latest firmware |
| --------------- | ------------ | ------------ | --------------- | --------------- |
| Solo Dim        |              | Verified     | Compact         | 3.1.1           |
| Solo Mono       |              | Verified     | Compact         | 3.1.1           |
| Solo LR Swap    |              | Verified     | Compact         | 3.1.1           |
| Talkback        |              | Verified     | Compact         | 3.1.1           |
| Talkback Assign | Bus          | Verified     | Compact         | 3.1.1           |
| Talkback Assign | Matrix, main | Not verified |                 |                 |

### Control

| Feedback       | Variant | Status      | Tested consoles | Latest firmware           |
| -------------- | ------- | ----------- | --------------- | ------------------------- |
| GPIO State     |         | Partly      | Compact         | 3.1.1                     |
| Active Scene   |         | Known issue | Compact         | 3.1.1-0-g054c7f4b:release |
| SOF Active     |         | Partly      | Compact         | 3.1.1                     |
| Strip Selected |         | Verified    | Compact         | 3.1.1                     |

### FX

| Feedback | Variant | Status   | Tested consoles | Latest firmware           |
| -------- | ------- | -------- | --------------- | ------------------------- |
| FX Tempo |         | Verified | Compact         | 3.1.1-0-g054c7f4b:release |

### IO

| Feedback        | Variant | Status   | Tested consoles | Latest firmware |
| --------------- | ------- | -------- | --------------- | --------------- |
| Global Main/Alt |         | Verified | Compact         | 3.1.1           |
| AES Status      |         | Partly   | Full/Compact    | unknown         |

### OSC

| Feedback          | Variant       | Status       | Tested consoles | Latest firmware |
| ----------------- | ------------- | ------------ | --------------- | --------------- |
| OSC Value Matches | Number        | Verified     | Compact         | 3.1.1           |
| OSC Value Matches | Text          | Not verified |                 |                 |
| OSC Value         |               | Verified     | Compact         | 3.1.1           |
| OSC Value Matches | `/#hash` path | Not verified |                 |                 |

### USB Player

| Feedback           | Variant | Status       | Tested consoles | Latest firmware |
| ------------------ | ------- | ------------ | --------------- | --------------- |
| USB Recorder State |         | Not verified |                 |                 |
| USB Player State   |         | Not verified |                 |                 |

## Open console checks

These checks are planned or asked for in an issue or PR and still have to run on a console.

- **Set Monitor Level on a Rack** ([#328](https://github.com/bitfocus/companion-module-behringer-wing/pull/328)).
- **Copy and paste with the selected strip** ([#392](https://github.com/bitfocus/companion-module-behringer-wing/issues/392)): Copy Selected Strip Settings and Paste Strip Settings to Selected send a Get on `/$ctl/$stat/selidx` before they act, on the assumption that the answer already names the strip whose select button was pressed just before. Select channel 3, copy its EQ, select channel 5 at once and paste, and check that channel 5 gets channel 3's EQ.
- **Bus, main and matrix dynamics slots** (native protocol, #394): the Emulator gives `/bus`, `/main` and `/mtx` dynamics the slots `/ch/40/dyn` has per model, on the assumption that their model list (the same 32 models) brings the same slots. Load a few models on `/bus/1/dyn` and compare a `dd` with `/ch/40/dyn`'s.
- **Model swap and headamp nodes** (native protocol, #394): the Emulator assumes that gate, EQ, filter and insert swaps send the same `mdl` + all-slots burst as a dynamics swap, that the burst always lists float slots first, that a native client which sets `mdl` itself gets neither the `mdl` echo nor the burst, and that a user button's `mode` change sends no burst. It also assumes `$g` and `$vph` exist for every `grp` but OFF. Swap `/ch/1/gate/mdl` and `/ch/1/eq/mdl` over OSC and natively and note what a native listener and the setter get.
- **Scene list over native** (native protocol, #394): in native mode the scene choices come from the enum items of `/$ctl/lib/$scenes` in a `dd` of `/$ctl/lib`, at connect and when a scene recall action is placed. Assumed that a fresh `dd` follows the library at once. Store a new scene, `dd` `/$ctl/lib` and check that `$scenes` lists it; also whether the console sends anything natively when the library changes.
- **Custom Control buttons** ([#314](https://github.com/bitfocus/companion-module-behringer-wing/pull/314), [#19](https://github.com/bitfocus/companion-module-behringer-wing/issues/19)): checks C1–C4, C10 and C12 of the surface research (do native connections carry presses, and in what form; the Rack's model string).
- **Live Run tool**: how reliably an OSC set reaches the subscription holder as a `$` event (at least 50 sets per path), whether a native TCP connection can observe, and whether a blob or node set produces a plain-path event. These decide how the tool detects another client and tests feedbacks.
- **Feedback runs: Sandbox assumptions**: FX 4 is in no insert on the test console, so the Insert On cases can assign it to Channel 40's pre and post insert; Mute Group 1 membership is the tag `#M1` in `/ch/40/tags`; Sends on Fader off is `0` (`-1` is the selected strip).
- **Feedback runs: native sets not probed**: the console probe set ints and floats by id. The feedback runs also set a send's tap as a string token (`PRE`, `GRP`), and FX 4's `time` by the id that a definition request of `/fx/4` gives right after the model change. If the console ignores either, the Send and FX Tempo cases fail with "the module saw no change".
- **Strip numbering on the Rack**: the strip index of `/$ctl/$stat/selidx` and `sof` is built from the model's strip counts in the order channels, auxes, busses, mains, matrices. The Rack has the same counts as the Full and the Compact, so it is assumed to number Channel 1–40 as 1–40, Aux 41–48, Bus 49–64, Main 65–68 and Matrix 69–76 like them (checked on a Compact). Select Aux 1 and Matrix 8 on a Rack and check `sel_string` shows `/aux/1` and `/mtx/8`.
- **Meter feedbacks** ([#344](https://github.com/bitfocus/companion-module-behringer-wing/issues/344)): a change to the set of metered strips (a meter feedback added, removed or pointed at another strip; changes less than 100 ms apart count as one) closes the meter connection and opens a new one. Assumed that the console frees the old connection at once, so adding several meter feedbacks in a row does not use up its meter connections; add ten Signal Present feedbacks for different strips quickly with WING Edit connected and check that meters keep streaming.
- **Clip** ([#345](https://github.com/bitfocus/companion-module-behringer-wing/issues/345)): assumed that a meter reads 0 dB at digital full scale, so the default clip threshold of -0.5 dB catches a clip, and that a meter can read above 0 dB (the threshold goes up to +20 dB). Drive a channel into its clip LED and note the highest input and output meter values; also whether a peak shorter than one meter packet (50 ms) shows in the packets at all.
- **Scene Changed** ([#343](https://github.com/bitfocus/companion-module-behringer-wing/issues/343)): does the WING expose unsaved scene changes over OSC at all.
- **Level expressions at -oo** ([#389](https://github.com/bitfocus/companion-module-behringer-wing/issues/389)): the level fields of Set Level, Set Send Level, Set Direct Input Level and the monitor level actions allow invalid values, on the assumption that Companion then passes the text `-oo` from an expression such as `$(wing:ch2_level)` on to the action instead of skipping it. Not tried in Companion.
- **Upgraded Send Mute and Global Main/Alt expressions** ([#389](https://github.com/bitfocus/companion-module-behringer-wing/issues/389)): the upgrade inverts an expression-mode "Mute" or "Selected" option to `(<old expression>) == 0 ? '1' : '0'`, on the assumption that Companion's `==` compares a text `'0'` and the number `0` as equal, and that the dropdown accepts the resulting text. Import a v2.3.1 page with both feedbacks driven by a variable and check that they still light as before.
- **Padded strip ids from expressions** ([#389](https://github.com/bitfocus/companion-module-behringer-wing/issues/389)): dropdowns whose choices are all strips allow invalid values, on the assumption that Companion then passes an expression's `/ch/01` on to the action or feedback, which reads it as `/ch/1`, instead of skipping it. Not tried in Companion.
- **Comma-separated "To" in Route Outputs and Copy Source Names** ([#389](https://github.com/bitfocus/companion-module-behringer-wing/issues/389)): both "To" fields allow invalid values, on the assumption that Companion then passes an expression's text such as `'USB,CRD'` on to the action instead of skipping it. Not tried in Companion.
- **Native value conversion** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): the native port assumes that an OSC `,i` set of an int with a non-zero minimum is offset by that minimum, as the OSC Get's int argument is, and adds the minimum before it sends; that an OSC `,i` on a string enum is a 0-based index; and that one on a float enum is the value. On channel 40, set the colour, `eq/leq`, `dyn/ratio` and `pan` through the module over the native connection, and check that each reads back over OSC as set.
- **Native own sets** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): after a plain set the native port reads a float leaf back, but updates an int, enum or string leaf in the Console Mirror with the value it sent and reads nothing. It assumes that the console takes such a value as sent, and that a strip `mute` set sends `$mute` back to the setter as a side effect. On channel 40 and DCA 16, run Set Mute (on, off, toggle), Set Level with a fade, Set Send Level, Set Send Tap and Adjust Fader Level over the native connection; check that each shows in WING Edit, that the module's variables follow, and that the setter gets `/ch/40/$mute`.
- **Native feedbacks** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode feedbacks read the Console Mirror and send no request. The Mute feedback with "Include DCA and mute group mutes" assumes that the native `$mute` is above 0 while a DCA or mute group mutes the strip, as over OSC. Mute DCA 16 and mute group 2 with channel 40 in both, and check that the feedback lights for each; change a send level on another strip in WING Edit and check that a Send Level feedback follows.
- **Native names and colours** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode the name and colour variables follow `$name` and `$col` events only, with no Get after a `name` or `col` change as over OSC. Assumed that a name or colour change at the desk, and one from another client, sends the `$name` or `$col` event to a native connection. Rename channel 40 and bus 1 at the desk and from WING Edit, and check that `ch40_name` and `bus1_name` follow.
- **Native desk and scene variables** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode `desk_name` comes from `/$syscfg/consolename`, assumed to hold the name the OSC `/?` reply gives. `previous_scene_name` and `next_scene_name` (in both modes) take the scenes before and after `/$ctl/lib/$actidx` in the `$scenes` list, assumed to count from 1 like Recall Scene by Number. Recall the second scene of a show and check both names, and rename the console and check `desk_name`.
- **Node Map cache** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): on reconnect the module reads `/$syscfg/$firmware` and `/$syscfg/$serial` by name and skips the walk when it has a map for them. It assumes that a read by name answers like a read by id (`d7 <id> <value> de`), and that the root read returns exactly one value for every leaf the walk found, since a cached map is used only when the counts match. Reconnect to the Compact twice and check the log for "from the cache". Also whether a firmware can keep every id but change a node's type or range, which the counts would not catch.
- **Native custom OSC** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode Send OSC of `name=value` text to a node sets each leaf on its own, `mdl` first. It assumes each value text converts as an OSC set of that leaf would, including `1k20`, `-oo` and enum items. Send `/ch/40/eq` the text of an OSC `/ch/39/eq *` dump over the native connection, and check that channel 40's EQ matches channel 39's.
- **Native read after a set** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode Adjust OSC Value and Read OSC Value wait up to 1 s for the replies to the requests already sent before they read the Console Mirror. Assumed that a float set's read-back arrives within that second, so the read sees the value the console snapped to. Adjust `/ch/40/dyn/att` over the native connection, then Undo, and check that the value returns to where it was.
- **Native tree refresh** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): the module re-reads a node's definitions when one of its values arrives in another token type than its definition (a float for an int, an int for a string enum). It assumes the console sends each leaf in one token type only, so this happens only after a tree change the module missed. Swap `/ch/40/dyn/mdl` COMP → LA → COMP, `/fx/16/mdl`, a gate, EQ and filter model, and `/ch/40/in/conn/grp` OFF and back, then move faders and switches for a while: the module's values must match an OSC read, and the log must show a "Re-reading" line only right after each swap.
- **Native paste to fewer slots** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): when a paste changes `mdl` and the destination's current model has fewer slots, the module sends the slots it has, asks for the node's definitions with `dd` and sends the other slots in a second write. Assumed that the console's `dd` answer already lists the new model's slots. Copy a channel's dynamics with a model of many slots, paste them over the native connection to a channel whose model has fewer, and check that every slot matches.

New feedback PRs, all drafts:

- **Processing On** ([#349](https://github.com/bitfocus/companion-module-behringer-wing/pull/349)): whether `in/set/$vph` updates when phantom power is switched on the input source. A probe on the test Compact saw `/ch/4/in/set/$vph` events for a local input; not checked through the feedback.
- **Main Assign** ([#353](https://github.com/bitfocus/companion-module-behringer-wing/pull/353)): no check named in the PR; the issue asks that the button follow an assignment changed on the console ([#338](https://github.com/bitfocus/companion-module-behringer-wing/issues/338)).
- **Connection State** ([#354](https://github.com/bitfocus/companion-module-behringer-wing/pull/354)): not checked on a console; the Rack model string is unconfirmed.
- **Strip Audible** ([#357](https://github.com/bitfocus/companion-module-behringer-wing/pull/357)): how `$fdr` follows the strip fader and the DCA. A probe on the test Compact showed `$fdr` is the fader as affected by the DCA, and that a DCA move sends `$fdr` for every member strip.
