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

| Action                    | Variant      | Status       | Tested consoles | Latest firmware |
| ------------------------- | ------------ | ------------ | --------------- | --------------- |
| Set Channel EQ Model      | Mach EQ4     | Partly       | Compact         | 3.1.1           |
| Set Channel EQ Model      | Other models | Not verified |                 |                 |
| Set Channel Filter Model  |              | Not verified |                 |                 |
| Set Channel Process Order |              | Not verified |                 |                 |

### Common

| Action                           | Variant                              | Status       | Tested consoles | Latest firmware |
| -------------------------------- | ------------------------------------ | ------------ | --------------- | --------------- |
| Set Mute                         | Strip type not stated                | Verified     | Rack            | 3.1             |
| Set Mute                         | Channel, mute/unmute                 | Not verified |                 |                 |
| Set Mute                         | Channel, toggle                      | Verified     | Compact         | 3.1.1           |
| Set Mute                         | Aux, bus, matrix, main               | Not verified |                 |                 |
| Set Mute                         | DCA                                  | Not verified |                 |                 |
| Set Mute                         | Mute group                           | Known issue  | Compact         | unknown         |
| Set Level                        | Strip type not stated                | Verified     | Rack            | 3.1             |
| Set Level                        | Channel, no fade                     | Not verified |                 |                 |
| Set Level                        | Channel, with fade                   | Not verified |                 |                 |
| Set Level                        | Aux, bus, matrix, main               | Not verified |                 |                 |
| Set Level                        | DCA                                  | Not verified |                 |                 |
| Store Level                      |                                      | Not verified |                 |                 |
| Restore Level                    | No fade, with fade                   | Not verified |                 |                 |
| Adjust Fader Level               | No fade, with fade                   | Not verified |                 |                 |
| Undo Level Adjust                |                                      | Not verified |                 |                 |
| Set Gain                         | Channel                              | Known issue  | Rack            | 3.1             |
| Set Gain                         | Aux                                  | Not verified |                 |                 |
| Store Gain                       |                                      | Not verified |                 |                 |
| Restore Gain                     |                                      | Not verified |                 |                 |
| Adjust Gain                      |                                      | Not verified |                 |                 |
| Undo Gain Adjust                 |                                      | Not verified |                 |                 |
| Set Panorama                     | Channel, no fade, with fade          | Not verified |                 |                 |
| Set Panorama                     | Aux, bus, matrix, main               | Not verified |                 |                 |
| Store Panorama                   |                                      | Not verified |                 |                 |
| Restore Panorama                 |                                      | Not verified |                 |                 |
| Adjust Panorama                  |                                      | Not verified |                 |                 |
| Undo Panorama Adjust             |                                      | Not verified |                 |                 |
| Set Send Level                   | Channel or aux to bus                | Not verified |                 |                 |
| Set Send Level                   | Channel or aux to matrix             | Not verified |                 |                 |
| Set Send Level                   | Channel or aux to main               | Not verified |                 |                 |
| Set Send Level                   | Bus to bus, matrix or main           | Not verified |                 |                 |
| Set Send Level                   | Main to matrix                       | Not verified |                 |                 |
| Store Send Level                 |                                      | Not verified |                 |                 |
| Restore Send Level               |                                      | Not verified |                 |                 |
| Adjust Send Level                | Up from -oo                          | Known issue  | Compact         | unknown         |
| Adjust Send Level                | Other levels                         | Not verified |                 |                 |
| Undo Send Level Adjust           |                                      | Not verified |                 |                 |
| Set Send Panorama                | Channel or aux to bus                | Not verified |                 |                 |
| Set Send Panorama                | Channel or aux to matrix             | Not verified |                 |                 |
| Store Send Panorama              |                                      | Not verified |                 |                 |
| Restore Send Panorama            |                                      | Not verified |                 |                 |
| Adjust Send Panorama             |                                      | Not verified |                 |                 |
| Undo Send Panorama Adjust        |                                      | Not verified |                 |                 |
| Set Send Mute                    | Source and destination not stated    | Verified     | Rack            | unknown         |
| Set Send Mute                    | Channel or aux to bus, mute/unmute   | Not verified |                 |                 |
| Set Send Mute                    | Toggle                               | Not verified |                 |                 |
| Set Send Mute                    | To matrix, to main                   | Not verified |                 |                 |
| Set Send Mute                    | Bus or main source                   | Not verified |                 |                 |
| Set Send Tap                     | Channel or aux to bus or matrix      | Not verified |                 |                 |
| Set Send Tap                     | Other sends (pre switch)             | Not verified |                 |                 |
| Set Solo                         | Strip type not stated                | Verified     | Rack            | 3.1             |
| Set Solo                         | On/off                               | Not verified |                 |                 |
| Set Solo                         | Toggle                               | Not verified |                 |                 |
| Clear Solo                       |                                      | Not verified |                 |                 |
| Set Name                         | Channel, aux, bus, DCA, matrix, main | Not verified |                 |                 |
| Set Name                         | On a WING Rack                       | Known issue  | Rack            | 3.1             |
| Set Name                         | Mute group                           | Not verified |                 |                 |
| Set Scribble Light               | On/off, toggle                       | Not verified |                 |                 |
| Set Scribble Light Color         | Any strip                            | Not verified |                 |                 |
| Set Scribble Light Color         | On a WING Rack                       | Known issue  | Rack            | 3.1             |
| Set Channel Icon                 |                                      | Not verified |                 |                 |
| Set Channel/Aux Main Connection  |                                      | Not verified |                 |                 |
| Set Channel/Aux Alt Connection   |                                      | Not verified |                 |                 |
| Set Auto Source Switch           | On/off, toggle                       | Not verified |                 |                 |
| Set Channel/Aux Main/Alt         | Main/alt, toggle                     | Not verified |                 |                 |
| Set Delay                        | Channel                              | Not verified |                 |                 |
| Set Delay                        | Bus, matrix, main                    | Not verified |                 |                 |
| Set Delay Mode                   | Channel                              | Not verified |                 |                 |
| Set Delay Mode                   | Bus, matrix, main                    | Not verified |                 |                 |
| Set Gate On                      | On/off, toggle                       | Not verified |                 |                 |
| Set EQ On                        | On/off, toggle                       | Not verified |                 |                 |
| Copy Strip Settings              | Channel to channel, EQ and dynamics  | Verified     | Compact         | 3.1.1           |
| Copy Selected Strip Settings     | Channel, EQ                          | Not verified |                 |                 |
| Paste Strip Settings to Selected | Channel to channel, EQ               | Not verified |                 |                 |
| Set Dynamics On                  | On/off, toggle                       | Not verified |                 |                 |
| Set EQ Band                      | Channel or aux                       | Partly       | Compact         | 3.1.1           |
| Set EQ Band                      | Bus, matrix, main                    | Partly       | Compact         | 3.1.1           |
| Adjust EQ Band                   | Gain, frequency, Q                   | Not verified |                 |                 |
| Set Insert On                    | Pre insert                           | Not verified |                 |                 |
| Set Insert On                    | Post insert                          | Not verified |                 |                 |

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

