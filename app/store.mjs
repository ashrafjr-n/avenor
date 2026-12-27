// Small file store: chats index, one append-only event log per chat, team settings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { deleteSession } from '@anthropic-ai/claude-agent-sdk';

export const OFFICE = path.resolve(import.meta.dirname, '..');
export const DATA = process.env.OFFICE_DATA || path.join(OFFICE, 'data');
export const FILES = path.join(DATA, 'files');
const LOGS = path.join(DATA, 'chats');
for (const d of [DATA, FILES, LOGS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
// The SDK reads members and skills from .claude, the plugin reads them from the top folder. Links made here serve both, because the plugin directory accepts no links in the repository.
fs.mkdirSync(path.join(OFFICE, '.claude'), { recursive: true });
for (const d of ['agents', 'skills']) if (!fs.existsSync(path.join(OFFICE, '.claude', d))) fs.symlinkSync(path.join('..', d), path.join(OFFICE, '.claude', d));

export const newId = () => crypto.randomBytes(8).toString('hex');

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8')); // a broken file must be seen, not replaced with an empty one
}
export function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/* ---------- access token ---------- */
const tokenFile = path.join(DATA, 'token');
if (!fs.existsSync(tokenFile)) writeAtomic(tokenFile, crypto.randomBytes(32).toString('hex'));
export const TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();

/* ---------- chats ---------- */
const chatsFile = path.join(DATA, 'chats.json');
export const chats = new Map(readJson(chatsFile, []).map((c) => [c.id, c]));
// A session holds the whole team: one thread (own Claude conversation) per member who has spoken in it.
for (const c of chats.values()) if (!c.threads) { c.threads = { [c.agent]: { session: c.session, ctx: c.ctx || 0, seen: 0 } }; delete c.session; delete c.ctx; }
export const saveChats = () => writeAtomic(chatsFile, JSON.stringify([...chats.values()], null, 1));

const logFile = (id) => path.join(LOGS, `${id}.jsonl`);
export function appendEvent(chat, ev) {
  ev.n = chat.events = (chat.events || 0) + 1;
  ev.ts = Date.now();
  fs.appendFileSync(logFile(chat.id), JSON.stringify(ev) + '\n', { mode: 0o600 });
  return ev;
}
export function readEvents(chat) {
  const { id } = chat; if (!fs.existsSync(logFile(id))) return [];
  return fs.readFileSync(logFile(id), 'utf8').split('\n').flatMap((l) => {
    if (!l) return [];
    try { return [{ in: chat.agent, ...JSON.parse(l) }]; } catch { return []; } // a half-written last line after a crash
  });
}

// Erased for good: the log, its attachments, and Claude's own copy of each member's conversation.
export async function deleteChat(chat) {
  for (const ev of readEvents(chat)) for (const name of ev.images || []) fs.rmSync(path.join(FILES, path.basename(name)), { force: true });
  for (const name of chat.uploads || []) fs.rmSync(path.join(FILES, path.basename(name)), { force: true });
  for (const { session } of Object.values(chat.threads)) if (session) await deleteSession(session).catch((e) => { if (!/not found/i.test(e.message)) throw e; });
  fs.rmSync(logFile(chat.id), { force: true }); chats.delete(chat.id); saveChats();
}

/* ---------- team ---------- */
const AGENTS = path.join(OFFICE, 'agents');
const teamFile = path.join(OFFICE, 'app', 'team.json');
export const MODELS = { 'claude-opus-5-6': 'Opus 5.6', 'claude-sonnet-5-6': 'Sonnet 5.6', 'claude-haiku-5-5': 'Haiku 5.5' };
export const EFFORTS = ['low', 'medium', 'high'];
// Auto: those who decide and judge think on Opus, those who build work on Sonnet. A model picked by hand turns Auto off for that member.
const autoModel = (id) => (['manager', 'reviewer'].includes(id) ? 'claude-opus-5-6' : 'claude-sonnet-5-6');

const field = (text, key) => text.match(new RegExp(`^${key}: *(.+)$`, 'm'))?.[1].trim();
const agentFile = (id) => path.join(AGENTS, `${id}.md`);
// A member file is: settings between two --- lines, instructions, then the blocks this page manages.
const SKILL_HEAD = '\n## Your skills\n'; const CONTEXT_HEAD = '\n## Your context\n';
const CONTEXT = process.env.OFFICE_DATA ? path.join(DATA, 'context') : path.join(OFFICE, 'context');
function readAgent(id) {
  const text = fs.readFileSync(agentFile(id), 'utf8'); const cut = text.indexOf('\n---\n', 4) + 5; const rest = text.slice(cut);
  const block = rest.split(SKILL_HEAD)[1]?.split(CONTEXT_HEAD)[0] || '';
  return { head: text.slice(0, cut), prompt: rest.split(SKILL_HEAD)[0].split(CONTEXT_HEAD)[0].trim(), skills: [...block.matchAll(/^- `([a-z0-9-]+)`/gm)].map((m) => m[1]) };
}
const contextOf = (id) => { const d = path.join(CONTEXT, id); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith('.')).sort() : []; };
function writeAgent(id, { head, prompt, skills: own }) {
  const titles = Object.fromEntries(skills().map((k) => [k.id, k.title])); const files = contextOf(id);
  const block = own.length ? `${SKILL_HEAD}Load one with the Skill tool when the task matches it.\n${own.map((k) => `- \`${k}\` (the owner calls it: ${titles[k] || k})`).join('\n')}\n` : '';
  const context = files.length ? `${CONTEXT_HEAD}Files the owner attached for you. Read one when the task touches it.\n${files.map((f) => `- \`${path.join(CONTEXT, id, f)}\``).join('\n')}\n` : '';
  writeAtomic(agentFile(id), `${head}${prompt}\n${block}${context}`);
}
export function team() {
  return readJson(teamFile, []).map((m) => {
    const { head, prompt, skills } = readAgent(m.id);
    return { ...m, auto: !!m.auto, model: field(head, 'model'), effort: field(head, 'effort'), prompt, skills, context: contextOf(m.id) };
  });
}
const known = (id) => { if (!readJson(teamFile, []).some((m) => m.id === id)) throw new UserError('No such member', 404); };
export function updateMember(id, patch) {
  known(id); const agent = readAgent(id); const auto = patch.model === 'auto';
  if (patch.model !== undefined) {
    if (!auto && !Object.hasOwn(MODELS, patch.model)) throw new UserError('Unknown model');
    agent.head = agent.head.replace(/^model: .*$/m, `model: ${auto ? autoModel(id) : patch.model}`);
  }
  if (patch.effort !== undefined) {
    if (!EFFORTS.includes(patch.effort)) throw new UserError('Unknown thinking level');
    agent.head = agent.head.replace(/^effort: .*$/m, `effort: ${patch.effort}`);
  }
  if (patch.prompt !== undefined) {
    agent.prompt = String(patch.prompt).replace(/\r/g, '').split(SKILL_HEAD)[0].split(CONTEXT_HEAD)[0].trim();
    if (agent.prompt.length < 20) throw new UserError('Instructions are too short');
    if (agent.prompt.length > 20000) throw new UserError('Instructions are too long');
  }
  if (patch.skills !== undefined) {
    const all = skills().map((k) => k.id);
    if (!Array.isArray(patch.skills) || patch.skills.some((k) => !all.includes(k))) throw new UserError('No such skill');
    agent.skills = [...new Set(patch.skills)];
  }
  writeAgent(id, agent);
  if (patch.model !== undefined) markAuto((m) => (m.id === id ? auto : m.auto));
}
const markAuto = (of) => writeAtomic(teamFile, `${JSON.stringify(readJson(teamFile, []).map((m) => ({ ...m, auto: !!of(m) })), null, 2)}\n`);
// Off keeps the models as they are; they just stop being chosen for the owner.
export function setAuto(on) { if (on) for (const m of team()) updateMember(m.id, { model: 'auto' }); else markAuto(() => false); }
// The model a member gets when another member gives it a task: a hand-picked one always wins, in Auto the giver may choose.
export function taskModel(id, asked) {
  const m = team().find((x) => x.id === id); if (!m) return undefined;
  const own = MODELS[m.model].split(' ')[0].toLowerCase(); return m.auto && ['haiku', 'sonnet', 'opus'].includes(asked) ? asked : own;
}
// Removed things are moved to data/removed, never erased.
const putAway = (from, name) => { const d = path.join(DATA, 'removed'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.renameSync(from, path.join(d, `${Date.now()}-${name}`)); };
export const safeName = (n) => String(n || '').split(/[\\/]/).pop().replace(/[^\p{L}\p{N} ._()-]+/gu, '-').replace(/^[. ]+/, '').slice(-80).trim() || 'file';
export function addContext(id, name, bytes) {
  known(id); if (bytes.length > 10e6) throw new UserError('This file is larger than 10 MB'); if (contextOf(id).length >= 30) throw new UserError('A member can hold 30 files');
  const dir = path.join(CONTEXT, id); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const file = path.join(dir, safeName(name));
  if (fs.existsSync(file)) putAway(file, path.basename(file));
  fs.writeFileSync(file, bytes, { mode: 0o600 }); writeAgent(id, readAgent(id));
}
export function removeContext(id, name) {
  known(id); if (!contextOf(id).includes(name)) throw new UserError('No such file', 404);
  putAway(path.join(CONTEXT, id, name), name); writeAgent(id, readAgent(id));
}

/* ---------- skills ---------- */
const SKILLS = path.join(OFFICE, 'skills');
export const RULES = 'team-rules'; // every member follows it, so it is not a choice in the settings
export function skills() {
  return fs.readdirSync(SKILLS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== RULES && fs.existsSync(path.join(SKILLS, d.name, 'SKILL.md'))).map((d) => {
    const text = fs.readFileSync(path.join(SKILLS, d.name, 'SKILL.md'), 'utf8'); const cut = text.indexOf('\n---\n', 4) + 5; const head = text.slice(0, cut);
    return { id: d.name, title: field(head, 'title') || d.name, when: (field(head, 'description') || '').replace(/^"(.*)"$/, '$1'), text: text.slice(cut).trim() };
  });
}
// No id: a new skill. The folder name is made here, never taken from the page.
export function saveSkill(id, b) {
  if (id && !skills().some((k) => k.id === id)) throw new UserError('No such skill', 404);
  const line = (v, n) => String(v || '').replace(/["\\]/g, "'").replace(/[\s<>]+/g, ' ').trim().slice(0, n);
  const title = line(b.title, 60).replace(/[:#]/g, ' ').trim(); const when = line(b.when, 600); const text = String(b.text || '').replace(/\r/g, '').trim();
  if (!title) throw new UserError('Give the skill a name'); if (when.length < 10) throw new UserError('Say when to use it'); if (text.length < 20) throw new UserError('Write the steps');
  if (text.length > 30000) throw new UserError('This skill is too long');
  id ||= `skill-${newId().slice(0, 6)}`; const dir = path.join(SKILLS, id); fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, 'SKILL.md'), `---\nname: ${id}\ntitle: ${title}\ndescription: "${when}"\n---\n${text}\n`);
  for (const m of team()) if (m.skills.includes(id)) updateMember(m.id, {}); // the new title reaches the members who use it
  return id;
}

export function removeSkill(id) {
  if (!skills().some((k) => k.id === id)) throw new UserError('No such skill', 404);
  for (const m of team()) if (m.skills.includes(id)) updateMember(m.id, { skills: m.skills.filter((k) => k !== id) });
  putAway(path.join(SKILLS, id), id);
}

/* ---------- plan limits, kept so they show before the first message ---------- */
const limitsFile = path.join(DATA, 'limits.json');
export const readLimits = () => readJson(limitsFile, null);
export const saveLimits = (w) => writeAtomic(limitsFile, JSON.stringify(w));

/* ---------- projects ---------- */
const PROJECTS = path.resolve(process.env.OFFICE_PROJECTS || path.dirname(OFFICE)); // the folder that holds the owner's projects
export function projects() {
  return fs.readdirSync(PROJECTS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.endsWith('.app') && path.join(PROJECTS, d.name) !== OFFICE)
    .map((d) => ({ name: d.name, dir: path.join(PROJECTS, d.name) }))
    .filter((p) => ['.git', 'package.json', 'CLAUDE.md'].some((f) => fs.existsSync(path.join(p.dir, f))))
    .map((p) => ({ name: p.name, at: lastTouched(p.dir) }))
    .sort((a, b) => b.at - a.at);
}
function lastTouched(dir) {
  for (const f of ['.git/index', '.']) {
    const s = fs.statSync(path.join(dir, f), { throwIfNoEntry: false });
    if (s) return s.mtimeMs;
  }
  return 0;
}
// Only a folder from the list above can be opened: a path from the page is never used as is.
export function projectDir(name) {
  if (!name) return OFFICE;
  if (!projects().some((p) => p.name === name)) throw new UserError('No such project', 404);
  return path.join(PROJECTS, name);
}

// Skills a session may load: the team's, the project's own, and those of plugins the project turned on.
// Only a member who gives tasks needs to know everyone's skills.
export function skillNames(project, member) {
  const names = [RULES, ...(member && member.id !== 'manager' ? member.skills : skills().map((k) => k.id))]; if (!project) return names;
  const dir = projectDir(project); const list = (d) => { try { return fs.readdirSync(d).filter((f) => fs.existsSync(path.join(d, f, 'SKILL.md'))); } catch { return []; } };
  const installed = readJson(path.join(os.homedir(), '.claude/plugins/installed_plugins.json'), {}).plugins || {};
  const on = Object.entries(readJson(path.join(dir, '.claude/settings.json'), {}).enabledPlugins || {}).filter(([, v]) => v === true).map(([k]) => k);
  return [...new Set([...names, ...list(path.join(dir, '.claude/skills')), ...on.flatMap((k) => (installed[k]?.[0] ? list(path.join(installed[k][0].installPath, 'skills')).map((n) => `${k.split('@')[0]}:${n}`) : []))])];
}

// Names only, for the @ picker. Files git ignores (secrets, builds) are left out.
const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', '.venv', '__pycache__']);
export function projectFiles(name) {
  const dir = projectDir(name);
  try { return execFileSync('git', ['-C', dir, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 20e6, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean).slice(0, 5000); } catch { /* not a git project */ }
  const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (out.length >= 5000 || SKIP.has(e.name) || e.name.startsWith('.env')) continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.push(path.relative(dir, f)); } };
  walk(dir); return out;
}

export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
