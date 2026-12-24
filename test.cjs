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
  require('fs').readFileSync(__dirname+'/engine.js','utf8')+'\n'+
  require('fs').readFileSync(__dirname+'/control.js','utf8')+
  '\nlet p=benchScan();({p,buildQueue,gen,generate})',
  {document:{querySelector:()=>null},clone:structuredClone}
);
controls.p.randomize=true;
controls.p.repeats=3;
const list=controls.buildQueue('list').plans;
assert.equal(list.length,15);
for(let j=0;j<15;j+=5){
  assert.equal(list.slice(j,j+5).map(x=>x.index).sort().join(','),'0,1,2,3,4')
}
Object.assign(controls.gen,{kind:'Logarithmic',start:'1',end:'100',points:'3'});
controls.generate();
assert.equal(controls.p.vars[0].values,'1, 10, 100');
