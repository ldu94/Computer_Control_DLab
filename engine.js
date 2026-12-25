'use strict';
const types = ['Digital', 'Analog', 'DDS', 'RWG', 'GPIB', 'RS232'];
const fields = t => t === 'Analog' ? ['V'] : ['DDS', 'RWG'].includes(t) ? ['Amplitude', 'MHz', 'Phase °'] :
  t === 'Digital' ? ['TTL'] : ['Command'];

function blank(t, mode = t === 'RWG' ? 'Hold' : 'Continue') {
  return Object.fromEntries(fields(t).map(k => [k, t === 'Digital' ? 0 : k === 'Command' ? '' : [initialValue(
    k), initialValue(k), mode]]))
}

function isRwgOff(cell) {
  return !cell.rack && !cell.phaseRef && fields('RWG').every(k => cell[k][2] === 'Hold' && cell[k][0] ===
    initialValue(k))
}

function example() {
  const p = {
    version: 1,
    name: 'MOT loading & time of flight',
    notes: 'Example only. Check every physical assignment before use.',
    iteration: 0,
    steps: ['Load MOT', 'Compress', 'Molasses', 'Pump', 'Release', 'TOF', 'Image', 'Reset'].map((name, i) =>
      ({
        id: 's' + i,
        name,
        ms: [500, 25, 6, 0.5, 1, '$tof', 0.2, 5][i],
        enabled: true,
        group: i < 4 ? 'Preparation' : i < 6 ? 'Expansion' : 'Detection'
      })),
    vars: [{
      name: 'tof',
      values: '4, 8, 12, 16',
      unit: 'ms'
    }],
    channels: [],
    pulses: [{
      name: 'Camera trigger',
      ch: 'c5',
      start: 's6',
      end: 's6',
      a: -100,
      b: 50,
      value: 1
    }]
  };
  const data = [
    ['Digital', 'MOT beams', 'main:1', '11100000'],
    ['Digital', 'Repump', 'main:2', '11110010'],
    ['Digital', 'Quadrupole', 'main:3', '11000000'],
    ['Digital', 'Optical pump', 'main:4', '00010000'],
    ['Digital', 'Imaging AOM', 'main:5', '00000010'],
    ['Digital', 'Camera TTL', 'main:6', '00000000'],
    ['Digital', 'Shutter', 'main:7', '11111110'],
    ['Analog', 'Coil current', 'flex:0', [4, [4, 7],
      [7, 0], 0, 0, 0, 0, 0
    ]],
    ['Analog', 'Bias field', 'flex:8', [0, [0, 1.5], 1.5, [1.5, 3], 3, 3, 3, [3, 0]]],
    ['DDS', 'Cooling DDS', 'dds:0', [.85, [.85, .45],
      [.45, .1], 0, 0, 0, 0, 0
    ]],
    ['RWG', 'Trap RF', 'rwg:1:0', [.05, .05, [.05, 0], 0, 0, 0, 0, 0]],
    ['RWG', 'Probe RF', 'rwg:3:0', [0, 0, 0, 0, 0, 0, .04, 0]]
  ];
  data.forEach(([type, name, port, vs], i) => {
    const c = {
      id: 'c' + i,
      type,
      name,
      port,
      description: '',
      cells: {},
      override: null
    };
    p.steps.forEach((s, j) => {
      let v = vs[j],
        x = c.cells[s.id] = blank(type);
      x[fields(type)[0]] = i < 7 ? +v : Array.isArray(v) ? [...v, 'Linear'] : [v, v, 'Hold'];
      if (type === 'DDS') x.MHz = [80, 80, 'Hold']
    });
    p.channels.push(c)
  });
  return p
}

// Convert older inline scans without changing the order of their iterations.
function upgradeLists(p) {
  if (p.lists) return p;
  p.lists = [];
  for (const v of p.vars) {
    if (v.values.includes(',')) {
      v.list = p.lists.push({
        enabled: true,
        cross: !!p.nested,
        values: v.values.replace(/,\s*/g, '\n')
      });
      v.values = v.values.split(',')[0].trim()
    }
  }
  while (p.lists.length < 10) p.lists.push({
    enabled: false,
    cross: false,
    values: ''
  });
  delete p.nested;
  return p
}

function listNumbers(raw, n) {
  const text = raw.trim();
  const a = text.split(/[,;\s]+/).map(Number);
  if (!text || !a.every(Number.isFinite) || /^[,;]|[,;]$|[,;]\s*[,;]/.test(text)) throw Error(
    'Enter numbers in List ' + n);
  return a
}

