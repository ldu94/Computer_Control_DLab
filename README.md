# Cicero Web

A browser sequence editor for cold-atom experiments, inspired by the BEC edition of Cicero Word Generator. This is an independent implementation. No original Windows binaries, lab settings, or proprietary drivers are included.

Open **index.html** in a desktop browser. No installation or internet connection required. Use 100% zoom for the WinForms layout. Microsoft Sans Serif is used when installed, with Tahoma and Arial as fallbacks.

## Editing

- F1 opens the sequence. Click a digital cell to toggle its base state. Click a trace to edit its cell below the grid. Right-click a timestep heading to insert, duplicate, move or delete. Columns have equal width. The Traces view uses elapsed time.
- Channels manages hardware addresses, logical names, descriptions and digital colors. The default high state is royal blue. An asterisk marks an override.
- F2 forces simulated values. F3–F5 edit analog, DDS and RWG waveforms. Choose Hold, Linear or Smooth (cubic smoothstep). Frequency is in MHz, phase in degrees and amplitude is normalized. F6 previews all traces.
- F7 defines constants and zipped scan lists. Enter $tof in a numeric field to use the current value of tof. F8 sets pulse edges relative to timestep start and end. Offsets are signed microseconds. A camera pulse with -100 and 50 starts 100 µs before imaging and ends 50 µs after. Overlaps on one channel are rejected. Overrides take precedence over pulses.
- F9 simulates iteration 0. Run List simulates every zipped iteration. Use the buttons when the browser reserves a key. Simulation timing is approximate and never drives hardware.
- File saves and loads sequence JSON, including overrides. Keep downloaded backups. Browser storage is local and may be cleared. Legacy binary sequence files are unsupported.

## Weiyi bench adapter

The full MOT example is for simulation. File → RF0 bench test creates a separate one-second single-tone example. File → Export Weiyi plan exports **one iteration**. Check it offline with Python 3.10 or later.

```sh
python weiyi.py plan.json limits.example.json
```

The example allows only slot 1 RF0 at 100 MHz up to 0.05 normalized amplitude. These numbers are illustrative, not calibrated power limits. Each active port uses one generator and explicitly zeros its other 31. The adapter inserts 500 µs idle stages and only accepts contiguous frames of 500 µs to 8 s, at most 20 s total. These are software restrictions. Fixed carrier RWG holds, main TTL, RWG DIO and FLEX 0/8 holds are supported by the translator. Limits are keyed by port, e.g. main:0 or dio:1:0 with boolean true, flex:8 with a two-number voltage range including zero. DDS, serial, GPIB, ramps and overrides remain simulation-only and are rejected by the translator.

Hardware mode is experimental and unverified. It requires a compatible lab wys.py, oasm.weiyi, the vendor interfaces, a two-card rack in slots 1 and 3, and exclusive access. Only the explicit --execute flag requests hardware output. The serial default is COM6, configurable via --serial. Initialization may affect the entire rack. Unlisted TTL and DIO bits are driven low by the mask and listed analog channels return to zero. Verify wiring, termination, allowed power and safe states independently before execution. The browser Stop button cannot interrupt hardware. Never rely on software for emergency shutdown.

## Tests

Run the JS checks and pass the generated bench plan to the offline adapter.

```sh
node test.cjs > plan.json
python weiyi.py plan.json limits.example.json
```
