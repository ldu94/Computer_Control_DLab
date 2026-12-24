'use strict';
const serverToken = document.querySelector('meta[name=api]')?.content;
let inventory = null,
  serialPort = '',
  access = '',
  currentJob = {},
  records = [],
  detail = null,
  serviceMessage = '',
  busyScan = false;
const gen = {
  kind: 'Linear',
  start: '1',
  end: '10',
  points: '10',
  target: 0
};
let duration = '1000',
  selectedRecord = '';
const offlineHint =
  'Open Start.bat (Windows), Start.command (Mac) or python server.py. Use the browser window opened by the server.';

function benchScan() {
  const q = rfTest();
  q.name = 'RF0 amplitude scan';
  q.vars = [{
    name: 'amp',
    values: '0.01,0.02,0.03,0.04,0.05',
    unit: 'normalized'
  }];
  q.channels[0].cells.test.Amplitude = ['$amp', '$amp', 'Hold'];
  return q
}

function generate() {
  const a = Number(gen.start),
    b = Number(gen.end),
    n = Number(gen.points),
    logarithmic = gen.kind === 'Logarithmic';
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isInteger(n) || n < 2 || n > 10000 ||
    logarithmic && Math.min(a, b) <= 0) throw Error(
    'Use 2–10000 points and positive endpoints for log spacing');
  p.vars[gen.target].values = Array.from({
    length: n
  }, (_, i) => {
    let r = i / (n - 1);
    return Number((logarithmic ? Math.exp(Math.log(a) * (1 - r) + Math.log(b) * r) : a + (b - a) * r)
      .toPrecision(12))
  }).join(', ');
  p.iteration = 0
}

function variables() {
  gen.target = Math.min(gen.target, Math.max(0, p.vars.length - 1));
  return '<h2>Variables and lists</h2><p>Use $name in any numeric waveform, pulse offset or timestep duration. Lists accept comma-separated values. A single value stays constant. Units are labels.</p>' +
    line(btn('+ Variable', () => {
        let n = p.vars.length;
        while (p.vars.some(x => x.name === 'var' + n)) n++;
        gen.target = p.vars.push({
          name: 'var' + n,
          values: '0',
          unit: ''
        }) - 1
      }),
      sel(p.nested ? 'nested' : 'zipped', [
        ['zipped', 'Advance together'],
        ['nested', 'Nested · last list fastest']
      ], v => {
        p.nested = v === 'nested';
        p.iteration = 0
      }),
      btn('Reset iteration', () => p.iteration = 0), btn('Run Manager', () => go(11))) +
    '<div class="vars">' + table(['Name', 'Values', 'Unit', 'Current', ''], p.vars.map(v => [edit(v, 'name'),
      edit(v, 'values'), edit(v, 'unit'), esc(plan?.variables[v.name] ?? '—'), remove(p.vars, v)
    ])) + '</div>' +
    (p.vars.length ? '<fieldset><legend>Generate list</legend>' + line(lab('Replace', sel(gen.target, p.vars
      .map((v, i) => [i, v.name]), v => gen.target = +v)), lab('Spacing', choose(gen, 'kind', ['Linear',
      'Logarithmic'
    ])), lab('Start', edit(gen, 'start')), lab('End', edit(gen, 'end')), lab('Points', edit(gen,
      'points')), btn('Generate', generate)) + '</fieldset>' : '') + previewList()
}

function previewList() {
  if (!plan) return '';
  const rows = [];
  for (let i = 0; i < Math.min(100, plan.count); i++) {
    try {
      let q = compile(p, i);
      rows.push([btn(String(i), () => p.iteration = i), ...p.vars.map(v => esc(q.variables[v.name])), q
        .total / 1000
      ])
    } catch (e) {
      rows.push([String(i), esc(e.message)])
    }
  }
  return '<h3>' + plan.count + ' iterations' + (plan.count > 100 ? ' · first 100 shown' : '') + '</h3>' +
    table(['Select', ...p.vars.map(v => esc(v.name)), 'Duration (ms)'], rows)
}
async function api(action, data = {}) {
  const res = await fetch('/api/' + action, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Cicero': serverToken
    },
    body: JSON.stringify(data)
  });
  const answer = await res.json();
  if (!res.ok) throw Error(answer);
  return answer
}