// Parse numeric equations without executing user-provided JavaScript.
function equation(text, get) {
  const tokens = text.match(/(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?|\$?[A-Za-z_]\w*|\S/g) || [];
  let i = 0;
  const prec = {
    '+': 1,
    '-': 1,
    '*': 2,
    '/': 2,
    '^': 3
  };

  function expr(min = 0) {
    const t = tokens[i++];
    let x;
    if (t === '(') {
      x = expr();
      if (tokens[i++] !== ')') throw Error('Missing closing parenthesis')
    } else if (t === '-' || t === '+') x = (t === '-' ? -1 : 1) * expr(3);
    else if (t && /^\$?[A-Za-z_]/.test(t)) x = get(t.replace(/^\$/, ''));
    else if (Number.isFinite(Number(t))) x = Number(t);
    else throw Error('Invalid equation: ' + text);
    while (Object.hasOwn(prec, tokens[i]) && prec[tokens[i]] >= min) {
      const op = tokens[i++],
        y = expr(prec[op] + (op === '^' ? 0 : 1));
      x = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : x ** y
    }
    return x
  }
  const value = expr();
  if (i !== tokens.length || !Number.isFinite(value)) throw Error('Invalid equation: ' + text);
  return value
}

function resolveVariables(source, index) {
  const p = source.lists ? source : upgradeLists({
    ...source,
    vars: source.vars.map(v => ({
      ...v
    }))
  });
  const groups = [],
    listValues = [],
    vars = new Map(),
    variables = Object.create(null);
  let split = true,
    count = 1;
  p.lists.forEach((l, i) => {
    if (!l.enabled) return;
    const vals = listNumbers(l.values, i + 1);
    if (split) {
      groups.push({
        length: vals.length,
        lists: []
      });
      count *= vals.length;
      if (count > 10000) throw Error('Limit scan to 10,000 iterations')
    }
    const g = groups.at(-1);
    if (g.length !== vals.length) throw Error('Match list lengths in Lists ' + g.lists[0][0] + ' and ' + (
      i + 1) + ' or use × between them');
    g.lists.push([i + 1, vals]);
    split = l.cross
  });
  if (!Number.isInteger(index) || index < 0 || index >= count) throw Error('Iteration outside scan list');
  let cursor = index;
  for (const group of groups.reverse()) {
    for (const [n, vals] of group.lists) listValues[n] = vals[cursor % group.length];
    cursor = Math.floor(cursor / group.length)
  }
  for (const v of p.vars) {
    if (!/^[a-zA-Z_]\w*$/.test(v.name) || vars.has(v.name)) throw Error('Use unique variable names');
    vars.set(v.name, v);
    variables[v.name] = undefined
  }
  const visiting = new Set();

  function get(k) {
    if (!vars.has(k)) throw Error('Unknown variable: ' + k);
    if (variables[k] !== undefined) return variables[k];
    if (visiting.has(k)) throw Error('Circular equation involving ' + k);
    visiting.add(k);
    const v = vars.get(k);
    if (v.list && listValues[v.list] === undefined) throw Error(k + ' uses disabled List ' + v.list);
    const x = v.list ? listValues[v.list] : v.formula ? equation(v.values, get) : String(v.values).trim() ?
      Number(v.values) : NaN;
    if (!Number.isFinite(x)) throw Error('Invalid value for ' + k);
    visiting.delete(k);
    return variables[k] = x
  }
  for (const k of vars.keys()) get(k);
  return {
    count,
    variables,
    listValues
  }
}

// Resolve requests by anchor order. A later anchor may explicitly take priority.
// Keep the existing TTL definitions intact so moving/removing a plugin restores them.
function resolveTriggers(p, steps, pulses, num, check, review) {
  const triggers = [];
  for (const c of p.channels) {
    if (c.type !== 'Digital' || c.override) continue;
    const layers = pulses.filter(x => x.ch === c.id);
    const source = (t) => layers.find(x => x.start <= t && t < x.end);
    const stepAt = t => steps.find(s => s.start <= t && t < s.end);
    for (const s of steps) {
      const r = c.cells[s.id].rack;
      if (r?.kind !== 'pre') continue;
      const policy = r.policy === 'block' ? 'skip' : r.policy;
      const lead = num(r.gate[0]),
        start = s.start - lead;
      const width = r.untilEnd ? s.end - start : num(r.gate[1]),
        end = start + width;
      const tag = c.name + ' / ' + s.name + ' / ' + r.name;
      check(Number.isSafeInteger(lead) && lead > 0 && Number.isSafeInteger(width) && width > 0 && [0, 1]
        .includes(r.level) && ['force', 'skip'].includes(policy), tag +
        ' · Use positive integer µs and a valid policy');
      if (start < 0 || end > s.end) {
        const error = tag + ' · ' + (start < 0 ? 'Add at least ' + (-start) + ' µs before this step' :
          'Pulse ends ' + (end - s.end) + ' µs after its anchor step');
        if (!review) throw Error(error);
        triggers.push({
          ch: c.id,
          anchor: s.id,
          name: r.name,
          start,
          end,
          lead,
          value: r.level,
          policy,
          issues: [error],
          error,
          blocked: true,
          skipped: false,
          invalid: true
        });
        continue
      }
      const issues = new Set();
      const touched = steps.filter(t => t.start < end && start < t.end);
      for (const t of touched) {
        const cell = c.cells[t.id];
        if (t !== s && (cell.TTL || cell.ttlSet || cell.rack))
          issues.add(t.name + ' · ' + (cell.rack?.name || (cell.TTL ? 'High' : 'Low')));
      }
      for (const x of layers)
        if (x.start < end && start < x.end)
          issues.add(x.name + ' [' + Math.max(start, x.start) + '–' + Math.min(end, x.end) + ' µs]');
      for (const [t, reason] of [
          [start - 1, 'No leading edge'],
          [end, 'No trailing edge']
        ]) {
        const step = stepAt(t);
        if (step && (source(t)?.value ?? c.cells[step.id].TTL) === r.level)
          issues.add(reason + ' · ' + step.name);
      }
      if (!start) issues.add('Initial level unknown at sequence start');
      const conflict = issues.size > 0;
      const event = {
        ch: c.id,
        anchor: s.id,
        name: r.name,
        start,
        end,
        lead,
        value: r.level,
        policy,
        issues: [...issues],
        blocked: false,
        skipped: conflict && policy === 'skip'
      };
      triggers.push(event);
      if (!event.blocked && !event.skipped) layers.unshift(event);
    }
  }
  return triggers
}

// Manual steps remain stored in ms. A variable link remembers its source
// unit independently of the editor's display unit.
const durationUnits = ['s', 'ms', 'us'];

function durationUnit(step) {
  return durationUnits.includes(step.durationUnit) ? step.durationUnit : 'ms'
}

function unitLabel(unit) {
  return unit === 'us' ? 'µs' : unit
}

function convertDuration(value, from, to) {
  if (!durationUnits.includes(from) || !durationUnits.includes(to)) throw Error('Invalid duration unit');
  if (from === to || String(value).trim() === '' || !Number.isFinite(Number(value))) return value;
  // Shift decimal exponents so 1.001 ms displays as exactly 1001 µs.
  const [mantissa, exponent = 0] = String(Number(value)).split('e');
  return Number(mantissa + 'e' + (+exponent + 3 * (durationUnits.indexOf(to) - durationUnits.indexOf(from))))
}

function durationSource(step) {
  return String(step.ms).trim().startsWith('$') ? step.durationSource ?? 'ms' : 'ms'
}

function durationDisplay(step, raw = step.ms) {
  return convertDuration(raw, durationSource(step), durationUnit(step))
}

function compile(p, index = p.iteration, review = false) {
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  };
  check(p.version === 1 && typeof p.name === 'string' && p.steps.length, 'Invalid sequence');
  const {
    count,
    variables
  } = resolveVariables(p, index);

  function num(x) {
    const s = String(x).trim(),
      v = s.startsWith('$') ? variables[s.slice(1)] : null,
      n = v != null ? v : s ? Number(s) : NaN;
    check(Number.isFinite(n), 'Invalid number or variable: ' + s);
    return n
  }
  let total = 0;
  const steps = p.steps.filter(s => s.enabled).map(s => {
    const us = Math.round(convertDuration(num(s.ms), durationSource(s), 'us'));
    check(us > 0 && Number.isSafeInteger(total + us), 'Invalid duration in ' + s.name);
    let start = total;
    total += us;
    return {
      ...s,
      start,
      us,
      end: total
    }
  });
  check(total, 'Enable at least one timestep');
  for (const list of [p.steps, p.channels]) check(new Set(list.map(s => s.id)).size === list.length && list
    .every(s => /^[\w-]+$/.test(s.id) && typeof s.name === 'string'), 'Invalid or duplicate IDs');
  const ports = new Set(),
    pulses = [];
  for (const c of p.channels) {
    check(types.includes(c.type) && c.port.trim() && !ports.has(c.port.toLowerCase().trim()),
      'Missing or duplicate port: ' + c.port);
    ports.add(c.port.trim().toLowerCase());
    for (const s of p.steps) check(c.cells[s.id] && fields(c.type).every(k => Object.hasOwn(c.cells[s.id],
      k)), 'Missing cell in ' + c.name)
  }
  for (const x of p.pulses) {
    check(p.channels.some(c => c.id === x.ch && c.type === 'Digital'), 'Missing TTL channel');
    const a = steps.find(s => s.id === x.start),
      b = steps.find(s => s.id === x.end);
    check(a && b, 'Disabled pulse anchor: ' + x.name);
    let start = a.start + Math.round(num(x.a)),
      end = b.end + Math.round(num(x.b));
    check(start >= 0 && end <= total && end > start && [0, 1].includes(x.value),
      'Pulse outside sequence or inverted: ' + x.name);
    check(!pulses.some(y => y.ch === x.ch && y.start < end && start < y.end), 'Overlapping pulses: ' + x
      .name);
    pulses.push({
      ...x,
      start,
      end
    })
  }
  // A train is local to its step and never changes the base digital value.
  for (const c of p.channels)
    for (const s of steps) {
      const r = c.cells[s.id].rack;
      if (!r || c.override) continue;
      check(typeof r.name === 'string' && r.name.trim(), 'Name the plug-in');
      if (r.kind === 'train') {
        const [delay, width, period, repeats] = r.gate.map(num);
        check(c.type === 'Digital' && [delay, width, period, repeats].every(Number.isSafeInteger) && delay >=
          0 &&
          width > 0 && period >= width && repeats > 0 && repeats <= 1024 && delay + (repeats - 1) * period +
          width <= s.us,
          'Check pulse width, period, count and timestep duration');
        const start = s.start + delay;
        check(!pulses.some(x => x.ch === c.id && x.start < s.end && s.start < x.end),
          'Remove overlapping pulse definitions');
        for (let i = 0; i < repeats; i++) pulses.push({
          ch: c.id,
          name: r.name,
          start: start + i * period,
          end: start + i * period + width,
          value: 1
        });
      }
    }
  const triggers = resolveTriggers(p, steps, pulses, num, check, review);
  const outputs = triggers.filter(x => !x.blocked && !x.skipped).reverse().concat(pulses);
  const cuts = [...new Set([0, ...steps.map(s => s.end), ...outputs.flatMap(x => [x.start, x.end])])].sort((a,
    b) => a - b);
  // Store endpoints per channel and parameter, scoped to this iteration.
  // A TTL boundary can split a waveform without ending the timestep.
  const endpoints = new Map(p.channels.map(c => [c, {}]));
  const frames = cuts.slice(1).map((end, i) => {
    let start = cuts[i],
      s = steps.find(t => t.end > start),
      out = [];
    for (const c of p.channels) {
      let cell = c.override || c.cells[s.id],
        values = {};
      for (const k of fields(c.type)) {
        const v = cell[k];
        if (k === 'TTL') {
          values[k] = c.override ? v : outputs.find(x => x.ch === c.id && x.start <= start && start < x
            .end)?.value ?? v;
          check([0, 1].includes(values[k]), 'Invalid TTL');
          continue
        }
        if (k === 'Command') {
          values[k] = v;
          continue
        }
        const last = endpoints.get(c);
        const wave = waveform(v, k, last[k] ?? initialValue(k), num, !!c.override);
        const [a, b] = wave;
        if (end === s.end) last[k] = sample(wave, 1);
        if (k === 'Amplitude') check(Math.min(a, b) >= 0 && Math.max(a, b) <= 1,
          'Amplitude outside 0–1 in ' + c.name);
        if (k === 'MHz') check(Math.min(a, b) > 0, 'Frequency must be positive');
        values[k] = wave
      }
      // Preserve inherited banks in older saved sequences.
      let tones;
      if (c.type === 'RWG' && !c.override) {
        const last = endpoints.get(c);
        if (cell.rack?.kind === 'bank') {
          check(fields('RWG').every(k => values[k][2] === 'Hold'),
            'Tone bank requires static parameters');
          tones = [
            [0, values.Amplitude[0], values['Phase °'][0]], ...cell.rack.extra.map(row => row.map(num))
          ];
          check(tones.length <= 32 && new Set(tones.map(t => t[0])).size === tones.length,
            'Use up to 32 distinct tone frequencies');
          check(tones.every(t => t.length === 3 && values.MHz[0] + t[0] > 0 && t[1] >= 0) && tones.reduce(
              (a, t) => a + t[1], 0) <= 1,
            'Check frequencies and amplitudes. Total amplitude must be at most 1 FS.');
        } else if (fields('RWG').every(k => cell[k][2] === 'Continue')) tones = last.tones;
        if (end === s.end) last.tones = tones
      }
      // The adapter accepts a phase offset on a running carrier. Convert once
      // per timestep, including when a TTL edge subdivides the frame.
      let reference;
      if (c.type === 'RWG' && !c.override && ['sine', 'hold'].includes(cell.rack?.kind ?? 'hold') &&
        fields('RWG').every(k => cell[k][2] === 'Hold')) {
        const ref = cell.phaseRef ?? 'sequence';
        check(['sequence', 'step'].includes(ref), 'Invalid phase reference');
        const phase = values['Phase °'][0];
        reference = {
          phaseRef: ref,
          phaseInput: phase,
          off: isRwgOff(cell)
        };
        if (ref === 'step') {
          const freq = rwgWords(values.MHz[0], 0, 0, 0).mhz;
          const offset = phase - 360 * ((s.start * freq) % 1);
          values['Phase °'] = [offset, offset, 'Hold']
        }
      }
      if (c.type === 'RWG' && cell.rack?.kind === 'hop' && !c.override) {
        const hopCarrier = num(cell.rack.carrier);
        check(hopCarrier > 0 && Math.abs(values.MHz[0] - hopCarrier) < 125 &&
          fields('RWG').every(k => values[k][2] === 'Hold'),
          'Use a fixed carrier and an offset below 125 MHz');
        reference = {
          hopCarrier
        }
      }
      out.push({
        ...reference,
        ...(tones ? {
          tones
        } : {}),
        ...(cell.rack ? {
          plugin: cell.rack.name
        } : {}),
        id: c.id,
        type: c.type,
        port: c.port,
        values,
        override: !!c.override
      })
    }
    return {
      step: s.id,
      start,
      end,
      origin: s.start,
      span: s.us,
      out
    }
  });
  // Muted slots have no frequency requirement. Keep the physical carrier
  // fixed even if the first explicit waveform comes after a silent step.
  for (const [j, c] of p.channels.entries()) {
    if (c.type !== 'RWG') continue;
    const muted = r => !r.tones && r.values.Amplitude[2] === 'Hold' && r.values.Amplitude[0] === 0;
    const active = frames.find(f => !muted(f.out[j]));
    if (!active) continue;
    const carrier = active.out[j].hopCarrier ?? active.out[j].values.MHz[0];
    for (const f of frames) {
      const r = f.out[j];
      if (r.off)
        r.values.MHz = [carrier, carrier, 'Hold']
    }
  }
  return {
    name: p.name,
    variables,
    index,
    count,
    total,
    steps,
    pulses,
    triggers,
    frames
  }
}

