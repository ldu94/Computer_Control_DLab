'use strict';
const serverToken = document.querySelector('meta[name=api]')?.content;
let activeTransport = {};
let displayJob = null,
  submitting = false;
let inventory = null,
  serialPort = '',
  access = '',
  currentJob = {},
  records = [],
  detail = null,
  serviceMessage = '',
  busyScan = false;
const gen = {
  kind: 'Step',
  step: '1',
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
  upgradeLists(p);
  const a = Number(gen.start),
    b = Number(gen.end),
    step = Number(gen.step),
    byStep = gen.kind === 'Step',
    logarithmic = gen.kind === 'Logarithmic';
  const n = byStep ? Math.floor((b - a) / step + 1e-10) + 1 : Number(gen.points);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isInteger(n) || n < (byStep ? 1 : 2) || n >
    10000 ||
    byStep && (!Number.isFinite(step) || step === 0) || logarithmic && Math.min(a, b) <= 0) throw Error(
    'Check the endpoints, step direction and number of points. Logarithmic endpoints must be positive.');
  const l = p.lists[gen.target];
  if (!l || p.locked) throw Error('Select an unlocked list');
  l.values = Array.from({
    length: n
  }, (_, i) => {
    let r = i / (n - 1);
    return Number((byStep ? a + i * step : logarithmic ? Math.exp(Math.log(a) * (1 - r) + Math.log(b) *
      r) : a + (b - a) * r).toPrecision(12))
  }).join('\n');
  l.enabled = true;
  p.iteration = 0
}

function addVariable(list = 0, name = '', value = '0') {
  if (!name) {
    let n = 1;
    while (p.vars.some(v => v.name === 'var' + n)) n++;
    name = 'var' + n
  }
  if (!/^[a-zA-Z_]\w*$/.test(name) || p.vars.some(v => v.name === name)) throw Error(
    'Use a unique name starting with a letter or underscore');
  if (list) {
    p.lists[list - 1].enabled = true;
    gen.target = list - 1
  }
  p.vars.push({
    name,
    list,
    values: String(value),
    unit: ''
  });
  return name
}

function variableUses(name, replacement) {
  let hits = 0;

  function ref(o, k) {
    if (String(o[k]).trim() === '$' + name) {
      hits++;
      if (replacement) o[k] = '$' + replacement
    }
  }
  for (const s of p.steps) ref(s, 'ms');
  for (const x of p.pulses) {
    ref(x, 'a');
    ref(x, 'b')
  }
  for (const c of p.channels)
    for (const cell of [...Object.values(c.cells), c.override]) {
      if (cell?.rack?.kind === 'hop') ref(cell.rack, 'carrier');
      if (cell?.rack?.extra)
        for (const row of cell.rack.extra) row.forEach((_, j) => ref(row, j));
      if (cell?.rack?.gate) cell.rack.gate.forEach((_, j) => ref(cell.rack.gate, j));
      if (cell)
        for (const v of Object.values(cell))
          if (Array.isArray(v)) {
            if (v[2] === 'Continue' && cell !== c.override) continue;
            ref(v, 0);
            if (shapeOptions[v[2]]) ref(v, 3);
            if (v[2] !== 'Hold' && cell !== c.override) ref(v, 1)
            else if (replacement !== undefined && v[1] === '$' + name) v[1] = replacement ? '$' +
              replacement : v[0]
          }
    }
  for (const v of p.vars)
    if (v.formula) {
      const changed = v.values.replace(/(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?|\$?[a-zA-Z_]\w*/g, t => {
        if (t === name || t === '$' + name) {
          hits++;
          return replacement ? (t.startsWith('$') ? '$' : '') + replacement : t
        }
        return t
      });
      if (replacement) v.values = changed
    }
  return hits
}

function renameVariable(v, name) {
  if (name === v.name) return;
  if (!/^[a-zA-Z_]\w*$/.test(name) || p.vars.some(x => x.name === name)) throw Error(
    'Choose a unique variable name');
  variableUses(v.name, name);
  v.name = name
}

function sourceOptions() {
  return [
    ['manual', 'Manual'],
    ['formula', 'Equation'], ...p.lists.map((l, i) => [i + 1, 'List ' + (i + 1) + (l.enabled ? '' :
      ' (off)')])
  ]
}

function changeSource(v, type) {
  if (type === 'manual' || type === 'formula') {
    v.values = String(plan?.variables[v.name] ?? 0);
    v.list = 0;
    v.formula = type === 'formula'
  } else {
    v.list = Number(type);
    v.formula = false;
    gen.target = v.list - 1;
    const l = p.lists[gen.target];
    l.enabled = true;
    if (!l.values.trim()) l.values = String(plan?.variables[v.name] ?? 0)
  }
  p.iteration = 0
}

function shuffle(l, n) {
  const a = listNumbers(l.values, n);
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]]
  }
  l.values = a.join('\n');
  p.iteration = 0
}