function report(e) {
  serviceMessage = e.message;
  log(e.message);
  alert(e.message)
}
async function scan() {
  if (!serverToken || busyScan) return;
  busyScan = true;
  serviceMessage = 'Scanning interfaces…';
  try {
    inventory = await api('scan');
    if (!inventory.ports.some(x => x.device === serialPort)) serialPort = inventory.ports.find(x => x
      .device === 'COM6')?.device || inventory.ports[0]?.device || '';
    serviceMessage = 'Scan completed ' + new Date().toLocaleTimeString();
    log(serviceMessage)
  } catch (e) {
    serviceMessage = e.message
  } finally {
    busyScan = false;
    if (page === 10) render()
  }
}

function addresses() {
  if (!inventory) return [];
  let rows = new Map();
  const put = (port, source) => {
    let type = {
      main: 'Digital',
      dio: 'Digital',
      flex: 'Analog',
      rwg: 'RWG',
      dds: 'DDS'
    } [port.split(':')[0]];
    if (types.includes(type)) rows.set(port, {
      port,
      type,
      source
    })
  };
  for (let s of inventory.slots)
    for (let i = 0; i < 4; i++) put('rwg:' + s + ':' + i, 'Configured');
  for (let i of [0, 8]) put('flex:' + i, 'Configured');
  for (let i = 0; i < 16; i++) {
    put('main:' + i, 'Adapter address');
    for (let s of inventory.slots) put('dio:' + s + ':' + i, 'Adapter address')
  }
  for (let port of Object.keys(inventory.limits)) put(port, 'Limits file');
  for (let card of inventory.cards)
    for (let port of card.ports || []) put(port, 'Rack probe');
  return [...rows.values()]
}

function populate(items) {
  for (let r of items)
    if (!p.channels.some(c => c.port === r.port)) {
      addChannel(r.type);
      Object.assign(p.channels[ci], {
        name: r.port,
        port: r.port,
        description: r.source
      })
    }
  filter = 'All';
  go(8)
}
async function connect() {
  if (access) {
    await api('disconnect');
    access = '';
    render();
    return
  }
  if (!confirm('Confirm FLEX on ' + serialPort +
      ' and RWG cards in slots 1 and 3. The driver opens at execution. Verify all rack outputs and limits before use.'
      )) return;
  const result = await api('connect', {
    serial: serialPort,
    confirmed: true,
    limits: inventory.limits
  });
  access = result.key;
  render()
}

function hardwarePage() {
  let intro = '<h2>Hardware Manager</h2>';
  if (!serverToken) return intro + esc(offlineHint);
  const info = inventory;
  let html = intro + line(btn('Scan interfaces and rack', scan, '', busyScan || !!access), esc(
    serviceMessage));
  if (!info) return html;
  let items = addresses();
  return html + '<fieldset><legend>Controller</legend>' + line('FLEX', access ? esc(serialPort) : sel(
      serialPort, info.ports.map(x => x.device), v => serialPort = v), btn(access ? 'Disconnect' :
      'Connect for next run', () => connect().catch(report), '', !info.live || !serialPort), btn(
      'Run Manager', () => go(11))) +
    '<p>Main USB selection uses wys.intf_usb. ' + (info.live ? 'Hardware requests enabled.' :
      'Simulation only. Restart with python server.py --live to allow hardware requests.') + '</p>' +
    '<p>' + Object.entries(info.drivers).map(([k, v]) => esc(k) + ' ' + (v ? 'found' : 'missing')).join(
    ' · ') + '</p>' +
    info.notes.map(x => '<p>' + esc(x) + '</p>').join('') + '</fieldset>' +
    table(['Serial port', 'Description', 'Serial number'], info.ports.map(x => [esc(x.device), esc(x
      .description), esc(x.serial || '—')])) +
    table(['USB devices reported by OS'], info.usb.map(x => [esc(x)])) +
    table(['Detected slot', 'Model', 'Firmware'], info.cards.map(x => [esc(x.slot), esc(x.model), esc(x
      .firmware ?? 'Unknown')])) +
    line(btn('Download limits template', () => download({
        'rwg:1:0': {
          MHz: 100,
          max_amp: 0.05
        }
      }, 'limits.example.json')), btn('Add detected channels', () => populate(items.filter(x => x.source ===
        'Rack probe')), '', !items.some(x => x.source === 'Rack probe')), btn('Add approved channels', () =>
        populate(items.filter(x => Object.hasOwn(info.limits, x.port))), '', !Object.keys(info.limits).length
        ), btn('Channel Manager', () => go(8))) +
    '<p>Configured and adapter addresses are possibilities, not detected devices. Limits come from limits.json on the controller computer. Adding channels only edits the sequence.</p>' +
    table(['Type', 'Address', 'Source', 'Limits', 'Sequence'], items.map(x => [x.type, esc(x.port), x.source,
      esc(JSON.stringify(info.limits[x.port] ?? 'Blocked')), p.channels.some(c => c.port === x.port) ?
      'Assigned' : btn('Add', () => populate([x]))
    ]))
}

