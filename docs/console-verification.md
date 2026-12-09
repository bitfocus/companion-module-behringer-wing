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

## Open console checks

These checks are planned or asked for in an issue or PR, and have no result yet.

- **Send OSC argument types** ([#315](https://github.com/bitfocus/companion-module-behringer-wing/pull/315)): float and integer to `/ch/1/fdr`; float `1`, `0` and `-1` to an int parameter such as `/ch/1/mute`; an enum by index as a float; a get with no argument and whether OSC Value shows the reply; the console's reply to a bad set; whether a `/#hash` path gets replies and events under the hash or the plain path. If floats fail on int parameters, Auto must send whole numbers as integers.
- **Set Scribble Light Color**: the choices count from 1 and are sent as `,i`, but the console's colour int counts from 0 (a probe on the test Compact read `,i 0` as colour `"1"`). Set channel 40 to Gray Blue: if Medium Blue appears, the action must send the choice minus 1.
- **FX Tap Tempo** ([#295](https://github.com/bitfocus/companion-module-behringer-wing/pull/295), [#244](https://github.com/bitfocus/companion-module-behringer-wing/issues/244)): load ST-DL, DEL/REV, TAP-DL or TAPE-DL, tap, and listen.
- **EQ band limits** ([#296](https://github.com/bitfocus/companion-module-behringer-wing/pull/296)): the real frequency limits of the main and matrix EQ bands.
- **Set Monitor Level on a Rack** ([#328](https://github.com/bitfocus/companion-module-behringer-wing/pull/328)).
- **Adjust ranges** ([#330](https://github.com/bitfocus/companion-module-behringer-wing/pull/330)): the gain range for remote preamps, and the rule that a fader at -90 dB or lower reads as -oo (a probe on the test Compact showed the text `-oo` at -90 dB and below; the module's handling is unchecked).
- **Monitor PFL dim range** ([#329](https://github.com/bitfocus/companion-module-behringer-wing/pull/329)): a get on `/cfg/mon/1/pfldim` to settle which end of the raw 0..1 range is 0 dB.
- **Send panorama** ([#366](https://github.com/bitfocus/companion-module-behringer-wing/pull/366)): assumed that a send's pan is read-only while its pan link is on (`plink` 1 or 2), because the sends the schema froze read-only match the sends with `plink=1` in the protocol doc's default dump. #366 makes every send pan writable in the Emulator, which this check may overturn. Also what Set Send Panorama does on a linked send.
- **Send Pan Link and Pre Always On** ([#373](https://github.com/bitfocus/companion-module-behringer-wing/issues/373)): assumed that LINK REVERSED is `plink` 2 (the protocol doc and the schema list only 0..1; Sidecar, a separate emulator, uses 2; the schema overlay widens the Emulator's `plink` to 0..2 on this assumption, and the Set Send Pan Link action, Send Pan Link feedback and `_pan_link` variables offer 2 as Linked Reversed). Also whether `pon` toggles with `,i -1` like other 0..1 switches. Assumed that `pon` ("pre always on") keeps a send sending while the channel is muted; also whether it has any effect on POST and GRP sends.
- **Node data** ([#362](https://github.com/bitfocus/companion-module-behringer-wing/pull/362), Copy Strip Settings): assumed that a `name=value,…` string sent to a node such as `/ch/2/eq` sets every value in it, with or without the trailing comma that a `,s *` dump ends with; that a model change (`mdl`) in the same string applies before that model's parameters; and that the console answers on `<node>*` with `OK` or an error.
- **Copy and paste with the selected strip** ([#392](https://github.com/bitfocus/companion-module-behringer-wing/issues/392)): Copy Selected Strip Settings and Paste Strip Settings to Selected send a Get on `/$ctl/$stat/selidx` before they act, on the assumption that the answer already names the strip whose select button was pressed just before. Select channel 3, copy its EQ, select channel 5 at once and paste, and check that channel 5 gets channel 3's EQ.
- **Input sources** ([#363](https://github.com/bitfocus/companion-module-behringer-wing/pull/363), Copy Source Names): assumed that a Dante card's inputs are the Card group (`/io/in/CRD`); that `/io/in/<group>/<n>/name`, `col`, `icon` and `tags` answer Gets like strip values; how long a 48-source copy to two groups takes, and whether the console keeps up with about 96 Gets and 192 Sets at once. The module's models all have 8 Local inputs, while the protocol doc and the schema list 24.
- **Set Source Name, Colour, Icon and Tags** ([#379](https://github.com/bitfocus/companion-module-behringer-wing/issues/379)): assumed that a source colour int counts from 0 like the strip colour probe above, so Set Source Colour sends the choice minus 1 (set AES50 A 1 to Gray Blue and check it is not Medium Blue); what the console does with a name longer than 16 characters or tags longer than 80 (the schema's limits; the module sends them as given); and whether the Source Setup preset's 64 Sets in a row all land. Output groups (`/io/out/<group>/<n>`) have only `grp` and `in` in the protocol doc and the schema, so the module offers no name, colour, icon or tags for outputs; check that the console has none either. The preset relies on Companion running internal while-loop and local-variable actions from a module preset (module API 2.1); not tried in Companion itself.
- **Delay ranges** ([#367](https://github.com/bitfocus/companion-module-behringer-wing/pull/367)): assumed ranges per delay mode: M 0.1–150 m, FT 0.5–500 ft, MS 0.5–500 ms, SMP 16–500 samples; and that a mode change clamps the stored delay into the new range rather than converting or resetting it.
- **Set Send Tap** ([#371](https://github.com/bitfocus/companion-module-behringer-wing/issues/371)): assumed that a Set of the text `PRE`, `POST` or `GRP` on a channel or aux send `mode` switches the tap, that GRP is accepted on every such send (also to a matrix), and that `,i 1`/`,i 0` on a `pre` switch means pre/post.
- **Sends from several sources** ([#372](https://github.com/bitfocus/companion-module-behringer-wing/issues/372)): one press sends up to 68 Sets (every channel, aux, bus and main to a matrix) back to back with no pause, and a level or pan with a fade time sends that many per fade step; assumed the console takes them all without dropping any (see #368). Self-sends such as Bus 1 → Bus 1 are skipped on the assumption that the console has no use for `/bus/N/send/N`, although the schema lists it.
- **Route Outputs** ([#381](https://github.com/bitfocus/companion-module-behringer-wing/issues/381)): assumed that an output's `in` counts each side of a stereo source, so Bus 1 L/R are 1 and 2, Main 1–4 are 1–8, Matrix 1–8 are 1–16, FX Send 1–32 and Monitor 1–4, as the protocol doc's `/io/in/$BUS` (1..32), `$MAIN` (1..8), `$MTX` (1..16), `$SEND` (1..32) and `$MON` (1..4) nodes suggest; that a Set of the text `A`, `BUS`, `OFF` etc. on `grp` switches the group; that `in` stays as it was when `grp` is set to OFF; that the Rack and Full have the Compact's output counts (Local 8, Aux 8, AES/EBU 2, Recorder 4); and that the console takes up to 192 Sets in one burst (two groups of 48, `grp` and `in` each) without dropping any (see #368). The sweep for #394 found that an OSC Get's int of `/io/out/*/in` (min 1) is the native value minus 1; if an OSC `,i` Set is offset the same way, Route Outputs sends source n and the console routes n+1, over OSC too. In native mode the port adds the minimum to the OSC int, so the routing integration tests are skipped there. Route AES50 A 1 to Local 1 over OSC and over the native connection, and read back which source the desk shows for each.
- **Input connection number**: `in/conn/in` read back 24 from our Emulator and 23 from Sidecar after the same Set; which one the console gives is unchecked.
- **Request chunk and interval limits** ([#368](https://github.com/bitfocus/companion-module-behringer-wing/issues/368)): the startup Variable Request Chunk (500) and Wait Time (100 ms) defaults are not measured, nor the Set rate the console takes without drops.
- **Bus, main and matrix dynamics slots** (native protocol, #394): the Emulator gives `/bus`, `/main` and `/mtx` dynamics the slots `/ch/40/dyn` has per model, on the assumption that their model list (the same 32 models) brings the same slots. Load a few models on `/bus/1/dyn` and compare a `dd` with `/ch/40/dyn`'s.
- **Model swap and headamp nodes** (native protocol, #394): the Emulator assumes that gate, EQ, filter and insert swaps send the same `mdl` + all-slots burst as a dynamics swap, that the burst always lists float slots first, that a native client which sets `mdl` itself gets neither the `mdl` echo nor the burst, and that a user button's `mode` change sends no burst. It also assumes `$g` and `$vph` exist for every `grp` but OFF. Swap `/ch/1/gate/mdl` and `/ch/1/eq/mdl` over OSC and natively and note what a native listener and the setter get.
- **Scene list over native** (native protocol, #394): in native mode the scene choices come from the enum items of `/$ctl/lib/$scenes` in a `dd` of `/$ctl/lib`, at connect and when a scene recall action is placed. Assumed that a fresh `dd` follows the library at once. Store a new scene, `dd` `/$ctl/lib` and check that `$scenes` lists it; also whether the console sends anything natively when the library changes.
- **Paths in the schema but not in the module**: aux delay, bus `$name` and `$col`, the bus EQ low and high bands.
- **Custom Control buttons** ([#314](https://github.com/bitfocus/companion-module-behringer-wing/pull/314), [#19](https://github.com/bitfocus/companion-module-behringer-wing/issues/19)): checks C1–C4, C10 and C12 of the surface research (do native connections carry presses, and in what form; the Rack's model string).
- **Live Run tool**: how reliably an OSC set reaches the subscription holder as a `$` event (at least 50 sets per path), whether a native TCP connection can observe, and whether a native, blob or node set produces a plain-path event. These decide how the tool detects another client and tests feedbacks.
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
- **Node Map cache** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): on reconnect the module reads `/$syscfg/$firmware` and `/$syscfg/$serial` by name and skips the walk when it has a map for them. It assumes that a read by name answers like a read by id (`d7 <id> <value> de`), and that the root read returns exactly one value for every leaf the walk found, since a cached map is used only when the counts match, and that every value comes in the token type of its definition, since a value of another type also makes it walk. Reconnect to the Compact twice and check the log for "from the cache". Then unplug, swap `/ch/40/dyn/mdl` 9000C → RED3 (as many slots), plug back in, and check that the log shows a walk. Also whether a firmware can keep every id but change a node's type or range, which the counts would not catch. A swap between COMP and EXP keeps every id and value type (only `hld` goes from linf to logf, both floats), so the cache check misses such a swap while the module is away; `dd` `/ch/40/dyn` with COMP and with EXP and check that `hld` is the only difference.
- **Native custom OSC** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode Send OSC of `name=value` text to a node sets each leaf on its own, `mdl` first. It assumes each value text converts as an OSC set of that leaf would, including `1k20`, `-oo` and enum items. Send `/ch/40/eq` the text of an OSC `/ch/39/eq *` dump over the native connection, and check that channel 40's EQ matches channel 39's.
- **Native read after a set** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode Adjust OSC Value and Read OSC Value wait up to 1 s for the replies to the requests already sent before they read the Console Mirror. Assumed that a float set's read-back arrives within that second, so the read sees the value the console snapped to. Adjust `/ch/40/dyn/att` over the native connection, then Undo, and check that the value returns to where it was.
- **Native tree refresh** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): the module re-reads a node's definitions when one of its values arrives in another token type than its definition (a float for an int, an int for a string enum). It assumes the console sends each leaf in one token type only, so this happens only after a tree change the module missed. Swap `/ch/40/dyn/mdl` COMP → LA → COMP, `/fx/16/mdl`, a gate, EQ and filter model, and `/ch/40/in/conn/grp` OFF and back, then move faders and switches for a while: the module's values must match an OSC read, and the log must show a "Re-reading" line only right after each swap.
- **Native paste to fewer slots** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): when a paste changes `mdl` and the destination's current model has fewer slots, the module sends the slots it has, asks for the node's definitions with `dd` and sends the other slots in a second write. Assumed that the console's `dd` answer already lists the new model's slots. Copy a channel's dynamics with a model of many slots, paste them over the native connection to a channel whose model has fewer, and check that every slot matches.
- **Meters on the Native Connection** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): in native mode the Meter Stream shares the native connection. A change of the metered strips binds a new UDP socket and sends a new port declaration and meter request on the same connection, on the assumption that the console then moves the report to the re-declared port, so no packet of the old layout reaches the new socket. With WING Edit connected, run meters and values over one connection for 10 minutes, check that the console lists one connection for the module, and add a meter feedback for another strip and check that meters keep streaming.
- **Protocol option in Companion** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): with Protocol set to Native, the config hides Fetch variables on startup, Variable Request Chunk, Variable Request Wait Time, Subscription Interval and the four OSC Forwarding fields through an `isVisibleExpression` of `$(options:protocol) != 'native'`. That string comparison is untested in a real Companion. In Companion's config page, switch Protocol between OSC and Native (with advanced options shown) and check that these fields hide and show.
- **Native walk size and time** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): at connect the module walks the native tree before it is ready, within 30 s. The walk on the WING Compact on FW 3.1.1 is assumed to find 36,619 definitions and 30,640 leaves in about 3 s, like the capture. Connect to the Compact and note the log line "Node Map: N definitions, M leaves, built in X ms"; do the same on a Rack or Full and on another firmware, and note whether the counts or the time differ.
- **Send pan read-only flags** ([#394](https://github.com/bitfocus/companion-module-behringer-wing/issues/394)): the Node Map takes the read-only flag of `/ch/N/send/*/pan` from the walk and keeps it, so the module refuses a native pan set on a send the walk found read-only. The flag seems to depend on the send's `plink`. Read a send's pan definition with `dd` with its link on and off, check whether the flag changes, and whether the console refuses a native pan set while the link is on.

New feedback PRs, all drafts:

- **Processing On** ([#349](https://github.com/bitfocus/companion-module-behringer-wing/pull/349)): whether `in/set/$vph` updates when phantom power is switched on the input source. A probe on the test Compact saw `/ch/4/in/set/$vph` events for a local input; not checked through the feedback.
- **Strip Selected** ([#350](https://github.com/bitfocus/companion-module-behringer-wing/pull/350)): that get replies are 1-based and pushed events 0-based. A probe on the test Compact found the get's int one lower than the set for `selidx`; pushed events were not checked.
- **At unity and At -oo** ([#351](https://github.com/bitfocus/companion-module-behringer-wing/pull/351)): no check named in the PR; "at unity" should allow for the console's rounding ([#336](https://github.com/bitfocus/companion-module-behringer-wing/issues/336)).
- **Send Tap** ([#352](https://github.com/bitfocus/companion-module-behringer-wing/pull/352)): the per-main pre path and the PRE/POST/GRP text values. A node dump of channel 40 on the test Compact showed `main/N/pre` and send `mode` values PRE, POST and GRP; the feedback was not tried.
- **Main Assign** ([#353](https://github.com/bitfocus/companion-module-behringer-wing/pull/353)): no check named in the PR; the issue asks that the button follow an assignment changed on the console ([#338](https://github.com/bitfocus/companion-module-behringer-wing/issues/338)).
- **Connection State** ([#354](https://github.com/bitfocus/companion-module-behringer-wing/pull/354)): not checked on a console; the Rack model string is unconfirmed.
- **Changed Since Stored** ([#355](https://github.com/bitfocus/companion-module-behringer-wing/pull/355)): the 0.05 dB tolerance for gain.
- **Fade Running** ([#356](https://github.com/bitfocus/companion-module-behringer-wing/pull/356)): no check named in the PR; the feedback tracks the module's own fades.
- **Strip Audible** ([#357](https://github.com/bitfocus/companion-module-behringer-wing/pull/357)): how `$fdr` follows the strip fader and the DCA. A probe on the test Compact showed `$fdr` is the fader as affected by the DCA, and that a DCA move sends `$fdr` for every member strip.
