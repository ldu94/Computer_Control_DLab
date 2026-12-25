'use strict';
const $ = id => document.getElementById(id),
  esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  uid = () => crypto.randomUUID(),
  clone = structuredClone;
const pages = ['Sequence', 'Override', 'Analog', 'DDS', 'RWG', 'Variables', 'Pulses', 'Channels',
  'Event log', 'Hardware', 'Run Manager'
];

function emptySequence() {
  return {
    version: 1,
    name: 'Untitled',
    notes: '',
    iteration: 0,
    steps: [],
    channels: [],
    vars: [],
    pulses: []
  }
}
let p = emptySequence(),
  page = 0,
  si = 0,
  ci = 0,
  key = 'V',
  zoom = 146,
  historyList = [],
  future = [],
  events = [],
  callbacks = [],
  timingReview, plan, err = '',
  timer = null,
  filter = 'All',
  saved = '';
try {
  let raw = localStorage.getItem('goreblaster1') ?? localStorage.getItem('cicero1');
  if (raw) {
    JSON.parse(raw);
    saved = raw
  }
} catch {}
const log = s => events.unshift(new Date().toLocaleTimeString() + '  ' + s);
const hook = f => callbacks.push(f) - 1;
const btn = (name, f, cls = '', disabled = false) =>
  `<button class="${cls}" data-click="${hook(f)}" ${disabled?'disabled':''}>${name}</button>`;
const input = (v, f, title = '') =>
  `<input aria-label="${esc(title)}" value="${esc(v)}" data-change="${hook(f)}">`;
const sel = (v, items, f) =>
  `<select ${items.names?'data-names':''} data-change="${hook(f)}" >${items.map(i=>{let [a,b]=Array.isArray(i)?i:[i,i];return `<option value="${esc(a)}" ${a==v?'selected':''}>${esc(b)}</option>`}).join('')}</select>`;
const lab = (name, html) => '<label>' + name + html + '</label>',
  line = (...x) => '<div class="line">' + x.join('') + '</div>';
const edit = (o, k) => Array.isArray(o) && typeof k === 'number' ? parameter(o, k, k ? 'End value' :
    'Start value') :
  k === 'ms' ? durationField(o) : k === 'a' || k === 'b' ? parameter(o, k, k === 'a' ?
    'Start offset (µs)' : 'End offset (µs)') : input(o[k], v => o[k] = v, k),
  choose = (o, k, items) => sel(o[k], items, v => o[k] = v);
const idList = l => Object.assign(l.map(x => [x.id, x.name]), {
    names: true
  }),
  table = (h, rows) => '<table><thead><tr>' + h.map(x => '<th>' + x + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(x => '<td>' + x + '</td>').join('') + '</tr>').join(
    '') + '</tbody></table>';

function remember(before) {
  const raw = JSON.stringify(p);
  if (raw === before) return;
  if (!currentJob.busy) displayJob = null;
  historyList.push(before);
  if (historyList.length > 80) historyList.shift();
  future = [];
  persist()
}

function persist() {
  try {
    if (p.channels.length || p.steps.length || p.vars.length) {
      saved = JSON.stringify(p);
      localStorage.setItem('goreblaster1', saved)
    }
  } catch {
    log('Browser storage unavailable. Save JSON to keep changes.')
  }
}

function undo(a, b) {
  if (a.length) {
    b.push(JSON.stringify(p));
    p = JSON.parse(a.pop());
    persist()
  }
}

function stop() {
  clearInterval(timer);
  timer = null
}

function act(f, v) {
  let before = JSON.stringify(p);
  try {
    f(v);
    remember(before)
  } catch (e) {
    p = JSON.parse(before);
    alert(e.message)
  }
  render()
}
let pending = null;
let nextField = null;
document.addEventListener('pointerdown', e => {
  nextField = e.target.closest('[data-change]')?.dataset.change
});
document.addEventListener('pointerdown', e => {
  pending = e.target.closest('[data-click]') ? callbacks[e.target.closest('[data-click]').dataset.click] :
    null
});
document.addEventListener('change', e => {
  if (e.target.hasAttribute('data-change')) {
    let f = callbacks[e.target.dataset.change];
    if (pending && !e.target.closest('dialog')) {
      let before = JSON.stringify(p);
      try {
        f(e.target.value);
        remember(before)
      } catch (error) {
        p = JSON.parse(before);
        pending = null;
        alert(error.message);
        render()
      }
    } else {
      const next = nextField;
      act(f, e.target.value);
      if (next && next !== e.target.dataset.change) document.querySelector('[data-change="' + next + '"]')
        ?.focus()
    }
  }
});
document.addEventListener('click', e => {
  if (e.target === $('modal') && e.target.classList.contains('picker')) {
    const b = e.target.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) e.target
      .close()
  }
  let el = e.target.closest('[data-click]');
  pending = null;
  nextField = null;
  if (el && !el.disabled) {
    if (el.closest('dialog') && $('newName') && (!$('newName').value.trim() || ($('newPort') && !$(
        'newPort').value.trim()))) {
      $('nameError').textContent = 'Enter a name and resource address.';
      return
    }
    if (el.closest('dialog')) $('modal').close();
    act(callbacks[el.dataset.click], e)
  }
});

function download(o, file) {
  let a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 2)], {
    type: 'application/json'
  }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

function save() {
  download(p, 'sequence.json');
  log('Saved ' + p.name)
}

function replace(q) {
  if (!Array.isArray(q.steps) || !Array.isArray(q.channels) || !Array.isArray(q.vars) || !Array.isArray(q
      .pulses)) throw Error('Invalid sequence file');
  if (q.steps.length) compile(q, q.iteration, true);
  else compile({
    ...q,
    steps: [{
      id: 'draft',
      enabled: true,
      ms: 1,
      name: 'Draft'
    }],
    channels: q.channels.map(c => ({
      ...c,
      cells: {
        draft: blank(c.type)
      }
    }))
  });
  for (const c of q.channels)
    for (const cell of Object.values(c.cells)) {
      if (cell.rack?.kind === 'pre' && cell.rack.policy === 'block') cell.rack.policy = 'skip'
    }
  p = q;
  cursorUs = 0;
  si = ci = page = 0;
  filter = 'All';
  log('Loaded ' + p.name)
}
$('load').onchange = async e => {
  let file = e.target.files[0];
  if (file) {
    let data = await file.text();
    e.target.value = '';
    act(() => replace(JSON.parse(data)))
  }
};

function menu(title, html) {
  $('modal').innerHTML = '<h2>' + title + '</h2>' + html +
    '<form method="dialog"><button>Close</button></form>';
  localize($('modal'));
  $('modal').showModal();
  updateTransport()
}

function go(i) {
  if (i === 8 && serverToken) historyPage();
  if ((i === 7 || i === 9) && serverToken && !inventory && !busyScan) scan();
  page = i;
  if ([2, 3, 4].includes(i) && p.channels[ci]?.type !== pages[i]) ci = p.channels.findIndex(c => c.type ===
    pages[i]);
  key = ''
}

function addStep(copy = false, at = si + 1) {
  let orig = p.steps[si],
    s = copy ? clone(orig) : {
      name: 'Step ' + (p.steps.length + 1),
      ms: 1,
      enabled: true,
      group: ''
    };
  s.id = uid();
  if (copy) s.name += ' copy';
  p.steps.splice(at, 0, s);
  for (let c of p.channels) c.cells[s.id] = copy ? clone(c.cells[orig.id]) : blank(c.type);
  si = at
}

function delStep() {
  let s = p.steps[si];
  if (p.pulses.some(x => [x.start, x.end].includes(s.id))) throw Error('Reassign pulse anchors first.');
  if (confirm(language === 'en' ? 'Delete ' + s.name + '?' : '删除时间步“' + s.name + '”？')) {
    p.steps.splice(si, 1);
    for (let c of p.channels) delete c.cells[s.id];
    si = Math.min(si, p.steps.length - 1)
  }
}

// The gap is a boundary in the original array, before the source is removed.
function insertAtGap(from, gap) {
  const to = gap - (from < gap ? 1 : 0);
  if (from < 0 || to < 0 || to >= p.steps.length || to === from) return;
  p.steps.splice(to, 0, p.steps.splice(from, 1)[0]);
  si = to;
  revealStep = true
}
let draggedStep = null,
  revealStep = false;

function clearDrop() {
  document.querySelectorAll('.dropLeft,.dropRight').forEach(el => el.classList.remove('dropLeft',
    'dropRight'))
}

function gapAt(e) {
  const headers = [...document.querySelectorAll('#matrix [data-step]')];
  const idx = headers.findIndex(el => {
    const b = el.getBoundingClientRect();
    return e.clientX < b.left + b.width / 2
  });
  return idx < 0 ? headers.length : idx
}
document.addEventListener('dragstart', e => {
  const ruler = e.target.closest('.ruler');
  if (!ruler) return;
  draggedStep = p.steps[+ruler.parentElement.dataset.step].id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggedStep);
  ruler.classList.add('dragging')
});
document.addEventListener('dragover', e => {
  if (!draggedStep) return;
  clearDrop();
  const matrix = e.target.closest('#matrix');
  if (!matrix) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const bounds = matrix.getBoundingClientRect();
  if (e.clientX > bounds.right - 36) matrix.scrollLeft += 25;
  if (e.clientX < bounds.left + 242) matrix.scrollLeft -= 25;
  const gap = gapAt(e);
  matrix.querySelectorAll('tr').forEach(row => row.cells[1 + Math.min(gap, p.steps.length - 1)]?.classList
    .add(gap === p.steps.length ? 'dropRight' : 'dropLeft'))
});
document.addEventListener('drop', e => {
  if (!draggedStep) return;
  e.preventDefault();
  const from = p.steps.findIndex(s => s.id === draggedStep);
  draggedStep = null;
  clearDrop();
  if (e.target.closest('#matrix')) {
    const gap = gapAt(e);
    act(() => insertAtGap(from, gap))
  }
});
document.addEventListener('dragend', () => {
  draggedStep = null;
  clearDrop();
  document.querySelector('.dragging')?.classList.remove('dragging')
});

function triggerSummary(t) {
  const status = t.blocked ? 'Blocked' : t.skipped ? 'Skipped' : t.issues.length ? 'Pre-trigger wins' :
    'Pre-trigger';
  return [t.name, t.start + '–' + t.end + ' µs', tr(status), ...t.issues.map(tr)].join(' · ')
}

function triggerRows() {
  const rows = timingReview?.triggers || [];
  if (!rows.length) return '';
  return '<h3>' + tr('Pre-trigger') + '</h3>' + rows.map(t => {
    const c = p.channels.find(x => x.id === t.ch),
      s = p.steps.find(x => x.id === t.anchor);
    return '<div class="ttlNotice ' + (t.blocked ? 'blocked' : '') + '">' + btn(esc(c.name + ' › ' + s
        .name), () => openRack(c, s)) +
      ' ' + esc(triggerSummary(t)) + '</div>'
  }).join('')
}

