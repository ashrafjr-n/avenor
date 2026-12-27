// Local web server for the office. Listens on this computer only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import * as store from './store.mjs';
import * as runner from './runner.mjs';

const { UserError, chats, TOKEN, OFFICE } = store;
const PORT = Number(process.env.OFFICE_PORT || 4318);
const HOST = '127.0.0.1';
const ORIGIN = `http://${HOST}:${PORT}`;
const MAC = process.platform === 'darwin';
const IDLE_MS = 30 * 60 * 1000;
const PUBLIC = path.join(OFFICE, 'app', 'public');
const MOD = path.join(OFFICE, 'app', 'node_modules');
const ASSETS = {
  '/': [path.join(PUBLIC, 'index.html'), 'text/html; charset=utf-8'],
  '/app.js': [path.join(PUBLIC, 'app.js'), 'text/javascript; charset=utf-8'],
  '/style.css': [path.join(PUBLIC, 'style.css'), 'text/css; charset=utf-8'],
  '/icons.svg': [path.join(PUBLIC, 'icons.svg'), 'image/svg+xml'],
  '/logo.svg': [path.join(PUBLIC, 'logo.svg'), 'image/svg+xml'],
  '/icon.png': [path.join(PUBLIC, 'icon.png'), 'image/png'],
  '/manifest.json': [path.join(PUBLIC, 'manifest.json'), 'application/manifest+json'],
  '/marked.js': [path.join(MOD, 'marked/lib/marked.umd.js'), 'text/javascript; charset=utf-8'],
  '/purify.js': [path.join(MOD, 'dompurify/dist/purify.min.js'), 'text/javascript; charset=utf-8'],
};
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cache-Control': 'no-store',
};

const same = (a, b) => {
  const [x, y] = [a, b].map((s) => crypto.createHash('sha256').update(String(s)).digest());
  return crypto.timingSafeEqual(x, y);
};
const cookie = (req) => /(?:^|;\s*)avenor=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1] || '';

/* ---------- live updates ---------- */
const clients = new Set();
let idleSince = Date.now();
const sse = (msg) => { const d = `data: ${JSON.stringify(msg)}\n\n`; for (const c of clients) c.write(d); };
runner.onEvent((m) => {
  if (m.type === 'state') sse({ type: 'state', working: runner.working() });
  else sse(m);
  if (m.type === 'event') sse({ type: 'chat', chat: view(chats.get(m.chat)) });
});
setInterval(() => {
  for (const c of clients) c.write(': ping\n\n');
  if (clients.size || runner.runningCount()) idleSince = Date.now();
  else if (Date.now() - idleSince > IDLE_MS) { console.log('idle, closing'); process.exit(0); }
}, 20000);

const view = (c) => ({ id: c.id, agent: c.agent, project: c.project, title: c.title, updated: c.updated, members: Object.keys(c.threads), ctx: Object.fromEntries(Object.entries(c.threads).map(([k, t]) => [k, t.ctx || 0])), used: c.used || {}, archived: !!c.deleted });
const getChat = (id) => { const c = chats.get(id); if (!c || c.deleted) throw new UserError('No such session', 404); return c; };