const shapes = ['Continue', 'Hold', 'Linear', 'Smooth', 'Minimum jerk', 'Cosine', 'Exponential', 'Power',
  'Gaussian pulse', 'Triangle pulse', 'Sine pulse'
];
const shapeOptions = {
  Exponential: {
    name: 'Curvature',
    value: 3,
    min: -30,
    max: 30
  },
  Power: {
    name: 'Exponent',
    value: 2,
    min: 0.05,
    max: 30
  },
  'Gaussian pulse': {
    name: 'Width σ (%)',
    value: 15,
    min: 1,
    max: 100
  }
};

function isPulse(shape) {
  return shape.endsWith(' pulse')
}

function hasEnd(shape) {
  return shape !== 'Hold' && shape !== 'Continue'
}

function initialValue(k) {
  return k === 'MHz' ? 100 : 0
}

function waveform(v, k, previous, num, override) {
  if (!Array.isArray(v) || !(shapes.includes(v[2]) || v[2] === 'Piecewise linear')) throw Error(
    'Bad waveform');
  const mode = override ? 'Hold' : v[2];
  if (mode === 'Continue') return [previous, previous, 'Hold'];
  const start = v[0] == null || v[0] === '' ? previous : num(v[0]);
  const end = hasEnd(mode) ? num(v[1]) : start;
  const result = [start, end, mode],
    opt = shapeOptions[mode];
  if (mode === 'Piecewise linear') {
    const points = v[3].map(([percent, y]) => [num(percent) / 100, num(y)]);
    if (!points.length || points.some(([x, y], i) => x <= 0 || x >= 1 || (i && x <= points[i - 1][0]) ||
        (k === 'MHz' && y <= 0) || (k === 'Amplitude' && (y < 0 || y > 1)))) throw Error(
      'Use increasing internal times between 0 and 100% and valid levels');
    result.push(points)
  }
  if (opt) {
    const n = num(v[3] ?? opt.value);
    if (n < opt.min || n > opt.max) throw Error(opt.name + ' must be between ' + opt.min + ' and ' + opt.max);
    result.push(n)
  }
  return result
}