function move(d) {
  insertAtGap(si, si + (d > 0 ? 2 : -1))
}

let cursorUs = 0,
  valuesOpen = false,
  windowPos = null,
  followTime = false;

function timecode(t) {
  const two = n => String(n).padStart(2, '0'),
    three = n => String(n).padStart(3, '0');
  return [two(Math.floor(t / 36e8)), two(Math.floor(t / 6e7) % 60), two(Math.floor(t / 1e6) % 60), three(Math
    .floor(t / 1000) % 1000), three(Math.floor(t) % 1000), three(Math.round(t * 1000) % 1000)].join(':')
}

function clockText(t) {
  const digits = n => String(n).padStart(3, '0');
  return Math.floor(t / 1e6) + ' s  ' + digits(Math.floor(t / 1000) % 1000) + ' ms  ' + digits(Math.floor(t) %
    1000) + ' µs' + (Number.isInteger(t) ? '' : '  ' + digits(Math.round(t * 1000) % 1000) + ' ns')
}

function voltageSettings() {
  const list = p.channels.filter(c => ['DDS', 'RWG'].includes(c.type));
  const field = (c, i, key) => '<input type="number" step="any" id="cal' + i + key + '" aria-label="' + esc(c
      .name + ' ' + key) +
    '" value="' + esc(c.voltage?.[key] ?? '') + '" placeholder="—">';
  const body = table(['Channel', '1 FS (Vpp)'], list.map((c, i) => [
    userLabel(c.name) + '<small>' + esc(c.port) + '</small>',
    field(c, i, 'fullScale')
  ]));
  const saveLevels = () => {
    const update = list.map((c, i) => {
      const el = $('cal' + i + 'fullScale');
      if (!el.validity.valid || el.value && !(el.valueAsNumber > 0)) throw Error(c.name + ' · ' + tr(
        'Invalid voltage'));
      return el.value ? {
        fullScale: el.valueAsNumber
      } : {}
    });
    list.forEach((c, i) => c.voltage = update[i])
  };
  menu(tr('Voltage settings'), '<p>' + tr(
      'Display only. Enter full-scale peak-to-peak volts for your RF load. Leave unknown values blank.') +
    '</p><div class="valuesTable calibration">' + body + '</div>' +
    '<p>' + tr('RF estimates assume linear scaling. Each tone uses the same calibration.') + '</p>' +
    btn('Apply voltages', saveLevels, 'blue'))
}

function displayVoltage(c, r) {
  if (c.type === 'Digital') return '<b class="bit' + r.values.TTL + '">' + tr(r.values.TTL ? 'High' : 'Low')
    .toUpperCase() + '</b>';
  const volts = voltageReadout(c, r);
  if (!volts) return '<small>' + tr('Uncalibrated') + '</small>';
  if (!volts.length) return '—';
  const rf = c.type === 'DDS';
  return '<span class="volts">' + volts.map(v => (rf || c.type === 'RWG' ? '≈ ' : '') + Number(v.toPrecision(
    7)) + (rf ? ' Vpp' :
    ' V')).join('<br>') + '</span>'
}

function channelValues(point) {
  const fmt = n => Number(n.toPrecision(8));
  return table([tr('Channel'), tr('Voltage / TTL'), tr('Output')], point.out.map(r => {
    const c = p.channels.find(x => x.id === r.id),
      v = r.values;
    let value;
    if (c.type === 'RWG') value = fmt(r.sampleFS) + ' FS · ' + tr('Modeled sample');
    else if ('TTL' in v) value = 'TTL';
    else if ('Command' in v) value = tr('Command only') + ' · ' + esc(v.Command || '—');
    else if ('V' in v) value = tr('Analog');
    else value = fmt(v.MHz) + ' MHz · ' + fmt(v.Amplitude) + ' FS · ' + fmt(v['Phase °']) + '°';
    return [userLabel(c.name) + '<small>' + esc(r.port) + (r.override ? ' · ' + tr('Override') : '') +
      '</small>', displayVoltage(c, r), value
    ]
  }))
}

function outputStep(i) {
  const step = plan.steps.find(s => s.id === p.steps[i].id);
  const point = inspectTime(plan, step.end, true);
  const send = live => {
    const retain = $('retainOutput').checked;
    const q = endpointSequence(p, plan, step.id, retain ? 1 : Number($('holdMs').value));
    const data = {
      sequence: q,
      retain,
      plans: [compile(q)],
      gap: 0,
      loop: false
    };
    if (live && (point.out.some(r => r.override) || plan.triggers.some(t => t.issues.length)))
      throw Error(tr('Release overrides and resolve trigger warnings first.'));
    if (serverToken) return startQueue('endpoint', live, data);
    simulate('endpoint', data)
  };
  const available = point.out.some(r => !('Command' in r.values));
  const blocked = point.out.some(r => r.override) || plan.triggers.some(t => t.issues.length);
  menu(tr('Output timestep') + ' · ' + userLabel(step.name),
    '<p>' + tr('Final values immediately before') + ' ' + clockText(step.end) + ' · ' + tr('Iteration') +
    ' ' + (plan.index + 1) + ' / ' + plan.count + '</p>' +
    (point.out.some(r => r.type === 'RWG') ? '<p>' + tr(
        'RWG shows the modeled end sample. Output starts a new shot with the final tone settings.') +
      '</p>' : '') + '<div class="valuesTable">' + channelValues(point) + '</div><p>' + tr(
      'Commands are excluded. Timed output requests idle after the hold.') + '</p>' +
    (blocked ? '<p class="ttlNotice">' + tr('Release overrides and resolve trigger warnings first.') +
      '</p>' : '') +
    '<label class="holdChoice"><input type="checkbox" id="retainOutput">' + tr(
      'Output forever · until Stop') + '</label>' +
    '<p id="retainNote" class="ttlNotice" hidden>' + tr(
      'No timer. Closing the browser does not stop the server. Stop requests idle. Verify the outputs independently.'
    ) + '</p>' +
    line(lab('Hold duration (ms)',
        '<input id="holdMs" type="number" min="0.5" max="8000" step="0.001" value="1000">'),
      btn('Simulate hold', () => send(false), 'blue', !available || currentJob.busy),
      btn('Output on hardware', () => send(true), 'red', !available || !access || blocked || currentJob
        .busy)));
  $('retainOutput').onchange = e => {
    $('holdMs').disabled = e.target.checked;
    $('retainNote').hidden = !e.target.checked
  }
}