async function body(req, max = 30e6) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new UserError('bad content type', 415);
  let size = 0; const parts = [];
  for await (const p of req) { size += p.length; if (size > max) throw new UserError('This is too large to send', 413); parts.push(p); }
  let v; try { v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw new UserError('bad json'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new UserError('bad json');
  return v;
}

// Trust the bytes, not the name or type the page sends.
function imageType(b) {
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'gif';
  return null;
}
// Images go to Claude directly; any other file is saved and Claude opens it with its own reader.
function saveUploads(list) {
  if (!Array.isArray(list)) return { images: [], files: [] };
  if (list.length > 10) throw new UserError('Up to 10 files in one message');
  const ready = list.map((f) => {
    const b = Buffer.from(String(f?.data || ''), 'base64'); const name = store.safeName(f?.name); const type = imageType(b);
    if (!b.length) throw new UserError(`${name} is empty`);
    if (type && b.length > 5e6) throw new UserError(`${name}: images can be up to 5 MB`);
    return { name, b, image: !!type, file: `${store.newId()}.${type || /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() || 'txt'}` };
  });
  for (const f of ready) fs.writeFileSync(path.join(store.FILES, f.file), f.b, { mode: 0o600 });
  return { images: ready.filter((f) => f.image).map((f) => f.file), files: ready.filter((f) => !f.image).map(({ name, file }) => ({ name, file })) };
}
async function message(req) {
  const b = await body(req); const text = String(b.text || '').trim().slice(0, 100000);
  if (!store.team().some((m) => m.id === b.agent)) throw new UserError('No such member', 404);
  if (!text && !b.files?.length) throw new UserError('The message is empty');
  return { b, text };
}

const routes = {
  'GET /api/start': () => ({ team: store.team(), models: store.MODELS, efforts: store.EFFORTS, projects: store.projects(), skills: store.skills(), chats: [...chats.values()].map(view), working: runner.working(), limits: runner.limits.windows }),
  'GET /api/projects': () => store.projects(),
  'GET /api/files': (req) => store.projectFiles(new URL(req.url, ORIGIN).searchParams.get('project')),
  'POST /api/chats': async (req) => {
    const { b, text } = await message(req); const project = b.project ? String(b.project) : null;
    store.projectDir(project); runner.checkRoom(); const up = saveUploads(b.files);
    const c = { id: store.newId(), agent: b.agent, project, title: text.replace(/\s+/g, ' ').slice(0, 60) || b.files[0].name || 'Files', created: Date.now(), updated: Date.now(), threads: {} };
    chats.set(c.id, c); runner.send(c, b.agent, { text, ...up });
    return view(c);
  },
  'GET /api/chats/:id': (req, id) => { const c = getChat(id); return { ...view(c), events: store.readEvents(c), partial: runner.partials(c) }; },
  'POST /api/chats/:id/send': async (req, id) => { const c = getChat(id); const { b, text } = await message(req); runner.send(c, b.agent, { text, ...saveUploads(b.files) }); return {}; },
  'POST /api/chats/:id/stop': async (req, id) => { const b = await body(req, 1e4); runner.stop(getChat(id), String(b.agent)); return {}; },
  'POST /api/chats/:id/answer': async (req, id) => { const b = await body(req, 1e5); runner.answer(getChat(id), String(b.id), b); return {}; },
  'PATCH /api/chats/:id': async (req, id) => {
    const b = await body(req, 1e4); const c = getChat(id);
    const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!title) throw new UserError('The name is empty');
    c.title = title; store.saveChats(); sse({ type: 'chat', chat: view(c) }); return {};
  },
  'POST /api/chats/:id/archive': async (req, id) => {
    const b = await body(req, 1e4); const c = chats.get(id); if (!c) throw new UserError('No such session', 404);
    if (runner.busy(c)) throw new UserError('Stop the session first');
    c.deleted = b.undo ? undefined : Date.now(); store.saveChats(); // hidden, not erased, so it can be undone
    sse({ type: 'chat', chat: view(c) }); return {};
  },
  'POST /api/chats/:id/delete': async (req, id) => {
    const c = chats.get(id); if (!c) throw new UserError('No such session', 404); if (runner.busy(c)) throw new UserError('Stop the session first');
    await store.deleteChat(c); sse({ type: 'gone', chat: id }); return {};
  },
  'POST /api/auto': async (req) => { store.setAuto((await body(req, 1e3)).on === true); sse({ type: 'team', team: store.team() }); return {}; },
  'PATCH /api/team/:id': async (req, id) => { store.updateMember(id, await body(req, 1e5)); const team = store.team(); sse({ type: 'team', team }); return {}; },
  'POST /api/team/:id/context': async (req, id) => { const b = await body(req); store.addContext(id, b.name, Buffer.from(String(b.data || ''), 'base64')); sse({ type: 'team', team: store.team() }); return {}; },
  'POST /api/team/:id/context/remove': async (req, id) => { const b = await body(req, 1e4); store.removeContext(id, String(b.name)); sse({ type: 'team', team: store.team() }); return {}; },
  'POST /api/skills/:id/remove': (req, id) => { store.removeSkill(id); sse({ type: 'team', team: store.team() }); sse({ type: 'skills', skills: store.skills() }); return {}; },
  'POST /api/skills': async (req) => { const id = store.saveSkill(null, await body(req, 1e5)); sse({ type: 'skills', skills: store.skills() }); return { id }; },
  'PATCH /api/skills/:id': async (req, id) => { store.saveSkill(id, await body(req, 1e5)); sse({ type: 'skills', skills: store.skills() }); return {}; },
  'POST /api/open': async (req) => {
    const b = await body(req, 1e4); const dir = store.projectDir(b.project ? String(b.project) : null);
    await new Promise((ok, no) => execFile(...(MAC ? ['/usr/bin/open', ['-a', 'Visual Studio Code', dir]] : ['code', [dir]]), (e) => (e ? no(new UserError('Could not open VS Code')) : ok())));
    return {};
  },
};
const table = Object.entries(routes).map(([k, fn]) => {
  const [method, p] = k.split(' ');
  return { method, re: new RegExp(`^${p.replace(':id', '([a-z0-9-]{1,64})')}$`), fn };
});