function sample(v, x) {
  if (typeof v === 'number') return v;
  const [a, b, shape, param] = v;
  if (x <= 0 || shape === 'Hold') return a;
  if (x >= 1) return isPulse(shape) ? a : b;
  let t = x;
  switch (shape) {
    case 'Piecewise linear': {
      let x0 = 0,
        y0 = a;
      for (const [x1, y1] of [...param, [1, b]]) {
        if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
        x0 = x1;
        y0 = y1
      }
      break
    }
    case 'Smooth':
      t = x * x * (3 - 2 * x);
      break;
    case 'Minimum jerk':
      t = x * x * x * (10 + x * (-15 + 6 * x));
      break;
    case 'Cosine':
      t = (1 - Math.cos(Math.PI * x)) / 2;
      break;
    case 'Exponential':
      t = param === 0 ? x : Math.expm1(param * x) / Math.expm1(param);
      break;
    case 'Power':
      t = x ** param;
      break;
    case 'Gaussian pulse': {
      const gaussian = z => Math.exp(-0.5 * (100 * z / param) ** 2);
      const edge = gaussian(0.5);
      t = (gaussian(x - 0.5) - edge) / (1 - edge);
      break
    }
    case 'Triangle pulse':
      t = 1 - Math.abs(2 * x - 1);
      break;
    case 'Sine pulse':
      t = Math.sin(Math.PI * x);
      break
  }
  return a + (b - a) * Math.max(0, Math.min(t, 1))
}