// Time zoom is an inspection view. Never change the compiled shot or the grid zoom.
function openScope(at = cursorUs, preferRF = false) {
  const shot = plan;
  if (!shot) return;
  const channels = p.channels.map((c, j) => ({
    ...c,
    j
  })).filter(c => !fields(c.type).includes('Command'));
  if (!channels.length) return;
  const rf = c => ['DDS', 'RWG'].includes(c.type);
  let channel = channels.find(c => c.j === ci && (!preferRF || rf(c))) || channels.find(rf) || channels[0];
  const dialog = document.createElement('dialog');
  dialog.id = 'timeScope';
  const options = channels.map(c => '<option value="' + c.j + '">' + esc(c.name) + ' · ' + esc(c.port) +
    '</option>').join('');
  const marks = shot.steps.slice(1).map((s, i) => '<option value="' + s.start + '">' + esc(shot.steps[i]
    .name) + ' → ' + esc(s.name) + '</option>').join('');
  dialog.innerHTML = '<div class="scopeTools"><strong>' + tr('Time zoom') +
    '</strong><select id="scopeChannel" aria-label="Channel">' + options +
    '</select><select id="scopeMark" aria-label="Boundary"><option value="">' + tr('Cursor') + '</option>' +
    marks + '</select>' +
    '<b class="space"></b><button id="scopeBack">' + tr('Back to sequence') + ' ×</button></div>' +
    '<div class="scopeTools"><button id="zoomOut">−</button><button id="zoomIn">+</button><button id="cycles">' +
    tr('Show cycles') + '</button>' +
    '<button id="fitTime">' + tr('Fit sequence') + '</button><button id="resetTime">' + tr('Reset zoom') +
    '</button>' +
    '<b class="space"></b><select id="phaseModel"><option>' + tr('Configured phase references') +
    '</option><option>' +
    tr('Restart each step · simulation') + '</option></select></div>' +
    '<div id="scopePlot"></div><div id="scopeStats"></div><p id="scopeHelp"></p>' +
    '<div id="capturePanel"><div class="scopeTools"><b>' + tr('Scope CSV') +
    '</b><input id="scopeFile" type="file" accept=".csv,.txt"><span>' + tr(
      'time_ns,voltage_V · zero at the boundary') +
    '</span></div><div id="captureResult"></div><div id="scopeMeasured"></div></div>';
  document.body.append(dialog);
  const plot = $('scopePlot'),
    mark = $('scopeMark'),
    model = $('phaseModel');
  $('scopeChannel').value = channel.j;
  let capture = null;

  function clearCapture() {
    capture = null;
    $('scopeFile').value = '';
    $('captureResult').textContent = ''
  }
  $('scopeFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 16000000) throw Error('Maximum CSV size 16 MB');
      const text = await file.text();
      if (!dialog.open || e.target.files[0] !== file) return;
      capture = parseCapture(text);
      draw()
    } catch (error) {
      clearCapture();
      draw();
      $('captureResult').textContent = tr(error.message)
    }
  };
  let rows, origin = at,
    center = at,
    span = 1,
    drag;
  const format = n => Number(n.toPrecision(6));
  const time = t => Math.abs(t) < span * 1e-8 ? '0' : Math.abs(t) < 1 ? format(t * 1000) + ' ns' : Math.abs(
    t) < 1000 ? format(t) + ' µs' : format(t / 1000) + ' ms';
  const around = () => rows.filter(r => r.start <= origin && r.end >= origin);

  function fitCycles() {
    const near = around();
    span = rf(channel) ? 8 / Math.max(...near.map(r => r.maxMHz)) : Math.min(...near.map(r => r.end - r
      .start));
    center = origin;
    draw()
  }

  function reset() {
    clearCapture();
    rows = timeSegments(shot, channel.j, model.selectedIndex === 0, model.selectedIndex === 0);
    mark.value = shot.steps.some(s => s.start === origin && origin > 0) ? String(origin) : '';
    model.hidden = !rf(channel);
    $('cycles').hidden = !rf(channel);
    fitCycles()
  }

  function draw() {
    span = Math.min(shot.total, Math.max(.0001, span));
    center = Math.max(span / 2, Math.min(shot.total - span / 2, center));
    const left = center - span / 2,
      right = center + span / 2;
    const visible = rows.filter(r => r.start < right && r.end > left);
    const envelope = rf(channel) && visible.some(r => span * r.maxMHz > 80);
    const X = t => ((t - left) * 1000 / span).toFixed(3);
    let max = 1e-12;
    const paths = visible.map(r => {
      const a = Math.max(left, r.start),
        b = Math.min(right, r.end);
      const n = channel.type === 'Digital' ? 1 : Math.max(4, Math.ceil((b - a) / span * 2048));
      const points = Array.from({
        length: n + 1
      }, (_, i) => {
        const t = i === n ? b : a + (b - a) * i / n,
          y = envelope ? r.bound(t) : r.value(t);
        max = Math.max(max, Math.abs(y));
        return [X(t), y]
      });
      return points
    });
    if (max < 1e-10) max = 1;
    const Y = y => (120 - 99 * y / max).toFixed(3);
    let svg = '<svg viewBox="0 0 1000 265" preserveAspectRatio="none">';
    for (let i = 0; i <= 10; i++) {
      const x = i * 100;
      svg += '<path d="M' + x + ' 0V228" stroke="#303944"/>';
      if (i % 2 === 0 || i === 5) svg += '<text x="' + x + '" y="251" text-anchor="' + (i === 0 ? 'start' :
        i === 10 ? 'end' : 'middle') + '">' + time(left - origin + span * i / 10) + '</text>'
    }
    svg += '<path d="M0 120H1000" stroke="#536071"/>';
    for (const s of shot.steps)
      if (s.start >= left && s.start <= right)
        svg += '<path d="M' + X(s.start) + ' 0V228" stroke="#9aa8bc" stroke-dasharray="3 4"/>';
    if (origin >= left && origin <= right) svg += '<path d="M' + X(origin) +
      ' 0V228" stroke="#ffcc58" stroke-width="2"/>';
    paths.forEach((points, i) => {
      const color = visible[i].start < origin ? '#62ddca' : '#98bbff';
      const line = points.map(([x, y]) => x + ',' + Y(y)).join(' ');
      if (envelope) svg += '<polygon fill="' + color + '" opacity=".36" points="' + line + ' ' + points
        .slice().reverse().map(([x, y]) => x + ',' + Y(-y)).join(' ') + '"/>';
      else svg += '<polyline points="' + line + '" fill="none" stroke="' + color +
        '" stroke-width="2" vector-effect="non-scaling-stroke"/>';
      const last = paths[i - 1]?.at(-1);
      if (last && !envelope && Math.abs(last[1] - points[0][1]) > max * 1e-6)
        svg += '<path stroke="#ff876e" stroke-width="3" d="M' + last[0] + ' ' + Y(last[1]) + 'V' + Y(
          points[0][1]) + '"/>'
    });
    plot.innerHTML = svg + '</svg>';
    const near = around(),
      unit = rf(channel) ? ' FS' : channel.type === 'Analog' ? ' V' : '';
    const jump = near.length === 2 ? near[1].value(origin) - near[0].value(origin) : null;
    const delta = near.length === 2 && near.every(r => r.phase && r.bound(origin) > 0) ? near[1].phase(
      origin) - near[0].phase(
      origin) : null;
    const phase = delta === null ? '' : '  ·  Δφ ' + Number((delta - 360 * Math.round(delta / 360)).toFixed(
      5)) + '°';
    $('scopeStats').textContent = tr('Reference') + ' ' + clockText(origin) + '  ·  ' + tr('Span') + ' ' +
      time(span) + '  ·  ±' + format(max) + unit +
      (jump === null ? '' : '  ·  Δ ' + (Math.abs(jump) < 1e-10 ? 0 : format(jump)) + unit) + phase;
    const capturePanel = $('capturePanel');
    capturePanel.hidden = !rf(channel);
    const result = $('captureResult'),
      measured = $('scopeMeasured');
    measured.innerHTML = '';
    if (capture) {
      const samples = capture.filter(([ns]) => ns >= (left - origin) * 1000 && ns <= (right - origin) * 1000);
      const peak = samples.reduce((a, r) => Math.max(a, Math.abs(r[1])), 1e-12);
      if (samples.length > 1 && samples.length <= 10000) {
        measured.innerHTML =
          '<svg viewBox="0 0 1000 110" preserveAspectRatio="none"><path d="M0 55H1000" stroke="#68757f"/><path d="M' +
          X(origin) +
          ' 0V110" stroke="#ffcc58"/><polyline stroke="#ffab6c" stroke-width="1.5" fill="none" points="' +
          samples.map(([ns, v]) => X(origin + ns / 1000) + ',' + (55 - 50 * v / peak)).join(' ') +
          '"/></svg>';
      }
      let label = tr('Capture') + ' · ' + (measured.innerHTML ? '±' + format(peak) + ' V' : tr(
        'Zoom to the capture'));
      try {
        if (near.length !== 2 || !near[0].singleMHz || near[0].singleMHz !== near[1].singleMHz || delta ===
          null)
          throw Error(tr('Choose a boundary between equal-frequency single-tone holds.'));
        const mhz = near[0].singleMHz;
        const interval = Math.min(8000 / mhz, (origin - near[0].start) * 1000, (near[1].end - origin) * 1000);
        const measuredJump = capturePhase(capture.filter(([ns]) => Math.abs(ns) <= interval), mhz);
        const diff = measuredJump - delta;
        label += ' · Δφ ' + measuredJump.toFixed(3) + '° · ' + tr('Residual') + ' ' + (diff - 360 * Math
          .round(diff / 360)).toFixed(3) + '°'
      } catch (e) {
        label += ' · ' + tr(e.message)
      }
      result.textContent = label
    }
    const prediction = near.every(r => r.programmed) ? tr('RWG register model · phase unverified') : tr(
      'Simulation only');
    $('scopeHelp').textContent = prediction + ' · ' + (envelope ? tr(
        'Envelope only. Zoom in to resolve cycles.') + ' ' : '') +
      tr('Wheel to zoom, drag to pan. Times are relative to the gold reference.') +
      (rf(channel) ? ' ' + tr(
        'Simulated phase model. Δ is the signal jump at the boundary, not a hardware measurement.') : '')
  }
  $('scopeChannel').onchange = e => {
    channel = channels.find(c => c.j === +e.target.value);
    reset()
  };
  mark.onchange = () => {
    clearCapture();
    origin = mark.value === '' ? cursorUs : Number(mark.value);
    fitCycles()
  };
  model.onchange = () => {
    rows = timeSegments(shot, channel.j, model.selectedIndex === 0, model.selectedIndex === 0);
    draw()
  };
  $('zoomIn').onclick = () => {
    span /= 2;
    draw()
  };
  $('zoomOut').onclick = () => {
    span *= 2;
    draw()
  };
  $('fitTime').onclick = () => {
    span = shot.total;
    draw()
  };
  $('cycles').onclick = fitCycles;
  $('resetTime').onclick = () => {
    origin = at;
    reset()
  };
  $('scopeBack').onclick = () => dialog.close();
  plot.onwheel = e => {
    e.preventDefault();
    const rect = plot.getBoundingClientRect(),
      x = (e.clientX - rect.left) / rect.width - .5;
    const next = Math.max(.0001, Math.min(shot.total, span * (e.deltaY > 0 ? 1.4 : 1 / 1.4)));
    center += (span - next) * x;
    span = next;
    draw()
  };
  plot.onpointerdown = e => {
    drag = [e.clientX, center];
    plot.setPointerCapture(e.pointerId)
  };
  plot.onpointermove = e => {
    if (drag) {
      center = drag[1] - (e.clientX - drag[0]) * span / plot.clientWidth;
      draw()
    }
  };
  plot.onlostpointercapture = () => drag = null;
  dialog.onkeydown = e => e.stopPropagation();
  dialog.onclose = () => dialog.remove();
  reset();
  dialog.showModal()
}

function timeBar() {
  if (!plan) return '';
  return '<div class="timeBar"><div class="transportClock"><div><small><span id="clockMode">' + tr('Cursor') +
    '</span>' +
    ' · HH:MM:SS:ms:µs:ns</small><output id="clockText"></output></div><div><small>' + tr('Iteration') +
    '</small><output id="iterationClock"></output></div></div>' +
    '<input id="timeSeek" type="range" min="0" max="' + plan.total + '" step="0.001" aria-label="Cursor">' +
    '<input id="timeNumber" type="number" step="0.001" min="0" max="' + plan.total +
    '" aria-label="Time (µs)"> µs' +
    '<label><input type="checkbox" id="followTime" ' + (followTime ? 'checked' : '') + '>' + tr(
      'Follow simulation') + '</label>' +
    btn('Time zoom', () => openScope(cursorUs), '', !p.channels.some(c => !fields(c.type).includes(
      'Command'))) +
    btn('Live variables', toggleMonitor, monitorOpen ? 'blue' : '') + btn('Channel values', () =>
      valuesOpen = !valuesOpen, valuesOpen ? 'blue' : '') + '</div>' +
    (valuesOpen ? '<section id="valueWindow"><div id="valueGrip">' + tr('Channel values') +
      '<b class="space"></b>' + (p.channels.some(c => ['RWG', 'DDS'].includes(c.type)) ? btn('RF voltages',
        voltageSettings) : '') + btn('×', () =>
        valuesOpen = false) + '</div><div id="valueBody"></div></section>' : '')
}

function paintTime(t, manual = false) {
  if (!plan || !$('clockText')) return;
  if (manual) {
    followTime = false;
    $('followTime').checked = false
  }
  cursorUs = Math.max(0, Math.min(plan.total, Math.round(t * 1000) / 1000));
  const point = inspectTime(plan, cursorUs);
  const step = plan.steps.find(s => s.id === point.step);
  if (!currentJob.busy) $('clockText').textContent = timecode(cursorUs);
  $('timeSeek').value = cursorUs;
  if (document.activeElement !== $('timeNumber')) $('timeNumber').value = cursorUs;
  const table = document.querySelector('.timeline');
  const col = p.steps.findIndex(s => s.id === point.step) + 1;
  if (table.dataset.cursor !== String(col)) {
    table.querySelectorAll('.atCursor').forEach(el => el.classList.remove('atCursor'));
    for (const row of table.rows) row.cells[col]?.classList.add('atCursor');
    table.dataset.cursor = col
  }
  table.style.setProperty('--cursor', 100 * (cursorUs - step.start) / step.us + '%');
  if ($('valueBody')) $('valueBody').innerHTML = '<div class="readTime">' + clockText(cursorUs) + ' · ' + tr(
      'Iteration') + ' ' + (plan.index + 1) + ' · ' +
    userLabel(step.name) + '</div>' + channelValues(point)
}

