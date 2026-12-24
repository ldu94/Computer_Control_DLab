const assert = require('node:assert/strict');
const {
  example,
  compile,
  rfTest
} = require('node:vm').runInNewContext(require('fs').readFileSync(__dirname + '/engine.js', 'utf8') +
  ';({example,compile,rfTest})');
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
