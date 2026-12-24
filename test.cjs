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