function rfTest() {
  const p = example(),
    c = p.channels.find(x => x.port === 'rwg:1:0');
  p.name = 'RF0 bench test';
  p.notes = 'Slot 1 only. Confirm termination and power limits.';
  p.steps = [{
    id: 'test',
    name: 'RF0',
    ms: 1000,
    group: 'Test',
    enabled: true
  }];
  c.cells = {
    test: blank('RWG')
  };
  c.cells.test.Amplitude = [.05, .05, 'Hold'];
  p.channels = [c];
  p.pulses = [];
  p.vars = [];
  return p
}

// One uniformly sampled cycle, using the rack's sine-phase convention.
// Reject terms that cannot be uniquely represented by the tone editor.
function cycleTones(text, fundamental) {
  const xs = text.trim().split(/[\s,;]+/).map(Number),
    n = xs.length;
  if (n < 3 || n > 64 || xs.some(x => !Number.isFinite(x) || Math.abs(x) > 1))
    throw Error('Enter 3–64 signed samples between −1 and 1.');
  if (!Number.isFinite(fundamental) || fundamental <= 0) throw Error('Set a positive fundamental in MHz.');
  if (Math.abs(xs.reduce((a, b) => a + b, 0) / n) > 1e-9) throw Error('Remove the DC offset first.');
  const tones = [];
  for (let k = 1; k <= n / 2; k++) {
    let sin = 0,
      cos = 0;
    xs.forEach((x, i) => {
      const angle = 2 * Math.PI * k * i / n;
      sin += x * Math.sin(angle);
      cos += x * Math.cos(angle);
    });
    const level = 2 * Math.hypot(sin, cos) / n;
    if (level < 1e-10) continue;
    if (2 * k === n) throw Error('Nyquist term detected. Use more samples per cycle.');
    tones.push([k * fundamental, +level.toPrecision(12), +((Math.atan2(cos, sin) * 180 / Math.PI).toFixed(
      9))]);
  }
  if (!tones.length) throw Error('No tones detected. Use Hold at zero for silence.');
  if (tones.reduce((sum, t) => sum + t[1], 0) > 1) throw Error(
    'Scale the samples down. Summed amplitudes exceed 1 FS.');
  return tones
}