function initTime() {
  if (!$('clockText')) return;
  $('timeSeek').oninput = e => paintTime(+e.target.value, true);
  $('timeNumber').onchange = e => {
    paintTime(+e.target.value, true);
    e.target.value = cursorUs
  };
  $('followTime').onchange = e => followTime = e.target.checked;
  const matrix = $('matrix');
  const seek = e => {
    const rails = [...matrix.querySelectorAll('.timeRail.enabled')];
    const rail = rails.find(el => el.getBoundingClientRect().right > e.clientX) || rails.at(-1);
    const rect = rail.getBoundingClientRect(),
      s = plan.steps.find(t => t.id === rail.dataset.id);
    paintTime(s.start + Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * s.us, true)
  };
  matrix.onpointerdown = e => {
    if (e.button !== 0 || !e.target.closest('.timeRail.enabled')) return;
    e.preventDefault();
    matrix.setPointerCapture(e.pointerId);
    seek(e);
    matrix.onpointermove = seek;
    matrix.onlostpointercapture = () => matrix.onpointermove = null
  };
  if ($('valueWindow')) windowDrag($('valueWindow'), $('valueGrip'), windowPos, xy => windowPos = xy);
  paintTime(cursorUs)
}

function windowDrag(w, gripElement, position, savePosition) {
  const place = (x, y) => {
    const xy = [Math.max(0, Math.min(x, innerWidth - w.offsetWidth)), Math.max(0, Math.min(y,
      innerHeight - w.offsetHeight))];
    savePosition(xy);
    w.style.left = xy[0] + 'px';
    w.style.top = xy[1] + 'px'
  };
  if (position) place(...position);
  gripElement.onpointerdown = e => {
    if (e.target.closest('button')) return;
    const grip = e.currentTarget,
      dx = e.clientX - w.offsetLeft,
      dy = e.clientY - w.offsetTop;
    grip.setPointerCapture(e.pointerId);
    grip.onpointermove = ev => place(ev.clientX - dx, ev.clientY - dy);
    grip.onlostpointercapture = () => grip.onpointermove = null
  }
}

function stepMenu(i) {
  si = i;
  const step = plan?.steps.find(s => s.id === p.steps[i].id);
  menu('Timestep ' + (i + 1), btn('Zoom to boundary', () => openScope(step.end === plan.total ? step.start :
    step.end, true), '', !step || !p.channels.some(c => !fields(c.type).includes('Command'))) + btn(
    'Output timestep', () => outputStep(i), 'blue', !plan || !p.steps[i]
    .enabled) + btn('Insert before', () => addStep(false, si)) + btn('Insert after', () =>
    addStep()) + btn('Duplicate', () => addStep(true)) + btn('Move left', () => move(-1)) + btn(
    'Move right', () => move(1)) + btn('Delete', delStep, 'red'))
}
const channelColor = c => /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#4169e1';

function trace(c, k, id = null, large = false) {
  if (!plan) return '';
  let j = p.channels.indexOf(c),
    all = plan.frames,
    frames = id ? all.filter(f => f.step === id) : all;
  if (!frames.length) return '';
  let lo = Infinity,
    hi = -Infinity;
  for (let f of all) {
    let v = f.out[j].values[k],
      a = Array.isArray(v) ? v : [v];
    if (a[2] === 'Piecewise linear')
      for (const [, level] of a[3]) {
        lo = Math.min(lo, level);
        hi = Math.max(hi, level)
      }
    lo = Math.min(lo, a[0], a[1] ?? a[0]);
    hi = Math.max(hi, a[0], a[1] ?? a[0])
  }
  if (k === 'Amplitude' || k === 'TTL') {
    lo = 0;
    hi = 1
  }
  if (hi === lo) {
    lo -= 0.5;
    hi += 0.5
  }
  let t0 = frames[0].start,
    dt = frames.at(-1).end - t0,
    w = large ? 960 : 120,
    h = large ? 175 : 44,
    path = '',
    grid = '';
  let X = t => (t - t0) * w / dt,
    Y = y => h - (large ? 6 : 3) - (h - (large ? 24 : 6)) * (y - lo) / (hi - lo);
  for (let f of frames) {
    let v = f.out[j].values[k],
      n = typeof v === 'number' || ['Linear', 'Hold'].includes(v[2]) ? 1 : v[2] === 'Gaussian pulse' ? 256 :
      80;
    if (v[2] === 'Piecewise linear') {
      const points = [(f.start - f.origin) / f.span, ...v[3].map(pt => pt[0]).filter(t => t * f.span > f
        .start - f.origin && t * f.span < f.end - f.origin), (f.end - f.origin) / f.span];
      for (const t of points) path += (path ? 'L' : 'M') + X(f.origin + t * f.span) + ',' + Y(sample(v, t));
      continue
    }
    for (let r = 0; r <= n; r++) {
      let t = f.start + (f.end - f.start) * r / n;
      path += (path ? 'L' : 'M') + X(t) + ',' + Y(sample(v, (t - f.origin) / f.span))
    }
  }
  let color = large ? accents[k] : 'currentColor';
  if (large) {
    grid = '<rect width="960" height="175" fill="#171b21"/>';
    for (const step of plan.steps) grid += '<path d="M' + X(step.start) +
      ' 0V175" stroke="#3a434f" stroke-width="1"/>';
    for (let i = 0; i <= 8; i++) grid +=
      `<path d="M${i*120} 166V175" stroke="white"/><text x="${i*120}" y="184" dominant-baseline="middle" text-anchor="${i===0?'start':i===8?'end':'middle'}" font-size="12">${+(dt*i/8000).toFixed(4)} ms</text>`;
    for (let i = 0; i <= 4; i++) grid +=
      `<path d="M0 ${Y(lo+(hi-lo)*i/4)}h9" stroke="white"/><text x="-6" y="${Y(lo+(hi-lo)*i/4)+4}" font-size="12" text-anchor="end">${+(lo+(hi-lo)*i/4).toFixed(3)}</text>`;
  } else if (id) {
    let prev = all[all.indexOf(frames[0]) - 1];
    if (prev) path = 'M0,' + Y(sample(prev.out[j].values[k], 1)) + ' ' + path.replace('M', 'L')
  }
  return `<svg viewBox="${large?'-54 0 1020 198':'0 0 120 44'}" preserveAspectRatio="none">${grid}<path d="${path}" stroke="${color}" stroke-width="${large?1.5:1}" fill="none" vector-effect="non-scaling-stroke"/></svg>`
}

// Look up the inherited start even while editing a disabled step or an override.
const inherited = new WeakMap();

function refreshInheritance() {
  let vars = plan?.variables;
  if (!vars) {
    try {
      vars = resolveVariables(p, p.iteration).variables
    } catch {
      vars = {}
    }
  }
  const num = x => String(x).startsWith('$') ? vars[String(x).slice(1)] : Number(x);
  for (const c of p.channels) {
    if (!['Analog', 'DDS', 'RWG'].includes(c.type)) continue;
    for (const k of fields(c.type)) {
      let previous = initialValue(k);
      for (const s of p.steps) {
        const v = c.cells[s.id][k];
        inherited.set(v, previous);
        if (s.enabled) {
          try {
            previous = sample(waveform(v, k, previous, num, false), 1)
          } catch {
            previous = NaN
          }
        }
      }
    }
  }
}

function durationField(step) {
  const unit = durationUnit(step);
  const options = durationUnits.map(u => '<option value="' + u + '" ' + (u === unit ? 'selected' : '') + '>' +
    unitLabel(u) + '</option>').join('');
  return '<span class="durationField">' + parameter(step, 'ms', tr('Duration') + ' (' + unitLabel(unit) +
      ')') +
    '<select aria-label="' + tr('Duration unit') + '" data-change="' + hook(u => step.durationUnit = u) +
    '">' + options + '</select></span>'
}

function setParameter(o, k, value) {
  if (k === 'ms') {
    if (String(value).startsWith('$')) {
      const source = p.vars.find(v => v.name === value.slice(1))?.unit?.trim().replace(/[µμ]/g, 'u');
      o.durationSource = durationUnits.includes(source) ? source : durationUnit(o)
    } else {
      delete o.durationSource;
      value = convertDuration(value, durationUnit(o), 'ms')
    }
  }
  if (k === 0 && inherited.has(o)) {
    if (value === '') {
      if (!hasEnd(o[2])) o.splice(0, o.length, null, null, 'Continue');
      else o[0] = null;
      return
    }
    if (o[2] === 'Continue') o[2] = 'Hold'
  }
  o[k] = value
}

function inheritedStart(v) {
  return inherited.has(v) && (v[2] === 'Continue' || v[0] == null || v[0] === '')
}

function startValue(v) {
  return inheritedStart(v) ? inherited.get(v) : v[0]
}

function changeShape(v, mode) {
  const from = v[2],
    opt = shapeOptions[mode];
  if (mode === 'Continue') {
    v.splice(0, v.length, null, null, mode);
    return
  }
  const a = startValue(v);
  const start = mode === 'Hold' ? a : inheritedStart(v) ? null : v[0];
  const end = hasEnd(from) ? v[1] : a;
  v.splice(0, v.length, start, end, mode);
  if (opt) v.push(opt.value)
}

function curveFields(v, k) {
  const mode = v[2],
    option = shapeOptions[mode];
  return [
    sel(mode, shapes, x => changeShape(v, x)),
    parameter(v, 0, k + ' start'),
    hasEnd(mode) ? parameter(v, 1, k + (isPulse(mode) ? ' peak' : ' end')) : '',
    option ? lab(option.name, parameter(v, 3, option.name)) : ''
  ]
}

function parameter(o, k, label) {
  const auto = k === 0 && inheritedStart(o);
  const value = auto ? '' : String(k === 'ms' ? durationDisplay(o) : o[k]).trim(),
    linked = value.startsWith('$'),
    name = value.slice(1);
  let resolved = plan?.variables[name];
  if (k === 'ms' && linked && resolved != null) resolved = durationDisplay(o, resolved) + ' ' + unitLabel(
    durationUnit(o));
  const hint = (auto ? 'Continue from the previous endpoint. Type to override. ' : linked ? name + ' = ' + (
    resolved ?? 'unresolved') + ' · ' : '') + 'Right-click to select a variable';
  const placeholder = auto ? '↳ ' + (Number.isFinite(startValue(o)) ? +startValue(o).toPrecision(7) : '—') :
    '';
  return `<input class="parameter${linked?' linked':''}${auto?' inherited':''}" aria-label="${esc(label)}" title="${esc(hint)}" data-param="${hook(e=>pickVariable(e,o,k,label))}" data-change="${hook(v=>setParameter(o,k,v.trim()))}" placeholder="${esc(placeholder)}" value="${esc(value)}" ${linked?'readonly':''}>`
}