function overrideBar() {
  return line('Test duration (ms)', input(duration, v => duration = v), btn('Simulate overrides', () =>
      startQueue('override', false), '', !serverToken), btn('Test overrides on hardware', () => startQueue(
      'override', true), 'red', !access)) +
    '<p>Test only the forced channels for the specified time. Other digital lines go low and other RF ports idle. The entire rack may be initialized.</p>'
}

function testPlan() {
  let q = clone(p);
  q.channels = q.channels.filter(c => c.override);
  if (!q.channels.length) throw Error('Choose at least one override');
  q.steps = [{
    id: 'test',
    enabled: true,
    name: 'Override',
    ms: duration
  }];
  q.pulses = [];
  for (const c of q.channels) {
    for (const v of Object.values(c.override))
      if (Array.isArray(v)) {
        v[1] = v[0];
        v[2] = 'Hold'
      }
    c.cells = {
      test: c.override
    };
    c.override = null
  }
  q.name = 'Timed override · ' + p.name;
  return q
}

function buildQueue(kind) {
  const q = kind === 'override' ? testPlan() : clone(p);
  let base = compile(q),
    repeat = kind === 'override' ? 1 : Number(q.repeats ?? 1),
    plans = [];
  if (!Number.isInteger(repeat) || repeat < 1 || repeat * (kind === 'list' ? base.count : 1) > 10000)
  throw Error('Choose 1–10000 total shots');
  for (let n = 0; n < repeat; n++) {
    let indices = kind === 'list' ? Array.from({
      length: base.count
    }, (_, i) => i) : [base.index];
    if (q.randomize)
      for (let j = indices.length - 1; j > 0; j--) {
        let k = Math.floor(Math.random() * (j + 1));
        [indices[j], indices[k]] = [indices[k], indices[j]]
      }
    for (let i of indices) plans.push(compile(q, i))
  }
  return {
    plans,
    sequence: q,
    gap: Number(q.delay ?? 0)
  }
}
async function startQueue(kind, hardware) {
  try {
    const data = buildQueue(kind);
    if (hardware) {
      if (!access) throw Error('Connect in Hardware Manager first');
      const outputs = data.plans[0].frames[0].out.map(x => x.port + ' ' + JSON.stringify(x.values)).join(
        '\n');
      if (!confirm('LIVE OUTPUT · ' + data.plans.length + ' shot(s) on ' + serialPort + '\nFirst frame:\n' +
          outputs +
          '\nReview the entire sequence before confirming. Initialization affects the rack. Stop cancels future shots only. Proceed?'
          )) return
    }
    currentJob = await api('run', {
      ...data,
      key: access,
      hardware
    });
    log('Queued ' + currentJob.id);
    showStatus()
  } catch (e) {
    report(e)
  }
}
async function command(action) {
  if (!serverToken) return;
  try {
    currentJob = await api(action);
    showStatus()
  } catch (e) {
    report(e)
  }
}

function haltQueue() {
  if (serverToken) command('abort');
  else log('Simulation stopped')
}