| Action                             | Variant        | Status       | Tested consoles | Latest firmware |
| ---------------------------------- | -------------- | ------------ | --------------- | --------------- |
| Set Direct Input Level             |                | Not verified |                 |                 |
| Store Direct Input Level           |                | Not verified |                 |                 |
| Recall Direct Input Level          |                | Not verified |                 |                 |
| Adjust Direct Input Level          |                | Not verified |                 |                 |
| Undo Direct Input Level Adjustment |                | Not verified |                 |                 |
| Set Direct Input Mute              | On/off, toggle | Not verified |                 |                 |
| Set Direct Input Source            |                | Not verified |                 |                 |
| Invert Direct Input                |                | Not verified |                 |                 |

### OSC

| Action            | Variant            | Status       | Tested consoles | Latest firmware |
| ----------------- | ------------------ | ------------ | --------------- | --------------- |
| Send OSC          | None (get)         | Not verified |                 |                 |
| Send OSC          | Auto               | Not verified |                 |                 |
| Send OSC          | Integer            | Not verified |                 |                 |
| Send OSC          | Float              | Not verified |                 |                 |
| Send OSC          | String             | Not verified |                 |                 |
| Read OSC Value    |                    | Not verified |                 |                 |
| Set OSC Value     | No fade, with fade | Not verified |                 |                 |
| Adjust OSC Value  |                    | Not verified |                 |                 |
| Undo OSC Adjust   |                    | Not verified |                 |                 |
| Store OSC Value   |                    | Not verified |                 |                 |
| Restore OSC Value | No fade, with fade | Not verified |                 |                 |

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

| Feedback    | Variant                                  | Status       | Tested consoles | Latest firmware |
| ----------- | ---------------------------------------- | ------------ | --------------- | --------------- |
| Mute        | Channel, own mute changed on the console | Verified     | Compact         | 3.1.1           |
| Mute        | Include DCA and mute group mutes         | Partly       | Compact         | 3.1.1           |
| Mute        | Aux, bus, matrix, main, DCA, mute group  | Not verified |                 |                 |
| Mute        | Change made by another OSC client        | Not verified |                 |                 |
| Send Mute   |                                          | Known issue  | Compact         | 3.1             |
| Fader Level | Strip                                    | Not verified |                 |                 |
| Fader Level | Matrix direct input, monitor             | Not verified |                 |                 |
| Send Level  |                                          | Not verified |                 |                 |
| Solo        |                                          | Not verified |                 |                 |
| Insert On   | Pre insert                               | Not verified |                 |                 |
| Insert On   | Post insert                              | Not verified |                 |                 |

### Configuration

| Feedback        | Variant           | Status       | Tested consoles | Latest firmware |
| --------------- | ----------------- | ------------ | --------------- | --------------- |
| Solo Dim        |                   | Not verified |                 |                 |
| Solo Mono       |                   | Not verified |                 |                 |
| Solo LR Swap    |                   | Not verified |                 |                 |
| Talkback        |                   | Not verified |                 |                 |
| Talkback Assign | Bus, matrix, main | Not verified |                 |                 |

### Control

| Feedback     | Variant | Status       | Tested consoles | Latest firmware |
| ------------ | ------- | ------------ | --------------- | --------------- |
| GPIO State   |         | Not verified |                 |                 |
| Active Scene |         | Not verified |                 |                 |
| SOF Active   |         | Partly       | unknown         | unknown         |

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
| OSC Value Matches | Number, text  | Not verified |                 |                 |
| OSC Value         |               | Not verified |                 |                 |
| OSC Value Matches | `/#hash` path | Not verified |                 |                 |

### USB Player

| Feedback           | Variant | Status       | Tested consoles | Latest firmware |
| ------------------ | ------- | ------------ | --------------- | --------------- |
| USB Recorder State |         | Not verified |                 |                 |
| USB Player State   |         | Not verified |                 |                 |
