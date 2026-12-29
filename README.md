# companion-module-behringer-wing

See also HELP.md and LICENSE

# Changelog

## 3.0.0-beta.1

This is the release previously published as 2.4.0-alpha.1 and 2.4.0-alpha.2. It is now 3.0.0, because the module requires Companion 5.0 or newer. The list covers all changes since 2.3.1.

### Breaking

- Requires Companion 5.0 or newer (module API v2.1, `@companion-module/base` ~2.1.3)
- The "Use Variables" checkboxes and their text fields are gone: every option can be switched to expression mode instead. Existing buttons are upgraded
- The percentage mode of "Adjust Fader Level" and "Adjust Direct Input Level" was removed. Existing adjustments are converted to dB
- Number options that were text fields are now number fields. Existing values and variables are converted
- Removed the "Debug Mode" configuration option; use Companion's log level instead
- Removed the "Status Poll Rate" configuration option, which had no effect since v2.2.4
- Removed "Set Channel EQ Parameter", which only ever set the EQ model. Existing actions become "Set Channel EQ Model"; use "Set EQ Band" for band values (#250)
- "Send Command", "Send Command with Number" and "Send Command with String" are replaced by "Send OSC". Existing actions are upgraded and send what they sent before

### Added

- "Protocol" option talks to the console over its native protocol instead of OSC (#394)
- "Fader Level" and "Send Level" feedbacks compare a fader or send to a level in dB (#205)
- "Fade Running" feedback is true while a fade started by this module is running (#341)
- "Fader Level" and "Send Level" feedbacks can test "At unity (0 dB)" and "At -oo" (#336)
- "Console Port" advanced option, to connect to the WING Emulator
- Status variables for the last message received from the console
- Effective level variables (e.g. `ch1_effective_level`) hold a strip's level after DCAs and Main Link
- Dropdowns list their valid values in expression mode
- Variables `chN_phantom` and `auxN_phantom` show the 48 V phantom power state (#234)
- "Include DCA and mute group mutes" option on the "Mute" feedback (#285)
- "Set EQ Band" and "Adjust EQ Band" actions set or adjust the gain, frequency or Q of an EQ band (#250)
- "FX Tap Tempo" action and "FX Tempo" feedback set and show the delay time of an FX slot (#244)
- "Main Assign" feedback is true while a strip is assigned to a chosen main (#338)
- "Strip Audible" feedback is true while a strip can be heard on a chosen main (#342)
- "Variable groups to skip" advanced option skips groups of variables to reduce startup traffic (#204)
- "OSC Value Matches" and "OSC Value" feedbacks and the "Read OSC Value" action read the value at any console path. See "OSC" in the help
- "Adjust Monitor Level" action raises or lowers the speaker level on the WING Rack (#411)
- Variables `mon1_level` and `mon2_level` hold the levels of Monitor 1 (Phones) and Monitor 2 (Speakers) (#411)
- "Set OSC Value", "Adjust OSC Value", "Undo OSC Adjust", "Store OSC Value" and "Restore OSC Value" actions work on the number at any console path. See "OSC" in the help
- "Send Tap" feedback shows where a send taps its signal (#337)
- "Set Send Tap" action sets where a send taps its signal (#371)
- "Set Send Pan Link" and "Set Send Pre Always On" actions, with matching feedbacks and send variables (#373)
- "Processing On" feedback is true while a strip's gate, dynamics, EQ, filters, phase invert or 48 V is on (#334)
- "Changed Since Stored" feedback is true when a value has moved away from what its Store action saved (#340)
- "Strip Selected" feedback is true while a strip is selected on the console (#335)
- "Copy Source Names" action copies the names, colours, icons and tags of a range of input sources to other source groups
- "Connection State" feedback shows whether the module is connected, and to a console of the configured model
- "Copy Strip Settings" action copies the EQ, dynamics, gate and filter of a strip to strips of the same type
- "Copy Selected Strip Settings" and "Paste Strip Settings to Selected" actions copy processing between strips picked on the console (#392)
- The Emulator answers node data (`,s *` and `name=value` strings)
- "Set Send Level", "Set Send Panorama", "Set Send Mute" and "Set Send Tap" take one or more sources. Existing buttons are upgraded (#372)
- "Set Source Name", "Set Source Colour", "Set Source Icon" and "Set Source Tags" actions set one input source (#379)
- "Source Setup" presets name a whole input source group in one press, e.g. A1–A48 or Dante 1–Dante 64 (#379)
- "Route Outputs" action patches a range of sources to one or more output groups, e.g. AES50 A 1–48 to USB 1–48 (#381)
- Live meter variables hold the input and output levels of every channel, aux, bus, main and matrix, for Companion's gauge element (#186). They use one extra network connection to the console and can be turned off in the advanced options
- "Meters" presets: a button per metered strip with its name and gauges for the left and right output level, for each strip type selected under "Meter Groups"
- "Signal Present" feedback lights while a strip's meter is above a threshold (#344)
- "Clip" feedback lights when a strip's meter reaches a clip threshold and stays lit for a hold time after it drops (#345)

### Changed

- Existing "Send Mute" feedbacks are switched between Mute and Unmute by an upgrade script, so they keep showing the same state (#227)
- The send actions and the Send Mute feedback have a single "To" dropdown for buses, mains and matrices. Existing buttons are upgraded
- Presets are grouped by section and strip type, one plain preset per strip
- The module runs on Node 26
- The module manifest lists WING, WING Compact and WING Rack as products
- `companion/HELP.md` documents every configuration field, feedback, preset and connection status
- Switched to Companion's built-in module logger
- Feedbacks and presets are split into separate files per category
- The GitHub workflows, issue templates and pre-commit hook match the Companion module template
- The development toolchain matches the Companion module template (TypeScript 6, ESLint 10)
- The `ws` package is pinned to 8.21.0 or newer to clear two security advisories; the module was not affected
- Action and feedback descriptions no longer list the choices or ranges of their options
- "Set Channel/Aux Auto Source Switch" is renamed to "Set Auto Source Switch". Existing buttons keep working (#383)
- "Set Main/Alt Switch" and the "Main/Alt Input Source" feedback are renamed to "Set Global Main/Alt" and "Global Main/Alt". Existing buttons are upgraded and keep their meaning (#384)
- "Send OSC" with type "None (get)" now counts as a request: with "Panic on lost request" on, a get the console never answers raises the panic status (#391)
- Startup variable requests use measured defaults of 200 per chunk and 50 ms between chunks, in ranges that lose no replies (#368)

### Fixed

- `previous_scene_name` and `next_scene_name` variables show the scenes around the active one (#399)
- Strip name variables are no longer blank after startup for strips that show their input source's name (#267)
- Fader level variables no longer jump between the fader position and the effective level (#274)
- Bus variables are filled on startup (#202)
- "Set Name" works for mute groups (#212)
- The "Set Monitor Level" description says the action is only available on the WING Rack (#324)
- "Set Monitor Level" offers only Monitor 2 (Speakers). The WING Rack sets the level of Monitor 1 (Phones) with a knob, so existing buttons for it now send nothing and log a warning (#412)
- "Set Monitor Level" fades from the level the console reports, not from the last level the module set (#411)
- "Fade Running" feedback is true during a fade of a monitor level (#411)
- "Fader Level" feedback for Monitor 1 and 2 reads the monitor level the console reports (#408)
- The "Send Mute" feedback matches the send's mute state (#227)
- Feedbacks and push/poll updates update reliably
- The connection status no longer stays at "Connecting" when the console is off or unreachable; it shows "Disconnected" after 5 s without an answer
- Variables update with a "Variable Update Rate" of 2000 ms or more, and at the set rate during fader moves
- After an OSC connection error, the status returns to OK with the next message from the console
- Failing to auto-detect a console on the network no longer marks the module as disconnected
- Send actions and the Send Mute feedback that use variables keep working after the upgrade
- Channel presets show the console's channel name
- Light presets work and include the easing type
- Talkback presets toggle talkback
- Mute and Solo presets use valid option values
- "Set SOF" respects its "Toggle" option. Existing actions are upgraded to keep their behaviour
- The delay amount fields of "Set Delay Mode" show only for the selected mode
- Text fields substitute variables again
- The `main_alt_status` variable is listed again
- All three layout gaps on the configuration page show again
- Fades no longer report a false "Illegal value for fader" error
- The `desk_ip` and `desk_name` variables are filled (#185)
- Strip color variables no longer jump between the strip's and its input source's color (#285)
- Undo after an Adjust that hit the end of the range returns to the value before the Adjust
- Changes made by other OSC clients reach the `_level` and `_mute` variables and their feedbacks (#285)
- "Set Channel EQ Model" with Mach EQ4 sets the model. Existing actions are upgraded
- Disabling or reconfiguring the connection during startup no longer logs "Not running" errors
- The WING Live position variables are filled, and `active_show_path` holds the active show's path
- The gain actions list only channels and auxes (#309)
- The "Insert On" feedback for an aux no longer requests an empty address (#307)
- Saving the connection settings no longer piles up auto-detection warnings or leaves loggers behind
- Saving the connection settings right after startup no longer crashes the module
- Numeric variables are always numbers, and color variables count from 1 like the console
- Reconfiguring the connection no longer shows "Connection Failure" for earlier requests
- "Set Insert On" with Post-Insert and Toggle switches the post insert off again (#306)
- "Talkback Assign" warns instead of sending to an empty address when the destination isn't a bus, matrix or main (#308)
- Restore actions pressed before their Store send nothing and log a warning instead of failing (#322)
- The `sel_string` and `sof_mode_string` variables hold the right strip path for every strip (#369)
- An empty or invalid host keeps the status at "Bad Config" and sends nothing (#389)
- Saving the connection settings no longer flashes "OSC connection closed" (#391)
- Feedbacks and actions show values changed while the console was unreachable (#391)
- "Store Direct Input Level" and "Recall Direct Input Level" update the Changed Since Stored feedback (#391)
- "Set EQ Band" and "Adjust EQ Band" reach the console with whole-number values, e.g. 8030 Hz (#407)
- "Set Direct Input Mute" with Mute switches the matrix direct input off instead of on (#407)
- "Set Source Colour" sets the chosen colour instead of the one before it (#407)
- "Copy Source Names" gives each destination its source's colour instead of the one before it (#407)
- A fade up from -oo, e.g. with "Adjust Send Level", starts at the fader floor instead of sending -inf levels (#407)
- OSC value actions and feedbacks read a colour or input index as the console shows it, e.g. /ch/1/col (#407)
- "Route Outputs" and "Copy Source Names" split a "To" expression such as `'USB,CRD'` into its groups (#389)

### Known issues

- An alpha tester who set a send `src` to an expression and gave the two old "To" fields different values keeps the first one after the upgrade. Check these buttons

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