function popMenu(e, title, html) {
  const d = $('modal');
  d.classList.add('picker');
  d.addEventListener('close', () => {
    if (!d.open) {
      d.classList.remove('picker');
      d.removeAttribute('style')
    }
  }, {
    once: true
  });
  menu(esc(title), html);
  d.style.left = Math.max(0, Math.min(e.clientX, innerWidth - d.offsetWidth - 5)) + 'px';
  d.style.top = Math.max(0, Math.min(e.clientY, innerHeight - d.offsetHeight - 5)) + 'px'
}

function tracePicker(e, c, s) {
  if ((c.type === 'RWG' || c.cells[s.id].rack) && !c.override) return openRack(c, s);
  const cell = c.override || c.cells[s.id],
    title = c.name + ' · ' + (c.override ? 'Override' : s.name);
  const entries = fields(c.type).flatMap(k => {
    const v = cell[k];
    return (c.override || !hasEnd(v[2]) ? [0] : shapeOptions[v[2]] ? [0, 1, 3] : [0, 1]).map(i => {
      const name = k + (c.override || !hasEnd(v[2]) ? '' : i === 3 ? ' ' + shapeOptions[v[2]].name :
        i ? (isPulse(v[2]) ? ' peak' : ' end') : ' start');
      return btn(esc(name) + '<span>' + esc(i === 0 ? startValue(v) : v[i]) + '</span>', () => {
        si = p.steps.indexOf(s);
        ci = p.channels.indexOf(c);
        lane = k;
        pickVariable(e, v, i, name)
      })
    })
  });
  popMenu(e, title, entries.join(''))
}

function pickVariable(e, o, k, label) {
  const raw = String(k === 0 ? startValue(o) : o[k]).trim(),
    linked = raw.startsWith('$');
  let values = {};
  try {
    values = resolveVariables(p, p.iteration).variables
  } catch {}
  const current = linked ? values[raw.slice(1)] ?? '' : raw;
  const manual = k === 'ms' ? durationDisplay(o, current) : current;
  const options = p.vars.map(v => btn(userLabel(v.name) + '<span>' + esc(values[v.name] ?? '?') + ' ' + esc(v
      .unit || '') + (v.list ? ' · List ' + v.list : '') + '</span>', () => setParameter(o, k, '$' + v
      .name), raw ===
    '$' + v.name ? 'active' : '')).join('');
  const create = p.locked ? '' :
    '<hr><label>New variable<input id="bindName" placeholder="Name"></label><select id="bindSource"><option value="0">Manual</option>' +
    p.lists.map((l, i) => l.enabled ? '<option value="' + (i + 1) + '">List ' + (i + 1) + '</option>' : '')
    .join('') + '</select>' + btn('Create and link', () => {
      let name = $('bindName').value.trim();
      if (!name) throw Error('Enter a variable name');
      setParameter(o, k, '$' + addVariable(+$('bindSource').value, name, manual || 0))
    });
  popMenu(e, label, btn('Manual' + (linked ? ' · unlink' : '') + '<span>' + esc(manual) + '</span>', () =>
      setParameter(o, k, manual)) + (k === 0 && inherited.has(o) ? btn('Continue previous', () =>
      changeShape(o, 'Continue')) : '') +
    '<div class="choices">' + options + '</div>' + create + btn('Variables and lists (F6)', () => go(5)))
}

function cellEdit(c, x, constant = false) {
  if (c.type === 'Digital') return line(...['Low · 0', 'High · 1'].map((n, i) => btn(n, () => {
      x.TTL = i;
      x.ttlSet = true
    }, x
    .TTL === i ? 'blue' : '')));
  if ('Command' in x) return lab('Device command', edit(x, 'Command'));
  return fields(c.type).map(k => {
      let v = x[k];
      return constant ? lab(k, parameter(v, 0, k + ' start')) : '<h3>' + k + '</h3>' + line(...curveFields(
        v, k))
    }).join('') +
    '<p class="muted">Right-click a number to link a variable. Ramps use start and end values.</p>'
}

function inspector() {
  let s = p.steps[si],
    c = p.channels[ci];
  return '<aside><h3>Timestep ' + (si + 1) + ' of ' + p.steps.length + '</h3>' + lab('Name', edit(s,
      'name')) + line(lab(tr('Duration'), edit(s, 'ms')), lab('Group', edit(s, 'group'))) + line(btn(s
      .enabled ? 'Enabled' : 'Disabled', () => s.enabled = !s.enabled), btn('←', () => move(-1)), btn('→',
      () => move(1)), btn('•••', () => stepMenu(si)), lab('Notes', edit(p, 'notes'))) + '<hr>' + (c ? '<h2>' +
      userLabel(c.name) + '</h2><p>' + esc(
        c
        .port) + ' · ' + c.type + (c.override ? ' · OVERRIDDEN' : '') + '</p>' + (rackable(c) ? slotButton(c,
        s) : '') + (c.type === 'DDS' ? '<p>' + tr(ddsHint) + '</p>' : '') + (c.type === 'RWG' || c.cells[s.id]
        .rack ? '' : cellEdit(c, c.cells[s.id])) +
      line(btn('Copy across', () => {
        if (confirm(tr('Replace all steps on this channel?')))
          for (let t of p.steps) c.cells[t.id] = clone(c.cells[s.id])
      }), c.type === 'Digital' ? btn('+ Pulse', () => pulse(c)) : btn(rackable(c) ? 'Waveform ↗' :
        'Channels ↗', () => {
          go(types.indexOf(c.type) <= 3 ? types.indexOf(c.type) + 1 : 7);
          key = lane
        })) : '') +
    '<p class="muted">Click a digital cell to toggle. Right-click a timestep for more actions.</p></aside>'
}

const laneNames = {
  Amplitude: 'Amplitude',
  MHz: 'Frequency',
  'Phase °': 'Phase',
  V: 'Voltage',
  TTL: 'Gate',
  Command: 'Command'
};
const units = {
  Amplitude: 'FS',
  MHz: 'MHz',
  'Phase °': '°',
  V: 'V',
  TTL: '',
  Command: ''
};
const accents = {
  Amplitude: '#43dbc0',
  MHz: '#81b6ff',
  'Phase °': '#c8a1ff',
  V: '#f4ba68',
  TTL: '#76a3fa',
  Command: '#acc2d3'
};
let lane = '',
  height = 61,
  scrollEnd = false;

function laneValue(c, k, i) {
  const cell = (c.override || c.cells[p.steps[i].id])[k];
  if (k === 'Command') return esc(cell);
  if (k === 'TTL') return cell ? 'High' : 'Low';
  const fmt = v => esc(typeof v === 'string' && v.startsWith('$') ? v : Number.isFinite(+v) ? +Number(v)
    .toPrecision(6) : v);
  return (inheritedStart(cell) ? '↳ ' : '') + fmt(startValue(cell)) + (hasEnd(cell[2]) && !c.override ? (
    isPulse(cell[2]) ? ' ↗ ' : ' → ') + fmt(cell[1]) : '') + ' ' + units[k]
}

// A full step usually contains millions of cycles. Plot the symmetric
// amplitude bounds on a common scale, with RF detail available in the rack.
function rfSummary(r) {
  if (!r) return '—';
  if (!r.tones && r.values.Amplitude[2] === 'Hold' && r.values.Amplitude[0] === 0) return tr('Off');
  if (r.tones?.length > 1) return r.tones.length + ' tones · Σ ' +
    +r.tones.reduce((a, t) => a + t[1], 0).toPrecision(5) + ' FS';
  if (r.hopCarrier) return r.values.MHz[0] + ' MHz · ' + tr('Frequency hop');
  const freq = r.values.MHz;
  return freq[2] === 'Hold' ? +freq[0].toPrecision(7) + ' MHz' + (r.phaseRef ? ' · ' + tr(r.phaseRef ===
    'step' ? 'Timestep start' : 'Sequence start') : '') : 'Frequency sweep'
}

const rfCache = new WeakMap();

function rfEnvelope(c, step = null) {
  if (!plan) return '';
  const j = p.channels.indexOf(c);
  if (!rfCache.has(plan)) rfCache.set(plan, new Map());
  const cache = rfCache.get(plan);
  if (!cache.has(j)) {
    const segments = new Map();
    let peak = 0;
    for (const f of plan.frames) {
      if (segments.has(f.step)) continue;
      const r = f.out[j],
        v = r.values.Amplitude;
      const sum = r.tones?.reduce((a, t) => a + t[1], 0);
      const level = x => sum ?? sample(v, x);
      const times = v[2] === 'Piecewise linear' ? [0, ...v[3].map(pt => pt[0]), 1] :
        v[2] === 'Hold' ? [0, 1] : Array.from({
          length: 101
        }, (_, i) => i / 100);
      const pts = times.map(t => [t, level(t)]);
      for (const [, y] of pts) peak = Math.max(peak, y);
      segments.set(f.step, {
        pts,
        f
      })
    }
    cache.set(j, {
      peak,
      segments
    })
  }
  const {
    peak,
    segments
  } = cache.get(j);
  const selected = step ? [segments.get(step.id)].filter(Boolean) : [...segments.values()];
  const path = selected.map(({
    pts,
    f
  }) => {
    const point = sign => ([t, y]) => (1000 * (step ? t : (f.origin + t * f.span) / plan.total)).toFixed(
      3) + ',' + (50 + sign * 43 * y / (peak || 1)).toFixed(3);
    return 'M' + pts.map(point(-1)).join(' L') + ' L' + pts.slice().reverse().map(point(1)).join(' L') +
      'Z'
  }).join(' ');
  return '<svg class="rfBand" viewBox="0 0 1000 100" preserveAspectRatio="none"><title>Amplitude bounds · ±' +
    +peak.toPrecision(5) +
    ' FS scale</title><path fill="#af95ef66" stroke="#bdabf4" vector-effect="non-scaling-stroke" d="' + path +
    '"/><path stroke="#aa95df" vector-effect="non-scaling-stroke" d="M0 50H1000"/></svg>'
}

function rfEditor(c, cs) {
  return '<h2>RWG · RF waveform</h2>' + line(sel(c.id, idList(cs), id => ci = p.channels.findIndex(x => x
        .id === id)),
      btn('Override', () => go(1))) + '<p>' + esc(c.port) + (c.override ? ' · Override active' : '') +
    ' · Shaded limits show the RF envelope, using summed amplitudes for multiple tones. Open a slot for RF detail.</p>' +
    '<div class="rfOverview">' + rfEnvelope(c) + '</div>' +
    table(['Timestep', tr('Duration'), 'Waveform slot', 'Output', 'Envelope'], p.steps.map((s, i) => {
      const r = plan?.frames.find(f => f.step === s.id)?.out[ci];
      return [btn(userLabel(s.name), () => {
          si = i;
          go(0)
        }), edit(s, 'ms'), slotButton(c, s), s.enabled ? rfSummary(r) : 'Disabled',
        '<div class="rfOverview compact">' + rfEnvelope(c, s) + '</div>'
      ]
    }))
}

