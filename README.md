# companion-module-behringer-wing

See also HELP.md and LICENSE

# Changelog

## 3.0.0-alpha.3

This is the release previously published as 2.4.0-alpha.1 and 2.4.0-alpha.2. It is now 3.0.0, because the module requires Companion 5.0 or newer. The list covers all changes since 2.3.1.

### Breaking

- Requires Companion 5.0 or newer (module API v2.1, `@companion-module/base` ~2.1.3)
- The "Use Variables" checkboxes and their separate variable text fields were removed. Every option can now be switched to expression mode in Companion to use variables or expressions instead. Existing actions and feedbacks are converted by an upgrade script
- The percentage mode of "Adjust Fader Level" and "Adjust Direct Input Level" was removed. Existing percentage adjustments are converted to the equivalent dB value (percent / 100), which is how they were applied before
- Number options that used to be text fields are now number fields. Existing values and variables are converted automatically
- Removed the "Debug Mode" configuration option. Use Companion's log level to see debug output instead
- Removed the "Status Poll Rate" configuration option. It has had no effect since v2.2.4: the scene list for "Recall Scene by Name" is fetched once per connection, and the USB player state arrives as console events
- Removed "Set Channel EQ Parameter", which never set a band value. It only set the channel's EQ model, so existing actions are converted to "Set Channel EQ Model" by an upgrade script and keep doing just that. Use "Set EQ Band" to set a band's gain, frequency or Q (#250)
- "Send Command", "Send Command with Number" and "Send Command with String" are replaced by "Send OSC" in the new OSC category. It sends a path with no argument (a get), or with an Auto, Integer, Float or String argument. Auto sends numbers as floats, so values like `-3.5` dB are no longer cut to integers. Existing actions are converted by an upgrade script and send exactly what they sent before

### Added

- "Strip Look" feedback gives a button the colour and name of a channel, aux, bus, matrix, main or DCA, and follows changes on the console. It can apply the colour, the name or both, and picks black or white text to stay readable, which you can turn off to keep the button's own text colour (#333)
- "Fader Level" and "Send Level" feedbacks are true when a fader or send is above, below or at a level in dB (#205)
- "Fade Running" feedback is true while a fade started by this module (a level with a fade time) is still running on a fader or send, or on any target, so a button can show it is busy (#341)
- "Fader Level" and "Send Level" feedbacks can test "At unity (0 dB)" and "At -oo" without entering a level. At unity allows 0.05 dB for the console's rounding (#336)
- "Console Port" advanced option, to connect to the WING Emulator instead of a console
- Status variables `last_msg_received_timestamp`, `last_msg_path` and `last_msg_value` for the last message received from the console
- Effective level variables (`ch1_effective_level`, and the same for auxes, buses, matrices and mains) hold a strip's level as affected by DCAs and, for a linked main, by Main Link. The `_level` variables hold the fader position
- Dropdowns list their valid values when switched to expression mode. Numbered ids are shortened to ranges (e.g. `/ch/1 to /ch/40`)
- Variables `chN_phantom` and `auxN_phantom` show whether phantom power (48 V) is on (`1`) or off (`0`) for a channel's or aux's input (#234)
- "Include DCA and mute group mutes" option on the "Mute" feedback, so a strip also counts as muted while a DCA or mute group mutes it (#285)
- "Set EQ Band" and "Adjust EQ Band" actions set or adjust the gain, frequency or Q of a WING EQ band on channels, auxes, buses, matrices and mains. Frequency adjusts in octaves, so a rotary encoder can sweep e.g. a matrix low-pass or high-pass. Mains, matrices and buses have no separate low-cut/high-cut filter; their low and high EQ bands do that job (#250)
- "FX Tap Tempo" action sets the delay time of an FX slot from the interval between button presses, averaged over the last four presses. Works with the Stereo Delay, Ultratap Delay, Tape Delay and Delay/Reverb models. The "FX Tempo" feedback blinks in the slot's delay time, and an FX preset per slot combines both on one button (#244)
- "Main Assign" feedback is true while a channel, aux or bus is assigned to a chosen main (#338)
- "Strip Audible" feedback is true while a channel, aux or bus can be heard on a chosen main: not muted directly or by a DCA or mute group, fader above -oo (also after its DCAs) and assigned to the main. An option inverts it to show why a strip is silent (#342)
- "Variable groups to skip" advanced option to skip groups of variables, such as sends, talkback assigns or WING Live cards. Skipped groups are not created or fetched, which makes the variable list faster and reduces traffic with the console. No group is skipped by default, so existing connections keep all variables (#204)
- "OSC Value Matches" and "OSC Value" feedbacks react to the value at any console path: compare it to a number or text, or use it in expressions. "Read OSC Value" action gets the value at a path and returns it as the action result, e.g. for a custom variable. See "OSC" in the help
- "Set OSC Value", "Adjust OSC Value", "Undo OSC Adjust", "Store OSC Value" and "Restore OSC Value" actions set, adjust, store and restore the number at any console path, with optional fades. They share their stored values and undo with the dedicated actions, so Store OSC Value on `/ch/1/fdr` can be restored by Restore Level on Ch 1. Numbers only, no clamping. See "OSC" in the help
- "Send Tap" feedback is true when a send is tapped pre or post fader or, for channel and aux sends to buses and matrices, from the group (#337)
- "Set Send Tap" action sets where a send picks up its signal: Pre, Post or Group on channel and aux sends to buses and matrices and pre or post on every other send. A tap the send doesn't have logs a warning and sends nothing (#371)
- "Set Send Pan Link" action and "Send Pan Link" feedback set and show whether a channel or aux send to a bus or matrix has its own pan (Off), follows the strip's pan (Linked) or follows it mirrored (Linked Reversed). "Set Send Pre Always On" action and "Send Pre Always On" feedback do the same for the send's pre always on switch. Both actions take one or more sources. Variables such as `ch1_bus2_pan_link` (0 off, 1 linked, 2 linked reversed) and `ch1_bus2_pre_always_on` hold both (#373)
- "Processing On" feedback is true while a strip's gate, dynamics, EQ, low cut, high cut, phase invert or 48 V phantom power is on. Gate, low cut and high cut exist on channels only, 48 V on channels and auxes (following the strip's input source). A process the strip doesn't have reads as false and logs a warning (#334)
- "Changed Since Stored" feedback is true when a level, gain or OSC Value has moved away from what its Store action saved, so a button shows that Restore would change something. It is false while nothing is stored and after Restore (#340)
- "Strip Selected" feedback is true while the chosen channel, aux, bus, main or matrix is the strip selected on the console, so a row of "Set Selected" buttons shows the current selection (#335)
- "Copy Source Names" action copies the names, and optionally the colours, icons and tags, of a range of input sources to one or more other source groups, e.g. AES50 A 1–48 to USB and Expansion Card (Dante) 1–48. See "Copy Source Names" in the help
- "Copy Source Names" can put a prefix and a postfix around each copied name, e.g. `USB ` + `Kick`. A name longer than the 16 characters a source name holds is cut at the end
- "Connection State" feedback shows whether the module is connected, still connecting or timed out, or connected to a console of another model than the configured one. The model comes from the console's own identity reply
- "Copy Strip Settings" action copies the EQ, dynamics, gate and filter of a strip, any combination of them and with their models, to other strips of the same type
- The Emulator answers node data: `,s *` on a node returns its settings as one `name=value` string, and a `name=value` string sent to a node sets several parameters at once
- "Set Send Level", "Set Send Panorama", "Set Send Mute" and "Set Send Tap" take one or more sources in From, so one press sets e.g. all channels to Bus 3 post-fader. Sources that can't send to the destination are skipped with one warning, and the rest are still set. Existing actions are converted to a one-source list by an upgrade script. In expression mode, From takes a list or comma-separated text such as `/ch/1,/ch/2` (#372)

### Changed

- Existing "Send Mute" feedbacks are switched between Mute and Unmute by an upgrade script, so buttons keep showing the same state after the Send Mute fix (#227)
- The send actions (Set/Store/Restore/Adjust/Undo Send Level, Set Send Mute) and the Send Mute feedback have a single "To" dropdown that lists Buses, Mains and Matrices. Main sources can only send to Matrices: any other destination does nothing and logs a warning. Existing actions and feedbacks are converted by an upgrade script
- Presets are grouped by section (Mute, Solo, Sends on Fader, Boost & Center, Control) and strip type. Channel presets are plain presets, one per strip, so buttons made from them use normal dropdowns and the selected strip can be changed directly
- The module runs on Node 26 (Companion module runtime `node26`)
- The module manifest lists WING, WING Compact and WING Rack as products, with keywords and a longer description
- `companion/HELP.md` documents every configuration field, the feedbacks, the presets and the connection statuses. It is regenerated and formatted with `yarn docs` instead of in the pre-commit hook
- Switched to Companion's built-in module logger
- Feedbacks and presets are split into separate files per category
- The GitHub workflows, issue templates and pre-commit hook match the Companion module template. The extra pre-push hook (and its tag and README check scripts), the issue-template opt-out marker and the unused `images/` files were removed
- The development toolchain matches the Companion module template: TypeScript 6, ESLint 10 and the template's versions of the other development dependencies
- The `ws` package (pulled in by the `osc` library) is pinned to 8.21.0 or newer to clear two security advisories. The module only uses UDP, so it was not affected

### Fixed

- Channel, aux, matrix and main name variables are no longer blank after startup for strips that show their input source's name (#267). They now hold the name the console shows, which can differ from the strip's own name when the strip is linked to its source
- Fader level variables such as `main2_level` no longer jump between the fader position and the effective level, e.g. with Main Link 1>2 or a strip in a DCA (#274)
- Bus variables (name, mute, level, pan, sends, color) are filled on startup instead of staying empty until a value changes (#202)
- "Set Name" works for mute groups (#212)
- The "Set Monitor Level" description now says the action is only available on the WING Rack (#324)
- The "Send Mute" feedback matches the send's mute state (#227)
- Feedbacks and push/poll updates now update reliably
- The connection status no longer stays at "Connecting" when the console is off or the IP is wrong. The module checks continuously that the console answers: after 5 s without an answer the status changes to "Disconnected" ("No answer from console at <host>"). When the console answers again, the status returns to OK and the variables update
- Variables update again with a "Variable Update Rate" of 2000 ms or more, and update at the set rate while a fader moves or other messages keep arriving
- After an OSC connection error, the status returns to OK with the next message from the console instead of staying at "Connection Failure"
- Failing to auto-detect a console on the network (e.g. with multiple network interfaces) no longer marks the module as disconnected
- Send actions and the Send Mute feedback that use variables keep working after the upgrade
- Channel presets (Mute, Solo, SOF, Boost & Center) show the console's channel name, and fall back to "Mute CH 1" style text while the name is empty
- Light presets ("Bright Lights" / "Dark Lights") work correctly and include the easing type
- Talkback presets now toggle talkback instead of sending an invalid value
- Mute and Solo presets use valid option values
- The "Set SOF" action now respects its "Toggle" option. Existing "Set SOF" actions get "Toggle" enabled on upgrade to keep their previous behaviour
- The delay amount fields of "Set Delay Mode" are only shown for the selected delay mode again
- Text fields (Send Command, Set Name, Session Name) substitute variables again
- The `main_alt_status` variable is listed in Companion again
- All three layout gaps on the configuration page show again. They shared one field id, and Companion 5 drops duplicate ids
- Fades no longer report a false "Illegal value for fader" error for normal dB values. A fade to a value outside -144 to +10 dB is logged as a warning in the Companion log
- The `desk_ip` and `desk_name` variables are filled with the console's IP address and name (#185)
- Channel, aux, matrix and main color variables no longer jump between the strip's own color and its input source's color. Like the name variables, they hold the color the console shows (#285)
- Undo after an Adjust that hit the end of the range returns to the value before Adjust. Before, Undo took back the full amount asked for: a fader at +3.7 dB adjusted by +57 dB stopped at +10 dB, and Undo then moved it to -47 dB. This applies to gain, fader level, panorama, send level, send panorama, matrix direct input level and Adjust OSC Value. Adjust now also stops at the end of the range itself, so a fade to the limit takes the full fade time. If the value moved between Adjust and Undo, Undo keeps that move
- Fader and mute changes made by other OSC clients (or by the module itself) now reach the `_level` and `_mute` variables and the feedbacks that read them, such as "Mute" and "Fader Level" (#285)
- "Set Channel EQ Model" with Mach EQ4 sets the model. Existing actions are updated by an upgrade script
- Disabling or reconfiguring the connection while it still loads the variables on startup no longer causes "Not running" errors in the log
- The WING Live position variables (`wlive_1_pos_ss` and the others) are filled. A new `active_show_path` variable holds the path of the active show
- "Store Gain", "Restore Gain", "Adjust Gain" and "Undo Gain Adjust" list only channels and auxes, like "Set Gain". Buses, matrices and mains have no input gain. Existing actions that still select one keep doing nothing and log a warning when pressed (#309)
- The "Insert On" feedback for an aux no longer requests an empty address, which timed out and logged a "Request failed" error. Auxes have no post-insert, so the feedback treats it as off (#307)
- Saving the connection settings no longer adds another console auto-detection warning each time, and a deleted connection no longer leaves its warning and logger behind. Auto-detection also no longer warns about a missing console after the last connection stopped
- Saving the connection settings right after the module starts no longer crashes the module
- Numeric variables such as mutes, phantom power, talkback assigns, GPIOs and WING Live counters are always numbers. Before, they were text after startup and numbers after a change. Color variables count from 1 like the console and the "Set Scribble Light Color" action, also after a color change
- Reconfiguring the connection no longer shows "Connection Failure" for requests sent before the change when "Panic on lost request" is on
- "Set Insert On" with Post-Insert and Toggle switches the post insert off again. It used to switch it on with every press (#306)
- "Talkback Assign" does nothing and logs a warning when its destination is not a bus, matrix or main, instead of sending to an empty address. The "Talkback Assign" feedback is false for such a destination (#308)
- "Restore Gain", "Restore Level", "Restore Panorama", "Restore Send Level", "Restore Send Panorama" and "Recall Direct Input Level" pressed before their Store no longer fail with "Invalid option". They send nothing and log a warning such as "Restore Level skipped: nothing stored for /ch/40/fdr" (#322)
- The `sel_string` and `sof_mode_string` variables hold the right strip path for every strip. They were empty for channels 33–39 and matrices 4–8, and named the next strip type for the last channel, aux, bus and main (e.g. `/aux/0` for Ch 40) (#369)
- Action and feedback descriptions no longer list the choices or ranges of their options

### Known issues

- An alpha tester who set a send action or feedback `src` to an expression and gave the two old "To" fields different values by hand keeps the first "To" value (`dest`) after the upgrade. Check these buttons and set "To" again if needed

## 2.3.1

### Changed

- An invalid OSC message results in the module entering an error state
- Bump from node18 to node22

## 2.3.0

### Added

- Action to control monitor souce level (Set Monitor Source Level)
- Action to control monitor PFL dim (Set Monitor PFL Dim)
- Feedback for a channel strip's Sends-on-Fader status (SoF Active)
- Presets for Sends-on-Fader
- Added configuration options to select both the variable chunk size and variable chunk delay when prefetching variables

### Fixed

- Fixed a performance issue with variables that would prevent variables from updating correctly under certain circumstances
- Fixed feedbacks not updating correctly due to inconsistency in internal and external state
- Changed name of `variables/aux.ts` to `variables/auxiliary.ts` to avoid build issues on Windows
- The module status badge now correctly reflects the connection status to the Behringer Wing device
- Detected consoles are listed correctly in the configuration IP dropdown
- Module now updates correctly when a detected console is selected in the configuration IP dropdown
- 'Mute' presets now correctly use the 'toggle' option from the Set Mute action
- 'Solo' presets now correctly use the 'toggle' option from the Set Solo action

### Changed

- Variables are prefetched in configurable chunks with configurable delay between chunks
- The 'Set SOF' command now has a 'toggle' option
- Variables are now defined in separate files and aggregated in `variables/index.ts` for easier maintainability and expansion
- A variable definition now has the option to provide a `command` to specify the command to send during variable prefetching
- Reduced timeout until a console is no longer listed in the configuration IP dropdown from 60s to 20s
- Console messages are handled more efficiently using a debounce function
- Presets now use an expression for their name instead of a static string
- Increased logging details in connection-handler to show the type of all messaages in the log output

## 2.2.4

### Added

- Added pre-push checks to ensure package version, README.md and git tag are in sync

### Changed

- Refactored module for easier maintainability and expansion

## 2.2.3

### Fixed

- Fixed mishandling of undefined variable in config file that would prevent a fresh instance of the module from starting

### Added

- Added variables for channel, aux, bus, dca, matrix and main color names

## 2.2.0

### Added

- Action to set the channel "Main Input Source" -> "Set Channel/Aux Main Connection"
- Action to set the channel "Alt Input Source" -> "Set Channel/Aux Alt Connection"
- Action to set the automatic switch between Main and Alt input source -> "Set Channel/Aux Auto Source Switch"
- Action to select whether a channel uses the Main or Alt input source -> "Set Channel/Aux Switch"
- Action to edit a channel strip's Icon -> "Set Channel Icon"
- Action to recall a schene by name -> "Recall Scene by Name"
- Action to recall a scene by number -> "Recall Scene by Number"
- Action to set light intensities of various console light sources -> "Set Light Intensities"
- New colors for Wing firmware 3.1
- Module option to prefetch all variables on startup
- Module option to enable forwarding of OSC messages from the Wing to another host with programmable IP and Port
- Presets for "Bright Lights" and "Dark Lights"
- All channel selection dropdowns now support selection using variables
- Issue Templates for bug reports and feature requests
- HELP.md file

### Changed

- Version bumb of companion-module/base to 1.13
- Renamed color "Orange" to "Brown"
- Loads of under-the-hood refactoring and code cleanup for future release with better maintainability

## 2.1.0

### Added

- Added unified send level, pan, and mute actions for all supported send combinations
- Added main/alt toggle action
- Added actions to enable/disable gate, dynamics, EQ, and inserts on supported channel strips
- Added save action
- Added more WLive actions, variables, and feedbacks
- Added SoF and Selected channel actions and variables

### Changed

- Fixed issue where increment/decrement actions would not work correctly when current value is -inf

## 2.0.0

### Added

- Support for Companion 3.0
- Device discovery listing Behringer Wing devices in configuration screen (inspired by [Behringer X32](https://github.com/bitfocus/companion-module-behringer-x32/tree/master))
- Fade-Curve Easings (copied from [Behringer X32](https://github.com/bitfocus/companion-module-behringer-x32/tree/master))
- Support for Wing Rack and Wing Comapct
- Added Commands:
  - Adjust Gain / Main to Matrix Level / Panorama / Send Panorama
  - Store Gain / Main to Matrix Level / Panorama / Send Panorama
  - Restore Gain / Main to Matrix Level / Panorama / Send Panorama
  - Undo Gain / Main to Matrix Level / Panorama / Send Panorama Adjust
  - Set Gain / Main to Matrix Level / Panorama / Send Panorama
  - Send Command
  - Send Command with Number
  - Set Channel EQ Model
  - Set Channel Filter Model
  - Set Channel Main Connection
  - Set Channel Process Order
  - Set Solo LR Swap
  - WLive: Set Link / Set Auto Input / Set Auto Stop / Set Auto Play / Set Auto Record / Card Action / Add Marker / Format Card
  - USB: Playback Action / Set Repeat / Record Action

### Changed

- Re-structued repository to accomodate for large number of commands (inspired by [ATEM](https://github.com/bitfocus/companion-module-bmd-atem))

  - chaned from `action.ts` to `action/` as directory with one file per category
  - OSC commands are documented the `commands/` directory, with one file per category. Each command category is its own namespace.

- Changed command names and unified commands:
  - Bus Send Level Adjust -> Adjust Send Level
  - Bus Send Level Recall -> Restore Send Level
  - Bus Send Level Set -> Set Send Level
  - Bus Send On -> Set Send Mute
  - Ch, Aux Send Level Adjust -> Adjust Send Level
  - Ch, Aux Send Level Recall -> Restore Send Level
  - Ch, Aux Send Level Set -> Set Send Level
  - Ch, Aux Send Level Store -> Store Send Level
  - Color -> Set Color
  - Fader Adjust -> Adjust Level
  - Fader Recall -> Restore Level
  - Fader Set -> Set Level
  - Fader Store -> Store Level
  - Icon -> Set Channel Icon
  - LED -> Set Scribble Light
  - Main Send Level Adjust -> Adjust Main Send Level
  - Main Send Level Recall -> Restore Main Send Level
  - Main Send Level Set -> Set Main Send Level
  - Main Send Level Store -> Set Main Send Mute
  - Mute -> Set Mute
  - Name -> Set Name
  - Solo -> Set Solo
  - Solo Clear -> Clear Solo
  - Solo Dim -> Set Solo Dim
  - Solo Mono -> Set Solo Mono
  - Solo Mute -> Set Solo Mute

## 1.0.4

### Fixed

- Fix DCA Channel count (16 not 8)

## 1.0.3

### Fixed

- Fix remaining switch/toggle actions

## 1.0.2

### Fixed

- Fix Repo URL in HELP.md

## 1.0.1

### Fixed

- Fix typos on certain mute actions

## 1.0.0

### Added

- Implement a 'Clear All Solo' function

### Changed

- Cleanup: remove excess debugging code

## 0.9.2

### Added

- Talkback bus control

## 0.9.1

### Added

- Feedback and Variables

## 0.9.0

### Changed

- Protocol update

## 0.5.0

### Added

- Initial release / testing
- Fader, Mute, LED, Colors, Solo, Sends
- With dynamic variables and Feedback
