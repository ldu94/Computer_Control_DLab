'use strict';
const types = ['Digital', 'Analog', 'DDS', 'RWG', 'GPIB', 'RS232'];
const fields = t => t === 'Analog' ? ['V'] : ['DDS', 'RWG'].includes(t) ? ['Amplitude', 'MHz', 'Phase °'] :
  t === 'Digital' ? ['TTL'] : ['Command'];

function blank(t) {
  return Object.fromEntries(fields(t).map(k => [k, t === 'Digital' ? 0 : k === 'Command' ? '' : [k === 'MHz' ?
    100 : 0, k === 'MHz' ? 100 : 0, 'Hold'
  ]]))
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
    ['Digital', 'MOT beams', 'main:0', '11100000'],
    ['Digital', 'Repump', 'main:1', '11110010'],
    ['Digital', 'Quadrupole', 'main:2', '11000000'],
    ['Digital', 'Optical pump', 'main:3', '00010000'],
    ['Digital', 'Imaging AOM', 'main:4', '00000010'],
    ['Digital', 'Camera TTL', 'main:5', '00000000'],
    ['Digital', 'Shutter', 'main:6', '11111110'],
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

function compile(p, index = p.iteration) {
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  };
  check(p.version === 1 && typeof p.name === 'string' && p.steps.length, 'Invalid sequence');
  const vars = new Map();
  let count = 1;
  for (const v of p.vars) {
    check(/^[a-zA-Z_]\w*$/.test(v.name) && !vars.has(v.name), 'Use unique variable names');
    const a = v.values.split(',').map(x => x.trim() ? Number(x) : NaN);
    check(a.every(Number.isFinite), 'Invalid list for ' + v.name);
    count = p.nested ? count * a.length : Math.max(count, a.length);
    check(count <= 10000, 'Limit scan to 10,000 iterations');
    vars.set(v.name, a)
  }
  check(Number.isInteger(index) && index >= 0 && index < count, 'Iteration outside scan list');
  if (!p.nested)
    for (const [k, a] of vars) check(a.length === 1 || a.length === count,
      'Match list lengths or enter one constant for ' + k);

  const variables = Object.create(null);
  let cursor = index;
  for (const name of vars.keys()) variables[name] = 0;
  for (const [k, a] of [...vars].reverse()) {
    variables[k] = a[cursor % a.length];
    if (p.nested) cursor = Math.floor(cursor / a.length)
  }

  function num(x) {
    const s = String(x).trim(),
      v = s.startsWith('$') ? variables[s.slice(1)] : null,
      n = v != null ? v : s ? Number(s) : NaN;
    check(Number.isFinite(n), 'Invalid number or variable: ' + s);
    return n
  }
  let total = 0;
  const steps = p.steps.filter(s => s.enabled).map(s => {
    let us = Math.round(num(s.ms) * 1000);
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
  const cuts = [...new Set([0, ...steps.map(s => s.end), ...pulses.flatMap(x => [x.start, x.end])])].sort((a,
    b) => a - b);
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
          values[k] = c.override ? v : pulses.find(x => x.ch === c.id && x.start <= start && start < x
            .end)?.value ?? v;
          check([0, 1].includes(values[k]), 'Invalid TTL');
          continue
        }
        if (k === 'Command') {
          values[k] = v;
          continue
        }
        check(Array.isArray(v) && ['Hold', 'Linear', 'Smooth'].includes(v[2]), 'Bad waveform');
        const a = num(v[0]),
          b = c.override || v[2] === 'Hold' ? a : num(v[1]);
        if (k === 'Amplitude') check(Math.min(a, b) >= 0 && Math.max(a, b) <= 1,
          'Amplitude outside 0–1 in ' + c.name);
        if (k === 'MHz') check(Math.min(a, b) > 0, 'Frequency must be positive');
        values[k] = [a, b, c.override ? 'Hold' : v[2]]
      }
      out.push({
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
  return {
    name: p.name,
    variables,
    index,
    count,
    total,
    steps,
    pulses,
    frames
  }
}

function sample(v, x) {
  return typeof v === 'number' ? v : v[0] + (v[1] - v[0]) * (v[2] === 'Smooth' ? x * x * (3 - 2 * x) : x)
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