// Normal inspection is right-continuous. Step output uses the incoming side
// of a boundary for digital values and the exact endpoint for envelopes.
const samplesByPlan = new WeakMap();

function rwgSample(plan, j, step, t) {
  if (!samplesByPlan.has(plan)) samplesByPlan.set(plan, new Map());
  const channels = samplesByPlan.get(plan);
  if (!channels.has(j)) channels.set(j, new Map(timeSegments(plan, j, true, true).map(seg => [seg.step,
    seg
  ])));
  return channels.get(j).get(step).value(t)
}

function inspectTime(plan, us, before = false) {
  if (!Number.isFinite(us) || us < 0 || us > plan.total) throw Error('Time outside sequence');
  const left = us > 0 && (before || us === plan.total);
  const f = plan.frames.find(frame => left ? frame.end >= us : frame.end > us);
  const x = (us - f.origin) / f.span;
  return {
    step: f.step,
    us,
    out: f.out.map((r, j) => ({
      ...r,
      ...(r.type === 'RWG' ? {
        sampleFS: rwgSample(plan, j, f.step, us)
      } : {}),
      values: Object.fromEntries(
        Object.entries(r.values).map(([key, v]) => [key, Array.isArray(v) ? sample(v, x) : v]))
    }))
  }
}

function endpointSequence(project, plan, stepId, ms) {
  const step = plan.steps.find(s => s.id === stepId);
  if (!step || plan.triggers.some(t => t.blocked)) throw Error('Choose a valid enabled timestep');
  if (!Number.isFinite(ms) || ms < 0.5 || ms > 8000 || Math.round(ms * 1000) / 1000 !== ms)
    throw Error('Use 0.5–8000 ms with whole microseconds');
  const point = inspectTime(plan, step.end, true);
  const channels = [];
  for (const [j, r] of point.out.entries()) {
    if ('Command' in r.values) continue;
    const cell = {};
    for (const [key, value] of Object.entries(r.values))
      cell[key] = key === 'TTL' ? value : [value, value, 'Hold'];
    if (r.hopCarrier) cell.rack = {
      kind: 'hop',
      name: 'Endpoint frequency',
      carrier: r.hopCarrier
    };
    if (r.tones) cell.rack = {
      kind: 'bank',
      name: 'Endpoint tones',
      extra: r.tones.slice(1)
    };
    channels.push({
      ...project.channels[j],
      cells: {
        endpoint: cell
      },
      override: null
    })
  }
  if (!channels.length) throw Error('No channels with holdable outputs');
  return {
    ...project,
    name: project.name + ' · ' + step.name + ' · endpoint',
    steps: [{
      id: 'endpoint',
      name: step.name,
      enabled: true,
      ms
    }],
    channels,
    pulses: [],
    repeats: 1,
    delay: 0,
    randomize: false
  }
}

