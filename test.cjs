const assert = require('node:assert/strict');
const {
  example,
  compile,
  rfTest
} = require('node:vm').runInNewContext(require('fs').readFileSync(__dirname + '/engine.js', 'utf8') +
  ';({example,compile,rfTest})');
const {
  convertDuration,
  durationDisplay
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') + ';({convertDuration,durationDisplay})');
assert.equal(convertDuration('1.001', 'ms', 'us'), 1001);
assert.equal(convertDuration('2.5e-4', 's', 'ms'), .25);
const mixed = example();
for (const u of ['s', 'us', 'ms']) {
  mixed.steps.forEach(s => s.durationUnit = u);
  assert.equal(compile(mixed).total, 541700);
  assert.equal(compile(mixed, 3).total, 553700)
}
mixed.steps[5].durationSource = 'us';
mixed.steps[5].durationUnit = 's';
assert.equal(durationDisplay(mixed.steps[5], 4), .000004);
assert.equal(compile(mixed).steps[5].us, 4);
assert.equal(compile(mixed, 3).steps[5].us, 16);
const p = example(),
  q = compile(p);
assert.equal(q.total, 541700);
assert.equal(compile(p, 3).total, 553700);
assert.equal(q.pulses[0].start, 536400);
assert.equal(q.pulses[0].end, 536750);
p.channels[5].override = {
  TTL: 0
};
assert.ok(compile(p).frames.every(f => !f.out[5].values.TTL));
p.pulses.push(p.pulses[0]);
assert.throws(() => compile(p), /Overlapping/);
p.pulses = [];
p.channels[1].port = p.channels[0].port;
assert.throws(() => compile(p), /duplicate/);
console.log(JSON.stringify(compile(rfTest())));
const scan = rfTest();
scan.vars = [{
  name: 'amp',
  values: '0.01,0.02'
}, {
  name: 'freq',
  values: '98,99,100'
}];
scan.channels[0].cells.test.Amplitude[0] = '$amp';
scan.channels[0].cells.test.MHz[0] = '$freq';
assert.throws(() => compile(scan), /Match list/);
scan.nested = true;
assert.equal(compile(scan).count, 6);
assert.deepEqual(Array.from({
  length: 6
}, (_, i) => Object.values(compile(scan, i).variables)), [
  [.01, 98],
  [.01, 99],
  [.01, 100],
  [.02, 98],
  [.02, 99],
  [.02, 100]
]);

const controls = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') + '\n' +
  require('fs').readFileSync(__dirname + '/control.js', 'utf8') +
  '\nlet p=benchScan();({p,buildQueue,gen,generate})', {
    document: {
      querySelector: () => null
    },
    clone: structuredClone
  }
);
controls.p.randomize = true;
controls.p.repeats = 3;
const list = controls.buildQueue('list').plans;
assert.equal(list.length, 15);
for (let j = 0; j < 15; j += 5) {
  assert.equal(list.slice(j, j + 5).map(x => x.index).sort().join(','), '0,1,2,3,4')
}
Object.assign(controls.gen, {
  kind: 'Logarithmic',
  start: '1',
  end: '100',
  points: '3'
});
controls.generate();
assert.equal(controls.p.lists[0].values, '1\n10\n100');

const linked = rfTest();
linked.lists = [{
  enabled: true,
  values: '0.01\n0.02',
  cross: false
}, {
  enabled: true,
  values: '80,90',
  cross: true
}, {
  enabled: true,
  values: '0,45,90',
  cross: false
}];
linked.vars = [{
  name: 'power',
  list: 1
}, {
  name: 'copy',
  list: 1
}, {
  name: 'frequency',
  list: 2
}, {
  name: 'phase',
  list: 3
}, {
  name: 'scaled',
  formula: true,
  values: '2 * power + (copy / 2)'
}];
const cell = linked.channels[0].cells.test;
cell.Amplitude = ['$power', '$scaled', 'Linear'];
cell.MHz = ['$frequency', 100, 'Hold'];
cell['Phase °'] = ['$phase', 0, 'Hold'];
assert.equal(compile(linked).count, 6);
for (let i = 0; i < 6; i++) {
  const q = compile(linked, i),
    v = q.frames[0].out[0].values;
  assert.equal(q.variables.copy, q.variables.power);
  assert.equal(v.MHz[0], i < 3 ? 80 : 90);
  assert.equal(v['Phase °'][0], 45 * (i % 3));
  assert.equal(v.Amplitude[1], i < 3 ? .025 : .05)
}
linked.lists[0].enabled = false;
assert.throws(() => compile(linked), /disabled List 1/);
linked.lists[0].enabled = true;
linked.vars[4].values = 'scaled+1';
assert.throws(() => compile(linked), /Circular/);
linked.vars[4].values = '1/0';
assert.throws(() => compile(linked), /Invalid equation/);

