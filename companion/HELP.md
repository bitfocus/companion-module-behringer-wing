# Behringer WING

## Description

This Module controls the Behringer WING series of consoles.
See the [official Behringer website](https://www.behringer.com/product.html?modelCode=P0BV2) to get additional information about the consoles, their capabilities and firmware updates.

## Capabilities

Using this Companion module, you can do all these cool things!

- Control fader levels absolutely, relatively, created fades, store their values and recall them
- Control panorama values the same
- Do all of the above for any send
- Control mutes
- Recall scenes
- Control talkbacks
- and much more...

See the [Supported Actions](#supported-actions) section below for a complete list of available actions.

### Missing Features

If you find any missing features that you would like to see implemented, please open an issue on the [GitHub repository](https://github.com/bitfocus/companion-module-behringer-wing/issues).

## Configuration

- **Desk IP**: The IP address of the desk to connect to. Auto-detects any WING type console in the same network.
- **Desk Type**: Specifies the type of desk that is connected.
- **Protocol**: How the module talks to the console: **OSC** (the default) or **Native**, the console's own protocol. See [Native protocol](#native-protocol).
- **Fader Update Rate**: Specifies how often the module sends fader level updates to the console when using smooth fader movements. Lower values result in smoother fades but increase network traffic.
- **Variable Update Rate**: Specifies the rate at which received console information is processed and variables are updated. Higher values reduce CPU usage but may result in slower variable updates.
- **Meter Update Rate**: The shortest time between two updates of the meter variables. Lower values make meters smoother but increase CPU usage in Companion. Hidden while **Turn off meter variables** is on. See [Meters](#meters).
- **Fetch variables on startup**: Requests the values of all variables when the module connects to the console. If disabled, variables fill in as the console reports changes. Hidden with the native protocol, which always reads every value at connect.

### Advanced options

These fields are shown when **Show advanced options** is enabled. There is no guarantee that every combination works.

- **Request Timeout (ms)**: How long the module waits for the answer to a request before the request counts as lost.
- **Panic on lost request**: If enabled, a lost request sets the connection status to Connection Failure.
- **Variable Request Chunk** and **Variable Request Wait Time (ms)**: When the module fetches all variables on startup, it requests them in chunks of this size and waits this long between chunks. OSC only.
- **Variable groups to skip**: The groups of variables the module does not create, fetch or update: choose from channel, aux, bus and main sends, talkback assigns, USB player and recorder, WING Live cards, show control and GPIO. No group is skipped by default. Skip groups you do not use to make the variable list faster and to reduce traffic with the console. Variables for names, levels, mutes, pan, gain, colors and other basic strip settings, and the status variables, are always created. Changes apply without a restart.
- **Turn off meter variables**: Creates no meter variables, so the module opens no meter connection to the console unless a meter feedback is in use. Off by default. See [Meters](#meters).
- **Meter Groups**: The strip types to create meter variables for. All of them by default. Hidden while **Turn off meter variables** is on.
- **Subscription Interval (ms)**: How often the module renews its subscription. The console drops a subscription that is not renewed within 10 seconds. OSC only.
- **Console Port**: The UDP port the module sends to. A WING always uses 2223, so only change this to connect to the WING Emulator. Console discovery always uses 2223.
- **Console Meter Port**: The TCP port the module asks for meters on, and talks the native protocol on. A WING always uses 2222, so only change this to connect to the WING Emulator.
- **Enable OSC Forwarding**, **OSC Forwarding Host** and **OSC Forwarding Port**: Forward every OSC message received from the console to another host and port, for example to another application that needs the subscription data. OSC only.

## Subscription

This module uses a subscription to receive updates from the console. When any change on the console occurs, such as a fader level change, the console sends this information to the Companion module.
Unlike other Behringer consoles, the WING series only supports one active subscription at a time, with the most recent one being the **only** receiver.

Don't point two subscribing clients (for example two Companion connections, or Companion and another OSC application) at the same desk, or some of the data will not be coherent. To give another application the same data, use OSC Forwarding (see Advanced options).

## Native protocol

With **Protocol** set to **Native**, the module talks to the console over the WING's own protocol instead of OSC. It reads every console value when it connects and then follows each change, so it holds no OSC subscription and leaves OSC free for another application. It uses one connection for everything, meters included. OSC Forwarding forwards only what the module receives over OSC, so it forwards nothing in native mode.

## OSC

The actions and feedbacks in the OSC category reach any console parameter by its OSC path, including those without a dedicated action or feedback. A path must start with `/`, e.g. `/ch/1/fdr`; the hash form (e.g. `/#f50f69f8`) works too. Paths and values can contain variables. A path that is empty or does not start with `/` does nothing and logs a warning. With the native protocol, a path the console lacks, such as `/*S` or a hash path, sends nothing and logs a warning once.

### Send OSC

**Send OSC** sends one message. Its **Argument Type** decides what it sends:

- **None (get)**: No argument. The console replies with the current value, and the module stores it.
- **Auto**: A value that is a number is sent as a float, anything else as a string. An empty value sends no argument, like None.
- **Integer**: The value as a whole number. A value that is not a number sends nothing and logs a warning.
- **Float**: The value as a decimal number. A value that is not a number sends nothing and logs a warning.
- **String**: The value as text.

Example: Path `/ch/1/mute`, Argument Type **Integer**, Value `-1` toggles the mute of channel 1. `-1` as an Integer toggles any on/off parameter.

### Setting values

These actions work on numbers only, in the parameter's own units (e.g. dB for `/ch/1/fdr`). They send the number as a float and do not clamp it: the console limits it to the parameter's range. A path that holds only text, such as a name, sends nothing and logs a warning.

- **Set OSC Value**: sets the number, with an optional fade. Fades move linearly in the parameter's units. **Learn** fills in the current value.
- **Adjust OSC Value**: adds an amount to the current value at once. It then asks the console for the value it kept, and remembers the change for Undo.
- **Undo OSC Adjust**: takes back the change the last Adjust made on that path, with an optional fade. If the console stopped the Adjust at the end of the range, Undo returns to the value before Adjust. Only the last Adjust per path is remembered.
- **Store OSC Value**: remembers the current value for a later Restore.
- **Restore OSC Value**: sets the stored value again, with an optional fade. A stored value is restored once; store it again for the next Restore.

If the module does not know the current value yet, Adjust, Undo and Store first get it from the console. Store, Restore and Undo share their memory with the dedicated actions for the same path. For example, Store OSC Value on `/ch/1/fdr` can be restored by Restore Level on channel 1, and Undo Level Adjust on channel 1 takes back an Adjust OSC Value on `/ch/1/fdr`.

### Reading values

- **OSC Value** (feedback): the current value. A number in the parameter's own units (e.g. dB for `/ch/1/fdr`) if the console reports one, otherwise its text (e.g. a name).
- **OSC Value Matches** (feedback): true while the value matches. If the entered value is a number, the comparison uses the number with Equal, Not equal, Less, Less or equal, Greater, or Greater or equal. Otherwise it uses the text with Equal, Not equal or Contains. Less and greater with text are always false. Contains always compares text. With no value known yet, the feedback is false.
- **Read OSC Value** (action): gets the value from the console and returns it as the action result, so you can store it in a custom variable. If the console does not answer within the Request Timeout, it returns the last known value (or nothing) and logs a warning.

Each feedback gets its path from the console once, when it is added or its path changes, and then follows the console's change events. There is no polling, so a value goes stale while another client (a Rival, see [Subscription](#subscription)) holds the console's subscription. It is current again once the module renews its subscription and the value next changes.

## Meters

The module creates meter variables for every strip of the types selected under **Meter Groups** (all of them by default): the input and output level of the left and right side, in dB. The input level is after the trim, before the fader. The output level is after the fader, the DCAs and the mute, before the pan. The console's own meter point settings don't change them. Channels, auxes, buses, mains and matrices have meters. Values are rounded to 0.5 dB, and anything at or below -90 dB shows as -90. Each update shows the loudest level since the one before. The variables stay empty until the first meter values arrive or the first attempt to get them fails.

Meters use **one extra network connection** to the console, besides the OSC connection: a TCP connection that asks for the meters, and UDP packets that carry them. The console allows a limited number of these connections, shared with WING Edit and other apps. If the meters cannot start or stop later, the module sets them to -90 and keeps trying on its own. Meter problems never change the connection status, since OSC control keeps working without meters. The module opens this connection only while meter variables or meter feedbacks are in use. If you don't use meters, turn on **Turn off meter variables** or select no **Meter Groups** (both in the advanced options), so the module leaves the connection free.

Every meter variable that changes costs Companion some CPU time, whether a button shows it or not. Select only the strip types you use under **Meter Groups**. A lower **Meter Update Rate** makes meters smoother and costs more CPU time.

The **Meters** presets show a meter for every strip of the selected types. To show a meter on another button, add a gauge element to the button and set its value to an expression with the meter variable. Choose the range and colors on the gauge, for example -60 to 0 dB with green, yellow and red. Meter variables also work in expressions and triggers, for example to light a button when a level goes above -6 dB.

## Troubleshooting

The connection status shows whether the console answers:

- **Connecting**: The module waits for the first answer from the console.
- **Disconnected** with "No answer from console at <host>": Nothing arrived from the console for 5 seconds. Check the Desk IP, that the console is switched on, and the network connection. The status returns to OK as soon as the console answers again.
- **Connection Failure**: An OSC error occurred. The status returns to OK with the next message from the console.

If you experience issues with the module not receiving updates from the console, try the following steps:

1. Restart the Companion connection to re-establish the subscription.
2. Ensure that no other application is actively subscribed to the console.
3. Check the network connection between the Companion host and the console.

If the meter variables stay at -90 while the console shows signal, the console may have no free connection left (close WING Edit or other apps on other computers to test), or a firewall on the Companion host may block the UDP packets the console sends. The Companion log shows a warning with the reason when meters stop.

If you continue to experience issues, you can open an issue on the [GitHub repository](https://github.com/bitfocus/companion-module-behringer-wing/issues) for further assistance.

## Reference

### Supported Actions

| Category      | Name                               | Description                                                                                      |
| ------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| Cards         | WLive: Add Marker                  | Add a marker to a recording on a card.                                                           |
| Cards         | WLive: Card Action                 | Control the transport of a card.                                                                 |
| Cards         | WLive: Delete Marker               | Delete a marker from a recording on a card.                                                      |
| Cards         | WLive: Delete Session              | Delete a session on a card.                                                                      |
| Cards         | WLive: Edit Marker                 | Edit a marker in a recording on a card. Sets the marker number to the current position.          |
| Cards         | WLive: Format Card                 | Format (delete all contents) of a card.                                                          |
| Cards         | WLive: Goto Marker                 | Go to a marker in a recording on a card.                                                         |
| Cards         | WLive: Name Session                | Name the current session on a card.                                                              |
| Cards         | WLive: Open Session                | Open a session on a card.                                                                        |
| Cards         | WLive: Set Auto Input              | Set which cards should be used for auto input selection.                                         |
| Cards         | WLive: Set Auto Play               | Set input actions on play                                                                        |
| Cards         | WLive: Set Auto Record             | Set input actions on record                                                                      |
| Cards         | WLive: Set Auto Stop               | Set input actions on stop                                                                        |
| Cards         | WLive: Set Link                    | Set the link state of the USB cards.                                                             |
| Cards         | WLive: Set Position                | Set the position of a recording on a card.                                                       |
| Channel       | Set Channel EQ Model               | Set the EQ model for a channel.                                                                  |
| Channel       | Set Channel Filter Model           | Set the filter model for a channel.                                                              |
| Channel       | Set Channel Process Order          | Set the process order of EQ, gate, dynamics and insert of a channel.                             |
| Common        | Adjust EQ Band                     | Adjust a parameter of a WING EQ band of a channel, aux, bus, matrix or main.                     |
| Common        | Adjust Fader Level                 | Adjust the level of a channel, aux, bus, dca, matrix or main.                                    |
| Common        | Adjust Gain                        | Adjust the input gain of a channel or aux.                                                       |
| Common        | Adjust Panorama                    | Adjust the panorama of a channel, aux, bus, matrix or main.                                      |
| Common        | Adjust Send Level                  | Adjust the send level from a destination channel strip to a source                               |
| Common        | Adjust Send Panorama               | Adjust the panorama of a send from a channel or aux to a bus or matrix.                          |
| Common        | Clear Solo                         | Clear the Solo from all channels, auxes, busses, matrices and mains.                             |
| Common        | Restore Gain                       | Restore the gain of a channel or aux.                                                            |
| Common        | Restore Level                      | Restore the fader level of a channel, aux, bus, dca, matrix or main.                             |
| Common        | Restore Panorama                   | Restore the panorama of a channel, aux, bus, matrix or main.                                     |
| Common        | Restore Send Level                 | Restore the send level from a destination channel strip to a source                              |
| Common        | Restore Send Panorama              | Restore the panorama of a send from a channel or aux to a bus or matrix.                         |
| Common        | Set Auto Source Switch             | Set whether a channel or aux follows the global switching between main and alt inputs            |
| Common        | Set Channel Icon                   | Set the icon displayed for a channel.                                                            |
| Common        | Set Channel/Aux Alt Connection     | Set the index of the alt connection of a channel or aux                                          |
| Common        | Set Channel/Aux Main Connection    | Set the index of the main connection of a channel or aux                                         |
| Common        | Set Channel/Aux Main/Alt           | Set which input a channel or aux is using                                                        |
| Common        | Set Delay                          | Set the on-state of the delay of a channel, bus, matrix or main.                                 |
| Common        | Set Delay Mode                     | Set the delay mode of a channel, bus, matrix or main.                                            |
| Common        | Set Dynamics On                    | Set the on-state of dynamics on a channel, bus, aux, matrix or main.                             |
| Common        | Set EQ Band                        | Set a parameter of a WING EQ band on a channel, aux, bus, matrix or main.                        |
| Common        | Set EQ On                          | Set the on-state of an EQ on a channel, bus, aux, matrix or main.                                |
| Common        | Set Gain                           | Set the input gain of a channel or aux.                                                          |
| Common        | Set Gate On                        | Set the on-state of a gate on a channel                                                          |
| Common        | Set Insert On                      | Set the on-state of an insert for a channel, aux, bus, matrix or main.                           |
| Common        | Set Level                          | Set the fader level of a channel, aux, bus, dca, matrix or main to a value.                      |
| Common        | Set Mute                           | Set the mute state of a channel, aux, bus, dca, matrix or main.                                  |
| Common        | Set Name                           | Set the name of a channel, aux, bus, dca, matrix, main, or a mutegroup.                          |
| Common        | Set Panorama                       | Set the panorama of a channel, aux, bus, matrix or main.                                         |
| Common        | Set Scribble Light                 | Set the scribble light state of a channel, aux, bus, dca, matrix, or main.                       |
| Common        | Set Scribble Light Color           | Set the scribble light color of a channel, aux, bus, dca, matrix, or main.                       |
| Common        | Set Send Level                     | Set the level of the sends from one or more sources to a destination.                            |
| Common        | Set Send Mute                      | Set the mute state of the sends from one or more sources to a destination.                       |
| Common        | Set Send Pan Link                  | Set the pan link of the sends from one or more channels or auxes to a bus or matrix.             |
| Common        | Set Send Panorama                  | Set the panorama of the sends from one or more channels or auxes to a bus or matrix.             |
| Common        | Set Send Pre Always On             | Set the pre always on switch of the sends from one or more channels or auxes to a bus or matrix. |
| Common        | Set Send Tap                       | Set where the sends from one or more sources tap their signal.                                   |
| Common        | Set Solo                           | Set the solo state for a channel, aux, bux, matrix or main                                       |
| Common        | Store Gain                         | Store the gain of a channel or aux.                                                              |
| Common        | Store Level                        | Store the fader level of a channel, aux, bus, dca, matrix or main.                               |
| Common        | Store Panorama                     | Store the panorama of a channel, aux, bus, matrix or main.                                       |
| Common        | Store Send Level                   | Store the send level from a destination channel strip to a source                                |
| Common        | Store Send Panorama                | Store the panorama of a send from a channel or aux to a bus or matrix.                           |
| Common        | Undo Gain Adjust                   | Undo the previous input gain adjustment on a channel or aux.                                     |
| Common        | Undo Level Adjust                  | Undo the previous level adjustment on a channel, aux, bus, dca, matrix or main.                  |
| Common        | Undo Panorama Adjust               | Undo the previous adjustment on the panorama of a channel, aux, bus, matrix or main.             |
| Common        | Undo Send Level Adjust             | Undo the previous send level adjustment from a destination channel strip to a source             |
| Common        | Undo Send Panorama Adjust          | Undo the panorama adjustment of a send from a channel or aux to a bus or matrix.                 |
| Configuration | Adjust Monitor Level               | Adjust the speaker level on the WING Rack. A knob on the console sets the phones level.          |
| Configuration | Set Monitor Level                  | Set the speaker level on the WING Rack. A knob on the console sets the phones level.             |
| Configuration | Set Monitor PFL Dim                | Set the PFL dim amount of a monitor channel.                                                     |
| Configuration | Set Monitor Source Level           | Set the source level of a monitor channel.                                                       |
| Configuration | Set Solo Dim                       | Set the dim state of the solo output.                                                            |
| Configuration | Set Solo LR Swap                   | Set the left-right channel swap of the solo channel.                                             |
| Configuration | Set Solo Mono                      | Set the mono state of the solo output.                                                           |
| Configuration | Set Solo Mute                      | Set the mute state of the solo output.                                                           |
| Configuration | Talkback Assign                    | Set the assignment of a talkback to a bus, matrix or main.                                       |
| Configuration | Talkback Bus Dim                   | Set the the bus dim amount of a talkback channel.                                                |
| Configuration | Talkback Individual Levels         | Set whether a talkback uses individual bus and main levels.                                      |
| Configuration | Talkback Mode                      | Set the mode of a talkback channel.                                                              |
| Configuration | Talkback Monitor Dim               | Set the the monitor dim amount of a talkback channel.                                            |
| Configuration | Talkback On                        | Set the on state of a talkback.                                                                  |
| Control       | Recall Scene by Number             | Recall scene in a show by its number                                                             |
| Control       | Send Library Action                | Trigger a library action (Select and navigate scenes in a show)                                  |
| Control       | Set GPIO Mode                      | Configure the mode of a GPIO                                                                     |
| Control       | Set GPIO State                     | Set the state of a GPIO                                                                          |
| Control       | Set Light Intensities              | Set the intensities of console lights. (leave empty for no change)                               |
| Control       | Set Selected                       | Set Selected Channel Strip                                                                       |
| Control       | Set SOF                            | Set Sends on Fader                                                                               |
| Copy          | Copy Selected Strip Settings       | Copy processing sections of the strip selected on the console.                                   |
| Copy          | Copy Strip Settings                | Copy processing sections of a strip to strips of the same type.                                  |
| Copy          | Paste Strip Settings to Selected   | Paste the copied processing sections to the strip selected on the console.                       |
| FX            | FX Tap Tempo                       | Set the delay time of a delay FX by tapping the button in tempo                                  |
| IO            | Copy Source Names                  | Copy the source settings of a range of input sources to other source groups.                     |
| IO            | Route Outputs                      | Patch a range of sources to a range of outputs in one or more output groups.                     |
| IO            | Set Global Main/Alt                | Set the console-wide switch between the main and alt inputs.                                     |
| IO            | Set Source Colour                  | Set the colour of an input source.                                                               |
| IO            | Set Source Icon                    | Set the icon of an input source.                                                                 |
| IO            | Set Source Name                    | Set the name of an input source.                                                                 |
| IO            | Set Source Tags                    | Set the tags of an input source.                                                                 |
| Matrix        | Adjust Direct Input Level          | Adjust the level of a direct input on a matrix                                                   |
| Matrix        | Invert Direct Input                | Invert the polarity of a direct input on a matrix                                                |
| Matrix        | Recall Direct Input Level          | Recall the level of a direct input on a matrix                                                   |
| Matrix        | Set Direct Input Level             | Set the level of a direct input on a matrix                                                      |
| Matrix        | Set Direct Input Mute              | Set the mute state of the direct input on a matrix                                               |
| Matrix        | Set Direct Input Source            | Set the source of a direct input on a matrix                                                     |
| Matrix        | Store Direct Input Level           | Store the fader level of a direct input on a matrix                                              |
| Matrix        | Undo Direct Input Level Adjustment | Undo the previous level adjustment of a direct input on a matrix                                 |
| OSC           | Adjust OSC Value                   | Add an amount to the number at any console path.                                                 |
| OSC           | Read OSC Value                     | Get the value at any console path and return it as the action result.                            |
| OSC           | Restore OSC Value                  | Restore the stored number at any console path, with an optional fade.                            |
| OSC           | Send OSC                           | Send an OSC message to any console path.                                                         |
| OSC           | Set OSC Value                      | Set the number at any console path, with an optional fade.                                       |
| OSC           | Store OSC Value                    | Store the number at any console path for a later restore.                                        |
| OSC           | Undo OSC Adjust                    | Undo the previous adjustment of the number at any console path.                                  |
| USB Player    | USB: Playback Action               | Control the transport of the USB player.                                                         |
| USB Player    | USB: Record Action                 | Control the transport of the USB recorder.                                                       |
| USB Player    | USB: Set Repeat                    | Enable the repeat functionality of the USB player                                                |

### Supported Feedbacks

All feedbacks except "OSC Value" are boolean feedbacks: they change the button style while their condition is true. "OSC Value" is a value feedback: use it in expressions or local variables.

| Category      | Name                 | Description                                                                                       |
| ------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| Cards         | WLive SD State       | React to the state of the WLive SD Cards.                                                         |
| Cards         | WLive Playback State | React to the playback state of a WLive Card.                                                      |
| Common        | Mute                 | React to a change in a channel's mute state, optionally including DCA and mute group mutes.       |
| Common        | Send Mute            | React to a change in a channel's send mute state.                                                 |
| Common        | Fader Level          | React to a strip, matrix direct input or monitor level compared to a level.                       |
| Common        | Send Level           | React to a send's level compared to a level.                                                      |
| Common        | Fade Running         | React while a fade started by this module runs on a fader or send, or on any target.              |
| Common        | Send Tap             | React to the point a send taps its signal from.                                                   |
| Common        | Send Pan Link        | React to the pan link of a channel or aux send to a bus or matrix.                                |
| Common        | Send Pre Always On   | React to the pre always on switch of a channel or aux send to a bus or matrix.                    |
| Common        | Solo                 | React to a change in a channel's solo state.                                                      |
| Common        | Insert On            | React to a change for an insert on a channel, aux, bus, matrix or main.                           |
| Common        | Main Assign          | React to the assignment of a channel, aux or bus to a main.                                       |
| Common        | Strip Audible        | Whether a channel, aux or bus can be heard on a main: mutes, DCAs, mute groups, fader and assign. |
| Common        | Processing On        | React to a process on a strip being switched on. See below.                                       |
| Common        | Changed Since Stored | React when a level, gain or OSC Value has moved away from what its Store action saved.            |
| Connection    | Connection State     | React to whether the module talks to the console, and to a console of the configured model.       |
| Configuration | Solo Dim             | React to the dim state of the solo output.                                                        |
| Configuration | Solo Mono            | React to the mono state of the solo output.                                                       |
| Configuration | Solo LR Swap         | React to the left-right channel swap state of the solo output.                                    |
| Configuration | Talkback             | React to the status of a talkback channel.                                                        |
| Configuration | Talkback Assign      | React to the assignment of a talkback channel to a bus, matrix or main.                           |
| Control       | GPIO State           | React to a change in a GPIO's state.                                                              |
| Control       | Active Scene         | React to the currently active scene.                                                              |
| Control       | SOF Active           | React to the Sends on Fader mode.                                                                 |
| Control       | Strip Selected       | React to the channel strip selected on the console.                                               |
| FX            | FX Tempo             | Blink in the tempo of the delay time of an FX slot.                                               |
| IO            | Global Main/Alt      | React to the console-wide switch between the main and alt inputs.                                 |
| IO            | AES Status           | Status of an AES connection.                                                                      |
| Meters        | Clip                 | React to a clip on the meter of a channel, aux, bus, matrix or main.                              |
| Meters        | Signal Present       | React to a signal on the meter of a channel, aux, bus, matrix or main.                            |
| OSC           | OSC Value Matches    | React to the value at any console path compared to a number or text.                              |
| OSC           | OSC Value            | The value at any console path: a number in its units, or text.                                    |
| USB Player    | USB Recorder State   | React to the current state of the USB Recorder.                                                   |
| USB Player    | USB Player State     | React to the current state of the USB Player.                                                     |

"Processing On" knows which strips have which process: gate, low cut and high cut exist on channels only, and 48V on channels and auxes. Dynamics, EQ and phase invert exist on channels, auxes, buses, matrices and mains. 48V follows the phantom power of the strip's current input source. A strip that doesn't have the chosen process reads as off and logs one warning.

### Presets

- **Mute** and **Solo**: A button for every channel, aux, bus, matrix, main and DCA.
- **Sends on Fader**: A button for every channel, aux, bus, matrix and main.
- **Boost & Center**: A button for every channel and aux.
- **Control**: Talkback A and B, and Lights (Bright and Dark).
- **FX**: A Tap Tempo button for every FX slot, which blinks in the slot's delay time.
- **Meters**: A button for every strip of the types selected under **Meter Groups**, with the strip name and two gauges for the left and right output level. The gauges go from -60 to 0 dB: green, yellow from -18 dB and red from -6 dB. To change the range or colors, edit the gauge elements on the button after you add the preset.
- **Source Setup**: A button for every input source group that names its sources prefix + number, e.g. A1–A48 or Dante 1–Dante 64. Change the button's local variables `prefix`, `first` and `last` to name another range.

The strip buttons show the console's name for the strip, or "Mute CH 1" style text while the name is empty.

### Supported Variables

The list of all variables that are supported by this module is far too long. Please find the explanation of the variable naming scheme below:

If a variable relates to a specific channel strip (like a channel, aux, bus, matrix, dca or main), the variable name starts with the type and number of the channel strip, e.g. `ch1_` for channel 1.

The name variables of channels, auxes, matrices and mains hold the name the console shows. For a strip linked to its input source, that is the source's name.

The property names are constructed in a way that they are similar to the action names. For example, the fader level of channel 1 is available in the variable `ch1_level`.

If a variable relates to a property that is specific for one strip to another, the variable name starts with the source and destination identifiers. For example, the send level from channel 1 to bus 1 is available in the variable `ch1_to_bus1_send_level`.

The levels of Monitor 1 (Phones) and Monitor 2 (Speakers) are available in the variables `mon1_level` and `mon2_level`. The values they show are confirmed to exist on a WING Compact only, so the variables may stay empty on other models.

To use a variable in a text field, use the following syntax: `$(<connection_label>:<variable_name>)`. For example, to use the fader level of channel 1 when your connection is labelled `wing`, use `$(wing:ch1_level)`.