function track(c, j) {
  const rf = c.type === 'RWG',
    fs = rf ? ['Amplitude'] : fields(c.type),
    multi = fs.length > 1,
    active = j === ci;
  const trackColor = c.type === 'Digital' ? channelColor(c) : ({
    RWG: '#b398ff',
    DDS: '#65aaff',
    Analog: '#ffbb66'
  } [c.type] || '#97b2c4');
  const first = fs[0],
    digital = first === 'TTL';
  const responses = digital && timingReview ? timingReview.triggers.filter(t => t.ch === c.id)
    .map(t => expectedPulse(timingReview, t, j)).filter(Boolean) : [];
  const id = String(j + 1).padStart(2, '0');
  let rows = '';
  for (const k of c.folded ? fs.slice(0, 1) : fs) {
    const firstRow = k === first;
    const label = firstRow ? '<div class="trackTitle">' + (multi ? btn(c.folded ? '▸' : '▾', () => c
        .folded = !c.folded, 'fold') : '') +
      '<small>' + id + '</small><b>' + userLabel(c.name) + '</b><span>' + c.type +
      '</span></div><div class="address">' + esc(c.port) + (c.override ? ' · OVERRIDE' : '') + '</div>' : '';
    const select = () => {
      ci = j;
      lane = k
    };
    rows +=
      `<tr class="lane ${firstRow?'first':''} ${active?'selectedTrack':''}" style="--h:${digital?43:height}px;--accent:${digital?trackColor:accents[k]};--strip:${trackColor}"><th class="track" data-click="${hook(select)}">${label}<div class="laneName">${rf?'RF envelope':laneNames[k]}<span>${rf?'± bounds':p.steps[si]?laneValue(c,k,si):'—'}</span></div></th>`;
    for (const [i, s] of p.steps.entries()) {
      const x = c.cells[s.id],
        v = (c.override || x)[k];
      let contents = '',
        cls = '',
        hint = c.name + ' · ' + laneNames[k] + ' · ' + s.name;
      if (!s.enabled) cls = 'disabledLane';
      else if (rf) {
        const r = plan?.frames.find(f => f.step === s.id)?.out[j];
        contents = rfEnvelope(c, s) + '<small>' + rfSummary(r) + '</small>';
        hint = c.name + ' · ' + s.name + ' · RF amplitude bounds. Click to edit waveform.'
      } else if (digital) {
        const a = plan?.frames.filter(f => f.step === s.id).map(f => f.out[j].values.TTL) || [v];
        const mixed = new Set(a).size > 1;
        cls = mixed ? 'mixed' : a[0] ? 'raised' : 'rest';
        const pulse = p.pulses.find(q => q.ch === c.id && (q.start === s.id || q.end === s.id));
        contents = trace(c, k, s.id);
        cls += ' ttlCell';
        if (mixed) contents += plan.frames.filter(f => f.step === s.id && f.out[j].values.TTL).map(f =>
          '<i class="highFill" style="left:' + 100 * (f.start - f.origin) / f.span + '%;width:' + 100 * (f
            .end - f.start) / f.span + '%"></i>').join('');
        contents += '<span>' + esc(pulse?.name || (mixed ? 'Pulse' : a[0] ? 'High' : 'Low')) + '</span>'
        const timing = timingReview?.steps.find(t => t.id === s.id);
        if (timing) {
          const triggers = timingReview.triggers.filter(t => t.ch === c.id && (t.anchor === s.id || t.start <
            timing.end && timing.start < t.end));
          if (triggers.length) {
            hint = triggers.map(triggerSummary).join('\n');
            cls += ' hasTrigger';
            contents += triggers.map(t => {
              const left = 100 * Math.max(0, t.start - timing.start) / timing.us;
              const width = 100 * (Math.min(t.end, timing.end) - Math.max(t.start, timing.start)) / timing
                .us;
              return width > 0 ? '<i class="leadBand ' + (t.blocked || t.skipped ? 'omitted' : '') +
                '" style="left:' + left + '%;width:' + width + '%"></i>' : ''
            }).join('');
            const t = triggers.find(t => t.issues.length) || triggers[0];
            contents += btn((t.issues.length ? '⚠ ' : '↶ ') + t.lead + ' µs', () => openRack(c, p.steps.find(
                x => x.id === t.anchor)),
              'leadTag ' + (t.issues.length ? 'warn' : ''))
          }
        }
        if (timing) {
          for (const pulse of responses) {
            const end = pulse.end ?? Infinity;
            if (pulse.start >= timing.end || end <= timing.start) continue;
            const x = t => Math.min(100, Math.max(0, 100 * (t - timing.start) / timing.us));
            const left = x(pulse.start),
              right = x(end);
            const y = pulse.level ? 10 : 34,
              off = 44 - y;
            const startEdge = pulse.start >= timing.start,
              stopEdge = end <= timing.end;
            const d = (startEdge ? 'M' + left + ' ' + off + 'V' + y : 'M0 ' + y) + 'H' + right + (stopEdge ?
              'V' + off : '');
            contents += '<svg class="responseEdge" viewBox="0 0 100 44" preserveAspectRatio="none">' +
              '<path d="' + d + '" vector-effect="non-scaling-stroke"/></svg>';
            hint += '\n' + tr('Expected response') + ' · ' + clockText(pulse.start) + ' → ' + (pulse.end ===
              null ? tr('Open end') : clockText(end))
          }
        }
      } else if (k === 'Command') contents = esc(v);
      else {
        contents = trace(c, k, s.id) + '<small>' + laneValue(c, k, i) + '</small>';
        hint += ' · Right-click to link a variable';
      }
      if (firstRow && rackable(c)) contents += slotButton(c, s);
      const picked = active && si === i && (lane === k || !fs.includes(lane) && firstRow);
      rows +=
        `<td class="clip ${cls} ${picked?'focusClip':''}" title="${esc(hint)}" ${!digital&&k!=='Command'?'data-param="'+hook(e=>tracePicker(e,c,s))+'"':''} data-click="${hook(()=>{select();si=i;if(rf||x.rack)openRack(c,s);else if(digital&&s.enabled&&!c.override){x.TTL=1-x.TTL;x.ttlSet=true}})}">${contents}</td>`
    }
    rows += '<td class="tail"></td></tr>'
  }
  return rows
}

function sequence() {
  const n = p.steps.length,
    m = p.channels.length;
  const insert = () => {
    si = n - 1;
    addStep();
    scrollEnd = true
  };
  const toolbar = '<div class="arrbar">' + input(p.name, v => p.name = v, 'Sequence name') + '<small>' + m +
    ' channels &nbsp; / &nbsp; ' + n + ' steps</small>' +
    btn('+ Channel', () => go(7), 'blue') + btn('+ Timestep', insert) + '<b class="space"></b>' +
    btn('Expand', () => p.channels.forEach(c => c.folded = false), '', !m) + btn('Collapse', () => p.channels
      .forEach(c => c.folded = true), '', !m) +
    sel(height, [
      [46, 'Compact'],
      [61, 'Normal'],
      [92, 'Tall']
    ], v => height = +v) + btn('−', () => zoom = Math.max(98, zoom - 26)) + 'Zoom' + btn('+', () => zoom +=
      26) + btn('Reset zoom', () => zoom = 146) + '</div>';
  let heads = '<th class="corner"><strong>Channels</strong><span>Time in ms</span></th>';
  for (const [i, s] of p.steps.entries()) {
    const timing = plan?.steps.find(q => q.id === s.id);
    heads +=
      `<th data-step="${i}" class="stephead ${si===i?'chosen':''} ${s.enabled?'':'mutestep'}"><div class="ruler" draggable="true" title="Drag to insert between steps" data-click="${hook(()=>si=i)}"><b>⠿ ${String(i+1).padStart(2,'0')}</b> ${timing?timing.start/1000+' ms':'—'}</div><div class="column">${edit(s,'name')}<div>${edit(s,'ms')} ${btn(s.enabled?'●':'○',()=>s.enabled=!s.enabled,'enableDot')}</div></div><div class="timeRail ${timing?'enabled':''}" data-id="${esc(s.id)}" title="Drag to inspect time"></div></th>`
  }
  let html = toolbar + '<div id="matrix" class="arrange"><table class="timeline" style="width:' + (224 + n *
      zoom + 58) + 'px"><colgroup><col style="width:224px">' + p.steps.map(() => '<col style="width:' + zoom +
      'px">').join('') + '<col></colgroup><thead><tr>' + heads + '<th class="tail">' + btn('+', insert) +
    '</th></tr></thead><tbody>' +
    p.channels.map(track).join('') + '</tbody></table>';
  if (!m || !n) html +=
    '<div class="starter"><svg width="64" height="34" viewBox="0 0 64 34" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 26H13V8H29V26H43V8H55V26H63"/></svg><h2>' +
    (!m && !n ? 'Empty sequence' : !m ? 'Add a channel' : 'Add a timestep') + '</h2><p>' + (!m ?
      'Choose a resource in Channel Manager and give it a name.' :
      'Set the duration and outputs for your first step.') + '</p>' + (!m ? btn('Channel Manager', () => go(
      7), 'blue') : btn('+ Timestep', insert, 'blue')) + '</div>';
  return html + '</div>' + timeBar() + (n ? inspector() :
    '<aside>Right-click a numeric field to link a variable. The timeline uses equal-width steps.</aside>')
}
document.oncontextmenu = e => {
  const field = e.target.closest('[data-param]');
  if (field) {
    e.preventDefault();
    callbacks[field.dataset.param](e);
    return
  }
  let el = e.target.closest('[data-step]');
  if (el) {
    e.preventDefault();
    act(() => stepMenu(+el.dataset.step))
  }
};

function pulse(c) {
  if (!c) throw Error('Add a digital channel first');
  if (!p.steps.length) throw Error('Add a timestep first');
  let id = p.steps[si].id;
  p.pulses.push({
    name: 'New pulse',
    ch: c.id,
    start: id,
    end: id,
    a: 0,
    b: 0,
    value: 1
  });
  go(6)
}
const remove = (arr, x) => btn('Delete', () => arr.splice(arr.indexOf(x), 1), 'red');