function hasTriggerEdge(plan, event, j) {
  if (event.blocked || event.skipped) return false;
  const before = plan.frames.find(f => f.end === event.start),
    after = plan.frames.find(f => f.start === event.start);
  return !!(before && after && before.out[j].values.TTL !== event.value && after.out[j].values.TTL === event
    .value)
}

// Estimate readouts only. The plan and driver always use their native units.
function voltageReadout(channel, row) {
  const cal = channel.voltage || {},
    v = row.values;
  if (channel.type === 'Analog') return [v.V];
  if (!['DDS', 'RWG'].includes(channel.type)) return [];

  if (!Number.isFinite(cal.fullScale) || cal.fullScale <= 0) return null;
  return channel.type === 'RWG' ? [row.sampleFS * cal.fullScale / 2] : [v.Amplitude * cal.fullScale]
}

// A delayed copy of the resolved pulse. A merged pulse stays active until
// the first actual return edge. A missing return edge stays open.
function expectedPulse(plan, event, j) {
  if (!hasTriggerEdge(plan, event, j)) return null;
  const back = plan.frames.find(f => f.start > event.start && f.out[j].values.TTL !== event.value);
  return {
    start: event.start + event.lead,
    end: back ? back.start + event.lead : null,
    level: event.value
  }
}

// Integral of the frequency envelope in MHz over normalized step time.
// Multiplying by the step duration in microseconds gives carrier cycles.
function frequencyArea(v, x) {
  const [a, b, shape, k] = v;
  if (shape === 'Hold' || a === b && shape !== 'Piecewise linear') return a * x;
  let u;
  switch (shape) {
    case 'Piecewise linear': {
      let t = 0,
        y = a,
        sum = 0;
      for (const [end, next] of [...k, [1, b]]) {
        const w = Math.min(x, end) - t;
        sum += w * (y + (next - y) * w / (end - t) / 2);
        if (x <= end) return sum;
        y = next;
        t = end
      }
      return sum
    }
    case 'Linear':
      u = x * x / 2;
      break;
    case 'Smooth':
      u = x ** 3 * (1 - x / 2);
      break;
    case 'Minimum jerk':
      u = x ** 4 * (2.5 - 3 * x + x * x);
      break;
    case 'Cosine':
      u = (x - Math.sin(Math.PI * x) / Math.PI) / 2;
      break;
    case 'Power':
      u = x ** (k + 1) / (k + 1);
      break;
    case 'Exponential':
      u = Math.abs(k) < 1e-5 ? x * x / 2 + k * x * x * (2 * x - 3) / 12 :
        (Math.expm1(k * x) / k - x) / Math.expm1(k);
      break;
    case 'Triangle pulse':
      u = x <= .5 ? x * x : .5 - (1 - x) ** 2;
      break;
    case 'Sine pulse':
      u = (1 - Math.cos(Math.PI * x)) / Math.PI;
      break;
    default: {
      // Composite Simpson quadrature for Gaussian frequency pulses.
      const n = 512;
      let sum = sample(v, 0) + sample(v, x);
      for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * sample(v, x * i / n);
      return sum * x / (3 * n)
    }
  }
  return a * x + (b - a) * u
}

