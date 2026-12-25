'use strict';
// Each rack is a draft. Only Apply replaces the channel cell.
const devices = [
  ['basic', 'Basic function', 'Analog', 'Holds, shaped ramps and breakpoints'],
  ['transport', 'Coil transport', 'Analog', 'Minimum-jerk transfer'],
  ['bias', 'Bias pulse', 'Analog', 'Rise, plateau and return'],
  ['dds', 'DDS envelope', 'DDS', 'Amplitude, frequency and phase'],
  ['chirp', 'Frequency chirp', 'DDS', 'Sweep with soft amplitude edges'],
  ['raman', 'Gaussian drive', 'DDS', 'Gaussian amplitude with phase control'],
  ['hop', 'Frequency hop', 'RWG', 'Fixed carrier, continuous sideband phase'],
  ['sine', 'Sine wave', 'RWG', 'One continuous tone within the step'],
  ['wave', 'Shaped RF pulse', 'RWG', 'Draw the amplitude envelope'],
  ['evap', 'Evaporation ramp', 'RWG', 'Exponential amplitude decay'],
  ['bank', 'Multi-tone synth', 'RWG', 'Up to 32 simultaneous RF tones'],
  ['pre', 'Pre-trigger', 'Digital', 'Advance a camera or shutter edge'],
  ['train', 'Pulse train', 'Digital', 'Delay, width, period and count']
];
const rackable = c => devices.some(d => d[2] === c.type);

const ddsHint =
  'Phase is an offset from the oscillator running since sequence start. Continue keeps the last amplitude, frequency and phase offset. It never replays a ramp or resets the oscillator.';

function rwgMode(cell) {
  if (cell.rack) return cell.rack.kind;
  const modes = fields('RWG').map(k => cell[k][2]);
  if (modes.every(x => x === 'Continue')) return 'inherited';
  if (modes.every(x => x === 'Hold')) return isRwgOff(cell) ? 'off' : 'hold';
  return 'legacy'
}

function slotTitle(cell, c) {
  if (cell.rack) return cell.rack.name;
  if (c.type === 'Digital') return cell.TTL ? 'High' : 'Low';
  if (c.type === 'RWG') return tr(({
    off: 'Off',
    inherited: 'Legacy inheritance',
    hold: 'Hold',
    legacy: 'Curve'
  })[rwgMode(cell)]);
  const modes = fields(c.type).map(k => cell[k][2]);
  return modes.every(x => x === 'Continue') ? 'Continue' : modes.every(x => !hasEnd(x)) ? 'Hold' : 'Curve'
}

function slotButton(c, s) {
  return btn('▦ &nbsp;' + (c.cells[s.id].rack ? userLabel(c.cells[s.id].rack.name) : esc(slotTitle(c.cells[s
    .id], c))), () => openRack(c, s), 'slot')
}

