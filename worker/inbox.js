// Apex Training inbox: a small Cloudflare Worker (free plan) with a D1 database.
// It receives two things from the members' app and shows them on the coach page:
//   1. Problem reports members send from "Report a problem".
//   2. Visit counts, kept POPIA-friendly: only "this page was opened on this day" and "first visit today on this
//      phone" are stored. No names, no IP addresses, no cookies, no device ids, nothing that can identify a person.
// Only the coach can read them: the coach page sends its GitHub key, which is checked with GitHub (never stored).
//
// Bindings (see tools/deploy-inbox.mjs): DB (D1), OWNER (GitHub user allowed to read), ORIGINS (comma-separated
// sites allowed to send), GITHUB_API (optional, for tests).

const PAGE = /^(home|week|workouts|music|exercises|comments|support|progress|report|privacy|[wet]:\d{1,9})$/;
const KINDS = ['demo', 'workout', 'app', 'other'];
const MAX_REPORTS_PER_DAY = 200;  // a cap, so a flood of junk cannot fill the database
const KEEP_REPORT_DAYS = 365;     // reports are deleted after a year (POPIA: keep no longer than needed)

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS views (day TEXT NOT NULL, page TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, page))',
  'CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, visitors INTEGER NOT NULL DEFAULT 0, new_visitors INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, page TEXT NOT NULL, device TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'new\')',
];
const ready = new WeakMap(); // tables are made once per database, on the first request
function setup(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; }));
  return ready.get(db);
}

// South African date (UTC+2, no daylight saving)
const saDay = (ms = Date.now()) => new Date(ms + 2 * 3600e3).toISOString().slice(0, 10);
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);

function cors(req, env) {
  const origin = req.headers.get('origin') || '';
  const allowed = String(env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : '';
}
function reply(status, body, origin) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'origin' };
  if (origin) Object.assign(headers, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' });
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}
async function readJson(req, max = 8000) {
  const text = await req.text();
  if (text.length > max) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

// The coach's GitHub key unlocks the reports. GitHub says whose key it is; the answer is remembered for 10 minutes
// as a SHA-256 of the key, so the key itself is never kept.
const coachCache = new Map();
async function isCoach(req, env) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!key || key.length > 300) return false;
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hit = coachCache.get(hash);
  if (hit && hit.until > Date.now()) return hit.ok;
  const res = await fetch(`${env.GITHUB_API || 'https://api.github.com'}/user`, { headers: { authorization: `Bearer ${key}`, accept: 'application/vnd.github+json', 'user-agent': 'apex-training-inbox' } });
  const ok = res.ok && String((await res.json()).login || '').toLowerCase() === String(env.OWNER || '').toLowerCase();
  if (coachCache.size > 100) coachCache.clear();
  coachCache.set(hash, { ok, until: Date.now() + (res.ok || res.status === 401 ? 600e3 : 0) });
  return ok;
}

async function visit(req, env) {
  const v = await readJson(req, 500);
  if (!v || !PAGE.test(String(v.page))) return 400;
  const day = saDay();
  const db = env.DB;
  const steps = [db.prepare('INSERT INTO views (day, page, n) VALUES (?, ?, 1) ON CONFLICT (day, page) DO UPDATE SET n = n + 1').bind(day, v.page)];
  if (v.first_today === true) {
    const fresh = v.first_ever === true ? 1 : 0;
    steps.push(db.prepare('INSERT INTO days (day, visitors, new_visitors) VALUES (?, 1, ?) ON CONFLICT (day) DO UPDATE SET visitors = visitors + 1, new_visitors = new_visitors + ?').bind(day, fresh, fresh));
  }
  await db.batch(steps);
  return 204;
}

async function report(req, env) {
  const r = await readJson(req);
  if (!r) return [400, { error: 'That report could not be read.' }];
  if (r.website) return [204]; // the hidden field only robots fill in
  const message = clip(r.message, 2000);
  if (message.length < 3) return [400, { error: 'Please say what is not working.' }];
  const page = clip(r.page, 120);
  const db = env.DB;
  const today = await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE created_at >= ?').bind(`${saDay()}T00:00:00+02:00`).first();
  if ((today?.n || 0) >= MAX_REPORTS_PER_DAY) return [429, { error: 'Too many reports today. Please try again tomorrow.' }];
  const created = `${saDay()}T${new Date(Date.now() + 2 * 3600e3).toISOString().slice(11, 19)}+02:00`;
  await db.batch([
    db.prepare('INSERT INTO reports (created_at, kind, message, page, device) VALUES (?, ?, ?, ?, ?)')
      .bind(created, KINDS.includes(r.kind) ? r.kind : 'other', message, PAGE.test(page) ? page : '', clip(r.device, 80)),
    db.prepare('DELETE FROM reports WHERE created_at < ?').bind(`${saDay(Date.now() - KEEP_REPORT_DAYS * 86400e3)}T00:00:00+02:00`),
  ]);
  return [201, { ok: true }];
}

async function summary(env) {
  const db = env.DB;
  const since = (d) => saDay(Date.now() - d * 86400e3);
  const [reports, days, top] = await Promise.all([
    db.prepare("SELECT * FROM reports ORDER BY status = 'new' DESC, id DESC LIMIT 300").all(),
    db.prepare('SELECT d.day, d.visitors, d.new_visitors, (SELECT SUM(n) FROM views v WHERE v.day = d.day) AS views FROM days d WHERE d.day >= ? ORDER BY d.day DESC').bind(since(89)).all(),
    db.prepare('SELECT page, SUM(n) AS views FROM views WHERE day >= ? GROUP BY page ORDER BY views DESC, page LIMIT 200').bind(since(29)).all(),
  ]);
  return { today: saDay(), reports: reports.results, days: days.results, pages: top.results };
}

export default {
  async fetch(req, env) {
    const origin = cors(req, env);
    const { pathname } = new URL(req.url);
    if (req.method === 'OPTIONS') return reply(204, null, origin);
    try {
      await setup(env.DB);
      if (req.method === 'POST' && pathname === '/visit') { if (!origin) return reply(403, {}, ''); return reply(await visit(req, env), {}, origin); }
      if (req.method === 'POST' && pathname === '/report') {
        if (!origin) return reply(403, { error: 'Not allowed.' }, '');
        const [status, body] = await report(req, env);
        return reply(status, body || {}, origin);
      }
      if (pathname.startsWith('/coach/')) {
        if (!(await isCoach(req, env))) return reply(401, { error: 'Only the coach can see this.' }, origin);
        if (req.method === 'GET' && pathname === '/coach/summary') return reply(200, await summary(env), origin);
        const m = pathname.match(/^\/coach\/reports\/(\d+)$/);
        if (m && req.method === 'POST') {
          const b = await readJson(req, 200);
          if (!b || !['new', 'done'].includes(b.status)) return reply(400, { error: 'Bad status.' }, origin);
          await env.DB.prepare('UPDATE reports SET status = ? WHERE id = ?').bind(b.status, Number(m[1])).run();
          return reply(200, { ok: true }, origin);
        }
        if (m && req.method === 'DELETE') { await env.DB.prepare('DELETE FROM reports WHERE id = ?').bind(Number(m[1])).run(); return reply(200, { ok: true }, origin); }
      }
      if (req.method === 'GET' && pathname === '/') return reply(200, { ok: true, service: 'Apex Training inbox' }, origin);
      return reply(404, { error: 'Not found.' }, origin);
    } catch {
      return reply(500, { error: 'Something went wrong. Please try again.' }, origin);
    }
  },
};