function variables() {
  gen.target = Math.min(gen.target, p.lists.length - 1);
  const locked = !!p.locked;
  let resolved = {};
  try {
    resolved = resolveVariables(p, p.iteration).variables
  } catch {}
  const vars = table(['Name', 'Source', 'Value or equation', 'Current', 'Unit', 'Links', ''], p.vars.map(
    v => [
      input(v.name, x => renameVariable(v, x), 'Variable name'),
      sel(v.list || (v.formula ? 'formula' : 'manual'), sourceOptions(), x => changeSource(v, x)),
      v.list ? 'List ' + v.list : edit(v, 'values'), esc(resolved[v.name] ?? '—'), edit(v, 'unit'),
      variableUses(v.name),
      btn('Delete', () => {
        if (variableUses(v.name)) throw Error('Unlink this variable before deleting it.');
        variableUses(v.name, null);
        p.vars.splice(p.vars.indexOf(v), 1)
      }, 'red')
    ]));
  const lists = p.lists.map((l, i) => {
    const n = i + 1;
    let size = 0;
    try {
      size = listNumbers(l.values, n).length
    } catch {}
    return '<section class="listcol"><div class="listhead ' + (l.enabled ? (size ? 'on' : 'bad') : '') +
      '">' + btn('List ' + n, () => gen.target = i, gen.target === i ? 'chosenList' : '') + btn(l
        .enabled ? 'On' : 'Off', () => {
          l.enabled = !l.enabled;
          p.iteration = 0
        }) + '</div>' +
      `<textarea aria-label="List ${n}" rows="8" data-change="${hook(x=>{l.values=x;l.enabled=!!x.trim();p.iteration=0})}">${esc(l.values)}</textarea>` +
      '<div>' + size + ' values ' + (i === p.lists.length - 1 ? '' : btn(l.cross ? '×' : ',', () => {
        l.cross = !l.cross;
        p.iteration = 0
      }, 'separator')) + '</div>' +
      btn('Shuffle', () => shuffle(l, n), '', !size) + btn('+ Variable', () => {
        if (!size) throw Error('Fill List ' + n + ' first');
        addVariable(n)
      }) + '</section>'
  }).join('');
  return '<h2>Variables and lists</h2>' + line(btn(locked ? 'Unlock Lists' : 'Lock Lists', () => {
        if (!locked) resolveVariables(p, p.iteration);
        p.locked = !locked
      }),
      btn('Reset iteration', () => p.iteration = 0), btn('Run Manager', () => go(10)), plan ? plan.count +
      ' iterations' : 'Check list settings') +
    '<fieldset class="varpage" ' + (locked ? 'disabled' : '') + '><legend>Variables</legend>' + btn(
      'Add Variable', () => addVariable()) +
    ' &nbsp; Choose Manual, Equation or a numbered list. Use variable names in equations, for example 2 * detuning + 80.' +
    '<div class="vars">' + vars + '</div>' +
    '<fieldset><legend>List Filler</legend>' + line(lab('Target', sel(gen.target, p.lists.map((l, i) => [i,
      'List ' + (i + 1)
    ]), x => gen.target = +x)), lab('Spacing', choose(gen, 'kind', ['Step', 'Linear', 'Logarithmic'])), lab(
      'Start', edit(gen, 'start')), lab('Stop', edit(gen, 'end')), gen.kind === 'Step' ? lab('Step', edit(
      gen, 'step')) : lab('Points', edit(gen, 'points')), btn('Fill', generate)) + '</fieldset>' +
    '<p>Paste one value per line or separate with commas. Click the separator after a list to switch between paired (,) and nested (×). The last group advances fastest.</p><div class="listrow">' +
    lists + '</div></fieldset>' + previewList()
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
        .device === inventory.rack?.serial)?.device ||
      inventory.ports.find(x => /CH9114/i.test(x.description) && /SERIAL-A/i.test(x.description))?.device ||
      '';
    serviceMessage = 'Scan completed ' + new Date().toLocaleTimeString();
    log(serviceMessage)
  } catch (e) {
    serviceMessage = e.message
  } finally {
    busyScan = false;
    if (page === 9 || page === 7) render()
  }
}

