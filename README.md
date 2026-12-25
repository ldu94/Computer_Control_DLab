# Goreblaster

A browser sequence editor for cold-atom experiments, inspired by the BEC edition of Cicero Word Generator. This is an independent implementation. No original Windows binaries, lab settings, or proprietary drivers are included.

## [Open Goreblaster on GitHub Pages](https://ldu94.github.io/Computer_Control_DLab/)

Edit and simulate in the hosted editor. For hardware, download the [local Bridge](https://github.com/ldu94/Computer_Control_DLab/archive/refs/heads/main.zip), extract it on the rack computer and follow [Hardware setup](#hardware-setup). Start the server on port 8765. Choose **Connect hardware → Connect local hardware** on the website. Allow the new tab, confirm the draft import, and check F10. Use F8 to assign resources and F11 to validate the sequence and request a run. Only the local tab handles hardware commands. The tabs do not sync later edits. Save any existing local draft before importing. If the browser blocks the handoff, transfer the sequence with Save sequence JSON and Open JSON.

## Start the web app

Install Python 3.10+ on the computer attached to the experiment. Open **Start.bat** on Windows, **Start.command** on macOS or run `python server.py` from this directory. Keep the terminal open. The server opens http://127.0.0.1:8765 and listens only on loopback. It starts in simulation mode. Opening index.html directly gives a standalone editor without server functions. Use File → Save and Open JSON to move sequences between those two browser origins.

## Interface language and playback

Choose **Language → 简体中文** or **语言 → English** in the top menu. The choice is stored in this browser for this origin. Switching languages keeps the experiment data and driver settings unchanged. Technical logs and some diagnostic messages remain in English.

Playback icons use green for play and resume, cyan for repeat, blue for ordered lists, purple for shuffle, amber for pause and red for stop. A filled button indicates the active simulation mode.

## Create an arrangement

The editor opens with zero channels and zero timesteps. File → Restore last autosave reopens the previous nonempty draft in this browser. Restore it before editing a new project. Save important sequences to JSON. The MOT and RF examples load only from File.

1. Open **Channels → Scan hardware**. Filter the resource list by type or source. Only Rack probe entries are detected backplane resources. Configured and adapter addresses are candidates. DDS simulation addresses are for editing. Use Manual address to enter another known address.
2. Choose **Select**, enter the channel name and click **Add to sequence**. The new track appears immediately. Each address can be used only once. Scanning never assigns channels.
3. Use **+ Timestep** to append a column. Channels and steps can be created in either order. Use the inspector for the selected step. Right-click the time ruler to insert, duplicate, move or delete a step.
4. Scroll the arrangement horizontally for more steps or vertically for more channels. The pinned labels identify each port. Expand DDS tracks to see amplitude, frequency and phase. Each RWG track has one lane showing the positive and negative RF amplitude bounds on a common per-channel scale. Multi-tone bounds use the sum of amplitudes and do not predict beating. Open the rack to inspect the RF detail.
5. Use the height and zoom controls for density. The arrangement uses equal-width steps with elapsed time on the ruler. For proportional timing, open the analog, DDS or RWG waveform editor.

**Try a scan** — File → RF0 amplitude scan → Variables (F6) → Run Manager → Check list offline → Run List. The five one-second shots request 100 MHz at amplitudes 0.01 through 0.05. Event log lists saved runs. Select a run to download its log or restore its sequence.

- **Hardware (F10)** scans at startup and on demand. Serial enumeration uses pyserial when available. USB inventory uses Windows PowerShell, macOS ioreg or Linux sysfs. These identify computer interfaces only. Main USB selection belongs to wys.intf_usb. The serial selector configures FLEX.
- The server lists configured addresses separately from detected channels. The Limits file filter shows addresses from limits.json. Detection of individual cards requires a local vendor probe. No protocol for querying the Weiyi backplane was available in the sample. A trusted, read-only rack_probe.py beside server.py can print a JSON array such as `[{"slot":1,"model":"RWG","firmware":"1.0","ports":["rwg:1:0"]}]`. The optional probe runs when scanning, including at startup. Install only a vetted script. With a probe present, all configured RWG slots must match for live access.
- **Variables** supports typed lists and linear/logarithmic generation. Use comma separators for paired lists or × for nested groups. Constants can appear in either mode. The first 100 iterations are previewed. Select an iteration by its number.
- **Run Manager** sets repeat count, random order within each repeat, and delay between shots. Each submitted queue is an immutable snapshot, limited to 10,000 shots and 32 MiB. Browser edits after submission affect future queues. Pause, Resume and Abort work across reloads. Closing a browser does not stop a run. Reloading the page requires reconnecting for a new live queue.
- **Event log** shows the latest 100 local runs. The runs directory stores sequence snapshots, UTC timestamps, actual order, per-shot variable values and outcomes. Hardware runs add the limits, plans and driver output. These files stay local and are excluded from Git. Manage disk space on the control computer.

## Plug-in racks

Click the ▦ button on a timestep to open the channel’s rack. Choose **Hold** or a plug-in. Analog and DDS also offer **Continue**. RWG starts **Off**. Digital channels offer Low or High under Hold and default to Low. Give the plug-in an instance name, check its preview and choose **Apply to step**. Cancel discards the draft. Click a named clip to reopen it. **Copy from sequence** makes an independent copy of another instance of the same channel type. Right-click a numeric field to link an existing variable, including a list-driven variable.

| Channel | Library |
| --- | --- |
| Analog | Basic function, Coil transport, Bias pulse |
| DDS | DDS envelope with independent amplitude, frequency and phase, Frequency chirp, Gaussian drive |
| RWG | Sine wave, Frequency hop, Shaped RF pulse, Evaporation ramp, Multi-tone synth |
| Digital | Pre-trigger and Pulse train |

In Multi-tone synth the first row sets the carrier in MHz. Each additional row sets a signed offset in MHz. Each tone has a normalized amplitude and phase in degrees. The preview shows the calculated RF sum and ideal spectral lines. Use **Copy from sequence** to reuse a bank. Old saved sequences with inherited banks retain that behavior under **Legacy inheritance**. Choose Hold to return to one tone. The editor accepts up to 32 distinct tones with summed amplitudes at most one full scale. This is a software bound, not a calibrated equipment limit.

### Phase references

**DDS** uses the integral of frequency since the start of the enabled sequence, plus the programmed phase offset. Continue holds the last amplitude, frequency and phase offset. It neither replays the previous envelope nor resets phase. Changing an offset can produce a jump. DDS is simulation only in this adapter.

**RWG → Sine wave** and single-tone **Hold** offer two choices. **Sequence start** (default) uses `A sin(2π f t + φ)`. Matching frequency and phase preserve continuity across adjacent sine steps. **Timestep start** uses `A sin(2π f (t − t₀) + φ)` and can intentionally jump. The compiler subtracts the cycles elapsed at the rounded carrier frequency from the programmed phase offset once per step, including steps split by TTL edges. Hardware timing relative to sequence zero requires independent verification. Changing the reference in the rack changes the plan. The alternative restart simulation in Time zoom only changes that preview.

**RWG → Frequency hop** keeps a fixed carrier and sets the desired absolute output frequency. Use the same carrier and phase offset in consecutive hop slots. The preview integrates the rounded carrier and sideband frequencies across those slots. The adapter converts output minus carrier to an SBG offset in MHz, with phase in turns. A frequency change with unchanged phase sends `(offset, amplitude, None, False)`. An amplitude-only edit leaves the tuning and phase words untouched. No carrier update is requested through `org`. Both carrier and output must be in the local MHz allowlist and the offset must fit `max_offset_MHz`. The default limits permit no hop away from 100 MHz.

The SDK’s fourth field requests a sideband phase reload when true. It uses a node timer and the initial frequency coefficient. It does not establish a calibrated RF phase at the experiment trigger. Goreblaster leaves this path disabled. Avoid inferring phase alignment across cards, across mute or changes of plug-in, or between separately started shots.

### Timestep duration units

Choose **s**, **ms** or **µs** next to a duration in the sequence header, inspector or waveform editor. Each step remembers its own selection. Switching units preserves the duration. For example, 0.25 ms becomes 250 µs. New and older steps default to ms. The ruler still gives absolute start times in ms. Sequence timing is rounded to whole microseconds and hardware limits still apply.

Right-click the value to link a variable. A new duration link uses the variable’s time unit (s, ms, us or µs) if specified, otherwise the selected step unit. The link remembers that source unit. Changing display units or editing the variable label later leaves the timing unchanged. Hover over the linked field for the converted value. Existing links default to ms.

### Time cursor and timestep output

Drag the narrow tick strip under the duration fields to scrub the yellow cursor. The numbered header above still moves entire timesteps. The bottom slider covers the full sequence in elapsed time, while the grid uses equal column widths. Enter absolute microseconds for fine positioning. The transport clock reads HH:MM:SS:ms:µs:ns. Enter 0.002 µs for 2 ns. This changes cursor precision only. The counter shows the running list position (or selected position while idle) starting at 1, divided by the list length. List indices in the editor and run data start at 0. Repeat passes count separately in transport progress. **Channel values** opens a movable window with simulated TTL states, analog levels, DDS settings and the signed instantaneous RWG sample summed over all tones for the selected iteration. **Follow simulation** follows reported progress for that iteration. These are calculated values, not hardware measurements.

During a simulation the clock automatically shows **Shot time** for the active iteration. It resets at each shot, freezes during pause and inter-shot delays, and returns to the cursor when the run ends. **Follow simulation** separately moves the editor cursor when the selected iteration matches. Hardware and indefinite holds show **Host elapsed** from dispatch, including driver startup. This is a UI estimate with interpolation between updates. It cannot measure device timing.

Open **Live variables** on the time bar or in **Tools** before or during a run. Drag its title bar to move it. The current values and units come from the queued shot. The rolling log keeps the last 32 shot starts in execution order with UTC times, shot numbers and one-based iteration numbers. The latest values remain visible after Stop. Older servers show only samples observed during browser polling, labeled **Seen UTC**. Use **Event log** for saved server runs.

The **Voltage / TTL** column shows programmed analog volts and HIGH/LOW states. For DDS and RWG, open **RF voltages** in Channel values or Channel Manager and enter the measured full-scale peak-to-peak voltage for the connected load. DDS shows amplitude times the calibration in Vpp. RWG shows instantaneous volts estimated as the signed sample in FS times half the calibration, assuming a centered waveform and flat response. The scale is saved with the sequence for display only. Uncalibrated RF outputs retain their normalized amplitude. Command-only channels have no voltage reading.

At an internal boundary the cursor shows the beginning of the next step. Right-click a header and choose **Output timestep** to inspect the ending side instead. The preview takes the last resolved TTL state and exact envelope endpoints, including any inherited tone bank. **Simulate hold** plays a single constant step with the selected duration (default 1 s, range 0.5–8000 ms). GPIB and serial commands are excluded. Hardware requires a live connection, resolved trigger warnings, no active overrides, explicit confirmation and successful adapter validation. Unsupported channels such as DDS prevent live output. The adapter requests idle after a timed hold. Stop cannot interrupt a running hardware shot.

**Output forever · until Stop** programs the endpoint once and omits the final idle stage. It does not loop shots. The controller waits for Stop and then requests idle. Closing the browser does not release the hold. The WYS8U manual (p. 56) describes last-state retention. Verify it on your rack. The status displays controller intent without hardware readback. If communication or the controller fails, outputs may remain active. Keep an independent shutdown available.

### Time zoom

Right-click a timestep header and choose **Zoom to boundary**. This centers on the end of the step, or the start of the final step. **Time zoom** in the bottom bar opens around the cursor. Choose the channel and boundary, scroll to zoom, drag to pan or use + and −. **Show cycles** centers eight RF cycles, **Fit sequence** shows the whole shot and **Reset zoom** returns to the original reference. **Back to sequence** restores the unchanged timeline. Wide RF views use an envelope to avoid aliasing.

Gold marks the reference. Δ is the simulated right value minus the left value. For a single RF tone, Δφ compares phase modulo 360°. Configured phase references follow the rules above. Multi-tone phase is carried by tone row. Restart each step resets accumulated cycles at each timestep. For fixed RWG holds, the continuous preview models frequency, phase and amplitude register rounding. The adapter avoids redundant tone writes and explicit phase resets between active frames. Neither preview establishes physical phase behavior. Do not assume phase alignment across separate shots, muted ports, reassigned tone rows or intentional phase edits. Trigger cuts inside steps do not reset modeled phase.

Use **Scope CSV** in Time zoom to compare one continuous acquisition with the selected boundary. Supply two comma-separated columns `time_ns,voltage_V` with increasing times, negative before and positive after the boundary. Align zero independently to the boundary. The orange voltage trace shares the time axis. For a single steady tone at the same frequency on both sides, the comparison fits sine, cosine and DC separately over up to eight cycles per side. Capture at least eight cycles each way at ten or more samples per cycle. The reported residual is the measured jump minus the modeled jump modulo 360°. Poor fits and sparse samples cannot establish phase continuity. This checks one transition within measurement uncertainty.

### Camera and shutter pre-triggers

Open a digital slot on the **target** step and choose **Pre-trigger**. For a shutter opening 2 ms early, use a 2000 µs lead and **Through step end**. For a camera edge 1000 µs before the target followed by 500 µs of active output, choose **Fixed width** and enter 500 µs. Width is measured from the early edge. The rest of the anchor step uses its base level. Right-click timing fields to link variables. Select **Low → High** or **High → Low** and prepare the preceding line at the starting level. Changing direction sets the target step's base level. The strip charts show the electrical output. A yellow dashed pulse shows the predicted response on the timeline and in the plug-in. Both resolved edges are shifted by the configured lead. This assumes identical opening and closing delays. If the line never returns within the sequence, the end remains open. The prediction is suppressed when there is no resolved leading transition. The preview then uses a gray guide for the step boundary.

The amber band marks the request across earlier steps. Click the µs badge to edit the source. In the rack, green shows the calculated output and a dashed line marks the anchor. F7 lists absolute intervals in µs for the selected iteration. A striped band indicates a skipped or blocked request. Hardware and simulation queues validate every submitted iteration.

A default low cell is available for an early pulse. Explicit low holds, high cells, pulse trains, F7 pulses, other pre-triggers and missing edges can produce conflicts. Older files cannot distinguish explicit low from default low. Reapply Hold → Low to protect a low interval. A channel override takes precedence.

- **Pre-trigger wins** replaces just the requested interval. Later anchor steps take precedence over earlier ones. Inspect the preview for split or merged pulses. A line already at the active level may have no new edge.
- **Skip entire trigger** (default, including older block policies) preserves existing output whenever a conflict occurs. The trigger still runs on iterations without conflicts.

Requests cannot begin before the sequence or end beyond the anchor step. Add a lead-in step if needed. Configure the opposite idle level before an active-low edge. Hardware limits still apply to every resulting frame, including the 500 µs minimum in the current adapter.

### RWG waveform entry

The supplied oasm_weiyi 0.1.7 interface uses a carrier and tone generators. See `wave.py` (rf and wave.play) and `rwg.py` (rwg_play, frq, amp and to_coe). Frequency and amplitude arrays there specify coefficients. Goreblaster does not stream raw DAC samples. The rack's RF detail uses a local phase reference and does not predict hardware phase across steps.

For a repeating waveform, select **Multi-tone synth → Import one cycle from points**. Enter the fundamental in MHz and 3–64 equally spaced signed samples, omitting the duplicate endpoint. For example, 100 MHz and `0, 0.05, 0, -0.05` produce one 100 MHz sine. **Convert to tones** replaces the draft with fixed Fourier harmonics. Check the spectrum before applying. The lowest retained harmonic becomes the carrier. Each harmonic needs hardware approval and may fall outside the device bandwidth. The importer rejects DC and Nyquist components, ignores amplitudes below 1e-10 FS and saves only the resulting tones. A one-off envelope can be drawn with **Shaped RF pulse → Piecewise linear** in simulation.

## Continuing values and trace shapes

New analog and DDS fields start in **Continue**. An arrow (↳) marks the value inherited from the previous enabled step in the same shot. This is evaluated independently for each parameter on every iteration. Disabling, reordering or editing an earlier step updates the following values. The first enabled step starts at zero volts, zero normalized amplitude, 100 MHz and zero degrees unless specified. TTL cells default to low. Blank GPIB and RS232 fields issue no new command.

Type a number or link a variable to replace Continue with an explicit Hold. Zero is an explicit setting. Clear the start field to follow the previous endpoint again, or choose Continue to remove the whole curve. When converting Continue to a ramp, the start follows the previous endpoint until you provide one. Existing saved Hold settings retain their original meaning.

| Shape | Behavior |
| --- | --- |
| Piecewise linear | In the rack, add internal breakpoints with increasing times between 0 and 100% of the step duration. |
| Linear, Smooth | Straight ramp or cubic smoothstep |
| Minimum jerk, Cosine | Quintic ramp with zero endpoint velocity and acceleration, or a half-cosine ramp |
| Exponential | Normalized exponential ramp. Positive curvature changes fastest at the end, negative at the beginning. Zero is linear. |
| Power | Normalized time raised to a positive exponent |
| Gaussian pulse | Symmetric pulse with standard deviation in percent of step duration, normalized to reach the baseline at both ends |
| Triangle pulse, Sine pulse | Symmetric triangle or half-sine with the peak at the midpoint |

Pulse fields specify start and peak. The next step inherits the start value. Right-click curve parameters to drive them from variables or lists. All shapes work in the editor, simulation and plan export. The hardware translator accepts only supported constant holds, including resolved continuations. It rejects shaped segments before a live queue starts.

## Variables and lists (F6)

1. Enter values in a numbered list, one per line, or paste comma-separated values. Alternatively select a list in **List Filler**. Step uses Start, Stop and a signed increment. Linear and Logarithmic use a point count and include both endpoints. Fill replaces the target list.
2. Click **+ Variable** beneath the list, then edit its name. You can also add a variable above the table and choose Manual, Equation or a numbered list as its source. More than one variable can share a list without adding scan dimensions.
3. Right-click a trace in the sequence grid and select its parameter, or right-click any numeric waveform field in the timestep inspector, analog, DDS, RWG or override editor. Choose a variable, or create one from the current value or an enabled list. Linked fields appear in blue. Right-click again and choose **Manual** to keep the current resolved value. Timestep durations and TTL pulse offsets use the same picker. Shape, hardware address and units are separate settings.
4. Each enabled list contributes to the scan. A comma joins lists of equal length. A × after a list starts a new nested group at the next enabled list. For example, lengths 2, 2 and 3 with a comma after List 1 and × after List 2 produce six iterations. The last group varies fastest. Shuffle changes one column's order. Use Run Manager randomization to preserve paired rows.
5. **Lock Lists** validates variable sources and protects list and variable edits. Preview an iteration by clicking its number, then simulate the list in Run Manager. Locking is optional. Save JSON to keep all assignments.

Equations accept numbers, variable names, parentheses and +, -, *, /, ^. Example: define detuning from List 1 and set an equation variable called frequency to 80 + detuning. Link frequency to the MHz field. Units are descriptive except when creating a timestep duration link. Renaming a variable updates links and equations. A linked variable cannot be deleted. Older web sequences with inline lists are migrated on load.

## Hardware setup

1. Put a trusted, reviewed copy of the lab’s `wys.py` beside `server.py` on the controller only. Install the matching OASM, oasm.weiyi, pyserial and PyD3XX packages and drivers locally. Never include the wrapper, credentials or vendor files in a public deployment. A standalone editor can export the sequence JSON and open the local Bridge from F10. Open the JSON there to scan, validate and run. Hardware authorization stays local.
2. Create a local **limits.json** using limits.example.json as a template. Only approve connected, tested ports. No file is installed automatically. MHz may be one approved number or a list of allowed frequencies across shots. The carrier is fixed within each shot. The example is for a single RF output. The translator rejects unmapped ports even when their amplitudes are zero.
3. In simulation, **Check list offline** translates the scan against limits.json or the example when there is no local profile. When oasm.weiyi is available, the check also assembles the main and RF stage bodies without a transport. It excludes FLEX, initialization and physical timing verification.
4. Close the simulation server with Ctrl+C when idle. Open **Hardware.bat** or use `python server.py --live`. F10 → select FLEX → Connect for next run. This checks the configuration and driver availability. Actual driver access occurs at shot execution. A live queue expires the connection at the end.
5. Use explicit hardware buttons in Run Manager or **Test overrides on hardware** in F2. Review the confirmation before proceeding. Live checks always require limits.json and validate all shots before the first execution. Each shot runs the adapter in a fresh process. Startup, initialization and USB transfer add latency. Inter-shot timing is not deterministic.
6. **Pause and abort only affect future hardware shots.** A driver hang or disconnection can leave outputs unknown. Verify physical idle states independently. Never use this software as an interlock or a hardware emergency stop.

 Use 100% zoom for the WinForms layout. Microsoft Sans Serif is used when installed, with Tahoma and Arial as fallbacks.

## Editing

- F1 opens the sequence. Click a digital cell to toggle its base state. Click a trace to edit its cell below the grid. Right-click a timestep heading to insert, duplicate, move or delete. Drag the numbered ruler at the top of a column to the green insertion line. All channels move together. Undo reverses a move. Pulse anchors follow step IDs and timing is recalculated.
- Channels manages hardware addresses, logical names, descriptions and digital colors. The default high state is royal blue. An asterisk marks an override.
- F2 forces simulated values. F3–F5 edit analog, DDS and RWG waveforms. Choose a curve per parameter and timestep. Frequency is in MHz, phase in degrees and amplitude is normalized. Use Preview in sequence to review overrides alongside other channels.
- F6 defines constants and scan lists. Enter $tof in a numeric field to use the current value of tof. F7 sets pulse edges relative to timestep start and end. Offsets are signed microseconds. A camera pulse with -100 and 50 starts 100 µs before imaging and ends 50 µs after. Overlaps between two ordinary F7 pulses are rejected. Overrides take precedence over pulses.
- F8 opens Channels, F9 opens Event log, F10 opens Hardware and F11 opens Run Manager.
- **Run Iteration** plays the selected iteration once. **Repeat** loops that iteration until Stop. Closing the browser leaves a server loop running. Reopen the app to stop it. The server records a loop summary instead of one log entry per pass.
- **Run List (F12)** simulates every iteration in order. **Run List in Random Order (Shift+F12)** shuffles without replacement on each pass. Both use the repeat count and delay in Run Manager. Hardware order is set separately. Use the buttons when the browser reserves a key. Simulation timing is approximate and never drives hardware.
- File saves and loads sequence JSON, including overrides. Keep downloaded backups. Browser storage is local and may be cleared. Legacy binary sequence files are unsupported.

## Reading the rack map

F10 reads the literal `rwgs` order, FT601 identifier, UART settings and FLEX layout from the local wrapper using Python syntax inspection. Scanning never imports that wrapper. Live execution imports it and can affect every configured card. A change to the wrapper since authorization requires a new scan and connection. Keep it in place throughout a retained hold, including Stop.

The chassis diagram follows physical slot order from the WYS8U manual (p. 18). The first element of `rwgs` maps to logical `rwg0` regardless of physical address. The two-slot example without a wrapper is for offline work only. OS USB and serial lists identify interfaces. Only a trusted local probe can report detected backplane cards. Confirm wiring and the actual chassis independently.

| Address | Supported path in the reviewed wrapper |
|---|---|
| `main:1` through `main:7` | Main TTL. Line 0 starts FLEX DIO 0 and is reserved. |
| `dio:<slot>:0` through `dio:<slot>:3` | Four MARK bits of `rwg_play`. Verify routing and any separate TTL register state. |
| `rwg:<slot>:0` through `rwg:<slot>:3` | RF outputs, up to 32 SBG entries per output under the default mux |
| `flex:0` through `flex:3` | AD5791 constant levels via initialized SPI 1–4 |
| `flex:8` through `flex:39` | AD5372 constant levels, logical DAC index minus 8 |

This adapter targets `flex.config(8, 3, 1, 9)` with the reviewed pin mapping. DAC 4–7 lack initialization in the supplied wrapper. The internal FLEX DDS function alone does not specify routing to a physical output or initialize external AD9910/AD9915 modules. DDS remains simulated. The main-to-FLEX trigger establishes a start event. Long-term clock alignment requires separate verification.

## Weiyi bench adapter

The full MOT example is for simulation. File → RF0 bench test creates a separate one-second single-tone example. File → Export Weiyi plan exports **one iteration**. Check it offline with Python 3.10 or later.

```sh
python weiyi.py plan.json limits.example.json
python weiyi.py plan.json limits.example.json --assemble
```

The example allows only slot 1 RF0 at 100 MHz up to 0.05 normalized amplitude. These numbers are illustrative, not calibrated power limits. By default each active port uses one generator. Static multi-tone plans require explicit per-port limits for `max_tones` and `max_offset_MHz`, and every absolute tone frequency must be in `MHz`. The sum of the amplitudes must fit `max_amp`. Unused generators on active ports are explicitly zeroed. Multi-tone operation has been checked offline only. The adapter inserts 500 µs idle stages and only accepts contiguous frames of 500 µs to 8 s, at most 20 s total. These are software restrictions. Limits are keyed by port, e.g. main:1 or dio:1:0 with boolean true, flex:8 with a two-number voltage range including zero. DDS, serial, GPIB and ramps remain simulation-only. Ordinary plans containing overrides are rejected. The separate timed override button creates a bounded plan for only the forced channels.

Hardware mode is experimental and unverified. It requires a compatible lab wys.py, oasm.weiyi, the vendor interfaces, a verified matching rack, and exclusive access. For direct CLI use, only the explicit --execute flag requests hardware output. The serial default comes from the wrapper, configurable via --serial. Initialization may affect the entire rack. The idle stage requests an empty main mask, empty MARK mask, disabled RF sources and zero for listed analog channels. There is no output readback or hardware watchdog in this adapter. Verify wiring, termination, allowed power and safe states independently before execution. Stop can request idle for an indefinite hold but cannot interrupt a hardware shot in progress. Never rely on software for emergency shutdown.

## Tests

Run the JS checks and pass the generated bench plan to the offline adapter.

```sh
python -m unittest test_server
node test.cjs > plan.json
python weiyi.py plan.json limits.example.json
python weiyi.py plan.json limits.example.json --assemble
```
