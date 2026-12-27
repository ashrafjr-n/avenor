'use strict';
const $ = (id) => document.getElementById(id);
// A tab is a session (or Settings). A session holds the whole team; tab.agent is the member on screen.
const S = { team: [], skills: [], models: {}, projects: [], chats: new Map(), working: {}, limits: null, tabs: [], tab: null, cache: new Map(), unread: new Set(), history: false };
const NS = 'http://www.w3.org/2000/svg';

/* ---------- helpers ---------- */
function icon(name, cls = '') {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', `i ${cls}`); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(NS, 'use'); u.setAttribute('href', `/icons.svg#${name}`); s.append(u); return s;
}
// Text always goes in as text, never as HTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'who') e.style.setProperty('--who', v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(2).filter((k) => k !== null && k !== undefined && k !== false && k !== '')); return e;
}
const btn = (props, ...kids) => h('button', { type: 'button', ...props }, ...kids);
const iconBtn = (name, label, onclick, props = {}) => btn({ class: 'icon', 'aria-label': label, title: label, onclick, ...props }, icon(name));
const member = (id) => S.team.find((m) => m.id === id) || { id, name: 'Assistant', color: '#8b9199', role: '' };
// The character: a little monitor on two feet, on a 16x10 pixel grid. It blinks, and walks while the member works.
function face(color, size = '', live = false) {
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const s = el('svg', { class: `face ${size}`, viewBox: '0 0 16 10', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' }); s.style.setProperty('--who', color); if (live) s.dataset.live = '';
  s.append(el('path', { class: 'a', d: 'M4 8h2v2H4z' }), el('path', { class: 'b', d: 'M10 8h2v2h-2z' }), el('path', { d: 'M1 0h14v8H1z' }), el('path', { class: 'glass', d: 'M2 1h12v6H2z' }),
    el('path', { d: 'M5 3h1v2H5zM10 3h1v2h-1z' }), el('path', { class: 'glass lid', d: 'M5 3h1v1H5zM10 3h1v1h-1z' }));
  return s;
}
const count = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${Math.round(n / 1000)}K` : `${(n / 1e6).toFixed(1)}M`);
const short = (t) => { const one = String(t).replace(/\s+/g, ' '); return one.length > 110 ? `${one.slice(0, 110)}…` : one; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const letters = (t) => [(t.match(/[\u0600-\u06ff]/g) || []).length, (t.match(/[a-z]/gi) || []).length];
const dirOf = (t) => { const [ar, la] = letters(t); return ar > la * 0.4 ? 'rtl' : 'ltr'; };
DOMPurify.addHook('afterSanitizeAttributes', (n) => { if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); } });
function md(text) {
  const e = h('div', { class: 'md' });
  e.append(DOMPurify.sanitize(marked.parse(text, { breaks: true }), { RETURN_DOM_FRAGMENT: true, FORBID_TAGS: ['style', 'form', 'input', 'button', 'img', 'svg', 'math'], FORBID_ATTR: ['style', 'id', 'class'] }));
  for (const b of e.querySelectorAll('p,h1,h2,h3,h4,blockquote,ul,ol,table')) b.dir = dirOf(b.textContent);
  return e;
}
let toastTimer;
function toast(text, action, fn) {
  $('toast').replaceChildren(text, ...(action ? [btn({ onclick: () => { delete $('toast').dataset.on; fn(); } }, action)] : []));
  $('toast').dataset.on = ''; clearTimeout(toastTimer); toastTimer = setTimeout(() => delete $('toast').dataset.on, action ? 7000 : 3500);
}
async function api(method, url, body) {
  let r;
  try { r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : method === 'GET' ? undefined : '' }); }
  catch { throw new Error('The office is closed. Run npm start.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
const attempt = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
// Redraw only when something really changed, so focus, scroll and animations survive live updates.
function paint(el, data, make) {
  const sig = JSON.stringify(data); if (el.sig === sig || el.querySelector('input[data-rename]')) return;
  el.sig = sig; el.replaceChildren(...[make()].flat(2).filter(Boolean));
}
const readFile = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(new Error(`Could not read ${f.name}`)); r.readAsDataURL(f); });

/* ---------- screen ---------- */
const me = () => S.tab.agent;
const here = (chat) => !!chat && S.tab?.chat === chat;
const chatNow = () => S.chats.get(S.tab?.chat);
function stateOf(chat, id) {
  const w = S.working[chat]; if (!w) return null;
  if (w.asks.some((a) => a.who === id)) return { wait: true, text: 'Needs you' };
  if (w.runs[id]) return { text: 'Working' };
  const boss = Object.entries(w.runs).find(([, r]) => r.tasks.some((t) => t.agent === id)); return boss ? { text: `Working for ${member(boss[0]).name}` } : null;
}
function drawTeam() {
  const { tab } = S; const c = chatNow();
  const rows = S.team.map((m) => { const st = tab.chat && stateOf(tab.chat, m.id); return { id: m.id, name: m.name, color: m.color, sub: st?.text || m.role, live: !!st && !st.wait, wait: !!st?.wait, model: m.model, effort: m.effort, auto: m.auto, on: (tab.settings || tab.agent) === m.id, out: !!c && !c.members.includes(m.id) && !st, fresh: S.unread.has(`${tab.chat}:${m.id}`) }; });
  const byHand = S.team.filter((m) => !m.auto).map((m) => m.name); const auto = byHand.length < S.team.length;
  paint($('team'), rows, () => [...rows.map((m) => h('div', { class: 'member', who: m.color, 'data-on': m.on, 'data-out': m.out },
    btn({ class: 'pick', 'aria-current': String(m.on), onclick: () => pickMember(m.id) }, face(m.color, '', m.live), h('span', { class: 'names' }, h('b', {}, m.name), m.sub && h('small', { 'data-live': m.live || m.wait }, m.sub)), m.wait ? h('i', { class: 'badge wait' }) : m.fresh && h('i', { class: 'badge', title: 'New reply' })),
    btn({ class: 'power', 'data-member': m.id, title: 'Model and thinking', 'aria-label': `${m.name}: ${S.models[m.model] || m.model}, ${EFFORT[m.effort] || m.effort} thinking. Change`, onclick: (e) => openPower(m.id, e.currentTarget) }, h('b', {}, shortModel(m.model)), h('small', {}, `${m.auto ? 'Auto, ' : ''}${EFFORT[m.effort] || m.effort}`)))),
    h('label', { class: 'auto' }, h('span', {}, h('b', {}, 'Auto models'), h('small', {}, !auto ? 'Off. You choose every model.' : byHand.length ? `Off for ${byHand.join(', ')}` : 'Opus plans, Sonnet builds')), h('input', { type: 'checkbox', class: 'switch', checked: auto, onchange: attempt((e) => api('POST', '/api/auto', { on: e.target.checked })) }))]);
}
// How strong a member is: model and thinking, changed from the team list or the message box.
const shortModel = (id) => (S.models[id] || id).split(' ')[0];
const autoHint = (m) => (['manager', 'reviewer'].includes(m.id) ? `Opus, because the ${m.name.toLowerCase()} decides and judges.` : 'Sonnet builds. The manager can use Opus for one hard task, or Haiku for a tiny one.');
const MODEL_HINT = { Haiku: 'Fastest, uses the least of your plan. Good for small, clear tasks.', Sonnet: 'The balanced choice for everyday work.', Opus: 'The strongest. Uses the most of your plan.' };
function openPower(id, from) {
  const box = $('power'); const m = member(id); const hintOf = (v) => (v === 'auto' ? autoHint(m) : MODEL_HINT[shortModel(v)] || ''); const pick = m.auto ? 'auto' : m.model; const hint = h('p', {}, hintOf(pick));
  const names = { auto: 'Auto', ...Object.fromEntries(Object.keys(S.models).reverse().map((k) => [k, shortModel(k)])) };
  box.style.setProperty('--who', m.color); box.setAttribute('aria-label', `${m.name}: model and thinking`);
  box.replaceChildren(h('header', {}, face(m.color, 'mid'), h('b', {}, m.name)), h('h3', {}, 'Model'), seg(names, pick, (v) => { hint.textContent = hintOf(v); patch(id, { model: v }); }), hint,
    h('h3', {}, 'Thinking'), seg(EFFORT, m.effort, (v) => patch(id, { effort: v })), h('p', {}, 'Used from the next message.'));
  box.showPopover(); const a = from.getBoundingClientRect(); const b = box.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(a.right - b.width, innerWidth - b.width - 8))}px`; box.style.top = `${a.bottom + b.height + 14 < innerHeight ? a.bottom + 6 : Math.max(8, a.top - b.height - 6)}px`;
}
let drag = null;
function drawTabs() {
  const rows = S.tabs.map((t) => {
    if (t.settings) return { key: t.key, title: 'Settings', settings: true, on: t === S.tab };
    const w = S.working[t.chat]; const worker = w && (Object.values(w.runs).flatMap((r) => r.tasks)[0]?.agent || Object.keys(w.runs)[0]);
    return { key: t.key, title: S.chats.get(t.chat)?.title || 'New session', color: worker ? member(worker).color : '#7d838b', live: !!w && !w.asks.length, wait: !!w?.asks.length, fresh: [...S.unread].some((u) => u.startsWith(`${t.chat}:`)), on: t === S.tab };
  });
  paint($('tabs'), rows, () => rows.map((r) => {
    const el = h('div', { class: 'tab', 'data-on': r.on, draggable: 'true' },
      btn({ class: 'pick', title: r.title, 'aria-current': String(r.on), onclick: () => { if (S.tab.key !== r.key) select(r.key); }, ondblclick: (e) => { if (chatNow()) rename(e.currentTarget.querySelector('span'), chatNow()); } }, r.settings ? icon('settings') : face(r.color, 'small', r.live), h('span', { dir: 'auto' }, r.title), (r.wait || r.fresh) && h('i', { class: `badge ${r.wait ? 'wait' : ''}` })),
      iconBtn('x', `Close ${r.title}`, () => closeTab(r.key)));
    el.onauxclick = (e) => { if (e.button === 1) closeTab(r.key); };
    el.ondragstart = (e) => { drag = r.key; e.dataTransfer.effectAllowed = 'move'; el.dataset.drag = ''; }; el.ondragend = () => { drag = null; delete el.dataset.drag; };
    el.ondragover = (e) => {
      if (!drag || drag === r.key) return; e.preventDefault();
      const moved = $('tabs').querySelector('[data-drag]'); const box = el.getBoundingClientRect(); el[e.clientX < box.left + box.width / 2 ? 'before' : 'after'](moved);
    };
    el.key = r.key; return el;
  }));
}
$('tabs').ondrop = (e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); const order = [...$('tabs').children].map((x) => x.key); S.tabs.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)); drag = null; $('tabs').sig = ''; saveTabs(); drawTabs(); };
$('tabs').ondragover = (e) => { if (drag) e.preventDefault(); };
function rename(el, c) {
  let over = false; const input = h('input', { class: 'rename', 'data-rename': true, value: c.title, maxlength: '80', dir: 'auto', 'aria-label': 'Session name', onclick: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation() });
  const finish = attempt(async (save) => { if (over) return; over = true; const title = input.value.trim(); input.replaceWith(c.title); if (save && title && title !== c.title) await api('PATCH', `/api/chats/${c.id}`, { title }); else drawAll(); });
  input.onblur = () => finish(true); input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') finish(false); };
  el.replaceChildren(input); input.focus(); input.select();
}
const bar = (p) => { const i = h('i'); i.style.width = `${p}%`; return h('div', { class: 'bar' }, i); };
function drawCredit() {
  const c = chatNow(); const used = Object.entries(c?.used || {}).sort((a, b) => b[1] - a[1]); const total = used.reduce((n, [, v]) => n + v, 0);
  const limit = [['five_hour', '5 hours', { hour: '2-digit', minute: '2-digit' }], ['seven_day', 'Week', { weekday: 'short', hour: '2-digit', minute: '2-digit' }]].map(([k, name, f]) => {
    const w = S.limits?.[k]; if (!w) return null; const fresh = w.resetsAt * 1000 < Date.now();
    return { name, left: fresh ? 100 : Math.max(0, 100 - Math.round(w.utilization * 100)), at: fresh ? 'reset' : `resets ${new Date(w.resetsAt * 1000).toLocaleString('en-GB', f)}` };
  }).filter(Boolean);
  const long = (c?.ctx[S.tab.agent] || 0) > 120000;
  paint($('credit'), [used, limit, long], () => [
    h('div', { title: used.map(([k, v]) => `${member(k).name}: ${count(v)}`).join('\n') }, h('div', { class: 'sum' }, h('span', { class: 'wide' }, 'Session tokens'), h('b', {}, count(total))),
      total > 0 && h('div', { class: 'split wide' }, used.map(([k, v]) => { const i = h('i', { who: member(k).color }); i.style.flexGrow = v; return i; }))),
    long && h('p', { class: 'low wide' }, 'Long conversation. A new session costs less.'),
    ...limit.map((l) => h('div', { class: `gauge ${l.left <= 20 ? 'low' : ''}`, title: l.at }, h('div', {}, h('span', { class: 'wide' }, l.name, h('small', {}, l.at)), h('b', {}, `${l.left}%`, h('span', { class: 'wide' }, ' left'))), bar(l.left))),
    !limit.length && h('p', { class: 'wide' }, 'Tokens are billed to your API key.')]);
}
const EFFORT = { low: 'Low', medium: 'Medium', high: 'High' };
function drawComposer() {
  const t = S.tab; if (t.settings) return; const m = member(t.agent); const c = chatNow(); const live = S.working[t.chat]?.runs[t.agent];
  document.documentElement.style.setProperty('--who', m.color); $('stop').hidden = !live; $('text').placeholder = live ? `${m.name} is working. Your message will wait its turn.` : `Message ${m.name}`;
  paint($('where'), [c?.id, c?.project, t.project, m, S.projects], () => {
    let place;
    if (c) place = btn({ class: 'place', title: 'Open in VS Code', onclick: attempt(() => api('POST', '/api/open', { project: c.project })) }, icon('folder'), h('span', {}, c.project || 'No project'));
    else {
      const sel = h('select', { 'aria-label': 'Project', onchange: (e) => { t.project = localStorage.project = e.target.value; saveTabs(); } }, h('option', { value: '' }, 'No project'), S.projects.map((p) => h('option', { value: p.name }, p.name)));
      sel.value = t.project || ''; place = h('label', { class: 'place', title: 'Project' }, icon('folder'), sel, icon('chevron-down', 'tiny'));
    }
    return [place, btn({ class: 'place', title: 'Model and thinking', onclick: (e) => openPower(m.id, e.currentTarget) }, icon('sliders-horizontal'), h('span', {}, `${S.models[m.model] || m.model} ${EFFORT[m.effort] || ''}`))];
  });
}
function drawAll() {
  drawTeam(); drawTabs(); drawCredit(); drawComposer(); drawHistory(); drawDock();
  const n = Object.values(S.working).filter((w) => w.asks.length).length; document.title = n ? `(${n}) AVENOR` : 'AVENOR';
}