function runPage() {
  return '<h2>Run Manager</h2>' + (serverToken ? '' : '<p>' + esc(offlineHint) + '</p>') +
    '<fieldset><legend>Queue options</legend>' + line(lab('Repeats', input(p.repeats ?? 1, v => p.repeats =
      v)), lab('Delay between shots (ms)', input(p.delay ?? 0, v => p.delay = v)), lab('Order', sel(p
      .randomize ? 'shuffle' : 'ordered', [
        ['ordered', 'In order'],
        ['shuffle', 'Random per repeat']
      ], v => p.randomize = v === 'shuffle')), btn('Edit lists', () => go(6))) +
    line(btn('Simulate current', () => simulate(false), '', !plan), btn('Simulate list', () => simulate(true),
      '', !plan), btn('Pause', () => command('pause')), btn('Resume', () => command('resume')), btn(
      'Abort queue', haltQueue, 'red'), btn('Run history', () => go(9))) +
    '<p id="queueStatus"></p></fieldset><fieldset><legend>Physical output</legend><p>F9 and F12 always simulate. Live runs validate every iteration, open the driver per shot and request idle afterward. Pause and abort apply between shots. Browser closure does not stop the server.</p>' +
    line(btn('Hardware Manager', () => go(10)), btn('Check list offline', async () => {
      try {
        const result = await api('check', buildQueue('list'));
        log(result);
        alert(result)
      } catch (e) {
        report(e)
      }
    }, '', !serverToken || !plan), btn('Run current on hardware', () => startQueue('current', true), 'red',
      !access || !plan), btn('Run list on hardware', () => startQueue('list', true), 'red', !access || !
      plan)) + '</fieldset>' + previewList()
}
async function historyPage(id) {
  try {
    records = await api('history');
    selectedRecord = id || '';
    detail = id ? await api('details', {
      id
    }) : null;
    if (page === 9) render()
  } catch (e) {
    report(e)
  }
}

function eventPage() {
  return '<h2>Event log</h2>' + (serverToken ? line(btn('Refresh runs', () => historyPage()), sel(
      selectedRecord, [
        ['', 'Select run'], ...records
      ], id => historyPage(id)), detail ? btn('Download log', () => download(detail, 'run.json')) + btn(
      'Restore snapshot', () => replace(clone(detail.snapshot.sequence))) : '') : '') +
    (detail ? '<h3>' + esc(detail.snapshot.sequence.name) + ' · ' + (detail.snapshot.hardware ? 'Hardware' :
      'Simulation') + '</h3>' + table(['UTC', 'Event', 'Shot', 'Iteration', 'Variables'], detail.events.map(
      x => [esc(x.time), esc(x.event), x.shot ?? '', x.iteration ?? '', esc(JSON.stringify(x.values ||
        {}))])) : '') +
    '<pre>' + esc(events.join('\n')) + '</pre>'
}

function showStatus() {
  const j = currentJob;
  $('mode').textContent = !serverToken ? 'Local simulation' : j.busy && j.hardware ? 'LIVE · ' + j.state :
    access ? 'Hardware ready · ' + serialPort : 'Simulation · local server';
  if (!j.id) return;
  const text = (j.hardware ? 'Hardware' : 'Simulation') + ' · ' + j.state + ' · ' + j.done + '/' + j.count +
    ' · iteration ' + (j.iteration ?? '—');
  $('state').textContent = text;
  $('progress').value = (j.done + (j.fraction || 0)) / j.count;
  document.querySelectorAll('[data-step]').forEach(el => el.classList.toggle('now', !!j.busy && p.steps[+el
    .dataset.step]?.id === j.step));
  if ($('queueStatus')) $('queueStatus').textContent = text + ' · ' + JSON.stringify(j.values || {});
}

function initService() {
  if (!serverToken) return;
  async function poll() {
    try {
      const j = await api('status', {
        key: access
      });
      if (!j.connected && access && !j.busy) {
        access = '';
        if (page === 10 || page === 11 || page === 1) render()
      }
      if (currentJob.busy && !j.busy) {
        log(j.state + ' · ' + j.id);
        if (page === 9) historyPage(j.id)
      }
      currentJob = j;
      showStatus()
    } catch (e) {
      $('mode').textContent = 'Server unavailable · verify rack';
      access = ''
    }
    setTimeout(poll, currentJob.busy ? 150 : 1000)
  }
  scan().then(poll)
}