function pulses() {
  let digital = idList(p.channels.filter(c => c.type === 'Digital')),
    st = idList(p.steps);
  return '<h2>TTL pulses</h2><p>Anchor the leading edge to the start of a step and the trailing edge to the end of a step. A negative offset advances an edge. A positive offset delays it. Outside the pulse the grid value applies.</p>' +
    triggerRows() + btn('+ Add pulse', () => pulse(p.channels.find(c => c.type === 'Digital')), 'blue') +
    table(['Name',
      'Channel', 'Start step', 'Pre / delay (µs)', 'End step', 'Post / advance (µs)', 'Level', 'Width', ''
    ], p.pulses.map((x, i) => [edit(x, 'name'), choose(x, 'ch', digital), choose(x, 'start', st), edit(x,
      'a'), choose(x, 'end', st), edit(x, 'b'), sel(x.value, [
      [1, 'High'],
      [0, 'Low']
    ], v => x.value = +v), plan ? plan.pulses[i].end - plan.pulses[i].start + ' µs' : '—', remove(p
      .pulses, x)])) + p.pulses.map(x => '<h3>' + userLabel(x.name) + '</h3>' + trace(p.channels.find(c => c
      .id ===
      x.ch), 'TTL', x.start === x.end && +x.a === 0 && +x.b === 0 ? x.start : null, true)).join('')
}

function addChannel(t) {
  let id = uid(),
    c = {
      type: t,
      id,
      name: t + ' ' + (p.channels.length + 1),
      port: 'unassigned:' + id.slice(0, 5),
      description: '',
      cells: {},
      override: null
    };
  for (let s of p.steps) c.cells[s.id] = blank(t);
  ci = p.channels.push(c) - 1
}

let sourceFilter = 'All sources',
  showNewTrack = false;

function assignChannel(r) {
  const custom = !r;
  menu('Add channel', '<p>' + esc(custom ? 'Specify a resource address' : r.type + ' · ' + r.port + ' · ' + r
      .source) + '</p>' +
    (custom ? '<label>Type<select id="newType">' + types.map(t => '<option>' + t + '</option>').join('') +
      '</select></label><label>Resource address<input id="newPort" placeholder="dds:0"></label>' : '') +
    '<label>Channel name<input id="newName" placeholder="e.g. Cooling AOM"></label><p id="nameError" class="red"></p>' +
    btn('Add to sequence', () => {
      const type = custom ? $('newType').value : r.type,
        port = custom ? $('newPort').value.trim() : r.port;
      const name = $('newName').value.trim();
      if (!name || !port) throw Error('Enter both a name and a resource address.');
      if (p.channels.some(c => c.port.toLowerCase() === port.toLowerCase())) throw Error(
        'Resource already assigned');
      addChannel(type);
      Object.assign(p.channels[ci], {
        name,
        port,
        description: r?.source || 'Manual'
      });
      lane = '';
      showNewTrack = true;
      go(0)
    }, 'blue'));
  $('newName').focus();
  $('newName').onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('modal').querySelector('[data-click]').click()
    }
  }
}

function channels() {
  const all = addresses(),
    used = new Set(p.channels.map(c => c.port.toLowerCase()));
  const rows = all.filter(r => (filter === 'All' || r.type === filter) && (sourceFilter === 'All sources' || r
    .source === sourceFilter));
  const info = inventory;
  return '<div class="managerTop"><h2>Channel Manager</h2>' + btn(serverToken ? 'Scan hardware' :
      'Open local Bridge', serverToken ? scan : () => go(9), 'blue', busyScan || !!access) + btn(
      'Hardware details', () => go(9)) + btn('Manual address',
      () => assignChannel(null)) + btn('Back to sequence', () => go(0)) + '</div>' +
    '<p>' + (!serverToken ? 'Offline · start the local server to scan.' : esc(serviceMessage)) + ' &nbsp; ' +
    (info ? info.ports.length + ' serial interfaces · ' + info.usb.length + ' USB devices · ' + info.cards
      .length + ' detected cards' : '') + '</p>' +
    '<p>Only rack probe results identify installed resources. Configured addresses and simulation ports are listed separately.</p>' +
    '<div class="resourcePanes"><section><h3>Available resources</h3>' + line(sel(filter, ['All', ...types],
      v => filter = v), sel(sourceFilter, ['All sources', 'Rack probe', 'Configured', 'Example layout',
      'Adapter address',
      'Limits file', 'Simulation'
    ], v => sourceFilter = v)) +
    '<div id="resources">' + (rows.length ? table(['Type', 'Address', 'Source', ''], rows.map(r => [r.type,
      esc(r.port), r.source, used.has(r.port.toLowerCase()) ? 'Assigned' : btn('Select', () =>
        assignChannel(r))
    ])) : '<p>No matching resources. Try another filter or enter a manual address.</p>') +
    '</div></section>' +
    '<section><h3>Sequence channels · ' + p.channels.length +
    '</h3><p>Each resource can be assigned once. Change a channel name here.</p>' +
    (p.channels.length ? (p.channels.some(c => ['RWG', 'DDS'].includes(c.type)) ? btn('RF voltages',
      voltageSettings) : '') + table(['Name', 'Resource', 'Color', ''], p.channels.map((c, i) => [
      input(c.name, v => {
        if (!v.trim()) throw Error('Enter a name');
        c.name = v.trim()
      }, 'Channel name'), esc(c.port), c.type === 'Digital' ?
      `<input type="color" value="${channelColor(c)}" data-change="${hook(v=>c.color=v)}">` : '—',
      btn('View', () => {
        ci = i;
        showNewTrack = true;
        go(0)
      }) + btn('Delete', () => {
        if (p.pulses.some(x => x.ch === c.id)) throw Error('Remove attached pulses first');
        if (confirm(language === 'en' ? 'Delete ' + c.name + ' and its sequence data?' : '删除通道“' + c
            .name + '”及其序列数据？')) p.channels.splice(i, 1)
      }, 'red')
    ])) : '<p>No channels assigned.</p>') + '</section></div>'
}

function overrides() {
  return overrideBar() +
    '<h2>Channel overrides</h2><p>Simulate a constant output across all steps, including TTL pulses. Overrides take priority and are included in exported plans. Use Test overrides for a separate timed output.</p>' +
    line(btn('Release all', () => p.channels.forEach(c => c.override = null)), btn('Preview in sequence',
      () =>
      go(0), 'blue')) + table(['Channel', 'Address', 'Sequence / override', 'Forced value'], p.channels.map(
      c => [userLabel(c.name), esc(c.port), btn(c.override ? 'Release' : 'Override', () => c.override = c
        .override ? null : blank(c.type, 'Hold'), c.override ? 'blue' : ''), c.override ? cellEdit(c, c
        .override,
        true) : 'Follow sequence']))
}

function envelopeStack(c, fs) {
  return '<div class="envelopes">' + fs.map(k => {
    const row = '<div class="envTitle"><b>' + esc(laneNames[k]) + '</b><small>' + esc(units[k]) +
      '</small></div>';
    return '<div class="env ' + (key === k ? 'current' : '') + '" style="--accent:' + accents[k] +
      '" data-click="' + hook(() => key = k) + '">' + row + '<div>' + trace(c, k, null, true) +
      '</div></div>'
  }).join('') + '</div>'
}

function waves() {
  let t = pages[page],
    cs = p.channels.filter(c => c.type === t),
    c = cs.includes(p.channels[ci]) ? p.channels[ci] : cs[0];
  if (!c) return btn('Add ' + t + ' in Channel Manager', () => {
    filter = t;
    sourceFilter = 'All sources';
    go(7)
  });
  if (!p.steps.length) return btn('Add first timestep', () => {
    addStep();
    go(0)
  });
  ci = p.channels.indexOf(c);
  if (t === 'RWG') return rfEditor(c, cs);
  let fs = fields(t);
  if (!fs.includes(key)) key = fs[0];
  return '<h2>' + t + ' waveform editor</h2>' + line(sel(c.id, idList(cs), id => ci = p.channels.findIndex(
      x => x.id === id)), ...fs.map(k => btn(k, () => key = k, k === key ? 'active' : '')), btn('Override',
      () => go(1))) + '<p>' + esc(c.port) + (c.override ? ' · Override active. Graph shows forced output.' :
      ' · Right-click a number to link a variable. Time axis follows timestep durations.') +
    '</p><p>↳ follows the previous enabled endpoint. Type a value to override. Clear a start field to follow again. Pulses return to their start value.</p>' +
    (t === 'DDS' ? '<p>' + tr(ddsHint) + '</p>' : '') + envelopeStack(c, fs) + table(['Timestep', 'Slot',
      tr('Duration'), 'Shape', key +
      ' start', key + ' end / peak', 'Parameter', 'Preview'
    ], p.steps.map((s, i) => {
      let v = c.cells[s.id][key];
      return [btn(userLabel(s.name), () => {
          si = i;
          go(0)
        }), slotButton(c, s), edit(s, 'ms'), ...(c.cells[s.id].rack ? [btn('Edit plug-in', () =>
          openRack(c, s)), esc(v[2]), '', ''] : curveFields(v, key)),
        '<div style="width:145px;height:45px">' + trace(c,
          key, s
          .id) + '</div>'
      ]
    }))
}

function simulate(kind, snapshot) {
  if (currentJob.busy || submitting || !plan) return;
  if (serverToken) return startQueue(kind, false);
  const {
    plans,
    gap,
    loop
  } = snapshot || buildQueue(kind);
  let i = 0,
    elapsed = 0,
    last = performance.now();
  currentJob = {
    id: uid(),
    busy: true,
    state: 'Running',
    loop,
    done: 0,
    count: plans.length,
    iteration: plans[0].index,
    iterations: plans[0].count,
    recent: [],
    units: Object.fromEntries((snapshot?.sequence || p).vars.map(v => [v.name, v.unit || '']))
  };
  activeTransport = {
    id: currentJob.id,
    kind
  };
  displayJob = currentJob.id;
  log('Simulation started');

  function startShot(j, q) {
    const entry = {
      shot: j.done + 1,
      iteration: q.index,
      values: q.variables,
      duration_us: q.total,
      time: new Date().toISOString()
    };
    Object.assign(j, entry, {
      elapsed_us: 0,
      timing: true
    });
    j.recent = [...j.recent.slice(-31), entry]
  }
  startShot(currentJob, plans[0]);
  if (snapshot?.retain) {
    currentJob.retain = true;
    currentJob.state = 'Holding';
    return
  }
  timer = setInterval(() => {
    const j = currentJob,
      now = performance.now(),
      q = plans[i];
    if (!j.pause) elapsed += now - last;
    last = now;
    if (j.pause || elapsed < 0) return;
    if (!j.timing) startShot(j, q);
    j.elapsed_us = Math.min(q.total, Math.round(elapsed * 1000));
    j.step = q.steps.find(s => s.end > elapsed * 1000)?.id;
    j.fraction = Math.min(1, elapsed * 1000 / q.total);
    if (j.fraction === 1) {
      if (!loop || !j.done) log('Simulated iteration ' + q.index);
      j.timing = false;
      j.done++;
      j.fraction = 0;
      elapsed = -gap;
      if (!loop && ++i === plans.length) {
        stop();
        j.busy = false;
        j.state = 'Completed';
      }
    }
    showStatus()
  }, 16)
}