function timeSegments(plan, j, carry, programmed = false) {
  let phase = [];
  const rows = [];
  for (const frame of plan.frames) {
    const r = frame.out[j],
      v = r.values;
    if ('TTL' in v) {
      rows.push({
        start: frame.start,
        end: frame.end,
        step: frame.step,
        value: () => v.TTL
      });
      continue
    }
    // TTL cuts do not restart the oscillator or envelope.
    if (frame.start !== frame.origin) continue;
    const {
      origin: start,
      span
    } = frame;
    const row = {
      start,
      end: start + span,
      step: frame.step
    };
    rows.push(row);
    if (v.V) {
      row.value = t => sample(v.V, (t - start) / span);
      continue
    }
    const tones = r.tones || [
      [0, 0, 0]
    ];
    const fixed = [v.MHz, v.Amplitude, v['Phase °']].every(w => w[2] === 'Hold');
    const base = r.hopCarrier ?? v.MHz[0];
    const words = programmed && fixed && r.type === 'RWG' ? tones.map(([off, a, d]) => rwgWords(base, off + (v
        .MHz[0] - base),
      r.tones ? a : v.Amplitude[0], r.tones ? d : v['Phase °'][0])) : null;
    row.programmed = !!words;
    if (fixed && tones.length === 1) row.singleMHz = words ? words[0].mhz : v.MHz[0] + tones[0][0];
    const seeds = tones.map((_, i) => {
      if (!carry) return 0;
      if (!r.phaseRef) return phase[i] ?? 0;
      if (words) return (start * words[i].mhz) % 1;
      return r.phaseRef === 'step' ? 0 : (start * v.MHz[0]) % 1
    });
    const offsetAt = x => words ? words[0].degrees : r.tones ? tones[0][2] : r.phaseInput ?? sample(v[
      'Phase °'], x);
    const cycles = (x, i) => seeds[i] + span * (words ? x * words[i].mhz : frequencyArea(v.MHz, x) + x *
      tones[i][0]);
    const freq = v.MHz;
    row.maxMHz = Math.max(freq[0], freq[1], ...(freq[2] === 'Piecewise linear' ? freq[3].map(x => x[1]) :
    [])) +
      Math.max(...tones.map(t => t[0]));
    row.bound = t => words ? words.reduce((sum, t) => sum + t.amplitude, 0) : r.tones ? tones.reduce((sum,
      t) => sum + t[1], 0) : sample(v.Amplitude, (t - start) /
      span);
    if (tones.length === 1) row.phase = t => {
      const x = (t - start) / span;
      return cycles(x, 0) % 1 * 360 + offsetAt(x)
    };
    row.value = t => {
      const x = (t - start) / span;
      return tones.reduce((sum, [off, a, d], i) => {
        const angle = cycles(x, i) % 1 + (words ? words[i].degrees : r.tones ? d : offsetAt(x)) / 360;
        return sum + (words ? words[i].amplitude : r.tones ? a : sample(v.Amplitude, x)) * Math.sin(2 *
          Math.PI * angle)
      }, 0)
    };
    phase = tones.map((_, i) => cycles(1, i) % 1)
  }
  return rows
}

// oasm_weiyi 0.1.7 uses Python round (nearest even) for these register words.
function registerRound(x) {
  const n = Math.floor(x);
  return x - n === .5 ? n + (n % 2 !== 0 ? 1 : 0) : Math.round(x)
}

function rwgWords(carrier, offset, amplitude, degrees) {
  const size = 2 ** 32;
  return {
    mhz: registerRound(carrier / 1000 * size) * 1000 / size + registerRound(offset / 250 * size) * 250 / size,
    degrees: (registerRound(((degrees % 360) + 360) % 360 / 360 * 2 ** 20) % 2 ** 20) * 360 / 2 ** 20,
    amplitude: Math.floor(registerRound(amplitude * 0x7fffffff) / 4096) / 2 ** 19
  }
}

function parseCapture(text) {
  const points = [];
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!points.length && /^time_ns\s*,\s*voltage_v$/i.test(line.trim())) continue;
    const fields = line.split(',').map(x => x.trim());
    const [t, v] = fields.map(Number);
    if (fields.length !== 2 || fields.includes('') || !Number.isFinite(t) || !Number.isFinite(v) ||
      (points.length && points.at(-1)[0] >= t)) throw Error('Use increasing time_ns,voltage_V rows');
    points.push([t, v])
  }
  if (!points.length || points[0][0] >= 0 || points.at(-1)[0] <= 0) throw Error('Capture must straddle zero');
  return points
}

// Fit y = DC + a sin(wt) + b cos(wt) independently on either side.
// Time zero is a shared boundary reference in the same acquisition.
function capturePhase(points, mhz) {
  const period = 1000 / mhz;

  function fit(side) {
    if (side.length < 16 || side.at(-1)[0] - side[0][0] < 1.9 * period ||
      side.some(([t], i) => i && t - side[i - 1][0] > period / 5))
      throw Error('Need two cycles per side and at least 8 samples per cycle');
    const rows = side.map(([t, y]) => [Math.sin(2 * Math.PI * t / period), Math.cos(2 * Math.PI * t / period),
      y
    ]);
    const mean = [0, 1, 2].map(i => rows.reduce((a, r) => a + r[i], 0) / rows.length);
    const dot = (i, j) => rows.reduce((a, r) => a + (r[i] - mean[i]) * (r[j] - mean[j]), 0);
    const ss = dot(0, 0),
      cc = dot(1, 1),
      sc = dot(0, 1),
      sy = dot(0, 2),
      cy = dot(1, 2),
      yy = dot(2, 2);
    const det = ss * cc - sc * sc,
      a = (sy * cc - cy * sc) / det,
      b = (cy * ss - sy * sc) / det;
    const quality = (a * sy + b * cy) / yy;
    if (!(quality >= .95 && Number.isFinite(quality))) throw Error(
      'Poor single-tone fit. Check frequency and signal quality.');
    return Math.atan2(b, a) * 180 / Math.PI
  }
  const before = points.filter(([t]) => t < 0),
    after = points.filter(([t]) => t >= 0);
  if (!before.length || !after.length || after[0][0] - before.at(-1)[0] > period / 5) throw Error(
    'Missing samples near boundary');
  const delta = fit(after) - fit(before);
  return delta - 360 * Math.round(delta / 360)
}
