// How members of one session stay in step. Each keeps its own conversation; before a new turn it gets
// short notes on what the others did since it last spoke. Built from the log, so it costs no extra model call.
const cut = (s, n) => { const t = String(s || '').trim(); return t.length > n ? `${t.slice(0, n)} […]` : t; };

export function sessionNotes(events, me, seen, nameOf) {
  const items = []; const open = {}; const tasks = new Map();
  for (const ev of events) {
    if (ev.n <= seen || ev.in === me) continue;
    if (ev.t === 'user') items.push(open[ev.in] = { who: ev.in, ask: ev.text || '(files)' });
    else if (ev.t === 'text' && !ev.by) { if (!open[ev.in]) items.push(open[ev.in] = { who: ev.in }); open[ev.in].reply = ev.text; }
    else if (ev.t === 'text' && tasks.has(ev.by)) tasks.get(ev.by).reply = ev.text;
    else if (ev.t === 'tool' && ev.input?.subagent_type === me) { const it = { who: ev.in, task: ev.input.prompt }; tasks.set(ev.id, it); items.push(it); }
  }
  const last = items.slice(-8); if (!last.length) return null;
  const text = last.map((i) => (i.task
    ? `${nameOf(i.who)} gave you a task: ${cut(i.task, 700)}\nYou reported: ${i.reply ? cut(i.reply, 1000) : '(not finished)'}`
    : `${i.ask ? `Owner to ${nameOf(i.who)}: ${cut(i.ask, 500)}\n` : ''}${nameOf(i.who)}: ${i.reply ? cut(i.reply, 1000) : '(still working)'}`)).join('\n\n');
  return { from: [...new Set(last.map((i) => i.who))], text: `<session-notes>\nWhat happened in this session since you last spoke. Background only, not a request.\n\n${text}\n</session-notes>` };
}