function openRack(c, s) {
  const dialog = $('rack'),
    type = c.type,
    original = c.cells[s.id],
    keys = fields(type);
  const digital = type === 'Digital',
    rf = type === 'RWG';
  const catalog = devices.filter(d => d[2] === type);
  let draft = clone(original),
    mode = rf ? rwgMode(draft) : draft.rack?.kind || (!digital && keys.every(k => draft[k][2] ===
        'Continue') ? 'continue' :
      digital || keys.every(k => draft[k][2] === 'Hold') ? 'hold' : rf ? 'legacy' : catalog[0][0]);
  if (!rf && !draft.rack && !['hold', 'continue', 'legacy'].includes(mode)) draft.rack = {
    kind: mode,
    name: s.name + ' · ' + catalog[0][1]
  };
  const prior = k => inherited.get(original[k]) ?? initialValue(k);
  const fixed = k => {
    const v = original[k];
    return v[2] === 'Continue' || v[0] == null ? prior(k) : v[0]
  };
  const hold = v => [v, v, 'Hold'];
  const saved = [];
  for (const channel of p.channels.filter(ch => ch.type === type))
    for (const step of p.steps) {
      const cell = channel.cells[step.id];
      if (cell !== original && cell.rack) saved.push(cell)
    }

  function selectDevice(id) {
    if (mode === id) return;
    mode = id;
    if (id.startsWith('saved:')) {
      draft = clone(saved[+id.slice(6)]);
      mode = draft.rack.kind;
      draft.rack.name += ' copy';
      return
    }
    draft = blank(type);
    if (id === 'continue' || id === 'off') return;
    if (rf && ['sine', 'hold'].includes(id)) draft.phaseRef = original.phaseRef || 'sequence';
    if (!digital)
      for (const k of keys) draft[k] = hold(fixed(k));
    if (id === 'hold') {
      if (digital) draft.TTL = original.TTL;
      return
    }
    const title = catalog.find(d => d[0] === id)[1];
    draft.rack = {
      name: title + ' · ' + (p.steps.indexOf(s) + 1),
      kind: id
    };
    if (id === 'pre') {
      draft.TTL = original.TTL;
      Object.assign(draft.rack, {
        gate: [100, 100],
        level: 1,
        untilEnd: false,
        policy: 'skip'
      });
      return
    }
    if (id === 'train') {
      draft.rack.gate = [0, 10, 100, 4];
      return
    }
    if (id === 'basic' || id === 'dds')
      for (const k of keys) draft[k] = clone(original[k]);
    if (id === 'transport') draft.V = [null, 0, 'Minimum jerk'];
    if (id === 'bias') draft.V = [null, prior('V'), 'Piecewise linear', [
      [20, 1],
      [80, 1]
    ]];
    if (id === 'wave' && original.Amplitude[2] !== 'Continue') draft.Amplitude = clone(original.Amplitude);
    if (id === 'evap') draft.Amplitude = [null, 0, 'Exponential', -3];
    if (id === 'chirp') {
      draft.MHz = [null, Number(prior('MHz')) + 1, 'Linear'];
      draft.Amplitude = [0, 0, 'Piecewise linear', [
        [10, 0.05],
        [90, 0.05]
      ]]
    }
    if (id === 'raman') draft.Amplitude = [0, 0.05, 'Gaussian pulse', 15];
    if (id === 'hop') draft.rack.carrier = original.rack?.carrier ?? fixed('MHz');
    if (id === 'bank') draft.rack.extra = [
      [1, 0.01, 0]
    ]
  }
  let actions = [],
    inputs = [];

  function button(text, fn, cls = '') {
    return `<button class="${cls}" data-do="${actions.push(fn)-1}">${text}</button>`
  }

  function number(obj, k, label, placeholder = '') {
    const val = obj[k] ?? '';
    return `<label>${esc(label)}<input type="text" autocomplete="off" aria-label="${esc(label)}" data-field="${inputs.push([obj,k])-1}" class="${String(val).startsWith('$')?'linked':''}" value="${esc(val)}" placeholder="${esc(placeholder)}"></label>`
  }
  const row = (...x) => '<div class="rackRow">' + x.join('') + '</div>';

  function curve(k) {
    const v = draft[k],
      kind = v[2],
      opt = shapeOptions[kind];
    const opts = [...shapes, 'Piecewise linear'].filter(x => !rf || x !== 'Continue');
    const selector = '<label>Function<select data-do="' + (actions.push(x => {
        const a = v[2] === 'Continue' || v[0] == null ? null : v[0],
          b = hasEnd(v[2]) ? v[1] : a ?? prior(k);
        if (x === 'Continue') {
          v.splice(0, v.length, null, null, x);
          return
        }
        v.splice(0, v.length, x === 'Hold' ? a ?? prior(k) : a, b, x);
        if (shapeOptions[x]) v.push(shapeOptions[x].value);
        if (x === 'Piecewise linear') v.push([
          [50, b]
        ])
      }) - 1) + '">' + opts.map(o => '<option ' + (o === kind ? 'selected' : '') + '>' + o + '</option>')
      .join('') + '</select></label>';
    let more = '';
    if (kind === 'Piecewise linear') {
      more = '<div class="points">' + v[3].map((pt, i) => row('<small>' + (i + 1) + '</small>', number(pt, 0,
        'Time %'), number(pt, 1, 'Level'), button('Remove', () => v[3].splice(i, 1)))).join('') + button(
        '+ Breakpoint', () => {
          const t = Number(v[3].at(-1)?.[0] ?? 0);
          v[3].push([Number.isFinite(t) ? (100 + t) / 2 : 50, v[1]])
        }) + '</div>'
    }
    return '<section class="unit" style="--rackColor:' + accents[k] + '"><strong>' + laneNames[k] + ' · ' +
      units[k] + '</strong>' + row(selector,
        kind === 'Continue' ? '<span>↳ ' + esc(prior(k)) + '</span>' : number(v, 0, 'Start', '↳ ' + prior(k)),
        hasEnd(kind) ? number(v, 1, isPulse(kind) ? 'Peak' : 'End') : '',
        opt ? number(v, 3, opt.name) : '') + more + '</section>'
  }

  function importCycle() {
    try {
      const rows = cycleTones($('cyclePoints').value, Number($('cycleFreq').value));
      const [carrier, amp, phase] = rows[0];
      draft.MHz = hold(carrier);
      draft.Amplitude = hold(amp);
      draft['Phase °'] = hold(phase);
      draft.rack.extra = rows.slice(1).map(([freq, a, d]) => [freq - carrier, a, d]);
    } catch (e) {
      $('cycleError').textContent = e.message;
      return false
    }
  }

  function controls() {
    if (mode === 'off') return '<p>' + tr('RF muted for this timestep.') + '</p>';
    if (mode === 'inherited') return '<p>' + tr(
        'Legacy inheritance keeps the previous RF settings. Select Off or a waveform to replace it.') +
      '</p>';
    if (mode === 'continue') return type === 'DDS' ? '' : '<p>' + tr('Inherit the previous endpoint') +
      '</p>';
    if (mode === 'pre') {
      const r = draft.rack;
      const choose = (label, key, items) => '<label>' + tr(label) + '<select data-do="' +
        (actions.push(v => {
          r[key] = items[+v][0];
          if (key === 'level') draft.TTL = 1 - r.level
        }) - 1) + '">' + items.map(([v, text], i) =>
          '<option value="' + i + '" ' + (v === r[key] ? 'selected' : '') + '>' + tr(text) + '</option>')
        .join('') + '</select></label>';
      return '<p>' + tr('The leading edge occurs before this step. Width starts at that edge.') + ' ' + tr(
          'Set the preceding TTL to the starting level. Changing direction sets the base to that level.') +
        '</p>' +
        row(number(r.gate, 0, 'Lead (µs)'), choose('End mode', 'untilEnd', [
            [false, 'Fixed width'],
            [true, 'Through step end']
          ]),
          r.untilEnd ? '' : number(r.gate, 1, 'Width (µs)'), choose('Trigger edge', 'level', [
            [1, 'Low → High'],
            [0, 'High → Low']
          ])) +
        row(choose('On conflict', 'policy', [
            ['force', 'Pre-trigger wins'],
            ['skip', 'Skip entire trigger']
          ]),
          '<label>' + tr('Base level in this step') + '<select data-do="' + (actions.push(v => draft.TTL = +
            v) - 1) + '">' + [0, 1].map(v => '<option value="' + v + '" ' + (draft.TTL === v ? 'selected' :
            '') + '>' + tr(v ? 'High' : 'Low') + '</option>').join('') + '</select></label>') +
        '<p>' + tr(
          'Priority replaces only the overlap and can split or merge earlier pulses. It cannot guarantee a fresh edge.'
        ) + '</p>'
    }
    if (mode === 'train') return row(...['Delay (µs)', 'Width (µs)', 'Period (µs)', 'Count'].map((x, i) =>
      number(draft.rack.gate, i, x)));
    if (digital) return row(...['Low', 'High'].map((x, i) => button(x, () => {
        draft.TTL = i;
        draft.ttlSet = true
      }, draft.TTL === i ? 'blue' : '')),
      button(tr('Reset to default low'), () => {
        draft.TTL = 0;
        draft.ttlSet = false
      }));
    if (mode === 'hop') return '<p>' + tr(
        'Keep the carrier fixed across the shot. Change the output frequency without reloading sideband phase. Changing the phase offset can cause a jump.'
        ) + '</p>' +
      row(number(draft.rack, 'carrier', 'Carrier MHz'), number(draft.MHz, 0, 'Output MHz'), number(draft
        .Amplitude, 0, 'Amplitude FS'), number(draft['Phase °'], 0, 'Phase offset °'));
    if (rf && (mode === 'hold' || mode === 'sine')) {
      const local = draft.phaseRef === 'step';
      return row('<label>' + tr('Phase reference') + '<select id="phaseReference" data-do="' + (actions.push(
            x => draft.phaseRef = x) - 1) + '"><option value="sequence">' + tr('Sequence start') +
          '</option><option value="step" ' + (local ? 'selected' : '') + '>' + tr('Timestep start') +
          '</option></select></label>') +
        '<p class="' + (local ? 'ttlNotice' : '') + '">' + tr(local ?
          'Phase is set at this timestep’s first sample. This can cause a phase jump.' :
          'Phase is specified at sequence time zero. Equal frequency and phase give a continuous sine across steps.'
        ) + '</p>' + row(number(draft.MHz, 0, 'Frequency MHz'),
          number(draft.Amplitude, 0, 'Amplitude FS'), number(draft['Phase °'], 0, 'Phase °'));
    }
    if (mode === 'hold') return row(...keys.map(k => number(draft[k], 0, laneNames[k] + ' · ' + units[k])));
    if (mode === 'bank') {
      const extra = draft.rack.extra;
      return '<p>Tone 1 sets the carrier. Remaining tones use MHz offsets from it. Amplitudes are fractions of full scale.</p>' +
        row('<small>01</small>', number(draft.MHz, 0, 'Carrier MHz'), number(draft.Amplitude, 0, 'Amplitude'),
          number(draft['Phase °'], 0, 'Phase °')) +
        extra.map((t, i) => row('<small>' + String(i + 2).padStart(2, '0') + '</small>', number(t, 0,
          'Offset MHz'), number(t, 1, 'Amplitude'), number(t, 2, 'Phase °'), button('Remove', () => extra
          .splice(i, 1)))).join('') +
        (extra.length < 31 ? button('+ Tone', () => {
          let d = 1;
          while (extra.some(t => Number(t[0]) === d)) d++;
          extra.push([d, 0, 0])
        }) : '') +
        '<details class="cycleImport"><summary>Import one cycle from points</summary>' +
        '<p>Paste 3–64 equally spaced, zero-mean samples in full-scale units. Omit the repeated endpoint. Conversion replaces the draft tones and variable links with fixed harmonics. Only the resulting tones are saved.</p>' +
        '<label>Fundamental MHz<input id="cycleFreq" placeholder="100"></label>' +
        '<label>Samples<textarea id="cyclePoints" rows="3" placeholder="0, 0.05, 0, -0.05"></textarea></label>' +
        button('Convert to tones', importCycle) + '<span id="cycleError" class="red"></span></details>'
    }
    if (mode === 'legacy') return '<p>Existing parameter curves</p>' + keys.map(k => draft[k][2] ===
      'Continue' ? row(laneNames[k] + ' ↳ ' + esc(prior(k)), button('Hold', () => draft[k] = hold(prior(
        k)))) : curve(k)).join('');
    if (rf) return row(number(draft.MHz, 0, 'Carrier MHz'), number(draft['Phase °'], 0, 'Phase °')) + curve(
      'Amplitude');
    return keys.map(curve).join('')
  }

  function redraw() {
    const scroll = dialog.querySelector('.rackBody')?.scrollTop || 0;
    actions = [];
    inputs = [];
    const tile = ([id, title, , help]) => button('<b>' + (id.startsWith('saved:') ? userLabel(title) : esc(
        title)) + '</b><small>' + esc(help) + '</small>',
      () => selectDevice(id), mode === id ? 'chosenDevice' : '');
    const rawDuration = String(s.ms).trim();
    const duration = durationDisplay(s, rawDuration.startsWith('$') ? plan?.variables[rawDuration.slice(1)] :
      s.ms);
    dialog.innerHTML = '<div class="rackHeader"><b>Goreblaster &nbsp; / &nbsp; ' + type + '</b><span>' + esc(c
        .name) + ' &nbsp; › &nbsp; ' + esc(s.name) + ' · ' + esc(duration) + ' ' + unitLabel(durationUnit(
        s)) + '</span>' + button('×', () =>
        dialog.close()) + '</div>' +
      '<div class="rackMain"><div class="deviceList"><h3>Step output</h3>' + (rf ? tile(['off', 'Off', type,
        'Mute RF'
      ]) : digital ? '' : tile(['continue',
        'Continue', type, 'Inherit the previous endpoint'
      ])) + tile(['hold', 'Hold', type, rf ? 'Hold one RF tone' : 'Set constant values']) +
      '<h3>Plug-in library</h3>' + catalog.map(tile).join('') + (saved.length ?
        '<h3>Copy from sequence</h3>' + saved.map((x, i) => tile(['saved:' + i, x.rack.name, type,
          'Independent copy'
        ])).join('') : '') + '</div>' +
      '<div class="rackBody">' + (draft.rack ? '<label>Instance name<input id="rackName" value="' + esc(draft
        .rack.name) + '" maxlength="80"></label>' : '') +
      (type === 'DDS' ? '<p>' + tr(ddsHint) + '</p>' : '') + controls() + '<div id="rackPreview"></div>' +
      '</div></div>' +
      '<div class="rackFooter"><span id="rackMessage"></span>' + button('Cancel', () => dialog.close()) +
      button('Apply to step', apply, 'blue') + '</div><div id="rackLink" hidden></div>';
    dialog.querySelector('.rackBody').scrollTop = scroll;
    preview();
    localize(dialog)
  }

  function compileDraft(review = false) {
    if (draft.rack && !draft.rack.name.trim()) throw Error('Name this plug-in.');
    const q = clone(p),
      ch = q.channels.find(x => x.id === c.id);
    ch.cells[s.id] = draft;
    ch.override = null;
    q.steps.find(x => x.id === s.id).enabled = true;
    const compiled = compile(q, q.iteration, review);
    const frames = compiled.frames.filter(f => f.step === s.id);
    return {
      compiled,
      frames,
      j: q.channels.indexOf(ch)
    }
  }

  function plot(title, color, ys) {
    let low = Math.min(...ys),
      high = Math.max(...ys);
    if (high === low) {
      low -= .5;
      high += .5
    }
    const points = ys.map((v, i) => [i * 680 / (ys.length - 1), 56 - 50 * (v - low) / (high - low)].join(','))
      .join(' ');
    return '<div class="rackPlot"><small>' + esc(title) + ' · ' + (+Math.min(...ys).toPrecision(5)) + ' … ' +
      (+Math.max(...ys).toPrecision(5)) +
      '</small><svg viewBox="0 0 680 62" preserveAspectRatio="none"><polyline fill="none" stroke="' + color +
      '" stroke-width="1.6" points="' + points + '"/></svg></div>'
  }

  function preview() {
    const out = $('rackPreview'),
      msg = $('rackMessage');
    try {
      const {
        frames,
        compiled,
        j
      } = compileDraft(true), f = frames[0], r = f.out[j], tones = r.tones;
      let html = '';
      const signal = rf ? t => rwgSample(compiled, j, s.id, f.origin + t) : null;
      if (tones) {
        const carrier = r.values.MHz[0],
          freqs = tones.map(t => carrier + t[0]),
          max = Math.max(...freqs),
          min = Math.min(...freqs);
        const span = Math.min(f.span, 12 / max);
        const ys = Array.from({
          length: 801
        }, (_, i) => signal(span * i / 800));
        const level = Math.max(.00001, ...tones.map(t => t[1]));
        html = plot('RF sum · first ' + (span * 1000).toFixed(2) + ' ns', '#59dacc', ys) +
          '<div class="rackPlot"><small>Line spectrum · ' + min + ' to ' + max + ' MHz · Σ amplitude ' + (+
            tones.reduce((a, t) => a + t[1], 0).toPrecision(6)) +
          ' FS</small><svg viewBox="0 0 680 62" preserveAspectRatio="none">' + tones.map((t, i) => {
            const x = max === min ? 340 : 10 + 660 * (freqs[i] - min) / (max - min);
            return '<path stroke="#c19bff" stroke-width="3" d="M' + x + ' 60v-' + (55 * t[1] / level) +
              '"><title>' + freqs[i] + ' MHz · ' + t[1] + ' FS</title></path>'
          }).join('') + '</svg></div>'
      } else if (rf && r.values.MHz[2] === 'Hold' && r.values['Phase °'][2] === 'Hold') {
        const freq = r.values.MHz[0],
          amp = r.values.Amplitude;
        const duration = Math.min(8 / freq, f.span);
        const envelope = Array.from({
          length: 401
        }, (_, i) => sample(amp, i / 400));
        const peak = envelope.indexOf(Math.max(...envelope)) / 400;
        const start = Math.min(f.span - duration, Math.max(0, peak * f.span - duration / 2));
        html = plot('RF detail · ' + freq + ' MHz · ' + (duration * 1000).toPrecision(4) +
          ' ns near peak',
          '#b398ff', Array.from({
            length: 513
          }, (_, i) => signal(start + duration * i / 512)));
        html += plot('Envelope · full step · ' + f.span + ' µs · FS', accents.Amplitude, envelope)
      } else if (mode === 'pre') {
        const e = compiled.triggers.find(t => t.anchor === s.id && t.ch === c.id);
        if (e.invalid) throw Error(e.error);
        const response = expectedPulse(compiled, e, j);
        const pad = Math.max(1, Math.ceil((e.end - e.start) * .18));
        const from = Math.max(0, e.start - pad);
        const to = Math.max(f.origin, e.end, response?.end ?? (e.end + e.lead)) + pad;
        const X = t => 680 * (t - from) / (to - from);
        const path = compiled.frames.filter(t => t.start < to && from < t.end).map((t, i) =>
          (i ? 'L' : 'M') + X(Math.max(from, t.start)) + ' ' + (t.out[j].values.TTL ? 9 : 53) + 'H' + X(Math
            .min(to, t.end))).join('');
        const affected = compiled.steps.filter(t => t.start < e.end && t.end > e.start).map(t => esc(t.name));
        const warnings = compiled.triggers.filter(t => t.ch === c.id && t.issues.length);
        const active = e.value ? 15 : 47,
          idle = 62 - active;
        const dashed = response ? 'M0 ' + idle + 'H' + X(response.start) + 'V' + active +
          (response.end === null ? 'H680' : 'H' + X(response.end) + 'V' + idle + 'H680') : '';
        html = '<div class="rackPlot pulseComparison"><small>' + tr('Requested interval') + ' ' + e.start +
          '–' + e.end + ' µs</small>' +
          (response ? '<small class="responseKey">' + tr('Expected response') + ' ' + response.start + '–' +
            (response.end === null ? tr('Open end') : response.end + ' µs') + '</small>' : '') +
          '<svg viewBox="0 0 680 62" preserveAspectRatio="none"><rect x="' + X(e.start) + '" width="' + (X(e
            .end) - X(e.start)) +
          '" height="62" fill="#ffb64424"/><path d="M' + X(f.origin) +
          ' 0V62" stroke="#697786" stroke-dasharray="2 4"/>' +
          '<path d="' + path +
          '" fill="none" stroke="#66e2ce" stroke-width="2" vector-effect="non-scaling-stroke"/>' +
          (response ? '<path class="delayedPulse" d="' + dashed + '" vector-effect="non-scaling-stroke"/>' :
            '') +
          '</svg></div><p>' + tr(response ?
            'Solid green is the electrical TTL. Yellow dashes predict the device pulse if both edges are delayed by the lead time.' :
            'No confirmed transition. Gray dashes mark the step start only.') +
          '</p><p>' + tr('Affected steps') + ' · ' + affected.join(' → ') + '</p>' +
          warnings.map(t => '<div class="ttlNotice ' + (t.blocked ? 'blocked' : '') + '">' + esc(
            triggerSummary(t)) + '</div>').join('')
      } else if (digital) {
        const span = f.span;
        const path = frames.map((a, i) => (i ? 'L' : 'M') + ((a.start - f.origin) * 680 / span) + ' ' + (a
          .out[j].values.TTL ? 6 : 56) + 'H' + ((a.end - f.origin) * 680 / span)).join('');
        html = '<div class="rackPlot"><small>TTL · ' + span +
          ' µs</small><svg viewBox="0 0 680 62" preserveAspectRatio="none"><path d="' + path +
          '" stroke="#81b6ff" fill="none" stroke-width="2"/></svg></div>'
      } else
        for (const k of keys) {
          const v = r.values[k];
          html += plot(laneNames[k] + ' · ' + units[k], accents[k], Array.from({
            length: 401
          }, (_, i) => sample(v, i / 400)))
        }
      out.innerHTML = html;
      msg.textContent = c.override ? 'Override active. Preview shows underlying step.' : !s.enabled ?
        'Step disabled. Preview assumes it is enabled.' :
        'Right-click a number to link a variable · iteration ' + (p.iteration + 1) + ' / ' + compiled.count;
      localize(msg);
      localize(out);
      msg.className = ''
    } catch (e) {
      out.innerHTML = '';
      msg.textContent = e.message;
      msg.className = 'red'
    }
  }

  function apply() {
    try {
      if (digital && mode === 'hold') draft.ttlSet = draft.ttlSet !== false;
      if (digital) {
        // Allow one offending cell to be repaired while other conflicts remain.
        const {
          compiled
        } = compileDraft(true);
        const blocked = compiled.triggers.find(t => t.blocked && t.ch === c.id && t.anchor === s.id);
        if (blocked) throw Error(blocked.error)
      } else compileDraft()
    } catch (e) {
      preview();
      $('rackMessage').textContent = e.message;
      $('rackMessage').className = 'red';
      return
    }
    dialog.close();
    act(() => {
      c.cells[s.id] = clone(draft);
      ci = p.channels.indexOf(c);
      si = p.steps.indexOf(s)
    })
  }
  dialog.oninput = e => {
    const el = e.target;
    if (el.id === 'rackName') draft.rack.name = el.value;
    else if (el.hasAttribute('data-field')) {
      const [o, k] = inputs[el.dataset.field];
      o[k] = el.value.trim();
      el.classList.toggle('linked', o[k].startsWith('$'))
    } else return;
    preview()
  };
  dialog.onchange = e => {
    if (e.target.matches('select[data-do]')) {
      actions[e.target.dataset.do](e.target.value);
      redraw()
    }
  };
  dialog.onclick = e => {
    const b = e.target.closest('button[data-do]');
    if (b) {
      if (actions[b.dataset.do]() === false) return;
      if (dialog.open) redraw()
    } else $('rackLink').hidden = true
  };
  dialog.oncontextmenu = e => {
    e.stopPropagation();
    const el = e.target;
    if (!el.hasAttribute('data-field')) return;
    e.preventDefault();
    const [o, k] = inputs[el.dataset.field];
    const link = $('rackLink');
    link.hidden = false;
    link.innerHTML = button(tr('Manual'), () => {
      if (String(o[k]).startsWith('$')) o[k] = plan?.variables[o[k].slice(1)] ?? 0
    }) + p.vars.map(v => button(esc(v.name), () => o[k] = '$' + v.name)).join('');
    const b = dialog.getBoundingClientRect();
    link.style.left = Math.max(0, Math.min(b.width - 190, e.clientX - b.left)) + 'px';
    link.style.top = Math.max(0, Math.min(b.height - link.offsetHeight - 5, e.clientY - b.top)) + 'px'
  };
  dialog.onkeydown = e => e.stopPropagation();
  redraw();
  dialog.showModal()
}