/* ---------- conversation ---------- */
let V; // what is on screen for the current member
const resetView = () => { V = { tools: new Map(), crews: new Map(), group: new Map(), stream: null, busy: null, hello: null, ar: 0, la: 0, fresh: false }; $('log').replaceChildren(); };
const nearEnd = () => $('log').scrollHeight - $('log').scrollTop - $('log').clientHeight < 120;
const toEnd = (smooth) => $('log').scrollTo({ top: $('log').scrollHeight, behavior: smooth === true ? 'smooth' : 'instant' });
const base = (p) => String(p || '').split('/').pop();
const TOOL = {
  Bash: (i) => ['terminal', i.description || 'Command', i.description ? '' : i.command], Read: (i) => ['file-text', 'Read', /^[0-9a-f]{16}\./.test(base(i.file_path)) ? 'attached file' : base(i.file_path)], Edit: (i) => ['file-pen', 'Edited', base(i.file_path)], Write: (i) => ['file-pen', 'Wrote', base(i.file_path)],
  Grep: (i) => ['file-search', 'Searched', i.pattern], Glob: (i) => ['file-search', 'Looked for', i.pattern], WebSearch: (i) => ['globe', 'Searched the web', i.query], WebFetch: (i) => ['globe', 'Opened', i.url], Skill: (i) => ['wrench', 'Used skill', S.skills.find((k) => k.id === i.skill)?.title || i.skill], AskUserQuestion: () => ['circle-help', 'Asked you', ''], SendMessage: (i) => ['corner-down-right', 'Followed up', i.summary],
};
const describe = (name, input) => (TOOL[name] || (() => ['list-checks', name, '']))(input || {});
function diff(a, b) {
  const x = a ? a.split('\n') : []; const y = b ? b.split('\n') : []; let s = 0; let e = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const line = (c, sign, t) => h('span', { class: c }, `${sign} ${t}${c ? '' : '\n'}`);
  return h('pre', { class: 'out' }, x.slice(Math.max(0, s - 2), s).map((t) => line('', ' ', t)), x.slice(s, x.length - e).map((t) => line('del', '-', t)), y.slice(s, y.length - e).map((t) => line('add', '+', t)), x.slice(x.length - e, x.length - e + 2).map((t) => line('', ' ', t)));
}
function detail(name, i) {
  if (name === 'Edit') return diff(i.old_string, i.new_string);
  if (name === 'Write') return diff('', i.content);
  if (name === 'Bash') return h('pre', { class: 'out' }, `$ ${i.command}`);
  return h('pre', { class: 'out' }, Object.entries(i || {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'));
}
function put(box, el) { if (V.fresh) el.classList.add('new'); box.append(el); return el; }
function addStep(ev, box) {
  const key = ev.by || 'main'; let g = V.group.get(key);
  if (!g || g.box !== box) {
    const label = h('bdi', { dir: 'ltr' }); const list = h('div', { class: 'list' }); g = { box, label, list, n: 0 }; V.group.set(key, g);
    put(box, h('details', { class: 'steps' }, h('summary', {}, icon('chevron-right', 'chev'), label), list));
  }
  const [ic, title, what] = describe(ev.name, ev.input);
  const step = h('details', { class: 'step' }, h('summary', { dir: 'ltr' }, icon(ic), h('span', { class: 'what' }, title, what ? ' ' : '', what ? h('code', {}, what) : '')), detail(ev.name, ev.input));
  g.list.append(step); g.n++; g.label.textContent = `${title}${what ? ` ${what}` : ''}${g.n > 1 ? `, ${plural(g.n, 'step')}` : ''}`; V.tools.set(ev.id, step);
}
const MODEL_NAME = { haiku: 'on Haiku', sonnet: 'on Sonnet', opus: 'on Opus' };
// A task one member gave another. The giver sees who took it; the taker sees who gave it.
function addCrew(ev) {
  const mine = ev.in !== me(); const m = member(mine ? ev.in : ev.input.subagent_type); const worker = member(ev.input.subagent_type);
  const stat = h('span', { class: 'stat' }, 'Working'); const inside = h('div', { class: 'in' }); const pic = face(m.color, '', !mine);
  put($('log'), h('article', { class: 'crew', who: m.color, dir: 'ltr' }, h('div', {}, h('header', {}, pic, h('span', { class: 'names' }, h('b', {}, mine ? `Task from ${m.name}` : worker.name), h('small', {}, [ev.input.description, ev.model && MODEL_NAME[ev.model]].filter(Boolean).join(', '))), stat), inside)));
  inside.append(h('details', { class: 'steps' }, h('summary', {}, icon('chevron-right', 'chev'), 'Task'), h('div', { class: 'list' }, md(ev.input.prompt || ''))));
  V.crews.set(ev.id, { stat, inside, rest: () => { delete pic.dataset.live; } });
}
const endCrews = (text) => { for (const c of V.crews.values()) if (!c.ended) { c.ended = true; c.rest(); c.stat.textContent = text; } };
function lean(text) { const [ar, la] = letters(text); V.ar += ar; V.la += la; $('log').dir = V.ar > V.la * 0.4 ? 'rtl' : 'ltr'; }
function show(ev) {
  const log = $('log'); const own = ev.in === me() && !ev.by; const crew = V.crews.get(ev.by);
  if (ev.t === 'tool' && (ev.name === 'Agent' || ev.name === 'Task') && (own || ev.input.subagent_type === me())) { V.hello?.remove(); V.group.delete('main'); addCrew(ev); return tail(); }
  if (ev.t === 'done' && V.crews.has(ev.id)) { const c = V.crews.get(ev.id); if (!c.ended) c.stat.textContent = ev.ok ? 'Done' : 'Failed'; return; }
  if (ev.t === 'task') { const c = V.crews.get(ev.tool); if (c) { c.ended = true; c.rest(); c.stat.textContent = `${{ completed: 'Done', failed: 'Failed', stopped: 'Stopped' }[ev.status] || ev.status}, ${count(ev.tokens || 0)} tokens`; } return; }
  if (!own && !crew) return;
  const box = crew ? crew.inside : log; const note = (cls, text) => put(log, h('p', { class: `note ${cls}` }, h('bdi', {}, text))); V.hello?.remove(); V.hello = null;
  if (ev.t === 'user') {
    V.group.clear(); if (ev.text) lean(ev.text);
    put(log, h('div', { class: 'me' }, (ev.images?.length > 0 || ev.files?.length > 0) && h('div', { class: 'pics' }, (ev.images || []).map((n) => h('img', { src: `/files/${n}`, alt: 'Attached image' })), (ev.files || []).map((n) => h('span', { class: 'chip' }, icon('file'), h('bdi', {}, n)))), ev.text && h('div', { dir: dirOf(ev.text) }, ev.text)));
  } else if (ev.t === 'notes') note('', `Caught up on ${ev.from.map((x) => member(x).name).join(', ')}`);
  else if (ev.t === 'text') { if (own) { V.stream?.remove(); V.stream = null; lean(ev.text); } V.group.delete(ev.by || 'main'); const e = md(ev.text); if (own && V.fresh) box.append(e); else put(box, e); }
  else if (ev.t === 'tool') addStep(ev, box);
  else if (ev.t === 'done') { const step = V.tools.get(ev.id); if (step) { if (!ev.ok) step.dataset.bad = ''; if (ev.out) step.append(h('pre', { class: 'out' }, ev.out)); } }
  else if (ev.t === 'answer') {
    if (ev.kind === 'question') note('ok', `You answered: ${Object.values(ev.answers).join(', ')}`); else note(ev.allow ? 'ok' : '', `${ev.allow ? 'You allowed' : 'You declined'}: ${short(ev.what || ev.tool)}`);
  } else if (ev.t === 'error') { V.stream?.remove(); V.stream = null; note('bad', ev.text); }
  else if (ev.t === 'stopped') { V.stream?.remove(); V.stream = null; note('', ev.dropped ? 'Stopped. Waiting messages were not sent.' : 'Stopped'); endCrews('Stopped'); }
  else if (ev.t === 'compact') note('', 'The start of this conversation was summarised.');
  tail();
}
const tail = () => { if (V.busy) $('log').append(V.busy); };
let raf = 0;
function stream() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0; const text = S.cache.get(S.tab?.chat)?.partial?.[S.tab.agent]; if (!text) return;
    const stick = nearEnd(); const e = md(text); if (V.stream) V.stream.replaceWith(e); else { V.group.delete('main'); $('log').append(e); } V.stream = e; if (!V.ar && !V.la) $('log').dir = dirOf(text); tail(); if (stick) toEnd();
  });
}
function drawLive() {
  const t = S.tab; if (t.settings) return; const w = S.working[t.chat]; const run = w?.runs[t.agent]; const stick = nearEnd();
  if (run && !V.busy) { V.busy = h('p', { class: 'busy' }, h('bdi')); $('log').append(V.busy); }
  if (!run && V.busy) { V.busy.remove(); V.busy = null; }
  if (run) { const names = run.tasks.map((x) => member(x.agent).name); V.busy.firstChild.textContent = w.asks.length ? 'Waiting for you' : names.length ? `${names.join(' and ')} working` : 'Working'; }
  const tasks = Object.values(w?.runs || {}).flatMap((r) => r.tasks);
  for (const x of tasks) { const c = V.crews.get(x.tool); if (c && !c.ended) c.stat.textContent = `Working, ${plural(x.steps, 'step')}, ${count(x.tokens)} tokens`; }
  if (!w) endCrews('Done');
  drawAsks(w?.asks || []); if (stick) toEnd();
}
function drawAsks(asks) {
  const have = new Set(asks.map((a) => a.id)); const box = $('asks');
  for (const e of [...box.children]) if (!have.has(e.dataset.id)) e.remove();
  for (const a of asks) if (![...box.children].some((e) => e.dataset.id === a.id)) box.append(a.kind === 'question' ? questionCard(a) : permissionCard(a));
}
const RISKS = [[/\brm\s+-\w*[rf]/, 'It deletes files for good.'], [/\bgit\s+push\b/, 'It sends code to GitHub.'], [/\b(deploy|vercel)\b/, 'It publishes to the internet.'], [/\b(migrate|db:|db push|db reset|drizzle-kit|d1)\b/, 'It can change the database.']];
const risk = (cmd = '') => RISKS.filter(([re]) => re.test(cmd)).map(([, t]) => t).join(' ');
const answer = (a, el, data) => { for (const b of el.querySelectorAll('button')) b.disabled = true; return api('POST', `/api/chats/${S.tab.chat}/answer`, { id: a.id, ...data }).then(() => el.remove(), (e) => { for (const b of el.querySelectorAll('button')) b.disabled = false; toast(e.message); }); };
function permissionCard(a) {
  const m = member(a.who); const note = h('input', { class: 'field', dir: 'auto', placeholder: 'Reason, or what to do instead (optional)', 'aria-label': 'Reason' }); const why = risk(a.input.command);
  const el = h('section', { class: 'ask', 'data-id': a.id, who: m.color }, h('h3', {}, face(m.color), `${m.name} needs your permission`), why && h('p', { class: 'why' }, why), a.input.description && h('p', { dir: 'auto' }, a.input.description), detail(a.tool, a.input),
    h('div', { class: 'row' }, note, btn({ class: 'btn', onclick: () => answer(a, el, { allow: false, note: note.value }) }, 'Decline'), btn({ class: 'btn main', onclick: () => answer(a, el, { allow: true }) }, 'Allow once')));
  return el;
}
function questionCard(a) {
  const m = member(a.who); const questions = a.input.questions || [];
  const form = h('form', { class: 'ask', 'data-id': a.id, who: m.color }, h('h3', {}, face(m.color), `${m.name} asks`),
    questions.map((q, i) => h('fieldset', { dir: dirOf(q.question) }, h('legend', {}, q.question),
      (q.options || []).map((o) => h('label', { class: 'opt' }, h('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: `q${i}`, value: o.label }), h('span', {}, o.label, o.description && h('small', {}, o.description)))),
      h('input', { class: 'field', name: `t${i}`, placeholder: 'Or write your own answer', 'aria-label': 'Your own answer', dir: 'auto' }))),
    h('div', { class: 'row end' }, btn({ class: 'btn', onclick: () => answer(a, form, { allow: false, note: 'Skip the question and use your best judgement.' }) }, 'You decide'), h('button', { class: 'btn main', type: 'submit' }, 'Send answer')));
  form.onsubmit = (e) => {
    e.preventDefault(); const d = new FormData(form); const answers = {};
    for (const [i, q] of questions.entries()) { const t = String(d.get(`t${i}`)).trim(); answers[q.question] = [...d.getAll(`q${i}`), ...(t ? [t] : [])].slice(q.multiSelect ? 0 : -1).join(', '); if (!answers[q.question]) return toast('Answer every question first'); }
    answer(a, form, { allow: true, answers });
  };
  return form;
}

/* ---------- sessions and tabs ---------- */
const saveTabs = () => { localStorage.tabs = JSON.stringify({ on: S.tab?.key, tabs: S.tabs.map(({ key, chat, agent, project, settings }) => ({ key, chat, agent, project, settings })) }); };
const goodProject = (p) => (S.projects.some((x) => x.name === p) ? p : '');
const makeTab = (o = {}) => ({ key: crypto.randomUUID(), agent: 'manager', project: goodProject(localStorage.project), drafts: {}, files: [], scroll: {}, ...o });
const IDEAS = { manager: ['Start a new project: ', 'Where are we on this project?', 'Improve '], frontend: ['Improve the design of ', 'Check the site on mobile'], backend: ['Explain how this system works', 'Fix a problem in '], database: ['Check the tables and indexes', 'Add a table for '], security: ['Check login and permissions', 'Look for exposed keys'], devops: ['What is missing before launch?', 'Check SEO and GEO'], reviewer: ['Review the latest changes', 'What is the biggest risk here?'] };
const fill = (t) => { $('text').value = t; grow(); $('text').focus(); };
function leave() { const t = S.tab; if (!t || t.settings) return; t.drafts[t.agent] = $('text').value; t.scroll[t.agent] = nearEnd() ? null : $('log').scrollTop; closeMenu(); }
let turn = 0;
async function render() {
  const t = S.tab; const mine = ++turn; $('settings').hidden = !t.settings; $('session').hidden = !!t.settings; saveTabs();
  if (t.settings) { drawAll(); drawSettings(); return; }
  $('text').value = t.drafts[t.agent] || ''; grow(); drawThumbs(); S.unread.delete(`${t.chat}:${t.agent}`); drawAll();
  if (t.chat && !S.cache.get(t.chat)?.events) {
    try { await fetchChat(t.chat); } catch (e) { if (mine === turn) { closeTab(t.key); toast(e.message); } return; }
    if (mine !== turn) return;
  }
  resetView(); $('log').dir = 'ltr'; hello(t); for (const ev of S.cache.get(t.chat)?.events || []) show(ev);
  V.fresh = true; stream(); $('asks').replaceChildren(); drawLive(); $('down').hidden = true;
  if (t.scroll[t.agent]) $('log').scrollTop = t.scroll[t.agent]; else toEnd();
  if (!S.history) $('text').focus();
}
function hello(t) {
  const m = member(t.agent); const c = S.chats.get(t.chat);
  V.hello = h('div', { class: 'hello' }, face(m.color, 'big'), h('h2', {}, m.name), h('p', {}, c ? `Already knows what happened in this session.` : m.id === 'manager' ? 'Tell the manager what you want, or pick anyone on the right. The whole team shares this session.' : m.role || 'Talk here directly. The manager will know what was decided.'),
    h('div', { class: 'ideas' }, (IDEAS[m.id] || []).map((x) => btn({ onclick: () => fill(x) }, x.trim())))); $('log').append(V.hello);
}
// Live messages that arrive while a session is loading wait in line, so nothing is lost or doubled.
async function fetchChat(id) {
  const c = { events: null, partial: {}, queue: [] }; S.cache.set(id, c);
  try { const d = await api('GET', `/api/chats/${id}`); Object.assign(c, { events: d.events, partial: d.partial }); for (const m of c.queue.splice(0)) apply(m); } catch (e) { S.cache.delete(id); throw e; }
}
function apply(m) {
  const c = S.cache.get(m.chat); if (!c) return; if (!c.events) { c.queue.push(m); return; }
  const mine = here(m.chat);
  if (m.type === 'delta') { const p = c.partial[m.agent] || ''; if (m.at !== p.length) return; c.partial[m.agent] = p + m.text; if (mine && m.agent === me()) stream(); return; }
  const last = c.events.at(-1)?.n || 0; const { ev } = m; if (ev.n <= last) return;
  if (ev.n > last + 1) { S.cache.delete(m.chat); if (mine) render(); return; }
  c.events.push(ev); if (!ev.by && ['text', 'end', 'error', 'stopped'].includes(ev.t)) c.partial[ev.in] = '';
  if (mine) { const stick = nearEnd(); show(ev); if (stick) toEnd(); else $('down').hidden = false; }
}
function select(key) { const t = S.tabs.find((x) => x.key === key); if (!t) return; leave(); S.tab = t; render(); $('tabs').querySelector('[data-on]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }
function newTab() { const blank = S.tabs.find((t) => !t.chat && !t.settings); if (blank) return select(blank.key); const t = makeTab(); S.tabs.push(t); select(t.key); }
function openSession(id, agent) {
  let t = S.tabs.find((x) => x.chat === id); const c = S.chats.get(id); if (!c) return;
  if (!t) { t = makeTab({ chat: id, agent: agent || c.members[0] || 'manager' }); S.tabs.push(t); }
  if (agent && S.tab !== t) t.agent = agent; else if (agent && t.agent !== agent) return pickMember(agent); select(t.key);
}
function pickMember(id) {
  const t = S.tab; if (t.settings) return openSettings(id); if (t.agent === id) return $('text').focus();
  leave(); if (!t.chat) t.drafts[id] = $('text').value; // nothing sent yet: the text follows to whoever you pick
  t.agent = id; render();
}
function closeTab(key) {
  const i = S.tabs.findIndex((t) => t.key === key); if (i < 0) return; const [t] = S.tabs.splice(i, 1);
  for (const f of t.files) if (f.url) URL.revokeObjectURL(f.url);
  if (S.working[t.chat]) toast('Still working. You can find it in History.', 'Reopen', () => openSession(t.chat));
  if (S.tab !== t) { saveTabs(); return drawTabs(); }
  S.tab = null; const next = S.tabs[Math.min(i, S.tabs.length - 1)]; if (next) select(next.key); else newTab();
}

/* ---------- dock and history ---------- */
function drawDock() {
  paint($('dock'), [S.history, !!S.tab.settings], () => [iconBtn('plus', 'New session', () => { showHistory(false); newTab(); }), iconBtn('history', 'History', () => showHistory(!S.history), { 'aria-expanded': String(S.history) }), iconBtn('settings', 'Settings', () => { showHistory(false); openSettings(S.tab.settings || 'general'); }, { 'aria-pressed': String(!!S.tab.settings) })]);
}
let query = ''; let inArchive = false; let hideTimer;
function showHistory(on) {
  if (on === S.history) return; S.history = on; const p = $('panel'); clearTimeout(hideTimer);
  if (on) {
    p.hidden = false; query = '';
    p.replaceChildren(h('header', {}, h('h2', {}, 'History'), h('div', { class: 'seg' }, ['Sessions', 'Archive'].map((n, i) => btn({ 'aria-pressed': String(!!i === inArchive), onclick: (e) => { inArchive = !!i; for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target)); drawHistory(); } }, n)))),
      h('label', { class: 'search' }, icon('search'), h('input', { type: 'search', placeholder: 'Search sessions', 'aria-label': 'Search sessions', dir: 'auto', oninput: (e) => { query = e.target.value; drawHistory(); } })), h('div', { class: 'body', id: 'history' }));
    p.offsetWidth; p.dataset.on = ''; drawHistory(); p.querySelector('input').focus();
  } else { delete p.dataset.on; hideTimer = setTimeout(() => { p.hidden = true; }, 200); }
  drawDock();
}
function dayOf(t) { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? 'This week' : d < 31 ? 'This month' : 'Older'; }
function drawHistory() {
  const box = $('history'); if (!box || !S.history) return; const q = query.trim().toLowerCase();
  const rows = [...S.chats.values()].filter((c) => c.archived === inArchive && (!q || `${c.title} ${c.project || ''} ${c.members.map((m) => member(m).name)}`.toLowerCase().includes(q))).sort((a, b) => b.updated - a.updated)
    .map((c) => ({ id: c.id, title: c.title, faces: c.members.map((m) => member(m).color), day: dayOf(c.updated), sub: [c.project, ago(c.updated)].filter(Boolean).join(', '), wait: !!S.working[c.id]?.asks.length, live: !!S.working[c.id], on: S.tab?.chat === c.id }));
  const open = inArchive ? attempt(async (id) => { await api('POST', `/api/chats/${id}/archive`, { undo: true }); showHistory(false); openSession(id); }) : (id) => { showHistory(false); openSession(id); };
  paint(box, [rows, inArchive, q], () => (rows.length ? rows.map((r, i) => [r.day !== rows[i - 1]?.day && h('h3', {}, r.day),
    h('div', { class: 'item', 'data-on': r.on }, btn({ class: 'pick', title: r.title, onclick: () => open(r.id) }, h('span', { class: 'names' }, h('b', { dir: 'auto' }, r.title), h('small', {}, h('span', { class: 'faces' }, r.faces.map((c) => face(c, 'small', r.live && !r.wait))), h('span', {}, r.sub))), r.wait && h('i', { class: 'badge wait' })),
      !inArchive && iconBtn('pencil', 'Rename', (e) => rename(e.currentTarget.parentNode.querySelector('b'), S.chats.get(r.id))), !inArchive && iconBtn('archive', 'Archive', attempt(() => archive(r.id))), iconBtn('trash-2', 'Delete', () => askDelete(r.id, r.title)))])
    : h('p', { class: 'none' }, q ? 'No results' : inArchive ? 'Nothing archived' : 'Your sessions will appear here')));
}
const archive = async (id) => { await api('POST', `/api/chats/${id}/archive`, {}); toast('Session archived', 'Undo', attempt(() => api('POST', `/api/chats/${id}/archive`, { undo: true }))); };

function askDelete(id, title) {
  const box = $('confirm'); const yes = attempt(async () => { box.close(); await api('POST', `/api/chats/${id}/delete`); toast('Session deleted'); });
  box.replaceChildren(h('h3', {}, 'Delete this session?'), h('p', { class: 'title', dir: 'auto' }, title), h('p', {}, 'The conversation and its attachments are erased for good. Files the team changed in your projects stay as they are.'),
    h('div', { class: 'row end' }, btn({ class: 'btn', autofocus: true, onclick: () => box.close() }, 'Cancel'), btn({ class: 'btn danger', onclick: yes }, 'Delete'))); box.showModal();
}

/* ---------- settings: every change saves itself ---------- */
function openSettings(section) { let t = S.tabs.find((x) => x.settings); if (!t) { t = makeTab(); S.tabs.push(t); } t.settings = section; if (S.tab === t) render(); else select(t.key); $('page').scrollTop = 0; }
const group = (title, action, ...rows) => h('section', { class: 'group' }, h('div', { class: 'gh' }, h('h3', {}, title), action), h('div', { class: 'card' }, rows));
const row = (title, sub, ...control) => h('div', { class: 'set' }, h('span', {}, title, sub && h('small', {}, sub)), control);
const seg = (opts, v, onpick) => h('div', { class: 'seg' }, Object.entries(opts).map(([k, t]) => btn({ 'aria-pressed': String(k === v), onclick: (e) => { for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target)); onpick(k); } }, t)));
const patch = attempt((id, data) => api('PATCH', `/api/team/${id}`, data));
const unsaved = {}; // instructions typed but not saved yet, so moving around never loses them
let editing = null; // the skill open in the editor: an id, or 'new'
function drawSettings() {
  const at = S.tab.settings; const go = (id) => { editing = null; openSettings(id); };
  const link = (id, name, pic) => btn({ 'aria-current': String(at === id), onclick: () => go(id) }, pic, h('span', {}, name));
  $('sections').replaceChildren(link('general', 'General', icon('settings')), link('skills', 'Skills', icon('wrench')), h('h3', {}, 'Team'), ...S.team.map((m) => link(m.id, m.name, face(m.color, 'mid'))));
  $('page').replaceChildren(h('div', { class: 'page' }, at === 'general' ? generalPage() : at === 'skills' ? (editing ? skillEditor() : skillsPage()) : memberPage(member(at))));
}
function generalPage() {
  const perm = 'Notification' in window ? Notification.permission : 'denied';
  return [h('h2', {}, 'General'), group('Appearance', null, row('Text size', null, seg({ '': 'Normal', 1: 'Large' }, localStorage.big || '', (v) => { localStorage.big = v; textSize(); }))),
    group('Alerts', null, row('Notifications', perm === 'granted' ? 'On. You hear when someone finishes or needs you.' : perm === 'denied' ? 'Blocked by the browser. Allow them in its site settings.' : 'Hear when someone finishes or needs you.', perm === 'default' && btn({ class: 'btn', onclick: () => Notification.requestPermission().then(drawSettings) }, 'Turn on'))),
    group('Team rules', null, row('Team rules', 'skills/team-rules/SKILL.md holds the rules everyone follows.', btn({ class: 'btn', onclick: attempt(() => api('POST', '/api/open', {})) }, 'Open in VS Code')))];
}
function memberPage(m) {
  document.documentElement.style.setProperty('--who', m.color);
  const model = h('select', { class: 'field', 'aria-label': 'Model', onchange: (e) => patch(m.id, { model: e.target.value }) }, [['auto', `Auto (${shortModel(m.model)})`], ...Object.entries(S.models)].map(([k, t]) => h('option', { value: k }, t))); model.value = m.auto ? 'auto' : m.model;
  const skillRows = S.skills.map((k) => h('label', { class: 'set' }, h('span', {}, k.title, h('small', { class: 'clip', title: k.when, dir: 'auto' }, k.when)), h('input', { type: 'checkbox', class: 'switch', checked: m.skills.includes(k.id), 'data-skill': k.id, onchange: () => patch(m.id, { skills: [...$('page').querySelectorAll('[data-skill]:checked')].map((x) => x.dataset.skill) }) })));
  const pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => addContext(m.id, [...e.target.files]) });
  const save = btn({ class: 'btn main', disabled: unsaved[m.id] === undefined, onclick: attempt(async () => { await api('PATCH', `/api/team/${m.id}`, { prompt: text.value }); delete unsaved[m.id]; save.disabled = true; toast('Saved'); }) }, 'Save');
  const text = h('textarea', { class: 'field', rows: '14', dir: 'auto', 'aria-label': 'Instructions', oninput: () => { const same = text.value.trim() === member(m.id).prompt; save.disabled = same; if (same) delete unsaved[m.id]; else unsaved[m.id] = text.value; } }, unsaved[m.id] ?? m.prompt);
  return [h('header', { class: 'who' }, face(m.color, 'wide'), h('div', {}, h('h2', {}, m.name), m.role && h('p', {}, m.role))),
    group('Thinking', null, row('Model', 'Opus is stronger and costs more.', h('label', { class: 'pop' }, model, icon('chevron-down'))), row('Depth', 'How long it thinks before answering.', seg(EFFORT, m.effort, (v) => patch(m.id, { effort: v })))),
    group('Skills', btn({ class: 'link', onclick: () => { editing = 'new'; openSettings('skills'); } }, 'New skill'), skillRows),
    group('Context', btn({ class: 'link', onclick: () => pick.click() }, 'Add files'), pick, m.context.map((f) => h('div', { class: 'set' }, icon('file'), h('span', {}, h('bdi', {}, f)), iconBtn('trash-2', `Remove ${f}`, attempt(async () => { await api('POST', `/api/team/${m.id}/context/remove`, { name: f }); await freshTeam(); })))),
      !m.context.length && h('p', { class: 'empty' }, `Drop files here that ${m.name} should always know: a brand guide, API notes, a schema.`)),
    group('Instructions', save, text)];
}
const freshTeam = async () => { await load(); if (S.tab.settings) drawSettings(); drawAll(); };
const addContext = attempt(async (id, files) => { for (const f of files) { if (f.size > 10e6) throw new Error(`${f.name} is larger than 10 MB`); await api('POST', `/api/team/${id}/context`, { name: f.name, data: await readFile(f) }); } await freshTeam(); toast(`Added to ${member(id).name}`); });
function skillsPage() {
  return [h('h2', {}, 'Skills'), h('p', { class: 'lead' }, 'A skill is a way of working. Write it once, then switch it on for anyone in the team.'),
    group('All skills', btn({ class: 'link', onclick: () => { editing = 'new'; drawSettings(); } }, 'New skill'), S.skills.map((k) => btn({ class: 'set', onclick: () => { editing = k.id; drawSettings(); } }, h('span', {}, k.title, h('small', { class: 'clip', dir: 'auto' }, k.when)), h('span', { class: 'faces' }, S.team.filter((m) => m.skills.includes(k.id)).map((m) => face(m.color, 'small'))), icon('chevron-right'))))];
}
function skillEditor() {
  const id = editing === 'new' ? null : editing; const k = S.skills.find((x) => x.id === id) || { title: '', when: '', text: '' }; const back = () => { editing = null; drawSettings(); };
  const title = h('input', { class: 'field', value: k.title, maxlength: '60', dir: 'auto' }); const when = h('textarea', { class: 'field', rows: '3', dir: 'auto', maxlength: '600' }, k.when); const text = h('textarea', { class: 'field', rows: '16', dir: 'auto' }, k.text);
  let sure = false; const remove = id && btn({ class: 'btn danger', onclick: attempt(async () => { if (!sure) { sure = true; remove.textContent = 'Click again to delete'; return; } await api('POST', `/api/skills/${id}/remove`); editing = null; await freshTeam(); toast('Skill deleted'); }) }, 'Delete');
  queueMicrotask(() => { if (!id) title.focus(); });
  return h('form', { class: 'edit', onsubmit: attempt(async (e) => { e.preventDefault(); await api(id ? 'PATCH' : 'POST', `/api/skills${id ? `/${id}` : ''}`, { title: title.value, when: when.value, text: text.value }); editing = null; await freshTeam(); toast('Saved'); }) },
    h('header', { class: 'who' }, iconBtn('arrow-left', 'Back', back), h('h2', {}, id ? k.title : 'New skill')), h('label', {}, 'Name', title), h('label', {}, 'When to use it', when), h('label', {}, 'How to do it', text),
    h('div', { class: 'row' }, remove, h('span', { class: 'gap' }), btn({ class: 'btn', onclick: back }, 'Cancel'), h('button', { class: 'btn main', type: 'submit' }, 'Save')));
}
const textSize = () => document.documentElement.toggleAttribute('data-big', !!localStorage.big);

