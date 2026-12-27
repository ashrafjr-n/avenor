// Runs one member's turn through the Claude Agent SDK and turns its messages into simple events.
import { query } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';
import path from 'node:path';
import { OFFICE, FILES, appendEvent, saveChats, team, projectDir, newId, UserError, readEvents, readLimits, saveLimits, skillNames, taskModel } from './store.mjs';
import { sessionNotes } from './notes.mjs';

export const MAX_RUNNING = 2; // the owner's laptop slows down with more
const runs = new Map(); // `${chat id}:${member}` -> live run
let emit = () => {};
export const onEvent = (fn) => { emit = fn; };
export const limits = { windows: readLimits() };

export const runningCount = () => runs.size;
const keyOf = (chat, agent) => `${chat.id}:${agent}`;
const runsOf = (chat) => [...runs.values()].filter((r) => r.chat.id === chat.id);
export const busy = (chat) => runsOf(chat).length > 0;
export const partials = (chat) => Object.fromEntries(runsOf(chat).map((r) => [r.agent, r.partial]));
export function working() {
  const out = {};
  for (const r of runs.values()) { const w = out[r.chat.id] ||= { runs: {}, asks: [] }; w.runs[r.agent] = { tasks: [...r.tasks.values()] }; w.asks.push(...[...r.asks.values()].map((a) => a.ev)); }
  return out;
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s);
const trimInput = (input) => Object.fromEntries(Object.entries(input || {}).map(([k, v]) => [k, typeof v === 'string' ? cut(v, 6000) : v]));
const resultText = (c) => (typeof c === 'string' ? c : (c || []).map((x) => (x.type === 'text' ? x.text : `[${x.type}]`)).join('\n'));

// The office works with an API key only. Anthropic does not let other apps use a Claude subscription login; with one, use the plugin inside Claude Code.
const KEEP = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']);
const NO_KEY = 'No API key yet. Put ANTHROPIC_API_KEY in the .env file, then run npm start again.';
export const hasKey = () => !!process.env.ANTHROPIC_API_KEY;
function cleanEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP.has(k) || !/^(CLAUDE|ANTHROPIC)/.test(k)));
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false'; // the owner's Gmail and documents are not the team's business
  env.PATH = `${path.join(OFFICE, 'node_modules/.bin')}:${env.PATH}`; // playwright-cli
  return env;
}

// Whoever gives a task cannot spend more than the owner allowed: the office sets the model, whatever was asked for.
const setTaskModel = async ({ tool_input: i }) => {
  const model = taskModel(i.subagent_type, i.model); if (!model) return {};
  const { effort, ...rest } = i; return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { ...rest, model } } };
};

const FULL = 'Two members are already working. Wait for one to finish, or stop it.';
export const checkRoom = () => { if (!hasKey()) throw new UserError(NO_KEY, 409); if (runs.size >= MAX_RUNNING) throw new UserError(FULL, 409); };
export function send(chat, agent, message) {
  const live = runs.get(keyOf(chat, agent));
  if (!live) checkRoom();
  if (live?.stopping) throw new UserError('Stopping. Try again in a second.', 409);
  if (message.files.length) chat.uploads = [...(chat.uploads || []), ...message.files.map((f) => f.file)];
  push(chat, agent, { t: 'user', text: message.text, images: message.images, files: message.files.map((f) => f.name) });
  if (live) { live.queue.push(message); return; }
  chat.threads[agent] ||= { ctx: 0, seen: 0 };
  start(chat, agent, message);
}

function push(chat, agent, ev) {
  appendEvent(chat, Object.assign(ev, { in: agent }));
  chat.updated = Date.now();
  saveChats();
  emit({ type: 'event', chat: chat.id, ev });
}

async function start(chat, agent, message) {
  const run = { chat, agent, partial: '', asks: new Map(), tasks: new Map(), queue: [], usage: new Map(), stopping: false, abort: new AbortController() };
  runs.set(keyOf(chat, agent), run);
  emit({ type: 'state' });
  let next = message;
  try {
    while (next && !run.stopping) {
      await turn(run, next);
      next = run.queue.shift();
    }
  } catch (err) {
    if (!run.stopping) {
      console.error(`[${chat.id} ${agent}]`, err);
      push(chat, agent, { t: 'error', text: friendly(err) });
    }
  } finally {
    for (const a of run.asks.values()) a.resolve({ behavior: 'deny', message: 'The conversation was stopped.' });
    if (run.stopping) push(chat, agent, { t: 'stopped', dropped: run.dropped });
    runs.delete(keyOf(chat, agent));
    emit({ type: 'state' });
  }
}