function addresses() {
  const info = inventory || {
    slots: [1, 3],
    limits: {},
    cards: []
  };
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
  const configured = info.rack ? 'Configured' : 'Example layout';
  for (let s of info.slots)
    for (let i = 0; i < 4; i++) put('rwg:' + s + ':' + i, configured);
  for (let i of info.dac ?? Array.from({
      length: 40
    }, (_, i) => i).filter(i => i < 4 || i >= 8)) put('flex:' + i, configured);
  for (let i = 1; i <= 7; i++) put('main:' + i, 'Adapter address');
  for (let i = 0; i < 4; i++) {
    for (let s of info.slots) put('dio:' + s + ':' + i, 'Adapter address')
  }
  for (let port of Object.keys(info.limits))
    if (rows.has(port)) put(port, 'Limits file');
  for (let card of info.cards)
    for (let port of card.ports || [])
      if (typeof port === 'string') put(port, 'Rack probe');
  for (let i = 0; i < 4; i++)
    if (!rows.has('dds:' + i)) put('dds:' + i, 'Simulation');
  return [...rows.values()].sort((a, b) => Number(b.source === 'Rack probe') - Number(a.source ===
    'Rack probe'))
}

async function connect() {
  if (access) {
    await api('disconnect');
    access = '';
    render();
    return
  }
  if (!confirm('FLEX · ' + serialPort + ' / FT601 · ' + inventory.rack.usb + '\nRWG · ' + inventory.slots
      .join(', ') + '\n' + tr(
        'Verify slot order, wiring and all output limits. Initialization affects the entire rack. Authorize one run?'
        ))) return;
  const result = await api('connect', {
    serial: serialPort,
    confirmed: true,
    rack: inventory.rack,
    limits: inventory.limits
  });
  access = result.key;
  render()
}

function chassis(info) {
  const slots = info?.slots ?? [1, 3];
  const cards = info?.cards ?? [];
  return '<fieldset><legend>WYS8U · ' + tr(info?.rack ? 'Local configuration' : 'Example layout') +
    '</legend><div class="rackMap">' + [1, 2, 3, 4, 5, 6, 0, 7, 8, 9, 10, 11, 12].map(slot => {
      const i = slots.indexOf(slot),
        card = cards.find(x => String(x.slot) === String(slot));
      const conflict = card && i >= 0 && !/rwg/i.test(card.model);
      return '<div class="' + (conflict ? 'conflict' : card ? 'probed' : i >= 0 ? 'planned' : slot === 0 ?
          'master' : '') + '"><small>' + String(slot).padStart(2, '0') + '</small><strong>' + esc(card
          ?.model ?? (slot === 0 ? 'MAIN' : i >= 0 ? 'RWG' : '—')) + '</strong><small>' + (i >= 0 ? 'rwg' +
          i : slot === 0 ? 'TTL 0' : '') + '</small><span>' + tr(conflict ? 'Mismatch' : card ?
          'Rack probe' : i >= 0 ? (info?.rack ? 'Configured' : 'Example') : slot === 0 ? 'Sync' : 'Unknown'
          ) + '</span></div>'
    }).join('') + '</div><p>' + tr(
      'Main TTL 0 triggers FLEX DIO 0. Main TTL 1–7 and RWG MARK 0–3 are available for assignment.') +
    '</p>' +
    '<p>' + tr(
      'FLEX DAC 0–3 use AD5791. DAC 8–39 use AD5372. DAC 4–7 lack initialization. DDS routing remains unverified.'
      ) + '</p>' +
    (info?.rack ? '<p>FT601 · ' + esc(info.rack.usb) + ' &nbsp; FLEX · ' + esc(info.rack.serial) +
      ' &nbsp; flex.config(' + info.rack.layout.join(', ') + ')</p>' : '<p class="ttlNotice">' + tr(
        'Example only. Install a reviewed wys.py beside server.py to read your rack configuration.') + '</p>'
      ) + '</fieldset>'
}

