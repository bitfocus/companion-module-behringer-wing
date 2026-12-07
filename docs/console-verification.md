# Console verification

This file records which actions and feedbacks have been checked on a real WING, and which have not. Last updated: 2026-12-07.

## What counts as verified

A row is **Verified** when someone pressed the action through this module on a real console and saw the result: on the console, or read back over OSC. For a feedback, the button followed a change on a real console. Unit tests, integration tests and checks against the WING Emulator do not count.

- **Verified**: a console check showed the expected result.
- **Partly**: a console check confirmed part of it, for example the path or the value format with a plain OSC probe, but nobody pressed the action through the module.
- **Not verified**: no console check is known.
- **Known issue**: a console check showed a fault, and no later check shows the fix working.

A variant is an option choice that sends a different path or value: the strip type, on/off against toggle, with or without a fade, or the send destination type. Variants that send the same path with a different number share a row.

**Tested consoles** lists the WING models (Full, Compact, Rack) a check ran on. **Latest firmware** is the newest firmware a check ran on.

## How to update a row

After a check on a real console, set the Status, add the model to Tested consoles if it is missing, and raise Latest firmware if the console ran a newer one. Add a row if the variant is missing.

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
| WLive: Set Auto Input  |                                | Not verified |                 |                 |
| WLive: Set Auto Play   |                                | Not verified |                 |                 |
| WLive: Set Auto Record |                                | Not verified |                 |                 |
| WLive: Set Auto Stop   |                                | Not verified |                 |                 |
| WLive: Set Link        |                                | Not verified |                 |                 |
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
| Set Send Level                   | Main to matrix                      | Not verified |                 |                 |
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
| Set Solo                         | On/off                              | Not verified |                 |                 |
| Set Solo                         | Toggle                              | Not verified |                 |                 |
| Clear Solo                       |                                     | Not verified |                 |                 |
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

| Action                     | Variant           | Status       | Tested consoles | Latest firmware |
| -------------------------- | ----------------- | ------------ | --------------- | --------------- |
| Set Solo Dim               | Not stated        | Verified     | Rack            | unknown         |
| Set Solo LR Swap           | Not stated        | Verified     | Rack            | unknown         |
| Set Solo Mono              | Not stated        | Verified     | Rack            | unknown         |
| Set Solo Mute              | On/off, toggle    | Not verified |                 |                 |
| Set Monitor Source Level   |                   | Not verified |                 |                 |
| Set Monitor PFL Dim        |                   | Not verified |                 |                 |
| Set Monitor Level          | Rack only         | Not verified |                 |                 |
| Talkback On                | Toggle            | Verified     | Rack            | unknown         |
| Talkback On                | On/off            | Not verified |                 |                 |
| Talkback Mode              |                   | Not verified |                 |                 |
| Talkback Monitor Dim       |                   | Not verified |                 |                 |
| Talkback Bus Dim           |                   | Not verified |                 |                 |
| Talkback Assign            | Bus, matrix, main | Not verified |                 |                 |
| Talkback Assign            | Toggle            | Not verified |                 |                 |
| Talkback Individual Levels |                   | Not verified |                 |                 |

### Control

| Action                 | Variant                        | Status       | Tested consoles | Latest firmware |
| ---------------------- | ------------------------------ | ------------ | --------------- | --------------- |
| Recall Scene by Name   |                                | Not verified |                 |                 |
| Recall Scene by Number |                                | Not verified |                 |                 |
| Send Library Action    |                                | Not verified |                 |                 |
| Set GPIO Mode          |                                | Not verified |                 |                 |
| Set GPIO State         | On/off, toggle                 | Not verified |                 |                 |
| Save                   |                                | Not verified |                 |                 |
| Set SOF                | Strip, toggle                  | Not verified |                 |                 |
| Set Selected           |                                | Not verified |                 |                 |
| Set Light Intensities  | Lights Bright and Dark presets | Verified     | Compact         | 3.1.1           |
| Set Light Intensities  | Other values, with fade        | Not verified |                 |                 |

### FX

