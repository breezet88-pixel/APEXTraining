// Small helpers shared by the member app and the coach page. No framework, no dependencies.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// Replace a container's content, skipping optional parts that are switched off (null/false).
export const fill = (el, ...nodes) => el.replaceChildren(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false));

export function restLabel(sec) {
  if (sec === null || sec === undefined || sec === '') return '';
  return sec >= 60 && sec % 60 === 0 ? `${sec / 60} min rest` : `${sec}s rest`;
}

export function todayIn(timezone, date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function metaLine(w) {
  const n = w.exercises?.length ?? 0;
  return [w.level, w.duration_min ? `${w.duration_min} min` : '', n ? `${n} exercise${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
}

// The exercise library, and workout exercises that link to it: a linked exercise shows the library's
// name, equipment, picture and movement description, plus the workout's own sets, reps, rest and notes.
export const libraryIndex = (lib) => new Map((lib?.exercises || []).map((x) => [x.id, x]));
export function resolveExercise(e, index) {
  const x = e.library_id ? index.get(e.library_id) : null;
  if (!x) return { ...e, movement: '', key_points: [] };
  // a variation keeps the coach's own name ("Sprawl with tuck jump") and borrows the library's demo
  return { ...e, name: e.name || x.name, variation: !!e.name && e.name !== x.name, equipment: x.equipment, image: x.image, summary: x.summary || '', movement: x.movement, key_points: x.key_points || [],
    muscles: e.muscles || x.muscles || '', benefit: x.benefit || '' };
}
// how to do the warm-up and the cool-down (the workout page and downloads)
export const STRETCH_HOW = {
  warm: ['🤸 Warm-up', 'About 5 min before you start. Do each move for 30 to 45 sec, easy at first, then a little bigger.'],
  cool: ['🧘 Cool-down', 'About 5 min after you finish. Hold each stretch for 30 sec, on both sides. Breathe slowly; it should not hurt.'],
};
const moves = (ids, index) => (ids || []).map((id) => index.get(id)).filter(Boolean)
  .map((x) => ({ id: x.id, name: x.name, image: x.image || '', summary: x.summary || '', muscles: x.muscles || '' }));
// warm-up and cool-down stretches come whole from the library, so a saved copy still has them offline
export const resolveWorkout = (w, index) => ({ ...w, exercises: w.exercises.map((e) => resolveExercise(e, index)),
  warmupMoves: moves(w.warmup, index), cooldownMoves: moves(w.cooldown, index) });

export function factsLine(e) {
  return [e.sets && e.reps ? `${e.sets} × ${e.reps}` : e.sets || e.reps, restLabel(e.rest_sec)].filter(Boolean).join(' · ');
}

// The date and time now in a time zone: { date: 'YYYY-MM-DD', time: 'HH:MM' }
export function nowIn(timezone, date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// Search the exercise library as you type: "swing", "kb swings", "push-ups", "shoulder press". Every word must start a
// word of the exercise (plurals and kb/db/bb are fine, and so are words run together: "pushups", "skierg"). Other
// names coaches use are searched too ("shoulder press" finds the overhead presses). An exact name comes first,
// then names starting with the search.
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const SHORT = { kb: 'kettlebell', db: 'dumbbell', bb: 'barbell', bw: 'bodyweight', med: 'medicine' };
const stem = (w) => (w.length > 3 && /ies$/.test(w) ? `${w.slice(0, -3)}y` : w.length > 3 && /(ch|sh|ss|x)es$/.test(w) ? w.slice(0, -2) : w.length > 2 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
// other names for exercises in the library: [what a coach may type, what the library calls it]
const ALSO_CALLED = [
  [/\b(?:shoulder|military)\s+press(?:es)?\b|\bohp\b/, 'overhead press'], [/\bmilitary\s+press(?:es)?\b/, 'shoulder press'], [/\bchest\s+press/, 'bench press'], [/\bbench\s+press/, 'chest press'],
  [/\bpress[\s-]?ups?\b/, 'push up'], [/\brdls?\b/, 'romanian deadlift'],
  [/\bjump(?:ing)?\s+lunges?\b|\blunge\s+jumps?\b/, 'split jump'], [/\bfarmer'?s?\s+(?:walks?|carry|carries)\b/, 'farmer carry'],
  [/\baround[\s-]the[\s-]worlds?\b/, 'halo'], [/\bbent\s+rows?\b/, 'bent over row'],
  [/\bside\s+squats?\s+on\s+(?:a|the)\s+step\b/, 'side step squat'],
];
function search(list, query) {
  const q = words(query).map((w) => SHORT[w] || stem(w));
  if (!q.length) return [];
  const joinedQ = q.join('');
  const out = [];
  for (const [i, x] of list.entries()) {
    const name = words(x.name).map(stem);
    const kit = words(x.equipment).map(stem);
    const joined = name.join('');
    const inName = q.every((w) => name.some((n) => n.startsWith(w)));
    const inAll = inName || q.every((w) => [...name, ...kit].some((n) => n.startsWith(w)));
    // words run together or split differently: "pushups" → Push-up, "ski erg" → SkiErg, "wood chop" → Dumbbell woodchop
    const runTogether = !inAll && joinedQ.length >= 5 && name.some((_, k) => name.slice(k).join('').startsWith(joinedQ));
    if (!inAll && !runTogether) continue;
    const full = name.join(' ');
    out.push({ x, rank: full === q.join(' ') || joined === joinedQ ? 0 : full.startsWith(q.join(' ')) ? 1 : inName || runTogether ? 2 : 3, i });
  }
  return out.sort((a, b) => a.rank - b.rank || a.i - b.i).map((r) => r.x);
}
export function searchLibrary(exercises, query, group = '') {
  const list = (exercises || []).filter((x) => !group || (x.equipment || 'Other') === group);
  if (!words(query).length) return list;
  const lower = String(query).toLowerCase();
  let found = search(list, query);
  const phrase = words(query).map((w) => SHORT[w] || stem(w)).join(' ');
  const named = found.some((x) => words(x.name).map(stem).join(' ').includes(phrase)); // an exercise is called this
  for (const [re, to] of ALSO_CALLED) {
    if (!re.test(lower)) continue;
    const also = search(list, lower.replace(re, to));
    // the whole search is another name ("press ups"): what it means comes first, then other matches
    if (!named && !lower.replace(re, '').trim()) found = [...also, ...found.filter((x) => !also.includes(x))];
    else for (const x of also) if (!found.includes(x)) found.push(x);
  }
  return found;
}
// Nothing found: exercises sharing a word with the search ("hollow hold" → Hollow rock), most words first
const COMMON = new Set(['exercise', 'the', 'and', 'with', 'for', 'single', 'arm', 'leg', 'side']);
export function closeMatches(exercises, query, group = '', max = 6) {
  const q = words(query).map((w) => SHORT[w] || stem(w)).filter((w) => w.length >= 3 && !COMMON.has(w) && !['kettlebell', 'dumbbell', 'barbell', 'bodyweight'].includes(w));
  if (!q.length) return [];
  const all = (exercises || []).map((x) => ({ x, name: words(x.name).map(stem) }));
  const has = (e, w) => e.name.some((n) => n.startsWith(w));
  // rarer words say more, and so does the first word typed ("hollow hold": Hollow rock before High plank hold)
  const weight = Object.fromEntries(q.map((w, k) => [w, (1 + 0.1 * (q.length - k)) / Math.max(1, all.filter((e) => has(e, w)).length)]));
  return all.filter((e) => !group || (e.x.equipment || 'Other') === group)
    .map((e, i) => ({ x: e.x, i, n: q.filter((w) => has(e, w)).reduce((a, w) => a + weight[w], 0) }))
    .filter((r) => r.n > 0).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, max).map((r) => r.x);
}

// Search Google for an exercise that is not in the library
export const googleUrl = (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} exercise how to`)}`;

// Shown on workouts, the class timer and downloads
export const HEALTH_NOTE = 'Train within your limits and stop if something hurts. If you have an injury or a health condition, are pregnant, or are new to exercise, check with your doctor first.';

// ↻ Refresh: a hard refresh. The service worker replaces every offline file with a fresh copy, the page's other
// files are fetched past the phone's own cache, and the page reloads.
// Workouts saved for offline use and pictures are kept. Offline it only reloads, so the offline copy stays.
export async function hardRefresh() {
  if (navigator.onLine !== false) {
    try {
      const sw = navigator.serviceWorker;
      const files = [...new Set([location.href.split('#')[0], ...performance.getEntriesByType('resource').map((r) => r.name)])]
        .filter((u) => u.startsWith(location.origin) && /\.(js|css|html|webmanifest)$|\/$/.test(new URL(u).pathname));
      await Promise.race([
        (async () => {
          const reg = await sw?.getRegistration();
          await reg?.update().catch(() => {});
          if (sw?.controller) {
            await new Promise((done) => {
              const onMsg = (e) => { if (e.data?.type === 'refreshed') { sw.removeEventListener('message', onMsg); done(); } };
              sw.addEventListener('message', onMsg);
              sw.controller.postMessage({ type: 'refresh' });
            });
          }
          await Promise.all(files.map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
        })(),
        new Promise((ok) => setTimeout(ok, 8000)), // never stuck on a weak signal
      ]);
    } catch { /* reload anyway */ }
  }
  location.reload();
}

// Move of the day: changes at 12am South African time (UTC+2, no daylight saving), the same move for everyone that day
const SA_DAY_MS = 86400e3, SA_OFFSET_MS = 2 * 3600e3;
export const saDay = (ms = Date.now()) => Math.floor((ms + SA_OFFSET_MS) / SA_DAY_MS);
export const moveIndex = (count, ms = Date.now()) => saDay(ms) % count;
// The move for a day, from the exercises with a demo. Each exercise gets a score for that day and the top one wins,
// so adding (or removing) other exercises during the day does not change it: the same move stays all day.
// Never the same move two days running.
const score = (day, id) => { let x = 2166136261; for (const c of `${day}:${id}`) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995) >>> 0; return x ^ (x >>> 15); };
const rank = (list, day) => [...list].sort((a, b) => score(day, b.id) - score(day, a.id) || a.id - b.id);
export function moveOfDay(list, ms = Date.now()) {
  if (!list.length) return null;
  const day = saDay(ms);
  const [first, second] = rank(list, day);
  return second && first.id === rank(list, day - 1)[0].id ? second : first;
}
export const msToSaMidnight = (ms = Date.now()) => SA_DAY_MS - ((ms + SA_OFFSET_MS) % SA_DAY_MS);
