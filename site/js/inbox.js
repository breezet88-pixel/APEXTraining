// The members' side of the Apex Training inbox (worker/inbox.js): "Report a problem", and counting visits.
// Visit counts are POPIA-friendly: only the page and "first visit today on this phone" are sent. No cookies, no
// names, no device ids; the inbox does not store IP addresses. Members can switch counting off on the Privacy page,
// and phones with Global Privacy Control switched on are never counted.
import { SITE } from './config.js';

const NOCOUNT = 'apex.nocount';
const COUNTED = 'apex.counted';    // the last day this phone was counted (stays on the phone)
const PENDING = 'apex.reports';    // reports written while offline, sent when back online
const SENT = 'apex.reports.sent';  // how many reports were sent today, to stop accidental floods
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };
const saDay = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

export const inboxOn = () => !!SITE.inbox;

// "#/w/12" → "w:12"; pages that are not worth counting → null
export function pageOf(path) {
  const p = String(path || '/').replace(/^#/, '');
  const m = p.match(/^\/([wet])\/(\d{1,9})(\/|$)/);
  if (m) return `${m[1]}:${m[2]}`;
  const name = { '/': 'home', '': 'home', '/week': 'week', '/classes': 'week', '/workouts': 'workouts', '/music': 'music', '/exercises': 'exercises',
    '/comments': 'comments', '/support': 'support', '/progress': 'progress', '/privacy': 'privacy' }[p];
  return name || (p.startsWith('/report') ? 'report' : null);
}

export const countingOff = () => get(NOCOUNT) === '1' || navigator.globalPrivacyControl === true;
export function setCounting(on) { put(NOCOUNT, on ? null : '1'); }

export function countVisit(path) {
  const page = pageOf(path);
  if (!inboxOn() || !page || countingOff()) return;
  const today = saDay();
  const last = get(COUNTED);
  const firstToday = last !== today && put(COUNTED, today);
  const body = JSON.stringify({ page, first_today: firstToday, first_ever: firstToday && !last });
  try {
    if (!navigator.sendBeacon?.(`${SITE.inbox}/visit`, new Blob([body], { type: 'text/plain' }))) {
      fetch(`${SITE.inbox}/visit`, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
    }
  } catch { /* counting must never get in the way */ }
}

// "Android · Chrome", "iPhone · Safari · installed app": helps fix app problems, does not identify anyone
export function deviceLabel(ua = navigator.userAgent) {
  const os = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows'
    : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : 'Other';
  const br = /samsungbrowser/i.test(ua) ? 'Samsung Internet' : /edg\//i.test(ua) ? 'Edge' : /opr\//i.test(ua) ? 'Opera' : /firefox|fxios/i.test(ua) ? 'Firefox'
    : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'Other browser';
  const app = typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? ' · installed app' : '';
  return `${os} · ${br}${app}`;
}

function sentToday() { const [d, n] = String(get(SENT) || '').split(' '); return d === saDay() ? Number(n) || 0 : 0; }

// Sends a report. Resolves to 'sent' or 'kept' (offline: kept on this phone and sent later); throws with a message.
export async function sendReport(report) {
  if (sentToday() >= 10) throw new Error('You have sent 10 reports today. Thank you! Please try again tomorrow.');
  const body = { kind: report.kind, message: report.message, page: report.page || '', device: deviceLabel(), website: report.website || '' };
  let res;
  try {
    res = await fetch(`${SITE.inbox}/report`, { method: 'POST', body: JSON.stringify(body), credentials: 'omit' });
  } catch {
    keep(body);
    return 'kept';
  }
  if (res.status >= 500) { keep(body); return 'kept'; }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not send. Please try again.');
  put(SENT, `${saDay()} ${sentToday() + 1}`);
  return 'sent';
}
function keep(body) {
  let list = [];
  try { list = JSON.parse(get(PENDING) || '[]'); } catch { /* start again */ }
  put(PENDING, JSON.stringify([...list, body].slice(-5)));
}
export function waitingReports() { try { return JSON.parse(get(PENDING) || '[]').length; } catch { return 0; } }

// Sends reports kept while offline
export async function sendWaiting() {
  if (!inboxOn() || !navigator.onLine) return;
  let list = [];
  try { list = JSON.parse(get(PENDING) || '[]'); } catch { put(PENDING, null); return; }
  const left = [];
  for (const body of list) {
    try {
      const res = await fetch(`${SITE.inbox}/report`, { method: 'POST', body: JSON.stringify(body), credentials: 'omit' });
      if (res.status >= 500) left.push(body);
    } catch { left.push(body); }
  }
  put(PENDING, left.length ? JSON.stringify(left) : null);
}
