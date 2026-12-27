// Counting visits, POPIA-friendly, with the Apex Training counter (a small Cloudflare Worker at SITE.counter).
// Only the page (for example "w:12") and "first visit today / ever on this phone" are sent. No cookies, no names, no
// device ids; the counter does not store IP addresses. Members can switch counting off on the Privacy page, phones
// with Global Privacy Control switched on are never counted, and nothing is counted while testing on this computer.
import { SITE } from './config.js';

const NOCOUNT = 'apex.nocount';
const COUNTED = 'apex.counted'; // the last day this phone was counted (stays on the phone)
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };
const saDay = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

export const countingOn = () => !!SITE.counter;
const testing = () => /^(localhost|127\.|\[::1\])/.test(location.hostname);

// "#/w/12" → "w:12"; pages that are not worth counting → null
export function pageOf(path) {
  const p = String(path || '/').replace(/^#/, '');
  const m = p.match(/^\/([wet])\/(\d{1,9})(\/|$)/);
  if (m) return `${m[1]}:${m[2]}`;
  if (/^\/exercises\/goal\/[a-z-]{1,40}$/.test(p)) return 'exercises';
  if (/^\/workouts\/goal\/[a-z-]{1,40}$/.test(p)) return 'workouts';
  return { '/': 'home', '': 'home', '/week': 'week', '/classes': 'week', '/workouts': 'workouts', '/music': 'music', '/exercises': 'exercises',
    '/comments': 'comments', '/support': 'support', '/apparel': 'apparel', '/merch': 'apparel', '/progress': 'progress', '/privacy': 'privacy' }[p] || null;
}

export const countingOff = () => get(NOCOUNT) === '1' || navigator.globalPrivacyControl === true;
export function setCounting(on) { put(NOCOUNT, on ? null : '1'); }

export function countVisit(path) {
  const page = pageOf(path);
  if (!countingOn() || !page || countingOff() || testing()) return;
  const today = saDay();
  const last = get(COUNTED);
  const firstToday = last !== today && put(COUNTED, today);
  const body = JSON.stringify({ page, first_today: firstToday, first_ever: firstToday && !last });
  try {
    if (!navigator.sendBeacon?.(`${SITE.counter}/visit`, new Blob([body], { type: 'text/plain' }))) {
      fetch(`${SITE.counter}/visit`, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
    }
  } catch { /* counting must never get in the way */ }
}