const reply = (res, status, data, extra) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...extra }); res.end(JSON.stringify(data)); };
const page = (res, status, text) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>AVENOR</title><p>${text}</p></html>`); };

const server = http.createServer(async (req, res) => {
  try {
    // A web page elsewhere must not reach this server, even by pointing its own domain at 127.0.0.1.
    if (req.headers.host !== `${HOST}:${PORT}`) return reply(res, 421, { error: 'wrong host' });
    const url = new URL(req.url, ORIGIN);
    if (url.pathname === '/health') return reply(res, 200, { app: 'avenor' });
    if (url.pathname === '/open') {
      if (!same(url.searchParams.get('k') || '', TOKEN)) return page(res, 403, 'This link is not valid. Run npm start and use the link it prints.');
      res.writeHead(302, { ...HEADERS, Location: '/', 'Set-Cookie': `avenor=${TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
      return res.end();
    }
    if (!same(cookie(req), TOKEN)) return url.pathname === '/' ? page(res, 401, 'Run npm start and use the link it prints.') : reply(res, 401, { error: 'Run npm start and use the link it prints' });
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && !(site === 'none' && req.method === 'GET')) return reply(res, 403, { error: 'cross-site' });
    if (req.method !== 'GET' && req.headers.origin !== ORIGIN) return reply(res, 403, { error: 'bad origin' });

    if (req.method === 'GET' && Object.hasOwn(ASSETS, url.pathname)) {
      const [file, type] = ASSETS[url.pathname];
      res.writeHead(200, { ...HEADERS, 'Content-Type': type }); return res.end(fs.readFileSync(file));
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' }); res.write(': ok\n\n');
      clients.add(res); res.on('close', () => clients.delete(res)); return;
    }
    const img = /^\/files\/([0-9a-f]{16}\.(png|jpeg|webp|gif))$/.exec(url.pathname);
    if (req.method === 'GET' && img) {
      const f = path.join(store.FILES, img[1]); if (!fs.existsSync(f)) return reply(res, 404, { error: 'not found' });
      res.writeHead(200, { ...HEADERS, 'Content-Type': `image/${img[2]}` }); return fs.createReadStream(f).pipe(res);
    }
    for (const r of table) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (m) return reply(res, 200, await r.fn(req, m[1]));
    }
    reply(res, 404, { error: 'not found' });
  } catch (err) {
    if (!(err instanceof UserError)) console.error(err);
    if (!res.headersSent) reply(res, err instanceof UserError ? err.status : 500, { error: err instanceof UserError ? err.message : 'Server error. Details are in the terminal, or in data/server.log' });
    else res.end();
  }
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `port ${PORT} is already in use` : e); process.exit(1); });
server.listen(PORT, HOST, () => { 
  console.log(`office ready on ${ORIGIN}`);
  if (!process.argv.includes('--open')) return;
  const link = `${ORIGIN}/open?k=${TOKEN}`; console.log(`\nOpen this link, it is your key to the office:\n${link}\n`);
  if (!runner.hasKey()) console.log('No ANTHROPIC_API_KEY found. In the app folder, copy .env.example to .env and add your key.');
  execFile(MAC ? '/usr/bin/open' : 'xdg-open', [link], () => {}); // no browser found: the link above is enough
});
const bye = () => { runner.stopAll(); setTimeout(() => process.exit(0), 300); };
process.on('SIGTERM', bye); process.on('SIGINT', bye);
process.on('unhandledRejection', (e) => console.error('unhandled', e));