const transportIcons = {
  once: 'M6 3L21 12 6 21Z',
  loop: 'M17 2L21 6 17 10M21 6H7Q3 6 3 11M7 22L3 18 7 14M3 18H17Q21 18 21 13',
  ordered: 'M2 5H14M2 12H10M2 19H14M15 8L21 12 15 16Z',
  shuffle: 'M2 6H5C11 6 13 18 18 18H22M19 15L22 18 19 21M2 18H5Q8 18 10 14M14 9Q16 6 18 6H22M19 3L22 6 19 9',
  pause: 'M6 4H10V20H6ZM14 4H18V20H14Z',
  resume: 'M4 4V20M9 4L21 12 9 20Z',
  abort: 'M5 5H19V19H5Z'
};

function transport() {
  const controls = [
    ['once', 'Run Iteration', 'Play the selected iteration once'],
    ['loop', 'Repeat', 'Repeat the selected iteration until stopped'],
    ['ordered', 'Run List', 'Run List in order (F12)'],
    ['shuffle', 'Run List in Random Order', 'Run List in Random Order (Shift+F12)'],
    ['pause', 'Pause'],
    ['resume', 'Resume'],
    ['abort', 'Stop']
  ];
  return '<div class="transport" role="group" aria-label="Simulation playback">' + controls.map(([id, label,
    title
  ], i) => {
    const action = i < 4 ? () => simulate(id) : () => command(id);
    return '<button data-transport="' + id + '" data-click="' + hook(action) + '" aria-label="' + label +
      '" title="' + (title || label) +
      '"><svg aria-hidden="true" viewBox="0 0 24 24" fill="' + (['once', 'pause', 'abort'].includes(id) ?
        'currentColor' : 'none') +
      '" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2"><path d="' +
      transportIcons[id] +
      '"/></svg><span>' + label + '</span></button>'
  }).join('') + '</div>'
}

// Keep WinForms tick fonts at 10 pt even when a plot expands to fill its panel.
const plotSizes = new ResizeObserver(entries => {
  for (const {
      target,
      contentRect: {
        width,
        height
      }
    }
    of entries) {
    if (!width || !height) continue;
    for (const label of target.querySelectorAll('text')) {
      const x = +label.getAttribute('x'),
        y = +label.getAttribute('y');
      label.setAttribute('transform',
        `translate(${x} ${y}) scale(${1020/width} ${198/height}) translate(${-x} ${-y})`);
    }
  }
});

function render() {
  upgradeLists(p);
  const ey = document.querySelector('.envelopes')?.scrollTop || 0;
  let resourceScroll = $('resources')?.scrollTop || 0;
  let old = $('matrix'),
    sx = old?.scrollLeft || 0,
    sy = old?.scrollTop || 0,
    box = $('box'),
    bx = box?.scrollLeft || 0,
    by = box?.scrollTop || 0;
  if (!$('modal').open) callbacks = [];
  si = Math.min(si, p.steps.length - 1);
  ci = Math.min(Math.max(0, ci), p.channels.length - 1);
  timingReview = null;
  try {
    timingReview = p.channels.length && p.steps.length ? compile(p, p.iteration, true) : null;
    const blocked = timingReview?.triggers.find(t => t.blocked);
    if (blocked) throw Error(blocked.error);
    plan = timingReview;
    if (!plan) resolveVariables(p, p.iteration);
    err = ''
  } catch (e) {
    plan = null;
    err = e.message;

  }
  refreshInheritance();
  $('menu').innerHTML = btn('File ▾', () => menu('File', btn('New sequence', () => replace(emptySequence())) +
      btn('Restore last autosave', () => replace(JSON.parse(saved)), '', !saved) + btn('RF0 amplitude scan',
        () => replace(benchScan())) + btn('RF0 bench test', () => replace(
        rfTest())) + btn('Load example', () => replace(example())) +
      btn('Open JSON…', () => $('load').click()) + btn('Save sequence JSON', save) + btn(
        'Export Weiyi plan', () => download(plan, 'plan.json'), '', !plan))) + btn('Run ▾', () => menu(
      'Simulate', transport())) + btn('Tools ▾', () => menu('Tools', btn('Hardware Manager (F10)', () => go(
      9)) + btn(
      'Run Manager', () => go(10)) + btn('Channel manager', () => go(7)) + btn(
      'Pulse editor', () => go(6)) + btn('Live variables', toggleMonitor) + btn('Event log', () => go(8)))) +
    btn('Undo', () => undo(historyList,
      future), '', !historyList.length) + btn('Redo', () => undo(future, historyList), '', !future.length) +
    btn('Save', save) + (!serverToken ? btn('Connect hardware',()=>go(9),'blue') : '') + btn(language === 'en' ? 'Language ▾' : '语言 ▾', () => menu('Language / 语言',
      ['en', 'zh-CN'].map(code => btn(code === 'en' ? 'English' : '简体中文', () => setLanguage(code),
        language === code ? 'blue' : '')).join('')));
  $('tabs').innerHTML = pages.map((x, i) => btn(x + ' (F' + (i + 1) + ')', () => go(i), page === i ?
    'active' : '')).join('');
  let content = [sequence, overrides, waves, waves, waves, variables, pulses, channels, eventPage,
    hardwarePage, runPage
  ][page]();
  $('main').className = page === 0 ? 'workspace' : '';
  $('main').innerHTML = (err ? '<div class="msg">' + esc(err) + '</div>' : '') + (page ?
    '<section class="box" id="box">' + content + '</section>' : content);
  plotSizes.disconnect();
  for (const label of document.querySelectorAll('.box svg text:first-of-type'))
    plotSizes.observe(label.ownerSVGElement);
  $('matrix')?.scrollTo(scrollEnd ? $('matrix').scrollWidth : sx, sy);
  scrollEnd = false;
  if (revealStep) {
    document.querySelector('[data-step="' + si + '"]')?.scrollIntoView({
      block: 'nearest',
      inline: 'center'
    });
    revealStep = false
  }
  $('resources')?.scrollTo(0, resourceScroll);
  if (page === 0 && showNewTrack) {
    document.querySelectorAll('.timeline .first')[ci]?.scrollIntoView({
      block: 'nearest'
    });
    showNewTrack = false
  }
  $('box')?.scrollTo(bx, by);
  document.querySelector('.envelopes')?.scrollTo(0, ey);
  $('foot').innerHTML = '<span id="state" class="status">' + (plan ? 'Ready · ' + plan.total / 1000 + ' ms' :
      (err ? 'Check inputs' : 'Empty sequence')) +
    '</span><progress id="progress" max="1" value="0"></progress><b class="space"></b>' +
    p.channels.filter(c => c.override).length + ' overrides · ' + tr('List index (0-based)') + ' ' + input(p
      .iteration, v => p
      .iteration = Number(v)) + ' / ' + (plan ? plan.count - 1 : '—') + transport();
  for (const id of ['menu', 'tabs', 'main', 'foot']) localize($(id));
  initTime();
  mountMonitor();
  showStatus()
}
document.onkeydown = e => {
  if ($('modal').open || $('rack').open) return;
  let k = e.key;
  if (/^F([1-9]|1[0-2])$/.test(k)) {
    e.preventDefault();
    if (e.repeat) return;
    if (e.target.matches('input,textarea,select')) e.target.blur();
    act(() => k === 'F12' ? simulate(e.shiftKey ? 'shuffle' : 'ordered') : go(Number(k.slice(1)) - 1))
  } else if ((e.metaKey || e.ctrlKey) && k === 's') {
    e.preventDefault();
    save()
  } else if (k === 'Enter' && e.target.tagName === 'INPUT') e.target.blur()
};
log('Local simulation ready');
render();
initService()

// Only an editor snapshot crosses origins. Never relay API requests, device
// data, credentials or executable commands between Pages and loopback.
const pagesOrigin = 'https://ldu94.github.io';
const bridgeOrigin = 'http://127.0.0.1:8765';
let bridgeStatus = '', cancelBridge = null;

function openBridge() {
  if (location.origin !== pagesOrigin) {
    window.open(bridgeOrigin, '_blank', 'noopener');
    bridgeStatus = tr('Open the saved JSON locally to scan and run. Hardware permissions stay on this computer.');
    return
  }
  cancelBridge?.();
  const nonce = crypto.randomUUID(), snapshot = JSON.stringify(p);
  const tab = window.open(bridgeOrigin + '/#import=' + nonce, '_blank');
  if (!tab) {
    bridgeStatus = tr('Allow pop-ups for this site and retry.');
    return
  }
  bridgeStatus = tr('Waiting for the local Bridge…');
  function finish(message) {
    clearTimeout(timer);
    window.removeEventListener('message', receive);
    cancelBridge = null;
    bridgeStatus = tr(message);
    if ($('bridgeStatus')) $('bridgeStatus').textContent = bridgeStatus
  }
  function receive(e) {
    if (e.origin !== bridgeOrigin || e.source !== tab || e.data?.nonce !== nonce) return;
    if (e.data.type === 'goreblaster-ready') {
      tab.postMessage({type:'goreblaster-draft',nonce,snapshot},bridgeOrigin);
      finish('Draft sent. Confirm the import in the local tab.')
    }
  }
  window.addEventListener('message',receive);
  const timer = setTimeout(()=>finish('No response. Start the updated Bridge on port 8765 and retry, or transfer the JSON manually.'),12000);
  cancelBridge = ()=>finish('')
}

function receiveDraft() {
  const nonce = location.hash.match(/^#import=([a-f0-9-]{36})$/)?.[1];
  const source = window.opener;
  if (!serverToken || location.origin !== bridgeOrigin || !source || !nonce) return;
  history.replaceState(null,'','/');
  window.opener = null;
  function receive(e) {
    if (e.origin !== pagesOrigin || e.source !== source || e.data?.nonce !== nonce ||
        e.data.type !== 'goreblaster-draft' || typeof e.data.snapshot !== 'string') return;
    window.removeEventListener('message',receive);
    if (!confirm(tr('Open the website draft here and scan local interfaces? This replaces the local autosave. No outputs will run.'))) return;
    act(()=>{
      replace(JSON.parse(e.data.snapshot));
      go(9)
    })
  }
  window.addEventListener('message',receive);
  setTimeout(()=>window.removeEventListener('message',receive),15000);
  source.postMessage({type:'goreblaster-ready',nonce},pagesOrigin)
}
receiveDraft()
