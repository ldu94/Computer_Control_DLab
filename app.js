'use strict';
const $ = id => document.getElementById(id),
  esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  uid = () => crypto.randomUUID(),
  clone = structuredClone;
const pages = ['Sequence', 'Override', 'Analog', 'DDS', 'RWG', 'Traces', 'Variables', 'Pulses', 'Channels',
  'Event log', 'Hardware', 'Run Manager'
];
let p = example(),
  page = 0,
  si = 1,
  ci = 7,
  key = 'V',
  zoom = 115,
  historyList = [],
  future = [],
  events = [],
  callbacks = [],
  plan, err = '',
  timer = null,
  filter = 'All',
  saved = '';
try {
  let raw = localStorage.getItem('cicero1');
  if (raw) {
    p = JSON.parse(raw);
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
  `<select data-change="${hook(f)}">${items.map(i=>{let [a,b]=Array.isArray(i)?i:[i,i];return `<option value="${esc(a)}" ${a==v?'selected':''}>${esc(b)}</option>`}).join('')}</select>`;
const lab = (name, html) => '<label>' + name + html + '</label>',
  line = (...x) => '<div class="line">' + x.join('') + '</div>';
const edit = (o, k) => Array.isArray(o) && typeof k === 'number' ? parameter(o, k, k ? 'End value' :
    'Start value') :
  k === 'ms' ? parameter(o, k, 'Duration (ms)') : k === 'a' || k === 'b' ? parameter(o, k, k === 'a' ?
    'Start offset (µs)' : 'End offset (µs)') : input(o[k], v => o[k] = v, k),
  choose = (o, k, items) => sel(o[k], items, v => o[k] = v);
const idList = l => l.map(x => [x.id, x.name]),
  table = (h, rows) => '<table><thead><tr>' + h.map(x => '<th>' + x + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(x => '<td>' + x + '</td>').join('') + '</tr>').join(
    '') + '</tbody></table>';

function remember(before) {
  const raw = JSON.stringify(p);
  if (raw === before) return;
  historyList.push(before);
  if (historyList.length > 80) historyList.shift();
  future = [];
  persist()
}

function persist() {
  try {
    localStorage.setItem('cicero1', JSON.stringify(p))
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
  stop();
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
  compile(q);
  p = q;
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
  $('modal').showModal()
}

function go(i) {
  if (i === 9 && serverToken) historyPage();
  if (i === 10 && serverToken && !inventory && !busyScan) scan();
  page = i;
  if ([2, 3, 4].includes(i) && p.channels[ci]?.type !== pages[i]) ci = p.channels.findIndex(c => c.type ===
    pages[i]);
  key = ''
}

function addStep(copy = false, at = si + 1) {
  let orig = p.steps[si],
    s = copy ? clone(orig) : {
      name: 'New step',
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
  if (p.steps.length > 1 && confirm('Delete ' + s.name + '?')) {
    p.steps.splice(si, 1);
    for (let c of p.channels) delete c.cells[s.id];
    si = Math.min(si, p.steps.length - 1)
  }
}

function move(d) {
  if (p.steps[si + d]) {
    let s = p.steps.splice(si, 1)[0];
    si += d;
    p.steps.splice(si, 0, s)
  }
}

function stepMenu(i) {
  si = i;
  menu('Timestep ' + (i + 1), btn('Insert before', () => addStep(false, si)) + btn('Insert after', () =>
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
    lo = Math.min(lo, a[0], a[1] ?? a[0]);
    hi = Math.max(hi, a[0], a[1] ?? a[0])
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
      n = v[2] === 'Smooth' ? 30 : 1;
    for (let r = 0; r <= n; r++) {
      let t = f.start + (f.end - f.start) * r / n;
      path += (path ? 'L' : 'M') + X(t) + ',' + Y(sample(v, (t - f.origin) / f.span))
    }
  }
  let color = large ? 'chartreuse' : 'white';
  if (large) {
    grid = '<rect width="960" height="175" fill="black"/>';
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

function parameter(o, k, label) {
  const value = String(o[k]).trim(),
    linked = value.startsWith('$'),
    name = value.slice(1);
  const resolved = plan?.variables[name];
  const hint = (linked ? name + ' = ' + (resolved ?? 'unresolved') + ' · ' : '') +
    'Right-click to select a variable';
  return `<input class="parameter${linked?' linked':''}" aria-label="${esc(label)}" title="${esc(hint)}" data-param="${hook(e=>pickVariable(e,o,k,label))}" data-change="${hook(v=>o[k]=v.trim())}" value="${esc(value)}" ${linked?'readonly':''}>`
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
  const cell = c.override || c.cells[s.id],
    title = c.name + ' · ' + (c.override ? 'Override' : s.name);
  const entries = fields(c.type).flatMap(k => {
    const v = cell[k];
    return (c.override || v[2] === 'Hold' ? [0] : [0, 1]).map(i => {
      const name = k + (c.override || v[2] === 'Hold' ? '' : i ? ' end' : ' start');
      return btn(esc(name) + '<span>' + esc(v[i]) + '</span>', () => pickVariable(e, v, i, name))
    })
  });
  popMenu(e, title, entries.join(''))
}

function pickVariable(e, o, k, label) {
  const raw = String(o[k]).trim(),
    linked = raw.startsWith('$');
  let values = {};
  try {
    values = resolveVariables(p, p.iteration).variables
  } catch {}
  const manual = linked ? values[raw.slice(1)] ?? '' : raw;
  const options = p.vars.map(v => btn(esc(v.name) + '<span>' + esc(values[v.name] ?? '?') + ' ' + esc(v
      .unit || '') + (v.list ? ' · List ' + v.list : '') + '</span>', () => o[k] = '$' + v.name, raw ===
    '$' + v.name ? 'active' : '')).join('');
  const create = p.locked ? '' :
    '<hr><label>New variable<input id="bindName" placeholder="Name"></label><select id="bindSource"><option value="0">Manual</option>' +
    p.lists.map((l, i) => l.enabled ? '<option value="' + (i + 1) + '">List ' + (i + 1) + '</option>' : '')
    .join('') + '</select>' + btn('Create and link', () => {
      let name = $('bindName').value.trim();
      if (!name) throw Error('Enter a variable name');
      o[k] = '$' + addVariable(+$('bindSource').value, name, manual || 0)
    });
  popMenu(e, label, btn('Manual' + (linked ? ' · unlink' : '') + '<span>' + esc(manual) + '</span>', () => o[
      k] = manual) +
    '<div class="choices">' + options + '</div>' + create + btn('Variables and lists (F7)', () => go(6)))
}

function cellEdit(c, x, constant = false) {
  if (c.type === 'Digital') return line(...['Low · 0', 'High · 1'].map((n, i) => btn(n, () => x.TTL = i, x
    .TTL === i ? 'blue' : '')));
  if ('Command' in x) return lab('Device command', edit(x, 'Command'));
  return fields(c.type).map(k => {
      let v = x[k];
      return constant ? lab(k, parameter(v, 0, k + ' start')) : '<h3>' + k + '</h3>' + line(choose(v, 2, [
        'Hold', 'Linear',
        'Smooth'
      ]), parameter(v, 0, k + ' start'), v[2] !== 'Hold' ? parameter(v, 1, k + ' end') : '')
    }).join('') +
    '<p class="muted">Right-click a number to link a variable. Ramps use start and end values.</p>'
}

function inspector() {
  let s = p.steps[si],
    c = p.channels[ci];
  return '<aside><h3>Timestep ' + (si + 1) + ' of ' + p.steps.length + '</h3>' + lab('Name', edit(s,
      'name')) + line(lab('Duration (ms)', edit(s, 'ms')), lab('Group', edit(s, 'group'))) + line(btn(s
      .enabled ? 'Enabled' : 'Disabled', () => s.enabled = !s.enabled), btn('←', () => move(-1)), btn('→',
      () => move(1)), btn('•••', () => stepMenu(si))) + '<hr>' + (c ? '<h2>' + esc(c.name) + '</h2><p>' + esc(
        c
        .port) + ' · ' + c.type + (c.override ? ' · OVERRIDDEN' : '') + '</p>' + cellEdit(c, c.cells[s.id]) +
      line(btn('Copy across', () => {
        if (confirm('Replace all steps on this channel?'))
          for (let t of p.steps) c.cells[t.id] = clone(c.cells[s.id])
      }), c.type === 'Digital' ? btn('+ Pulse', () => pulse(c)) : btn('Trace ↗', () => go(types.indexOf(c
        .type) <= 3 ? types.indexOf(c.type) + 1 : 8))) : '') +
    '<p class="muted">Click a digital cell to toggle. Right-click a timestep for more actions.</p></aside>'
}

function sequence() {
  const rail = '<section class="rail">' + btn('Run Iteration 0 (F9)', () => {
      p.iteration = 0;
      plan = compile(p);
      simulate(false)
    }, '', !plan) + line('Iteration', input(p.iteration, v => p.iteration = Number(v))) + btn(
      'Run Current Iteration', () => simulate(false), '', !plan) + btn('Run List (F12)', () => simulate(true),
      '', !plan) + btn('Stop queue', haltQueue) + lab('Sequence Name:', edit(p,
      'name')) + lab('Sequence Description:',
      `<textarea rows="7" data-change="${hook(v=>p.notes=v)}">${esc(p.notes)}</textarea>`) + btn(
      'Channel Manager', () => go(8)) + btn('Override (F2)', () => go(1)) + btn('Add New Timestep', () =>
      addStep()) + line(btn('−', () => zoom = Math.max(84, zoom - 12)), 'Zoom', btn('+', () => zoom += 12)) +
    '</section>';
  let html = '<div class="body">' + rail +
    '<div class="scroll" id="matrix"><table class="grid" style="min-width:' + (153 + zoom * p.steps.length) +
    'px"><thead><tr><th><div class="labels"><div>Time Step</div><div>Name</div><div>Output</div><div>Group</div><div>Duration (ms)</div><div>Analog Group:</div><div>DDS Group:</div><div>RWG Group:</div></div></th>';
  p.steps.forEach((s, i) => {
    const pulse = p.pulses.some(x => x.start === s.id || x.end === s.id);
    html +=
      `<th data-step="${i}" class="${si===i?'chosen':''}"><div class="column">${btn((i+1)+(pulse?' <span>Pulses</span>':''),()=>si=i,'num')}${edit(s,'name')}${btn(s.enabled?'Enabled':'Disabled',()=>s.enabled=!s.enabled,s.enabled?'enabled':'disabled')}${edit(s,'group')}${edit(s,'ms')}`;
    for (const t of ['Analog', 'DDS', 'RWG']) {
      const cs = p.channels.filter(c => c.type === t);
      let same = i > 0 && cs.every(c => fields(t).every(k => {
        let a = c.cells[p.steps[i - 1].id][k],
          b = c.cells[s.id][k];
        return b[2] === 'Hold' && b[0] === (a[2] === 'Hold' ? a[0] : a[1])
      }));
      let caption = same ? 'Continue' : cs.some(c => c.cells[s.id][fields(t)[0]][2] !== 'Hold') ? 'Ramp' :
        'Hold';
      html += '<div class="selector ' + (same ? 'continued' : '') + '">' + sel('', [
        ['', cs.length ? caption : 'None'], ...idList(cs)
      ], id => {
        si = i;
        ci = p.channels.findIndex(c => c.id === id);
        go(pages.indexOf(t))
      }) + '</div>'
    }
    html += '</div></th>'
  });
  html += '</tr></thead><tbody>';
  for (let t of ['Analog', 'DDS', 'RWG', 'Digital', 'RS232', 'GPIB']) {
    let rows = p.channels.filter(c => c.type === t);
    if (t === 'Digital') html +=
      '<tr><th class="divider">Digital Channels</th><td class="divider" colspan="' + p.steps.length +
      '"></td></tr>';
    rows.forEach((c, n) => {
      let j = p.channels.indexOf(c),
        k = fields(t)[0],
        digital = t === 'Digital';
      let color = channelColor(c);
      html +=
        `<tr style="--row:${color}"><th class="label ${t}" title="${esc(c.port)}" data-click="${hook(()=>ci=j)}"><i>${digital?n:t+' '+n}</i>${esc(c.name)}${c.override?' *':''}</th>`;
      p.steps.forEach((s, i) => {
        let x = c.cells[s.id],
          v = (c.override || x)[k],
          cls = 'trace',
          content = '',
          hint = c.name + ' · ' + s.name;
        if (!s.enabled) {
          cls = 'off ' + (digital ? '' : 'trace')
        } else if (digital) {
          let a = plan?.frames.filter(f => f.step === s.id).map(f => f.out[j].values.TTL) || [v];
          cls = new Set(a).size > 1 ? 'partial' : a[0] ? 'high' : 'low';
          hint += ' · ' + cls;
          let q = p.pulses.find(q => q.ch === c.id && (q.start === s.id || q.end === s.id));
          if (q) {
            content = esc(q.name);
            cls += ' pulsed'
          } else if (cls === 'partial') content = 'Pulse'
        } else if (k === 'Command') {
          cls = 'command';
          content = esc(v)
        } else {
          content = trace(c, k, s.id);
          hint += ' · ' + k + ' ' + v[0] + (v[2] !== 'Hold' ? ' → ' + v[1] : '')
        }
        html +=
          `<td ${!digital&&k!=='Command'?'data-param="'+hook(e=>tracePicker(e,c,s))+'"':''} title="${esc(hint)}" class="${cls} ${si===i&&ci===j?'pick':''}" data-click="${hook(()=>{si=i;ci=j;if(s.enabled&&digital&&!c.override)x.TTL=1-x.TTL})}">${content}</td>`
      });
      html += '</tr>'
    })
  }
  return html + '</tbody></table></div></div>' + inspector()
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
  go(7)
}
const remove = (arr, x) => btn('Delete', () => arr.splice(arr.indexOf(x), 1), 'red');

function pulses() {
  let digital = idList(p.channels.filter(c => c.type === 'Digital')),
    st = idList(p.steps);
  return '<h2>TTL pulses</h2><p>Anchor the leading edge to the start of a step and the trailing edge to the end of a step. A negative offset advances an edge. A positive offset delays it. Outside the pulse the grid value applies.</p>' +
    btn('+ Add pulse', () => pulse(p.channels.find(c => c.type === 'Digital')), 'blue') + table(['Name',
      'Channel', 'Start step', 'Pre / delay (µs)', 'End step', 'Post / advance (µs)', 'Level', 'Width', ''
    ], p.pulses.map((x, i) => [edit(x, 'name'), choose(x, 'ch', digital), choose(x, 'start', st), edit(x,
      'a'), choose(x, 'end', st), edit(x, 'b'), sel(x.value, [
      [1, 'High'],
      [0, 'Low']
    ], v => x.value = +v), plan ? plan.pulses[i].end - plan.pulses[i].start + ' µs' : '—', remove(p
      .pulses, x)])) + p.pulses.map(x => '<h3>' + esc(x.name) + '</h3>' + trace(p.channels.find(c => c.id ===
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

function channels() {
  return btn('Populate from hardware', () => go(10)) +
    '<h2>Channel manager</h2><p>Hardware addresses use main:bit, flex:index, rwg:slot:RF or dio:slot:bit. Sample mappings are illustrative. Logical IDs remain stable when names change.</p>' +
    line(sel(filter, ['All', ...types], v => filter = v), ...types.map(t => btn('+ ' + t, () => {
      filter = 'All';
      addChannel(t)
    }))) +
    table(['Type', 'Logical ID', 'Name', 'Hardware channel', 'Description', 'Channel color', 'Actions'], p
      .channels.filter(c => filter === 'All' || filter === c.type).map(c => [c.type, esc(c.id.slice(0, 8)),
        edit(c, 'name'), edit(c, 'port'), edit(c, 'description'), c.type === 'Digital' ?
        `<input type=color value="${channelColor(c)}" data-change="${hook(v=>c.color=v)}">` + btn('Default',
          () => delete c.color) : '', btn('Edit', () => {
          ci = p.channels.indexOf(c);
          go(0)
        }) + ' ' + btn('Delete', () => {
          if (p.pulses.some(x => x.ch === c.id)) throw Error('Remove attached pulses first');
          if (confirm('Delete ' + c.name + ' and its sequence data?')) p.channels.splice(p.channels
            .indexOf(c), 1)
        }, 'red')
      ]))
}

function overrides() {
  return overrideBar() +
    '<h2>Channel overrides</h2><p>Simulate a constant output across all steps, including TTL pulses. Overrides take priority and are included in exported plans. Use Test overrides for a separate timed output.</p>' +
    line(btn('Release all', () => p.channels.forEach(c => c.override = null)), btn('Preview outputs', () =>
      go(5), 'blue')) + table(['Channel', 'Address', 'Sequence / override', 'Forced value'], p.channels.map(
      c => [esc(c.name), esc(c.port), btn(c.override ? 'Release' : 'Override', () => c.override = c
        .override ? null : blank(c.type), c.override ? 'blue' : ''), c.override ? cellEdit(c, c.override,
        true) : 'Follow sequence']))
}

function waves() {
  let t = pages[page],
    cs = p.channels.filter(c => c.type === t),
    c = cs.includes(p.channels[ci]) ? p.channels[ci] : cs[0];
  if (!c) return btn('+ Add ' + t, () => addChannel(t));
  ci = p.channels.indexOf(c);
  let fs = fields(t);
  if (!fs.includes(key)) key = fs[0];
  return '<h2>' + t + ' waveform editor</h2>' + line(sel(c.id, idList(cs), id => ci = p.channels.findIndex(
      x => x.id === id)), ...fs.map(k => btn(k, () => key = k, k === key ? 'active' : '')), btn('Override',
      () => go(1))) + '<p>' + esc(c.port) + (c.override ? ' · Override active. Graph shows forced output.' :
      ' · Right-click a number to link a variable. Time axis follows timestep durations.') +
    '</p><div class="wave-label">' + esc(c.name) + ' — ' +
    esc(key) + '</div>' + trace(c, key, null, true) + table(['Timestep', 'Duration (ms)', 'Shape', key +
      ' start', key + ' end', 'Preview'
    ], p.steps.map((s, i) => {
      let v = c.cells[s.id][key];
      return [btn(esc(s.name), () => {
          si = i;
          go(0)
        }), edit(s, 'ms'), choose(v, 2, ['Hold', 'Linear', 'Smooth']), parameter(v, 0, key + ' start'),
        v[2] === 'Hold' ?
        '—' : parameter(v, 1, key + ' end'), '<div style="width:145px;height:45px">' + trace(c, key, s
          .id) + '</div>'
      ]
    }))
}

function traces() {
  return '<h2>Sequence traces</h2><p>Elapsed time in ms · pulse edges and overrides included. Click a channel to edit.</p>' +
    p.channels.filter(c => !['RS232', 'GPIB'].includes(c.type)).map(c => fields(c.type).map(k =>
        '<div style="display:grid;grid-template-columns:195px 1fr;align-items:center;border-bottom:1px solid #bbb"><div class="wave-label">' +
        btn(esc(c.name), () => {
          ci = p.channels.indexOf(c);
          go(c.type === 'Digital' ? 0 : types.indexOf(c.type) + 1);
          key = k
        }) + '<p>' + k + '</p></div><div style="height:108px">' + trace(c, k, null, true) + '</div></div>')
      .join('')).join('')
}

function simulate(list) {
  if (serverToken) return startQueue(list ? "list" : "current", false);
  if (!plan) throw Error(err);
  let jobs = list ? Array.from({
      length: plan.count
    }, (_, i) => compile(p, i)) : [plan],
    i = 0,
    start = performance.now();
  log('Simulation started');
  timer = setInterval(() => {
    let q = jobs[i],
      us = (performance.now() - start) * 1000;
    $('progress').value = (i + Math.min(us / q.total, 1)) / jobs.length;
    $('state').textContent = 'Iteration ' + q.index + ' · ' + (q.steps.find(s => s.end > us)?.name ||
      'complete');
    document.querySelectorAll('[data-step]').forEach(el => el.classList.toggle('now', p.steps[+el.dataset
      .step].id === q.steps.find(s => s.end > us)?.id));
    if (us >= q.total) {
      log('Simulated iteration ' + q.index + ' · ' + q.total + ' µs');
      start = performance.now();
      if (++i === jobs.length) {
        stop();
        render();
        $('state').textContent = 'Simulation complete';
        $('progress').value = 1
      }
    }
  }, 16)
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
  let old = $('matrix'),
    sx = old?.scrollLeft || 0,
    sy = old?.scrollTop || 0,
    box = $('box'),
    bx = box?.scrollLeft || 0,
    by = box?.scrollTop || 0;
  if (!$('modal').open) callbacks = [];
  si = Math.min(si, p.steps.length - 1);
  ci = Math.min(Math.max(0, ci), p.channels.length - 1);
  try {
    plan = compile(p);
    err = ''
  } catch (e) {
    plan = null;
    err = e.message
  }
  $('menu').innerHTML = btn('File ▾', () => menu('File', btn('New sequence', () => replace({
        version: 1,
        name: 'Untitled',
        notes: '',
        iteration: 0,
        channels: [],
        vars: [],
        pulses: [],
        steps: [{
          id: uid(),
          name: 'Start',
          ms: 1,
          enabled: true,
          group: ''
        }]
      })) + btn('RF0 amplitude scan', () => replace(benchScan())) + btn('RF0 bench test', () => replace(
        rfTest())) + btn('Load example', () => replace(example())) +
      btn('Open JSON…', () => $('load').click()) + btn('Save sequence JSON', save) + btn(
        'Export Weiyi plan', () => download(plan, 'plan.json'), '', !plan))) + btn('Run ▾', () => menu(
      'Simulate', btn('Run current iteration', () => simulate(false)) + btn('Run list', () => simulate(
        true)))) + btn('Tools ▾', () => menu('Tools', btn('Hardware Manager (F11)', () => go(10)) + btn(
      'Run Manager', () => go(11)) + btn('Channel manager', () => go(8)) + btn(
      'Pulse editor', () => go(7)) + btn('Event log', () => go(9)))) + btn('Undo', () => undo(historyList,
      future), '', !historyList.length) + btn('Redo', () => undo(future, historyList), '', !future.length) +
    btn('Save', save);
  $('tabs').innerHTML = pages.map((x, i) => btn(x + (i < 8 ? ' (F' + (i + 1) + ')' : i === 10 ? ' (F11)' :
      ''), () => go(i),
    page === i ? 'active' : '')).join('');
  let content = [sequence, overrides, waves, waves, waves, traces, variables, pulses, channels, eventPage,
    hardwarePage, runPage
  ][page]();
  $('main').innerHTML = (err ? '<div class="msg">' + esc(err) + '</div>' : '') + (page ?
    '<section class="box" id="box">' + content + '</section>' : content);
  plotSizes.disconnect();
  for (const label of document.querySelectorAll('.box svg text:first-of-type'))
    plotSizes.observe(label.ownerSVGElement);
  $('matrix')?.scrollTo(sx, sy);
  $('box')?.scrollTo(bx, by);
  $('foot').innerHTML = '<span id="state" class="status">' + (plan ? 'Ready · ' + plan.total / 1000 + ' ms' :
      'Check inputs') + '</span><progress id="progress" max="1" value="0"></progress><b class="space"></b>' +
    p.channels.filter(c => c.override).length + ' overrides · Iteration ' + input(p.iteration, v => p
      .iteration = Number(v)) + ' / ' + (plan ? plan.count - 1 : '—') + btn('Run Current Iteration', () =>
      simulate(false), 'blue', !plan) + btn('Run list  F12', () => simulate(true), '', !plan) + btn('Pause',
      () => command('pause')) + btn('Resume', () => command('resume')) + btn('Stop', haltQueue, 'red');
  showStatus()
}
document.onkeydown = e => {
  if ($('modal').open) return;
  let k = e.key;
  if (/^F([1-9]|11|12)$/.test(k)) {
    e.preventDefault();
    act(() => {
      if (k === 'F11') return go(10);
      if (k === 'F9') {
        p.iteration = 0;
        plan = compile(p)
      }
      return +k.slice(1) <= 8 ? go(+k.slice(1) - 1) : simulate(k === 'F12')
    })
  } else if ((e.metaKey || e.ctrlKey) && k === 's') {
    e.preventDefault();
    save()
  } else if (k === 'Enter' && e.target.tagName === 'INPUT') e.target.blur()
};
log('Local simulation ready');
render();
initService()
