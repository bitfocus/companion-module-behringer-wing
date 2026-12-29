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

The feedback console runs update the feedback rows themselves. `WING_HOST=<console address> WING_TIERS=disruptive yarn test:console` makes each change the runner can make itself, checks the feedback, its variable and the log, then undoes the change and checks again. The change comes from a second OSC client where the module hears it, such as a mute of Bus 16, and otherwise over the native protocol, as WING Edit makes it. `WING_TIERS=scene` adds the Active Scene case, which recalls another scene and back and so loses unsaved changes on the console. `WING_HOST=<console address> yarn test:console:guided` prompts a person for the rest, one change at a time, and waits without a time limit until the module receives it. The terminal shows only the finished cases and the current prompt; press `s` to skip a case, or create the file `.scratch/console-runs/guided-skip`. Disable the WING connection in Companion for both runs. A row whose checks all passed becomes Verified, a row with a failed check a Known issue; a run against the Emulator changes no row. `WING_ONLY=<part of a case name>` picks cases. `WING_PROTOCOL=native` runs the module under test over the native protocol (TCP 2222) instead of OSC (the default, `osc`); readback and the runner's own client stay on OSC, the cases that check the module's OSC traffic are skipped, the run report names the protocol in its file name and header, and the run changes no row. The run report in `.scratch/console-runs/` lists every check and the changed rows; review the diff of this file before committing it.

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
| Set Monitor Level          | Speakers     | Not verified |                 |                 |
| Adjust Monitor Level       | Speakers     | Not verified |                 |                 |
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