// A split frame must retain its parent timestep's waveform. Only completed
// enabled steps determine the next setting, independently for each parameter.
const {
  blank,
  sample,
  shapes,
  shapeOptions,
  isPulse
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') +
  ';({blank,sample,shapes,shapeOptions,isPulse})');
const seq = rfTest();
seq.steps = ['a', 'b', 'c', 'd'].map(id => ({
  id,
  name: id,
  enabled: id !== 'c',
  ms: 1
}));
seq.channels = ['RWG', 'DDS', 'Analog', 'Digital'].map((type, i) => ({
  id: 'ch' + i,
  type,
  name: type,
  port: type,
  cells: Object.fromEntries(seq.steps.map(s => [s.id, blank(type, "Continue")]))
}));
seq.vars = [{
  name: 'level',
  values: '0.3,0.6'
}];
const [rf, dds, analog, ttl] = seq.channels.map(c => c.cells);
rf.a.MHz = [91, 92, 'Linear'];
rf.b.Amplitude = [null, '$level', 'Cosine'];
rf.c.MHz = [120, 120, 'Hold'];
dds.a['Phase °'] = [0, 45, 'Minimum jerk'];
analog.a.V = [-2, 3, 'Linear'];
analog.b.V = [null, 7, 'Gaussian pulse', 12];
ttl.a.TTL = 1;
seq.pulses = [{
  name: 'split',
  ch: 'ch3',
  start: 'b',
  end: 'b',
  a: 250,
  b: -250,
  value: 1
}];
for (let i = 0; i < 2; i++) {
  const frames = compile(seq, i).frames;
  assert.equal(frames.length, 5);
  const end = frames.at(-1).out;
  assert.equal(end[0].values.MHz[0], 92);
  assert.equal(end[0].values.Amplitude[0], i ? 0.6 : 0.3);
  assert.equal(end[0].values.Amplitude[2], 'Hold');
  assert.equal(end[1].values['Phase °'][0], 45);
  assert.equal(end[2].values.V[0], 3);
  assert.equal(end[3].values.TTL, 0);
  assert.equal(frames[2].out[3].values.TTL, 1);
  assert.equal(frames[3].out[2].values.V[0], 3);
}
seq.steps.reverse();
assert.equal(compile(seq).frames[0].out[0].values.MHz[0], 100);
assert.equal(compile(seq).frames[0].out[2].values.V[0], 0);
for (const mode of shapes.slice(2)) {
  const v = [2, 4, mode, shapeOptions[mode]?.value];
  assert.equal(sample(v, 0), 2);
  assert.equal(sample(v, 1), isPulse(mode) ? 2 : 4);
  if (isPulse(mode)) assert.equal(sample(v, .5), 4);
  for (let i = 0; i <= 100; i++) assert.ok(sample(v, i / 100) >= 2 && sample(v, i / 100) <= 4)
}

const synth = rfTest();
synth.steps.push({
  ...synth.steps[0],
  id: 'next'
});
const bank = synth.channels[0].cells;
bank.test.rack = {
  kind: 'bank',
  name: 'Two tones',
  extra: [
    [1, .02, 90]
  ]
};
bank.test.MHz = [100, 100, 'Hold'];
bank.test['Phase °'] = [0, 0, 'Hold'];
bank.next = blank('RWG', 'Continue'); // legacy saved sequence
let compiled = compile(synth);
assert.equal(compiled.frames[0].out[0].tones.length, 2);
const bankSample = require('node:vm').runInNewContext(require('fs').readFileSync(__dirname + '/engine.js',
  'utf8') + ';inspectTime');