function hardwarePage() {
  let intro = '<h2>Hardware Manager</h2>';
  if (!serverToken) return intro + '<fieldset><legend>' + tr('Local hardware') + '</legend>' +
    '<p>' + tr('Start the Bridge on the computer connected to the rack. Use Start.bat for simulation or Hardware.bat for live mode.') + '</p>' +
    line(btn('Connect local hardware', openBridge, 'blue'),btn('Save sequence JSON', save),
      '<a class="bridgeLink" href="https://github.com/ldu94/Computer_Control_DLab/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer">'+tr('Download Bridge')+'</a>',
      '<a class="bridgeLink" href="https://github.com/ldu94/Computer_Control_DLab#hardware-setup" target="_blank" rel="noopener noreferrer">'+tr('Setup guide')+'</a>') +
    '<p id="bridgeStatus" role="status">'+esc(bridgeStatus)+'</p><p>'+tr('Your sequence opens in a local tab. Scan there, verify the rack and authorize hardware runs locally. The two tabs keep separate drafts.')+'</p></fieldset>'+chassis(null);
  const info = inventory;
  let html = intro + line(btn('Scan interfaces and rack', scan, '', busyScan || !!access), esc(
    serviceMessage));
  if (!info) return html;
  let items = addresses();
  return html + chassis(info) + '<fieldset><legend>Controller</legend>' + line('FLEX', access ? esc(
        serialPort) : sel(
        serialPort, [
          ['', tr('Choose port')], ...info.ports.map(x => x.device)
        ], v => serialPort = v), btn(access ? 'Disconnect' :
        'Connect for next run', () => connect().catch(report), '', !info.live || !info.rack || !serialPort),
      btn(
        'Run Manager', () => go(10))) +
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
    }, 'limits.example.json')), btn('Channel Manager', () => go(7))) +
    '<p>Configured and adapter addresses are possibilities, not detected devices. Limits come from limits.json on the controller computer. Adding channels only edits the sequence.</p>' +
    table(['Type', 'Address', 'Source', 'Limits', 'Sequence'], items.map(x => [x.type, esc(x.port), x.source,
      esc(JSON.stringify(info.limits[x.port] ?? 'Blocked')), p.channels.some(c => c.port === x.port) ?
      'Assigned' : btn('Assign in Channels', () => {
        filter = x.type;
        sourceFilter = x.source;
        go(7)
      })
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
  if (!q.channels.length || !q.steps.length) throw Error('Add a channel and timestep first.');
  const loop = kind === 'loop';
  const list = ['list', 'ordered', 'shuffle'].includes(kind);
  if (['loop', 'once', 'override'].includes(kind)) q.repeats = 1;
  if (['ordered', 'shuffle'].includes(kind)) q.randomize = kind === 'shuffle';
  const gap = Number(q.delay ?? 0);
  if (!(gap >= 0 && gap <= 3600000)) throw Error('Invalid delay between shots');
  let base = compile(q),
    repeat = kind === 'override' ? 1 : Number(q.repeats ?? 1),
    plans = [];
  if (!Number.isInteger(repeat) || repeat < 1 || repeat * (list ? base.count : 1) > 10000)
    throw Error('Choose 1–10000 total shots');
  for (let n = 0; n < repeat; n++) {
    let indices = list ? Array.from({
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
    gap,
    loop
  }
}
async function startQueue(kind, hardware, snapshot) {
  if (submitting || currentJob.busy) return;
  submitting = true;
  updateTransport();
  try {
    const data = snapshot || buildQueue(kind);
    if (data.retain && !(await api('status', {
        key: access
      })).supportsHold)
      throw Error('Restart the updated server to enable indefinite holds');
    if (hardware) {
      if (!access) throw Error('Connect in Hardware Manager first');
      const affected = data.plans.filter(q => q.triggers.some(t => t.issues.length));
      const notices = affected.length ? '\n⚠ TTL · ' + affected.length + ' / ' + data.plans.length + ' · ' +
        tr('First affected iteration') + ' ' + affected[0].index + '\n' +
        affected[0].triggers.filter(t => t.issues.length).map(triggerSummary).join('\n') : '';
      const outputs = 'RWG · ' + inventory.slots.join(', ') + ' / FT601 · ' + inventory.rack.usb + '\n' +
        data.plans[0].frames[0].out.map(x => x.port + (x.hopCarrier ? ' · carrier ' + x.hopCarrier +
          ' MHz ' : ' ') + JSON.stringify(x.values) + (x
          .tones ? ' · tones ' + JSON.stringify(x.tones) : '')).join(
          '\n') + notices;
      const context = kind === 'endpoint' ? tr('Output timestep') + ' · ' + data.sequence.name + ' · ' +
        data.plans[0].total / 1000 + ' ms\n' : '';
      if (data.retain) {
        if (!confirm(tr('LIVE · Output forever') + ' · ' + serialPort + '\n' + data.sequence.name + '\n' +
            outputs + '\n' +
            tr(
              'No timer. Closing the browser does not stop the server. Stop requests idle. Verify the outputs independently.'
            ) + '\n' +
            tr('Retention is unverified. Initialization affects the rack. Proceed?'))) return
      } else if (!confirm(context + (language === 'zh-CN' ? '硬件输出 · ' + data.plans.length + ' 次实验 · ' +
          serialPort +
          '\n首帧：\n' + outputs +
          '\n确认前请检查整个序列。初始化会影响机架。停止仅取消后续实验。是否继续？' : 'LIVE OUTPUT · ' + data.plans.length +
          ' shot(s) on ' +
          serialPort + '\nFirst frame:\n' +
          outputs +
          '\nReview the entire sequence before confirming. Initialization affects the rack. Stop cancels future shots only. Proceed?'
        ))) return
    }
    currentJob = await api('run', {
      ...data,
      key: access,
      hardware
    });
    activeTransport = {
      id: currentJob.id,
      kind
    };
    displayJob = currentJob.id;
    log('Queued ' + currentJob.id);
    wakePoll();
    showStatus()
  } catch (e) {
    report(e)
  } finally {
    submitting = false;
    updateTransport()
  }
}
async function command(action) {
  if (!currentJob.busy) return;
  if (!serverToken) {
    currentJob.pause = action === 'pause';
    currentJob.state = {
      pause: 'Paused',
      resume: 'Running',
      abort: 'Aborted'
    } [action];
    if (action === 'abort') {
      stop();
      currentJob.busy = false;
      currentJob.step = null
    }
    showStatus();
    return
  }
  try {
    currentJob = await api(action);
    showStatus()
  } catch (e) {
    report(e)
  }
}

function updateTransport() {
  const j = currentJob;
  for (const b of document.querySelectorAll('[data-transport]')) {
    const id = b.dataset.transport;
    b.disabled = submitting || (id === 'pause' ? j.retain || !j.busy || j.pause || j.abort :
      id === 'resume' ? !j.busy || !j.pause || j.abort :
      id === 'abort' ? !j.busy || j.abort : !plan || j.busy);
    b.hidden = id === 'pause' && !!j.pause || id === 'resume' && !j.pause;
    const active = j.loop ? 'loop' : activeTransport.id === j.id ? activeTransport.kind : null;
    b.classList.toggle('playing', !!j.busy && !j.pause && !j.abort && id === active)
  }
}

function runPage() {
  return '<h2>Run Manager</h2>' + (serverToken ? '' : '<p>' + esc(offlineHint) + '</p>') +
    '<fieldset><legend>Queue options</legend>' + line(lab('Repeats', input(p.repeats ?? 1, v => p.repeats =
      v)), lab('Delay between shots (ms)', input(p.delay ?? 0, v => p.delay = v)), lab(
      'Hardware list order', sel(p
        .randomize ? 'shuffle' : 'ordered', [
          ['ordered', 'In order'],
          ['shuffle', 'Random per repeat']
        ], v => p.randomize = v === 'shuffle')), btn('Edit lists', () => go(5))) +
    '<p>Simulation · Repeat loops one iteration until Stop. List buttons use the repeat count and delay above.</p>' +
    line(transport(), btn('Run history', () => go(8))) +
    '<p id="queueStatus"></p></fieldset><fieldset><legend>Physical output</legend><p>F12 simulates an ordered list. Shift+F12 shuffles each pass. Live runs validate every iteration, open the driver per shot and request idle afterward. Pause and abort apply between shots. Browser closure does not stop the server.</p>' +
    line(btn('Hardware Manager', () => go(9)), btn('Check list offline', async () => {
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
    if (page === 8) render()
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

let monitorOpen = false,
  monitorPosition = null,
  clockFrame, wakePoll = () => {};

function toggleMonitor() {
  monitorOpen = !monitorOpen
}

function mountMonitor() {
  $('variableMonitor')?.remove();
  if (!monitorOpen) return;
  const pane = document.createElement('section');
  pane.id = 'variableMonitor';
  pane.innerHTML = '<div id="variableGrip">' + tr('Live variables') +
    '<b class="space"></b><button aria-label="' + tr('Close') + '">×</button></div>' +
    '<div id="runLine"></div><div id="runValues"></div><div id="runLog"></div>';
  document.body.append(pane);
  pane.querySelector('button').onclick = () => act(toggleMonitor);
  windowDrag(pane, $('variableGrip'), monitorPosition, xy => monitorPosition = xy)
}

function updateMonitor(j) {
  const pane = $('variableMonitor');
  if (!pane) return;
  const key = JSON.stringify([j.id, j.shot, j.state]);
  if (pane.dataset.key === key) return;
  pane.dataset.key = key;
  const entries = j.recent || [];
  $('runLine').textContent = tr(j.state || 'Idle') + (j.shot ? ' · ' + tr('Shot') + ' ' + j.shot + ' · ' + tr(
    'Iteration') + ' ' + (j.iteration + 1) + ' / ' + (j.iterations ?? plan?.count ?? '—') : '');
  const values = Object.entries(j.values || {});
  const format = (k, v) => esc(v) + (j.units?.[k] ? ' ' + esc(j.units[k]) : '');
  $('runValues').innerHTML = values.length ? values.map(([k, v]) => '<div><span>' + esc(k) +
    '</span><strong>' + format(k, v) + '</strong></div>').join('') : '<p>' + tr(j.shot ?
    'No variables in this run' : 'Waiting for a run') + '</p>';
  $('runLog').innerHTML = entries.length ? table([j.observed ? tr('Seen UTC') : 'UTC', tr('Shot'), tr(
    'Iteration'), tr('Variables')], entries.slice().reverse().map(e => [
    esc(e.time.slice(11, 23)), e.shot, e.iteration + 1, Object.entries(e.values).map(([k, v]) => esc(
      k) + ' = ' + format(k, v)).join(' · ') || '—'
  ])) : ''
}

// The transport clock is independent of the editor cursor. Interpolate only
// between recent server samples. The driver offers no device playhead.
let lastClock = {};

function runClock(j) {
  cancelAnimationFrame(clockFrame);
  const out = $('clockText');
  if (!out) return;
  const index = j.busy && Number.isInteger(j.iteration) ? j.iteration : plan.index;
  $('iterationClock').textContent = (index + 1) + ' / ' + (j.busy && j.iterations || plan.count);
  $('clockMode').textContent = tr(!j.busy ? 'Cursor' : j.hardware || j.retain ? 'Host elapsed' : 'Shot time');
  if (!j.busy) {
    out.textContent = timecode(cursorUs);
    return
  }
  const anchor = performance.now();
  if (lastClock.id !== j.id || lastClock.shot !== j.shot) lastClock = {
    id: j.id,
    shot: j.shot,
    us: 0
  };
  const free = j.hardware || j.retain;

  function tick() {
    const elapsed = j.elapsed_us ?? Math.round((j.fraction || 0) * (j.duration_us || plan.total));
    const dt = performance.now() - anchor;
    const running = j.timing && (!j.pause || j.hardware);
    const advance = running && (serverToken || j.retain) ? Math.round(Math.min(dt, serverToken ? 350 :
      Infinity) * 1000) : 0;
    lastClock.us = Math.max(lastClock.us, Math.min(free ? Infinity : j.duration_us || plan.total, elapsed +
      advance));
    out.textContent = timecode(lastClock.us);
    if (running && (serverToken ? dt < 350 : j.retain)) clockFrame = requestAnimationFrame(tick)
  }
  tick()
}

// The previous server can remain online during a simulation. Its status
// only reports the latest shot, so mark timestamps as browser observations.
let observed = {};

function olderServerStatus(j) {
  if (!serverToken || !j.shot || j.recent) return;
  if (observed.id !== j.id) observed = {
    id: j.id,
    rows: []
  };
  if (observed.rows.at(-1)?.shot !== j.shot) {
    observed.rows.push({
      shot: j.shot,
      iteration: j.iteration,
      values: j.values,
      time: new Date().toISOString()
    });
    if (observed.rows.length > 32) observed.rows.shift()
  }
  j.observed = true;
  j.recent = observed.rows;
  j.timing = !!j.step && !j.hardware && !j.retain
}

function showStatus() {
  updateTransport();
  const j = currentJob;
  olderServerStatus(j);
  updateMonitor(j);
  runClock(j);
  $('mode').textContent = !serverToken ? 'Local simulation' : j.busy && j.hardware ? 'LIVE · ' + j.state :
    access ? 'Hardware ready · ' + serialPort : 'Simulation · local server';
  localize($('mode'));
  if (!j.id || (!j.busy && displayJob !== j.id)) return;
  const text = (j.hardware ? 'Hardware' : 'Simulation') + ' · ' + j.state + ' · ' + j.done + '/' + (j.loop ?
      '∞' : j.count) +
    ' · iteration ' + (Number.isInteger(j.iteration) ? j.iteration + 1 : '—');
  if (followTime && plan && !j.hardware && j.busy && j.iteration === plan.index &&
    plan.steps.some(s => s.id === j.step)) paintTime((j.fraction || 0) * plan.total);
  $('state').textContent = j.retain && j.busy ? '∞ · ' + tr(j.state) + ' · ' + tr('Stop to release') : tr(
    text);
  $('state').title = $('state').textContent;
  if (j.retain && j.busy) $('progress').removeAttribute('value');
  else $('progress').value = j.loop ? (j.fraction || 0) : (j.done + (j.fraction || 0)) / j.count;
  document.querySelectorAll('[data-step]').forEach(el => el.classList.toggle('now', !!j.busy && p.steps[+el
    .dataset.step]?.id === j.step));
  if ($('queueStatus')) $('queueStatus').textContent = tr(text) + ' · ' + JSON.stringify(j.values || {});
}

function initService() {
  if (!serverToken) return;
  let timeout;

  function schedule(ms) {
    clearTimeout(timeout);
    timeout = setTimeout(poll, ms)
  }
  wakePoll = () => schedule(10);
  async function poll() {
    try {
      const previous = currentJob;
      const j = await api('status', {
        key: access
      });
      if (previous !== currentJob || submitting) return schedule(75);
      if (!j.connected && access && !j.busy) {
        access = '';
        if (page === 9 || page === 10 || page === 1) render()
      }
      if (currentJob.busy && !j.busy) {
        log(j.state + ' · ' + j.id);
        if (page === 8) historyPage(j.id)
      }
      if (j.busy) displayJob = j.id;
      currentJob = j;
      showStatus()
    } catch (e) {
      $('mode').textContent = 'Server unavailable · verify rack';
      access = ''
    }
    schedule(currentJob.busy ? 100 : 1000)
  }
  scan().then(poll)
}