/* ---------- composer ---------- */
const grow = () => { const t = $('text'); t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
function drawThumbs() { const { files } = S.tab; $('thumbs').replaceChildren(...files.map((f, i) => h('span', { class: f.url ? 'thumb' : 'chip' }, f.url ? h('img', { src: f.url, alt: f.name }) : [icon('file'), h('bdi', {}, f.name)], iconBtn('x', `Remove ${f.name}`, () => { if (f.url) URL.revokeObjectURL(f.url); files.splice(i, 1); drawThumbs(); })))); }
const addFiles = attempt(async (list) => {
  const { files } = S.tab;
  for (const f of list) {
    if (files.length >= 10) throw new Error('Up to 10 files in one message'); const image = /^image\/(png|jpeg|webp|gif)$/.test(f.type);
    if (image && f.size > 5e6) throw new Error(`${f.name}: images can be up to 5 MB`); if (files.reduce((n, x) => n + x.size, f.size) > 20e6) throw new Error('One message can carry up to 20 MB'); if (!f.size) throw new Error(`${f.name} is empty`);
    files.push({ name: f.name, size: f.size, data: await readFile(f), url: image ? URL.createObjectURL(f) : null }); drawThumbs();
  }
});
let menu = null; const listing = { project: null, at: 0, files: [] }; // the small list above the composer
function closeMenu() { menu = null; $('menu').hidden = true; }
function openMenu(items, pick) { if (!items.length) return closeMenu(); menu = { items, pick, on: 0 }; drawMenu(); }
function drawMenu() { $('menu').hidden = false; $('menu').replaceChildren(...menu.items.map((x, i) => btn({ role: 'option', 'aria-selected': String(i === menu.on), onmousedown: (e) => e.preventDefault(), onclick: () => menu.pick(x) }, icon(x.icon), h('bdi', {}, x.name), x.sub && h('small', {}, x.sub)))); }
const projectNow = () => (S.tab.chat ? chatNow()?.project : S.tab.project);
const suggest = attempt(async () => {
  const t = $('text'); const found = /(?:^|\s)@([^\s@]*)$/.exec(t.value.slice(0, t.selectionStart)); if (!found) return closeMenu();
  const project = projectNow(); if (!project) return closeMenu();
  if (listing.project !== project || Date.now() - listing.at > 60000) Object.assign(listing, { files: await api('GET', `/api/files?project=${encodeURIComponent(project)}`), project, at: Date.now() });
  const q = found[1].toLowerCase(); const score = (f) => { const b = base(f).toLowerCase(); return b.startsWith(q) ? 0 : b.includes(q) ? 1 : f.toLowerCase().includes(q) ? 2 : 9; };
  const best = listing.files.map((f) => [score(f), f]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, 7);
  openMenu(best.map(([, f]) => ({ icon: 'file', name: base(f), sub: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', path: f })), (x) => { const end = t.selectionStart; const start = end - found[1].length; t.setRangeText(`${x.path} `, start, end, 'end'); closeMenu(); grow(); t.focus(); });
});
function attachMenu() {
  if (menu) return closeMenu();
  openMenu([{ icon: 'upload', name: 'Upload files', sub: 'Images, PDF, documents, code', do: () => $('file').click() }, { icon: 'at-sign', name: 'Project file', sub: 'Or type @ in your message', do: () => {
    if (!projectNow()) return toast('Choose a project first'); const t = $('text'); const before = t.value.slice(0, t.selectionStart); t.setRangeText(`${before && !/\s$/.test(before) ? ' ' : ''}@`, t.selectionStart, t.selectionEnd, 'end'); t.focus(); suggest();
  } }], (x) => { closeMenu(); x.do(); });
}
let sending = false;
const send = attempt(async () => {
  const t = S.tab; const agent = t.agent; const text = $('text').value.trim(); if (sending || (!text && !t.files.length)) return; closeMenu();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  sending = true; $('send').disabled = true;
  try {
    const body = { agent, text, files: t.files.map(({ name, data }) => ({ name, data })) };
    if (t.chat) await api('POST', `/api/chats/${t.chat}/send`, body); else { const c = await api('POST', '/api/chats', { ...body, project: t.project || null }); S.chats.set(c.id, c); t.chat = c.id; }
    for (const f of t.files) if (f.url) URL.revokeObjectURL(f.url); t.files = []; t.drafts[agent] = ''; t.scroll[agent] = null;
    if (S.tab === t) { if (t.agent === agent) $('text').value = ''; if (!S.cache.get(t.chat)?.events) await render(); drawThumbs(); grow(); toEnd(true); }
  } finally { sending = false; $('send').disabled = false; }
});

/* ---------- live ---------- */
const told = new Set();
function notify(chat, agent, title) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return;
  const n = new Notification(title, { body: S.chats.get(chat)?.title || '', tag: `${chat}:${agent}`, icon: '/icon.png' }); n.onclick = () => { window.focus(); openSession(chat, agent); n.close(); };
}
function news(before) {
  for (const [id, w] of Object.entries(S.working)) for (const a of w.asks) if (!told.has(a.id)) { told.add(a.id); notify(id, a.who, `${member(a.who).name} needs you`); }
  for (const [id, w] of Object.entries(before)) for (const agent of Object.keys(w.runs)) if (!S.working[id]?.runs[agent]) { if (!(here(id) && me() === agent)) S.unread.add(`${id}:${agent}`); notify(id, agent, `${member(agent).name} finished`); }
}
function connect() {
  const es = new EventSource('/api/events'); let lost = false;
  es.onopen = attempt(async () => { if (lost) { lost = false; delete $('toast').dataset.on; await load(); S.cache.clear(); if (!S.tab.settings) { leave(); await render(); } } });
  es.onerror = () => { if (!lost) toast('Connection lost. If it does not return, run npm start.'); lost = true; };
  es.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === 'delta' || m.type === 'event') apply(m);
    else if (m.type === 'chat') { S.chats.set(m.chat.id, m.chat); if (m.chat.archived) for (const t of S.tabs.filter((x) => x.chat === m.chat.id)) closeTab(t.key); drawAll(); }
    else if (m.type === 'gone') { S.chats.delete(m.chat); for (const t of S.tabs.filter((x) => x.chat === m.chat)) closeTab(t.key); S.cache.delete(m.chat); drawAll(); }
    else if (m.type === 'team') { S.team = m.team; drawAll(); if (S.team.some((x) => x.id === S.tab.settings) && $('power').matches(':popover-open')) drawSettings(); }
    else if (m.type === 'skills') S.skills = m.skills;
    else if (m.type === 'limits') { S.limits = m.limits; drawCredit(); }
    else if (m.type === 'state') { const before = S.working; S.working = m.working; news(before); drawAll(); if (V) drawLive(); }
  };
}
async function load() {
  const d = await api('GET', '/api/start');
  Object.assign(S, { team: d.team, skills: d.skills, models: d.models, projects: d.projects, working: d.working, limits: d.limits, chats: new Map(d.chats.map((c) => [c.id, c])) });
}
// Tabs that were open last time come back, except sessions that no longer exist.
function restoreTabs() {
  let saved = {}; try { saved = JSON.parse(localStorage.tabs || '{}'); } catch { /* start clean */ }
  S.tabs = (saved.tabs || []).filter((t) => S.team.some((m) => m.id === t.agent) && (!t.chat || S.chats.get(t.chat)?.archived === false)).map((t) => makeTab({ key: t.key, chat: t.chat, agent: t.agent, settings: t.settings, project: goodProject(t.project) }));
  const on = S.tabs.find((t) => t.key === saved.on) || S.tabs.at(-1); if (on) select(on.key); else newTab();
}
$('add').append(icon('plus')); $('attach').append(icon('plus')); $('send').append(icon('arrow-up')); $('stop').append(icon('square')); $('down').append(icon('arrow-down')); textSize();
$('add').onclick = newTab; $('down').onclick = () => toEnd(true); $('attach').onmousedown = (e) => e.preventDefault(); $('attach').onclick = () => { $('text').focus(); attachMenu(); };
$('text').oninput = () => { grow(); suggest(); }; $('text').onblur = () => closeMenu();
$('tabs').onwheel = (e) => { if (!e.deltaX) $('tabs').scrollLeft += e.deltaY; };
$('file').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; $('text').focus(); };
$('stop').onclick = attempt(() => api('POST', `/api/chats/${S.tab.chat}/stop`, { agent: me() }));
$('composer').onsubmit = (e) => { e.preventDefault(); send(); };
$('text').onkeydown = (e) => {
  if (menu && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); menu.on = (menu.on + (e.key === 'ArrowDown' ? 1 : -1) + menu.items.length) % menu.items.length; return drawMenu(); }
  if (menu && ['Enter', 'Tab'].includes(e.key)) { e.preventDefault(); return menu.pick(menu.items[menu.on]); }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
};
$('text').onpaste = (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } };
document.ondragover = (e) => { if (drag) return; e.preventDefault(); document.body.dataset.drop = ''; }; document.ondragleave = (e) => { if (!e.relatedTarget) delete document.body.dataset.drop; };
document.ondrop = (e) => { if (drag) return; e.preventDefault(); delete document.body.dataset.drop; const f = [...e.dataTransfer.files]; const at = S.tab.settings; if (!at) addFiles(f); else if (S.team.some((m) => m.id === at)) addContext(at, f); };
$('log').onscroll = () => { $('down').hidden = nearEnd(); };
document.onkeydown = (e) => { if (e.key !== 'Escape' || $('confirm').open) return; if (menu) closeMenu(); else showHistory(false); };
document.addEventListener('pointerdown', (e) => { if (S.history && !e.target.closest('#panel, #dock, #confirm, #toast')) showHistory(false); });
setInterval(() => { if (S.tab) { drawHistory(); drawCredit(); } }, 60000);
attempt(async () => { await load(); restoreTabs(); connect(); })();