assert.ok(Math.abs(bankSample(compiled, 0).out[0].sampleFS - .02) < .000002);
assert.equal(compiled.frames[1].out[0].tones[1][2], 90);
bank.next.Amplitude = [0, 0, 'Hold'];
assert.equal(compile(synth).frames[1].out[0].tones, undefined);
bank.test.rack.extra.push([1, .01, 0]);
assert.throws(() => compile(synth), /distinct/);
bank.test.rack.extra = [
  [1, .99, 0]
];
assert.throws(() => compile(synth), /Total amplitude/);
const knots = rfTest();
knots.channels[0].cells.test.Amplitude = [0, .1, 'Piecewise linear', [
  [25, .4],
  [50, .8]
]];
let pw = compile(knots).frames[0].out[0].values.Amplitude;
assert.equal(sample(pw, .25), .4);
assert.equal(sample(pw, .125), .2);
assert.equal(sample(pw, 1), .1);
knots.channels[0].cells.test.Amplitude[3][0][0] = 55;
assert.throws(() => compile(knots), /increasing/);
const gates = rfTest();
gates.channels = [{
  type: 'Digital',
  name: 'TTL',
  id: 'gate',
  port: 'main:0',
  cells: {
    test: {
      TTL: 0,
      rack: {
        kind: 'train',
        name: 'Gate train',
        gate: [100, 50, 200, 3]
      }
    }
  }
}];
assert.equal(compile(gates).frames.map(f => f.out[0].values.TTL).join(''), '0101010');

const {
  cycleTones
} = require('node:vm').runInNewContext(require('fs').readFileSync(__dirname + '/engine.js', 'utf8') +
  ';({cycleTones})');
const cycle = Array.from({
  length: 32
}, (_, i) => .03 * Math.sin(i * Math.PI / 16) + .01 * Math.cos(i * Math.PI / 8));
const harmonics = cycleTones(cycle.join(','), 100);
assert.equal(harmonics.length, 2);
assert.equal(harmonics[1][0], 200);
cycle.forEach((x, i) => assert.ok(Math.abs(x - harmonics.reduce((sum, [f, a, d]) =>
  sum + a * Math.sin(2 * Math.PI * (f / 100 * i / 32 + d / 360)), 0)) < 1e-10));
assert.throws(() => cycleTones('1 1 0 1', 100), /DC/);
assert.throws(() => cycleTones('1 -1 1 -1', 100), /Nyquist/);

// Explicit playback modes are independent of saved hardware order.
const playback = require('node:vm').runInNewContext(
  ['engine.js', 'control.js'].map(f => require('fs').readFileSync(__dirname + '/' + f, 'utf8')).join('\n') +
  '\nconst p=benchScan(); p.iteration=2; p.repeats=2; p.randomize=true; Math.random=()=>0; buildQueue', {
    document: {
      querySelector: () => null
    },
    clone: structuredClone
  });
