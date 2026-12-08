// The inbox (worker/inbox.js): problem reports and POPIA-friendly visit counts, run against a local database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import inbox from '../worker/inbox.js';
import { localD1 } from './d1-local.mjs';
import { fakeGitHub } from './fake-github.mjs';

const SITE = 'https://breezet88-pixel.github.io';
async function setup() {
  const gh = await fakeGitHub({ repo: 'breezet88-pixel/APEXTraining' });
  const env = { DB: localD1(), OWNER: 'breezet88-pixel', ORIGINS: SITE, GITHUB_API: gh.url };
  const call = async (method, path, body, headers = {}) => {
    const res = await inbox.fetch(new Request(`https://inbox.test${path}`, { method, headers: { origin: SITE, 'content-type': 'text/plain', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), body: res.status === 204 ? null : await res.json() };
  };
  const coach = (method, path, body) => call(method, path, body, { authorization: `Bearer ${gh.token}` });
  return { gh, env, call, coach };
}

test('inbox: a member reports a problem, the coach sees it, marks it fixed and deletes it', async () => {
  const { gh, call, coach } = await setup();
  try {
    const r = await call('POST', '/report', { kind: 'demo', message: '  The kettlebell swing video shows a squat \u0000 ', page: 'e:1', device: 'Android · Chrome' });
    assert.equal(r.status, 201);
    assert.equal(r.cors, SITE);
    let s = await coach('GET', '/coach/summary');
    assert.equal(s.status, 200);
    assert.equal(s.body.reports.length, 1);
    const rep = s.body.reports[0];
    assert.deepEqual({ kind: rep.kind, message: rep.message, page: rep.page, device: rep.device, status: rep.status }, { kind: 'demo', message: 'The kettlebell swing video shows a squat', page: 'e:1', device: 'Android · Chrome', status: 'new' });
    assert.match(rep.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+02:00$/);
    assert.equal((await coach('POST', `/coach/reports/${rep.id}`, { status: 'done' })).status, 200);
    s = await coach('GET', '/coach/summary');
    assert.equal(s.body.reports[0].status, 'done');
    await coach('DELETE', `/coach/reports/${rep.id}`);
    assert.equal((await coach('GET', '/coach/summary')).body.reports.length, 0);
  } finally { await gh.close(); }
});

test('inbox: bad reports are refused, robots are ignored, other sites cannot send', async () => {
  const { gh, call, coach } = await setup();
  try {
    assert.equal((await call('POST', '/report', { message: ' ' })).status, 400);
    assert.match((await call('POST', '/report', { message: '' })).body.error, /say what is not working/);
    assert.equal((await call('POST', '/report', { message: 'buy now', website: 'spam.example' })).status, 204);
    assert.equal((await call('POST', '/report', { message: 'x'.repeat(9000) })).status, 400); // too big to read
    assert.equal((await call('POST', '/report', { message: 'hello there' }, { origin: 'https://evil.example' })).status, 403);
    const odd = await call('POST', '/report', { kind: 'nonsense', message: 'odd one', page: '<script>' });
    assert.equal(odd.status, 201);
    const [rep] = (await coach('GET', '/coach/summary')).body.reports;
    assert.deepEqual([rep.kind, rep.page], ['other', '']);
  } finally { await gh.close(); }
});

test('inbox: only the coach can read reports and counts', async () => {
  const { gh, call } = await setup();
  try {
    assert.equal((await call('GET', '/coach/summary')).status, 401);
    assert.equal((await call('GET', '/coach/summary', undefined, { authorization: 'Bearer wrong' })).status, 401);
    // someone else's GitHub key: GitHub says it belongs to another account
    const other = await fakeGitHub({ repo: 'someone-else/repo', token: 'someone-elses-key' });
    const env2 = { DB: localD1(), OWNER: 'breezet88-pixel', ORIGINS: SITE, GITHUB_API: other.url };
    const res = await inbox.fetch(new Request('https://inbox.test/coach/summary', { headers: { origin: SITE, authorization: `Bearer ${other.token}` } }), env2).finally(() => other.close());
    assert.equal(res.status, 401);
    assert.equal((await call('DELETE', '/coach/reports/1')).status, 401);
  } finally { await gh.close(); }
});

test('inbox: visits are counted per page and day, with nothing that identifies a person', async () => {
  const { gh, env, call, coach } = await setup();
  try {
    // three phones: one new today, two back again; one opens three pages
    assert.equal((await call('POST', '/visit', { page: 'home', first_today: true, first_ever: true })).status, 204);
    await call('POST', '/visit', { page: 'w:12', first_today: false });
    await call('POST', '/visit', { page: 'e:5', first_today: false });
    await call('POST', '/visit', { page: 'home', first_today: true });
    await call('POST', '/visit', { page: 'w:12', first_today: true });
    assert.equal((await call('POST', '/visit', { page: '/etc/passwd' })).status, 400);
    assert.equal((await call('POST', '/visit', { page: 'home' }, { origin: 'https://evil.example' })).status, 403);
    const s = (await coach('GET', '/coach/summary')).body;
    assert.deepEqual(s.days, [{ day: s.today, visitors: 3, new_visitors: 1, views: 5 }]);
    assert.deepEqual(s.pages, [{ page: 'home', views: 2 }, { page: 'w:12', views: 2 }, { page: 'e:5', views: 1 }]);
    // what is stored: only pages, days and numbers
    const cols = (t) => env.DB.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().then((r) => r.results.map((x) => x.name));
    assert.deepEqual(await cols('views'), ['day', 'page', 'n']);
    assert.deepEqual(await cols('days'), ['day', 'visitors', 'new_visitors']);
  } finally { await gh.close(); }
});

test('inbox: the members app may send without a preflight, the coach page with one', async () => {
  const { gh, call } = await setup();
  try {
    const pre = await call('OPTIONS', '/coach/summary', undefined, { 'access-control-request-headers': 'authorization' });
    assert.equal(pre.status, 204);
    assert.equal(pre.cors, SITE);
  } finally { await gh.close(); }
});

test('inbox: at most 200 reports a day', async () => {
  const { gh, call } = await setup();
  try {
    for (let i = 0; i < 200; i++) assert.equal((await call('POST', '/report', { message: `report ${i}` })).status, 201);
    const r = await call('POST', '/report', { message: 'one more' });
    assert.equal(r.status, 429);
    assert.match(r.body.error, /tomorrow/);
  } finally { await gh.close(); }
});
