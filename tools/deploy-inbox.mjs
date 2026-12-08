// Puts the Apex Training inbox (worker/inbox.js) on Cloudflare's free plan, or updates it. Run once, and again
// after changing worker/inbox.js:
//
//   CLOUDFLARE_API_TOKEN=... node tools/deploy-inbox.mjs
//
// The token needs: Account Settings Read, Workers Scripts Edit and D1 Edit (Cloudflare dashboard → My Profile →
// API Tokens → Create Token → "Edit Cloudflare Workers" template, then add D1 Edit). If the token can see several
// Cloudflare accounts, set CLOUDFLARE_ACCOUNT_ID too. It prints the inbox address to put in site/js/config.js
// (`inbox`) and in the connect-src of site/index.html and site/admin.html.
// Request logs stay off (the default), so Cloudflare keeps no log of visitors' IP addresses for this inbox.
import fs from 'node:fs';
import { SITE } from '../site/js/config.js';

const NAME = 'apex-inbox';
const API = 'https://api.cloudflare.com/client/v4';
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) { console.error('Set CLOUDFLARE_API_TOKEN first.'); process.exit(1); }
const owner = SITE.repo.split('/')[0];
const origins = `https://${owner.toLowerCase()}.github.io`;

async function cf(method, path, body, raw = false) {
  const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body && !raw ? { 'content-type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!data.success) {
    const err = new Error(`${method} ${path}: ${res.status} ${(data.errors || []).map((e) => `${e.code} ${e.message}`).join('; ') || res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return data.result;
}

const accounts = await cf('GET', '/accounts');
const account = process.env.CLOUDFLARE_ACCOUNT_ID || (accounts.length === 1 ? accounts[0].id : null);
if (!account) { console.error(`This token sees ${accounts.length} accounts: set CLOUDFLARE_ACCOUNT_ID to one of ${accounts.map((a) => `${a.id} (${a.name})`).join(', ')}`); process.exit(1); }
const A = `/accounts/${account}`;

// the database (made once)
let db = (await cf('GET', `${A}/d1/database?name=${NAME}`)).find((d) => d.name === NAME);
if (!db) { db = await cf('POST', `${A}/d1/database`, { name: NAME }); console.log('Made the database.'); }
const dbId = db.uuid || db.id;

// the worker
const form = new FormData();
form.append('metadata', new Blob([JSON.stringify({
  main_module: 'inbox.js',
  compatibility_date: '2025-06-01',
  bindings: [
    { type: 'd1', name: 'DB', id: dbId },
    { type: 'plain_text', name: 'OWNER', text: owner },
    { type: 'plain_text', name: 'ORIGINS', text: origins },
  ],
})], { type: 'application/json' }));
form.append('inbox.js', new Blob([fs.readFileSync(new URL('../worker/inbox.js', import.meta.url))], { type: 'application/javascript+module' }), 'inbox.js');
await cf('PUT', `${A}/workers/scripts/${NAME}`, form, true);
console.log('Uploaded the inbox.');

// its address on workers.dev
let sub = await cf('GET', `${A}/workers/subdomain`).then((r) => r?.subdomain).catch(() => '');
if (!sub) {
  for (const name of [`${owner.toLowerCase()}`, `apex-training-${owner.toLowerCase()}`, `apex-training-${Date.now().toString(36)}`]) {
    try { sub = (await cf('PUT', `${A}/workers/subdomain`, { subdomain: name.replace(/[^a-z0-9-]/g, '-').slice(0, 63) })).subdomain; break; } catch { /* taken: try the next */ }
  }
}
await cf('POST', `${A}/workers/scripts/${NAME}/subdomain`, { enabled: true, previews_enabled: false });
const url = `https://${NAME}.${sub}.workers.dev`;
console.log(`\nThe inbox is at ${url}`);
for (let i = 0; i < 12; i++) {
  const ok = await fetch(url).then((r) => r.ok).catch(() => false);
  if (ok) { console.log('It answers. Put the address in site/js/config.js (inbox) and in connect-src of site/index.html and site/admin.html.'); break; }
  await new Promise((r) => setTimeout(r, 5000));
}