| Action       | Variant | Status | Tested consoles | Latest firmware |
| ------------ | ------- | ------ | --------------- | --------------- |
| FX Tap Tempo |         | Partly | Compact         | 3.1.1           |

### IO

| Action              | Variant   | Status   | Tested consoles | Latest firmware |
| ------------------- | --------- | -------- | --------------- | --------------- |
| Set Global Main/Alt | Main, Alt | Verified | Compact, Rack   | 3.1             |
| Set Global Main/Alt | Toggle    | Verified | Compact         | 3.1             |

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
| USB: Set Repeat      |            | Not verified |                 |                 |

## Feedbacks

### Cards

| Feedback             | Variant | Status       | Tested consoles | Latest firmware |
| -------------------- | ------- | ------------ | --------------- | --------------- |
| WLive SD State       |         | Not verified |                 |                 |
| WLive Playback State |         | Not verified |                 |                 |

### Common

| Feedback             | Variant                                  | Status       | Tested consoles | Latest firmware |
| -------------------- | ---------------------------------------- | ------------ | --------------- | --------------- |
| Mute                 | Channel, own mute changed on the console | Verified     | Compact         | 3.1.1           |
| Mute                 | Include DCA and mute group mutes         | Partly       | Compact         | 3.1.1           |
| Mute                 | Bus, matrix, DCA                         | Verified     | Compact         | 3.1.1           |
| Mute                 | Aux, main, mute group                    | Not verified |                 |                 |
| Mute                 | Change made by another OSC client        | Not verified |                 |                 |
| Send Mute            |                                          | Verified     | Compact         | 3.1.1           |
| Fader Level          | Strip                                    | Verified     | Compact         | 3.1.1           |
| Fader Level          | Matrix direct input                      | Verified     | Compact         | 3.1.1           |
| Fader Level          | Monitor                                  | Not verified |                 |                 |
| Fader Level          | At unity, at -oo                         | Verified     | Compact         | 3.1.1           |
| Send Level           |                                          | Verified     | Compact         | 3.1.1           |
| Solo                 |                                          | Not verified |                 |                 |
| Insert On            | Pre insert                               | Verified     | Compact         | 3.1.1           |
| Insert On            | Post insert                              | Verified     | Compact         | 3.1.1           |
| Send Tap             |                                          | Verified     | Compact         | 3.1.1           |
| Send Pan Link        |                                          | Verified     | Compact         | 3.1.1           |
| Send Pre Always On   |                                          | Verified     | Compact         | 3.1.1           |
| Fade Running         | Fader, send                              | Verified     | Compact         | 3.1.1           |
| Changed Since Stored | Fader                                    | Verified     | Compact         | 3.1.1           |
| Changed Since Stored | Gain, OSC                                | Not verified |                 |                 |

### Configuration

| Feedback        | Variant           | Status       | Tested consoles | Latest firmware |
| --------------- | ----------------- | ------------ | --------------- | --------------- |
| Solo Dim        |                   | Not verified |                 |                 |
| Solo Mono       |                   | Not verified |                 |                 |
| Solo LR Swap    |                   | Not verified |                 |                 |
| Talkback        |                   | Not verified |                 |                 |
| Talkback Assign | Bus, matrix, main | Not verified |                 |                 |

### Control

| Feedback       | Variant | Status       | Tested consoles | Latest firmware |
| -------------- | ------- | ------------ | --------------- | --------------- |
| GPIO State     |         | Not verified |                 |                 |
| Active Scene   |         | Not verified |                 |                 |
| SOF Active     |         | Partly       | unknown         | unknown         |
| Strip Selected |         | Verified     | Compact         | 3.1.1           |

### FX

| Feedback | Variant | Status       | Tested consoles | Latest firmware |
| -------- | ------- | ------------ | --------------- | --------------- |
| FX Tempo |         | Not verified |                 |                 |

### IO

| Feedback        | Variant | Status       | Tested consoles | Latest firmware |
| --------------- | ------- | ------------ | --------------- | --------------- |
| Global Main/Alt |         | Not verified |                 |                 |
| AES Status      |         | Partly       | Full/Compact    | unknown         |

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