function friendly(err) {
  const m = String(err?.message || err);
  if (/login|auth|401|credential/i.test(m)) return 'Anthropic refused the API key. Check ANTHROPIC_API_KEY in the .env file, then run npm start again.';
  if (/No conversation found/i.test(m)) return 'Claude no longer has this conversation. Start a new session.';
  return `Something went wrong: ${cut(m, 300)}`;
}

async function turn(run, message) {
  const { chat, agent } = run; const thread = chat.threads[agent];
  const all = team(); const member = all.find((m) => m.id === agent);
  const notes = sessionNotes(readEvents(chat), agent, thread.seen || 0, (id) => all.find((m) => m.id === id)?.name || id);
  thread.seen = chat.events;
  if (notes) push(chat, agent, { t: 'notes', from: notes.from });
  const files = message.files.length ? `Attached files, open them with Read:\n${message.files.map((f) => `- ${f.name}: ${path.join(FILES, f.file)}`).join('\n')}` : '';
  let finish;
  const finished = new Promise((r) => { finish = r; });
  const content = [
    ...message.images.map((name) => ({ type: 'image', source: { type: 'base64', media_type: `image/${name.split('.').pop()}`, data: fs.readFileSync(path.join(FILES, name)).toString('base64') } })),
    { type: 'text', text: [notes?.text, files, message.text || 'See the attachment.'].filter(Boolean).join('\n\n') },
  ];
  // The input stays open until the turn is really over: closing it early would cut off permission answers.
  async function* input() {
    yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null };
    await finished;
  }
  const q = query({
    prompt: input(),
    options: {
      cwd: projectDir(chat.project),
      additionalDirectories: chat.project ? [OFFICE] : [],
      agent, model: member.model, effort: member.effort,
      resume: thread.session, abortController: run.abort, env: cleanEnv(),
      skills: skillNames(chat.project, member), hooks: { PreToolUse: [{ matcher: 'Agent|Task', hooks: [setTaskModel] }] }, strictMcpConfig: true, // everything else the owner installed would cost tokens in every message
      permissionMode: 'default', includePartialMessages: true, forwardSubagentText: true,
      canUseTool: (tool, toolInput, opts) => ask(run, tool, toolInput, opts),
      stderr: (d) => console.error(`[${chat.id}]`, d.trim()),
    },
  });
  run.query = q;
  run.partial = '';
  try {
    for await (const m of q) {
      if (handle(run, m)) finish();
    }
  } finally {
    finish();
    run.tasks.clear();
    run.query = null;
    q.close();
  }
}

// Returns true when the turn is over.
function handle(run, m) {
  const { chat, agent } = run;
  const by = m.parent_tool_use_id || undefined;
  if (m.session_id && m.type === 'system' && m.subtype === 'init') { chat.threads[agent].session = m.session_id; saveChats(); return false; }

  if (m.type === 'stream_event') {
    if (!by && m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') {
      emit({ type: 'delta', chat: chat.id, agent, at: run.partial.length, text: m.event.delta.text });
      run.partial += m.event.delta.text;
    }
    return false;
  }
  if (m.type === 'assistant') {
    count(run, m, by);
    for (const b of m.message.content) {
      if (b.type === 'text' && b.text.trim()) {
        if (!by) run.partial = '';
        push(chat, agent, { t: 'text', text: b.text, by });
      } else if (b.type === 'tool_use') push(chat, agent, { t: 'tool', id: b.id, name: b.name, input: trimInput(b.input), by, model: b.name === 'Agent' ? taskModel(b.input.subagent_type, b.input.model) : undefined });
    }
    return false;
  }
  if (m.type === 'user' && Array.isArray(m.message.content)) {
    for (const b of m.message.content) {
      if (b.type === 'tool_result') push(chat, agent, { t: 'done', id: b.tool_use_id, ok: !b.is_error, out: cut(resultText(b.content), 4000), by });
    }
    return false;
  }
  if (m.type === 'system') {
    if (m.subtype === 'api_retry' && m.error_status === 401) throw new Error('401'); // a refused key stays refused: say it now
    if (m.subtype === 'task_started' && m.subagent_type) run.tasks.set(m.task_id, { agent: m.subagent_type, tool: m.tool_use_id, what: m.description, tokens: 0, steps: 0 });
    else if (m.subtype === 'task_progress' && run.tasks.has(m.task_id)) Object.assign(run.tasks.get(m.task_id), { tokens: m.usage.total_tokens, steps: m.usage.tool_uses, now: m.description });
    else if (m.subtype === 'task_notification' && run.tasks.has(m.task_id)) {
      const t = run.tasks.get(m.task_id);
      run.tasks.delete(m.task_id);
      push(chat, agent, { t: 'task', tool: t.tool, agent: t.agent, status: m.status, tokens: m.usage?.total_tokens || t.tokens, steps: m.usage?.tool_uses || t.steps, ms: m.usage?.duration_ms });
    } else if (m.subtype === 'compact_boundary') { push(chat, agent, { t: 'compact' }); return false; } else return false;
    emit({ type: 'state' });
    return false;
  }
  if (m.type === 'rate_limit_event') {
    if (m.rate_limit_info.unifiedWindows) { limits.windows = m.rate_limit_info.unifiedWindows; saveLimits(limits.windows); emit({ type: 'limits', limits: limits.windows }); }
    if (m.rate_limit_info.status === 'rejected') push(chat, agent, { t: 'error', text: 'You reached your usage limit. Work continues when it resets.' });
    return false;
  }
  if (m.type === 'result') {
    if (m.is_error && !run.stopping) push(chat, agent, { t: 'error', text: m.subtype === 'success' ? cut(m.result, 400) : friendly((m.errors || [m.subtype]).join(' ')) });
    // A member still working in the background will wake the conversation again.
    const over = run.tasks.size === 0;
    if (over) push(chat, agent, { t: 'end', ms: m.duration_ms });
    return over;
  }
  return false;
}