const order = kind => Array.from(playback(kind).plans, q => q.index);
assert.deepEqual(order('once'), [2]);
assert.equal(playback('loop').loop, true);
assert.deepEqual(order('loop'), [2]);
assert.deepEqual(order('ordered'), [0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
assert.deepEqual(order('shuffle'), [1, 2, 3, 4, 0, 1, 2, 3, 4, 0]);
assert.deepEqual(order('list'), order('shuffle'));

// Pre-trigger timing, conflicts, and priorities are recomputed for each shot.
const early = rfTest();
early.steps = ['a', 'b', 'c'].map(id => ({
  id,
  name: id,
  enabled: true,
  ms: 1
}));
const pre = {
  name: 'Open shutter',
  kind: 'pre',
  gate: [1500, 1700],
  level: 1,
  policy: 'block',
  untilEnd: false
};
const base = {
  a: {
    TTL: 0
  },
  b: {
    TTL: 0
  },
  c: {
    TTL: 0,
    rack: pre
  }
};
early.channels = [{
  id: 'd',
  name: 'Shutter',
  port: 'main:0',
  type: 'Digital',
  cells: base
}];
const levels = () => compile(early).frames.map(f => f.out[0].values.TTL).join('');
assert.equal(levels(), '01110');
assert.equal(compile(early).triggers[0].start, 500);
base.a.ttlSet = true;
assert.equal(compile(early).triggers[0].skipped, true);
delete base.a.ttlSet;
early.pulses = [{
  ch: 'd',
  name: 'Protect',
  start: 'a',
  end: 'a',
  a: 600,
  b: -100,
  value: 0
}];
assert.match(compile(early).triggers[0].issues.join(' '), /Protect/);
pre.policy = 'skip';
assert.equal(compile(early).triggers[0].skipped, true);
assert.ok(!levels().includes('1'));
pre.policy = 'force';
assert.equal(levels(), '0111110');
early.pulses = [];
pre.policy = 'block';
pre.untilEnd = true;
assert.equal(levels(), '0111');
pre.gate[0] = 2001;
assert.throws(() => compile(early), /before this step/);
pre.gate[0] = 500;
base.b.TTL = 1;
assert.match(compile(early).triggers[0].issues.join(' '), /No leading edge/);
base.b.TTL = 0;
base.b.rack = {
  kind: 'train',
  name: 'Burst',
  gate: [100, 50, 200, 4]
};
assert.match(compile(early).triggers[0].issues.join(' '), /Burst/);
delete base.b.rack;
early.vars = [{
  name: 'lead',
  values: '500,1500,2500'
}];
pre.gate[0] = '$lead';
assert.equal(compile(early, 1).triggers[0].start, 500);
assert.throws(() => compile(early, 2), /before this step/);
early.steps[1].enabled = false;
assert.equal(compile(early).triggers[0].start, 500);
early.steps.reverse();
assert.throws(() => compile(early), /before this step/);

const {
  inspectTime,
  endpointSequence,
  hasTriggerEdge
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') +
  ';({inspectTime,endpointSequence,hasTriggerEdge})');
const original = example(),
  timeline = compile(original);
assert.equal(inspectTime(timeline, 512500).out[7].values.V, 5.5);
assert.equal(inspectTime(timeline, 525000).out[2].values.TTL, 0);
assert.equal(inspectTime(timeline, 525000, true).out[2].values.TTL, 1);
assert.equal(inspectTime(timeline, timeline.total).step, 's7');
const holdPlan = compile(endpointSequence(original, timeline, 's1', 1000));
assert.equal(holdPlan.frames.length, 1);
assert.equal(holdPlan.total, 1000000);
assert.equal(holdPlan.frames[0].out[2].values.TTL, 1);
assert.equal(holdPlan.frames[0].out[7].values.V.join(','), '7,7,Hold');
assert.throws(() => endpointSequence(original, timeline, 's1', 0));
original.channels[0].cells.s1 = {
  TTL: 1,
  rack: {
    name: 'Camera',
    kind: 'pre',
    gate: [100, 50],
    level: 0,
    policy: 'force'
  }
};
const falling = compile(original);
assert.ok(hasTriggerEdge(falling, falling.triggers[0], 0));
assert.equal(inspectTime(falling, 499900).out[0].values.TTL, 0);
assert.equal(inspectTime(falling, 499950).out[0].values.TTL, 1);
const toneHold = compile(endpointSequence(synth, compiled, 'next', 1));
assert.equal(toneHold.frames[0].out[0].tones[1][2], 90);
assert.equal(toneHold.frames[0].out[0].tones.length, 2);
assert.equal(inspectTime(timeline, 536400).out[5].values.TTL, 1);
assert.equal(inspectTime(timeline, 536400, true).out[5].values.TTL, 0);
assert.equal(compile(endpointSequence(original, falling, 's0', 100)).frames[0].out[0].values.TTL, 1);

const {
  voltageReadout,
  expectedPulse
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') + ';({voltageReadout,expectedPulse})');
const estimated = expectedPulse(falling, falling.triggers[0], 0);
assert.equal(estimated.level, 0);
assert.equal(estimated.start, 500000);
assert.equal(estimated.end, 500050);
assert.equal(expectedPulse(falling, {
  ...falling.triggers[0],
  skipped: true
}, 0), null);
assert.equal(voltageReadout({
  type: 'Analog'
}, {
  values: {
    V: -3.5
  }
})[0], -3.5);
assert.equal(voltageReadout({
  type: 'DDS'
}, {
  values: {
    Amplitude: .5
  }
}), null);
assert.equal(voltageReadout({
  type: 'DDS',
  voltage: {
    fullScale: 2
  }
}, {
  values: {
    Amplitude: .5
  }
})[0], 1);
assert.equal(voltageReadout({
  type: 'RWG',
  voltage: {
    fullScale: 2
  }
}, {
  sampleFS: -.123
})[0], -.123);

const {
  timeSegments,
  frequencyArea
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') + ';({timeSegments,frequencyArea})');
const scopeShot = rfTest();
scopeShot.steps[0].ms = .001;
scopeShot.steps.push({
  ...scopeShot.steps[0],
  id: 'second'
});
scopeShot.channels[0].cells.test.MHz = [100.25, 100.25, 'Hold'];
const cells = scopeShot.channels[0].cells;
cells.second = blank('RWG');
assert.equal(inspectTime(compile(scopeShot), 1).out[0].sampleFS, 0);
cells.second = structuredClone(cells.test);
cells.second.rack = {
  kind: 'sine',
  name: 'Second sine'
};
const carried = timeSegments(compile(scopeShot), 0, true),
  reset = timeSegments(compile(scopeShot), 0, false);
assert.ok(Math.abs(carried[0].value(1) - carried[1].value(1)) < 1e-10);
assert.ok(Math.abs(reset[0].value(1) - reset[1].value(1) - .05) < 1e-10);
assert.equal(carried[1].phase(1), 90);
assert.equal(reset[1].phase(1), 0);
cells.second.phaseRef = 'step';
const local = compile(scopeShot);
assert.ok(inspectTime(local, .002).out[0].sampleFS > .047);
assert.ok(Math.abs(inspectTime(local, 1).out[0].sampleFS) < 1e-6);
assert.ok(inspectTime(local, 1, true).out[0].sampleFS > .049);
assert.ok(Math.abs(local.frames[1].out[0].values['Phase °'][0] + 90) < .001);
cells.test.MHz = [99, 99, 'Hold'];
cells.second.phaseRef = 'sequence';
assert.equal(timeSegments(compile(scopeShot), 0, true)[1].phase(1), 90);
const hop = structuredClone(scopeShot);
for (const c of Object.values(hop.channels[0].cells)) c.rack = {
  kind: 'hop',
  name: 'Frequency hop',
  carrier: 100
};
hop.channels[0].cells.test.MHz = [100.25, 100.25, 'Hold'];
hop.channels[0].cells.second.MHz = [102, 102, 'Hold'];
const hopped = compile(hop);
const hopRows = timeSegments(hopped, 0, true, true);
assert.ok(Math.abs(hopRows[0].value(1) - hopRows[1].value(1)) < 1e-10);
assert.equal(hopped.frames[1].out[0].hopCarrier, 100);
assert.equal(compile(endpointSequence(hop, hopped, 'second', 1)).frames[0].out[0].hopCarrier, 100);
scopeShot.channels[0].type = 'DDS';
cells.test.MHz = [100.25, 100.25, 'Hold'];
cells.second = blank('DDS');
const oscillator = timeSegments(compile(scopeShot), 0, true);
assert.equal(oscillator[1].phase(1), 90);
assert.equal(oscillator[1].value(1), oscillator[0].value(1));
assert.equal(frequencyArea([100, 110, 'Linear'], 1), 105);
assert.equal(frequencyArea([100, 100, 'Piecewise linear', [
  [.5, 110]
]], 1), 105);
assert.equal(timeSegments(timeline, 9, true).length, timeline.steps.length);

const {
  rwgWords,
  capturePhase,
  parseCapture
} = require('node:vm').runInNewContext(
  require('fs').readFileSync(__dirname + '/engine.js', 'utf8') + ';({rwgWords,capturePhase,parseCapture})');
const capture = parseCapture('time_ns,voltage_V\n' + Array.from({
  length: 401
}, (_, i) => {
  const t = (i - 200) / 2;
  return t + ',' + (.1 + Math.sin(t * Math.PI / 5 + (t < 0 ? 0 : Math.PI / 6)))
}).join('\n'));
assert.ok(Math.abs(capturePhase(capture, 100) - 30) < 1e-8);
assert.throws(() => capturePhase(capture.map(([t]) => [t, 0]), 100), /Poor/);
assert.equal(rwgWords(100, 0, .05, 90).mhz, 100.00000009313226);
assert.equal(rwgWords(100, 0, .05, 90).degrees, 90);
assert.equal(rwgWords(100, 0, .05, 90).amplitude, 26214 / 524288);