// New tokens only (cache reads are nearly free and would hide who is really spending).
function count(run, m, by) {
  const { chat, agent } = run;
  const u = m.message.usage;
  const fresh = u.input_tokens + (u.cache_creation_input_tokens || 0) + u.output_tokens;
  const who = by ? [...run.tasks.values()].find((t) => t.tool === by)?.agent || 'other' : agent;
  const seen = run.usage.get(m.message.id) || 0; // one reply arrives as several messages with the same id
  chat.used ||= {};
  chat.used[who] = (chat.used[who] || 0) + Math.max(0, fresh - seen);
  run.usage.set(m.message.id, Math.max(seen, fresh));
  if (!by) chat.threads[agent].ctx = u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
}

/* ---------- questions and permissions ---------- */
function ask(run, tool, input, opts) {
  return new Promise((resolve) => {
    const id = newId();
    const who = run.tasks.get(opts.agentID)?.agent || run.agent;
    const ev = { id, who, tool, input: trimInput(input), kind: tool === 'AskUserQuestion' ? 'question' : 'permission' };
    const close = (res) => { run.asks.delete(id); resolve(res); emit({ type: 'state' }); };
    run.asks.set(id, { ev, input, resolve: close });
    opts.signal.addEventListener('abort', () => close({ behavior: 'deny', message: 'Cancelled.' }), { once: true });
    emit({ type: 'state' });
  });
}

export function answer(chat, id, body) {
  const run = runsOf(chat).find((r) => r.asks.has(id));
  if (!run) throw new UserError('This request has ended', 410);
  const a = run.asks.get(id); const { agent } = run;
  const { ev } = a;
  if (ev.kind === 'question' && body.allow) {
    const answers = {};
    for (const q of a.input.questions || []) {
      const v = body.answers?.[q.question];
      if (typeof v !== 'string' || !v.trim()) throw new UserError('Answer every question');
      answers[q.question] = v.trim().slice(0, 2000);
    }
    push(chat, agent, { t: 'answer', kind: 'question', answers });
    return a.resolve({ behavior: 'allow', updatedInput: { ...a.input, answers } });
  }
  push(chat, agent, { t: 'answer', kind: ev.kind, allow: !!body.allow, tool: ev.tool, what: ev.input.command || ev.input.file_path || '', who: ev.who });
  if (body.allow) return a.resolve({ behavior: 'allow', updatedInput: a.input });
  const note = String(body.note || '').trim().slice(0, 1000);
  a.resolve({ behavior: 'deny', message: note ? `The owner refused and said: ${note}` : 'The owner refused this. Do not try another way to do it. Continue without it or ask.' });
}

export function stop(chat, agent) {
  const run = runs.get(keyOf(chat, agent));
  if (!run || run.stopping) return;
  run.stopping = true;
  run.dropped = run.queue.length;
  run.queue.length = 0;
  for (const a of [...run.asks.values()]) a.resolve({ behavior: 'deny', message: 'The owner stopped the conversation.' });
  run.query?.interrupt().catch(() => {});
  setTimeout(() => run.abort.abort(), 3000).unref(); // if it does not stop politely
  emit({ type: 'state' });
}
export const stopAll = () => { for (const r of runs.values()) r.abort.abort(); };
