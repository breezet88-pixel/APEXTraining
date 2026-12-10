// Apex Training member app. Free, no account needed: browse the Workout Library (the coach's own workouts, and
// workouts from the classes the coach runs),
// download or save any workout for offline use, look up exercises, and read and post comments.
// Display only: the content comes from the data files the coach publishes.
import { SITE } from './config.js';
import { hardRefresh, h, fill, metaLine, libraryIndex, resolveWorkout, nowIn, searchLibrary, closeMatches, HEALTH_NOTE } from './common.js';
import { buildWorkoutPage, buildWorkoutsPage, fileName, manyFileName } from './download.js';
import { typeInfo, classesOn, addDays, weekdayOf, sameClass } from './classes.js';
import { buildSegments, timerSummary, totalSeconds, secLabel, spokenFor, spokenParts, blockName, halfwayAt, timerName } from './timer.js';
import { voiceKey } from './voice.js';
import { kitOf, noKit } from './kit.js';
import { workoutPlan, exerciseFacts, noteLines } from './plan.js';
import { readLog, writeLog, addEntry, removeEntry, stats, bests, history, exKey, kgOf, backupFile, mergeBackup, saToday, percentsIn, bestMax, setMax, removeMax, roundKg } from './progress.js';
import { inboxOn, countVisit, countingOff, setCounting, sendReport, sendWaiting, waitingReports, pageOf } from './inbox.js';

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const show = (...nodes) => fill(app, ...nodes);
const SAVED_KEY = 'apex.saved'; // workouts saved on this device: { id: workout }
const PIC_CACHE = 'apex-saved-v1';

let data = null; // { workouts: [...published, library exercises and class type filled in], settings, library, index }

// ---------- data ----------
async function getJson(name) {
  const res = await fetch(`data/${name}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${name}`);
  return res.json();
}

async function loadData() {
  try {
    const [w, st, lib, cls, voice] = await Promise.all([getJson('workouts.json'), getJson('settings.json'),
      getJson('exercises.json').catch(() => ({ exercises: [] })), getJson('classes.json').catch(() => ({ types: [] })),
      getJson('voice.json').catch(() => ({ clips: {} }))]); // the coach's recorded voice (optional)
    const index = libraryIndex(lib);
    // "about": the coach's short description of the class type (Grid, Hyrox…), kept with the workout so it also works offline
    const withAbout = (x) => ({ ...x, about: typeInfo(cls, x.category)?.description || '' });
    data = { workouts: (w.workouts || []).filter((x) => x.published).map((x) => withAbout(resolveWorkout({ ...x, kind: x.kind || (x.club || x.time ? 'class' : 'own') }, index))), settings: st, library: lib, index, classes: cls, voice: voice && typeof voice.clips === 'object' && !Array.isArray(voice.clips) ? voice : { clips: {} } };
    return true;
  } catch { return false; }
}

const byId = (id) => data?.workouts.find((w) => w.id === id) || savedAll()[id] || null;

// ---------- small bits ----------
function setBanner(msg) { banner.textContent = msg || ''; banner.hidden = !msg; }
// "New" workouts: the phone remembers which workouts it has seen (nothing is sent anywhere). On the first visit
// everything counts as seen, so a new member is not shown every workout as new.
const SEEN_KEY = 'apex.seen';
function seenIds() {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY)); return Array.isArray(v) ? new Set(v.map(Number)) : null; } catch { return null; }
}
function markSeen(ids) {
  const s = seenIds() || new Set();
  for (const id of ids) { s.delete(id); s.add(id); }
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-500))); } catch { /* private window: no badge */ }
}
function newIds() {
  if (!data?.workouts) return new Set();
  const seen = seenIds();
  if (!seen) { markSeen(data.workouts.map((w) => w.id)); return new Set(); }
  return new Set(data.workouts.filter((w) => !seen.has(w.id)).map((w) => w.id));
}
function drawNewBadge() {
  const tab = document.getElementById('tab-workouts');
  const n = newIds().size;
  let b = tab.querySelector('.badge');
  if (!n) { b?.remove(); tab.removeAttribute('aria-description'); return; }
  if (!b) { b = h('span', { class: 'badge', 'aria-hidden': 'true' }); tab.append(b); }
  b.textContent = n > 9 ? '9+' : String(n);
  tab.setAttribute('aria-description', `${n} new workout${n === 1 ? '' : 's'}`);
}

function setTab(name) {
  document.getElementById('tab-comments').hidden = !commentsOpen(); // no comment links yet: no Comments tab
  drawNewBadge();
  for (const t of ['home', 'classes', 'workouts', 'exercises', 'progress', 'comments']) {
    const a = document.getElementById(`tab-${t}`);
    a.classList.toggle('on', t === name);
    if (t === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

// "Thu 20 Nov 2026 · 06:00 · Virgin Active Sandton"
export function niceDate(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${iso}T00:00:00Z`));
}
const firstName = () => SITE.coach.split(' ')[0]; // "Breeze"
const classLine = (w) => [niceDate(w.date), w.time, w.club].filter(Boolean).join(' · ');
const googleUrl = (q) => `https://www.google.com/search?q=${encodeURIComponent(`${q} exercise how to`)}`;
const googleLink = (q, label) => h('a', { href: googleUrl(q), target: '_blank', rel: 'noopener noreferrer' }, label || `Search Google for “${q}”`);
// The three parts of Classes: the weekly timetable, the workouts uploaded after each class, and their playlists.
function classNav(active) {
  return h('nav', { class: 'seg', 'aria-label': 'Classes' }, [['week', 'See all classes'], ['music', '🎵 Playlists']]
    .map(([k, label]) => h('a', { href: `#/${k}`, class: k === active ? 'on' : '', 'aria-current': k === active ? 'page' : null }, label)));
}
const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '') || b.id - a.id;

// "🧰 No equipment" or "🧰 Dumbbells, a kettlebell"
function kitLine(w) {
  const list = kitOf(w);
  if (noKit(list)) return '🧰 No equipment needed';
  const items = list.filter((k) => k.item !== 'A mat' && k.item !== 'Water and a towel').map((k, i) => { const t = k.item.replace(/^an? /i, ''); return i ? t.charAt(0).toLowerCase() + t.slice(1) : t.charAt(0).toUpperCase() + t.slice(1); });
  return `🧰 ${items.join(', ')}`;
}
// What you need, and what to use if you don't have it
function kitView(w) {
  const list = kitOf(w);
  return h('section', { class: 'kit' },
    h('h2', {}, '🧰 What you need'),
    noKit(list) ? h('p', { class: 'okline' }, 'No equipment needed: you can do this one anywhere.') : null,
    h('ul', { class: 'kit-list' }, list.map((k) => h('li', {}, h('strong', {}, k.item), k.instead ? h('span', { class: 'sub' }, k.instead) : null))));
}
function card(w) {
  const cover = w.exercises.find((e) => e.image)?.image || w.photos?.[0]?.image;
  return h('a', { class: 'card', href: `#/w/${w.id}` },
    cover ? h('img', { src: cover, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, '🏋️'),
    h('div', { class: 'card-body' },
      h('h3', {}, w.title),
      w.kind === 'class' && w.club ? h('p', { class: 'class-line' }, `From a class · ${w.club}`) : null, // the date is the group heading
      h('p', { class: 'muted' }, [w.category, metaLine(w)].filter(Boolean).join(' · ')),
      h('p', { class: 'card-kit' }, kitLine(w)),
      w.playlist?.length ? h('p', { class: 'card-music' }, '🎵 Playlist') : null));
}

function playlist(w) {
  if (!w.playlist?.length) return null;
  return h('section', { class: 'playlist' },
    h('h2', {}, '🎵 Playlist'),
    h('p', { class: 'muted note' }, 'Music for this workout, on YouTube.'),
    h('div', { class: 'music-list' }, w.playlist.map((p, i) => h('div', { class: 'music-item' }, h('a', { class: 'music-play', href: p.url, target: '_blank', rel: 'noopener noreferrer' },
      h('span', { class: 'music-dot', 'aria-hidden': 'true' }, '▶'),
      h('span', {}, h('strong', {}, p.title || (w.playlist.length > 1 ? `Playlist ${i + 1}` : 'Playlist')), h('span', { class: 'sub muted' }, 'Tap to play it on YouTube')))))));
}

// Short cues for doing an exercise correctly
const keyPointList = (list) => (list?.length ? h('ul', { class: 'key-points' }, list.map((k) => h('li', {}, k))) : null);

// Labelled facts in a grid ("Sets 4", "Reps 12", "Rest 60 sec"): easy to find what you are looking for
const kv = (pairs, cls = '') => (pairs.length ? h('dl', { class: `kv ${cls}`.trim() }, pairs.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null);

function exerciseCard(e) {
  return h('li', { class: 'ex' },
    h('h3', {}, e.library_id && data ? h('a', { href: `#/e/${e.library_id}` }, e.name) : e.name),
    kv(exerciseFacts(e), 'ex-facts'),
    e.image ? h('img', { src: e.image, alt: `How to do ${e.name}`, loading: 'lazy' }) : null,
    e.muscles ? h('p', {}, h('b', {}, 'Muscles: '), e.muscles) : null,
    e.equipment ? h('p', {}, h('b', {}, 'Equipment: '), e.equipment) : null,
    keyPointList(e.key_points),
    e.movement ? h('details', { class: 'how' }, h('summary', {}, 'Full description'), h('p', {}, e.movement)) : null,
    e.cues ? h('div', { class: 'cues' }, h('b', {}, 'Coach’s notes'), h('ul', {}, noteLines(e.cues).map((l) => h('li', {}, l)))) : null,
    lastTimeLine(e),
    percentLine(e),
    !e.library_id && e.name ? h('p', { class: 'muted note' }, 'Not sure how? ', googleLink(e.name, 'Look it up on Google')) : null);
}

// The workout block by block: each block's timing, then its exercises
function planView(w, plan) {
  const cards = (idx) => h('ul', { class: 'exercises' }, idx.map((i) => exerciseCard(w.exercises[i])));
  return h('div', { class: 'plan' },
    plan.blocks.map((b) => (b.kind === 'rest'
      ? h('section', { class: 'block-sec rest' }, h('h2', {}, '⏸ ', b.heading), kv(b.facts, 'block-facts'))
      : h('section', { class: 'block-sec' },
        h('h2', {}, b.heading),
        kv(b.facts, 'block-facts'),
        b.how ? h('p', { class: 'block-how' }, b.how) : null,
        b.exercises.length ? cards(b.exercises)
          : b.notes?.length ? h('ul', { class: 'note-lines block-notes' }, b.notes.map((l) => h('li', {}, l)))
            : h('p', { class: 'muted' }, 'See the coach’s notes for this block.')))),
    plan.others.length ? h('section', { class: 'block-sec' }, plan.blocks.length ? h('h2', {}, 'Other exercises') : h('h2', {}, 'Exercises'), cards(plan.others)) : null);
}

// The coach's own write-up, one line each (folded away when the blocks already show it)
function notesView(w, plan) {
  const lines = noteLines(w.description);
  if (!lines.length) return null;
  const list = h('ul', { class: 'note-lines' }, lines.map((l) => h('li', {}, l)));
  return plan.blocks.length
    ? h('details', { class: 'coach-notes' }, h('summary', {}, '📝 Coach’s notes (as written)'), list)
    : h('section', { class: 'coach-notes' }, h('h2', {}, '📝 Coach’s notes'), list);
}

// ---------- any workout: download, or save for offline use (free, no account) ----------
function savedAll() { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') || {}; } catch { return {}; } }
const isSaved = (id) => !!savedAll()[id];

async function saveOffline(w) {
  if ('caches' in window) {
    const cache = await caches.open(PIC_CACHE);
    await Promise.all([...w.exercises.map((e) => e.image), w.timer?.image, ...(w.photos || []).map((p) => p.image)].filter(Boolean).map((p) => cache.add(p).catch(() => {})));
  }
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ ...savedAll(), [w.id]: w })); }
  catch { throw new Error('Your browser would not let us save on this device.'); }
}

function removeSaved(w) {
  const all = savedAll();
  delete all[w.id];
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
}

const fetchPicture = async (path) => {
  const res = await fetch(path);
  return res.ok ? toDataUrl(await res.blob()) : null;
};
// one workout, or several in one file (phones block a burst of separate downloads)
async function download(list) {
  list = Array.isArray(list) ? list : [list];
  const page = list.length === 1 ? await buildWorkoutPage(list[0], SITE.name, fetchPicture) : await buildWorkoutsPage(list, SITE.name, fetchPicture);
  const url = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
  const a = h('a', { href: url, download: list.length === 1 ? fileName(list[0]) : manyFileName(list.length, nowIn(SITE.timezone).date) });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function workoutActions(w) {
  const status = h('p', { class: 'muted', role: 'status' });
  const dl = h('button', { class: 'btn', onclick: async (e) => {
    e.target.disabled = true;
    status.textContent = 'Preparing your download…';
    try { await download(w); status.textContent = 'Downloaded. Open the file on any device, or print it to PDF.'; }
    catch { status.textContent = 'Could not download. Check your connection and try again.'; }
    e.target.disabled = false;
  } }, 'Download workout');
  const save = h('button', { class: 'btn ghost' });
  const paint = () => { save.textContent = isSaved(w.id) ? '✓ Saved for offline (tap to remove)' : 'Save for offline use'; };
  paint();
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      if (isSaved(w.id)) { removeSaved(w); status.textContent = 'Removed from this device.'; }
      else { await saveOffline(w); status.textContent = 'Saved. This workout now opens without internet.'; }
    } catch (err) { status.textContent = err.message; }
    save.disabled = false;
    paint();
  });
  return h('div', {}, h('div', { class: 'actions' }, dl, save), status);
}

// ---------- comments: GitHub Discussions shown with giscus ----------
const commentsOn = () => !!data?.settings?.comments?.enabled;

// One comment thread (a GitHub Discussion), named by `term`: "workout-<id>" or "member-comments".
function commentThread(term) {
  const c = data.settings.comments;
  const box = h('div', { class: 'giscus' });
  const s = document.createElement('script');
  Object.entries({
    src: 'https://giscus.app/client.js', 'data-repo': SITE.repo, 'data-repo-id': c.repo_id, 'data-category': c.category,
    'data-category-id': c.category_id, 'data-mapping': 'specific', 'data-term': term, 'data-strict': '1',
    'data-reactions-enabled': '1', 'data-emit-metadata': '0', 'data-input-position': 'top', 'data-theme': 'preferred_color_scheme',
    'data-lang': 'en', 'data-loading': 'lazy', crossorigin: 'anonymous',
  }).forEach(([k, v]) => s.setAttribute(k, v));
  s.async = true;
  return [box, s];
}

const postNote = () => h('p', { class: 'muted comments-note' }, 'Reading is open to everyone. To post, sign in with a free GitHub account.');

// Comments under one workout
function comments(w) {
  if (!commentsOn()) return null;
  return h('section', { class: 'reviews' }, h('h2', {}, 'Comments & reviews'), postNote(), commentThread(`workout-${w.id}`));
}

// Comments go to Breeze Kobola's social media: Facebook and Instagram (links set on the coach page)
// Until the coach adds a link, its button is not shown (and with neither link, nothing is).
const socialOn = () => { const s = data?.settings?.social || {}; return !!(s.facebook || s.instagram); };
const commentsOpen = () => socialOn() || commentsOn();
function socialButtons() {
  const s = data?.settings?.social || {};
  if (!socialOn()) return null;
  const btn = (url, cls, icon, label) => url
    ? h('a', { class: `btn social ${cls}`, href: url, target: '_blank', rel: 'noopener noreferrer' }, h('span', { 'aria-hidden': 'true' }, icon), ` ${label}`)
    : null;
  return h('div', { class: 'social-row' },
    btn(s.facebook, 'fb', 'f', 'Comment on Facebook'),
    btn(s.instagram, 'ig', '◎', 'Comment on Instagram'));
}
function commentsView() {
  setTab('comments');
  setBanner('');
  show(
    h('h1', {}, 'Comments'),
    commentsOpen() ? h('p', {}, `Share feedback, questions and your results with ${SITE.coach} on social media.`)
      : h('p', {}, 'Comments are not open yet. Something not working? Use “Report a problem” at the bottom of the page.'),
    socialButtons(),
    commentsOn() ? h('section', { class: 'reviews' }, postNote(), commentThread('member-comments')) : null);
}

function supportCard() {
  if (!donateOn()) return null;
  return h('div', { class: 'support-card' },
    h('p', {}, 'Apex Training is free. If it helps you, you can chip in. It is completely optional.'),
    h('a', { href: '#/support' }, `♥ Support Coach ${firstName()}`));
}

// ---------- views ----------
// Workouts grouped by date (newest day first); classes on the same day in time order.
function groupedByDay(workouts, show1 = card) {
  const days = new Map();
  for (const w of [...workouts].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.time || '').localeCompare(b.time || '') || a.id - b.id)) {
    const key = w.date || '';
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(w);
  }
  return [...days].map(([day, list]) => h('section', { class: 'day-group' },
    h('h2', { class: 'day-head' }, day ? niceDate(day) : 'No date', list.length > 1 ? h('span', { class: 'muted' }, ` · ${list.length} workouts`) : null),
    h('div', { class: 'grid' }, list.map(show1))));
}

// The Workout Library: every workout the coach has uploaded, newest first. Redo one, or download one or as many as you like.
const picked = new Set(); // workouts ticked for download (kept while you move around the app)
function listView() {
  setTab('workouts');
  setBanner('');
  const workouts = data.workouts;
  for (const id of [...picked]) if (!workouts.some((w) => w.id === id)) picked.delete(id);
  const fresh = newIds(); // marked "New" on this visit, then counted as seen
  markSeen(workouts.map((w) => w.id));
  drawNewBadge();
  let query = '';
  let from = ''; // '', 'own' or 'class'
  let type = '';
  let bare = false; // only workouts that need no equipment
  let shown = [];
  const box = h('div');
  const bar = h('div', { class: 'dl-bar', role: 'region', 'aria-label': 'Download workouts' });
  const status = h('p', { class: 'muted', role: 'status' });
  const kinds = new Set(workouts.map((w) => w.kind));
  const types = [...new Set(workouts.map((w) => w.category).filter(Boolean))].sort();
  const anyBare = workouts.some((w) => noKit(kitOf(w))) && workouts.some((w) => !noKit(kitOf(w)));
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Show' });
  const typeChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Workout type' });
  const chip = (value, on, label, pick) => h('button', { class: `chip${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => { pick(value); draw(); } }, label);
  const get = async (list, btn) => {
    if (btn) btn.disabled = true;
    status.textContent = list.length === 1 ? `Preparing “${list[0].title}”…` : `Preparing ${list.length} workouts in one file…`;
    try {
      await download(list);
      status.textContent = list.length === 1 ? `Downloaded “${list[0].title}”. Open the file on any device, or print it to PDF.`
        : `Downloaded ${list.length} workouts in one file. Open it on any device, or print it to PDF.`;
    } catch { status.textContent = 'Could not download. Check your connection and try again.'; }
    if (btn) btn.disabled = false;
  };
  const drawBar = () => {
    const list = workouts.filter((w) => picked.has(w.id)).sort(byDate);
    const allShown = shown.length && shown.every((w) => picked.has(w.id));
    fill(bar,
      h('p', { class: 'dl-count' }, list.length ? `${list.length} workout${list.length === 1 ? '' : 's'} selected` : 'Tick “Select” on the workouts you want, then download them together.'),
      h('div', { class: 'actions' },
        list.length ? h('button', { class: 'btn', type: 'button', onclick: (e) => get(list, e.currentTarget) }, `⬇ Download ${list.length === 1 ? '1 workout' : `${list.length} workouts`}`) : null,
        shown.length && !allShown ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { shown.forEach((w) => picked.add(w.id)); draw(); } }, `Select all ${shown.length}`) : null,
        list.length ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { picked.clear(); draw(); } }, 'Clear') : null));
  };
  const pickCard = (w) => h('div', { class: `pick-card${picked.has(w.id) ? ' picked' : ''}` },
    fresh.has(w.id) ? h('span', { class: 'new-pill' }, 'New') : null,
    card(w),
    h('div', { class: 'pick-row' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: picked.has(w.id), 'aria-label': `Select ${w.title}`,
        onchange: (e) => { if (e.target.checked) picked.add(w.id); else picked.delete(w.id); e.target.closest('.pick-card').classList.toggle('picked', e.target.checked); drawBar(); } }), ' Select'),
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Download ${w.title}`, onclick: (e) => get([w], e.currentTarget) }, '⬇ Download')));
  const draw = () => {
    const q = query.toLowerCase();
    shown = workouts.filter((w) => (!from || w.kind === from) && (!type || w.category === type) && (!bare || noKit(kitOf(w)))
      && (!q || [w.title, w.category, w.level, w.description, w.club, niceDate(w.date), ...w.exercises.map((e) => e.name), ...kitOf(w).map((k) => k.item)].join(' ').toLowerCase().includes(q)));
    fill(box, shown.length ? groupedByDay(shown, pickCard) : h('p', { class: 'muted pad' }, workouts.length ? 'No workouts match.' : `No workouts yet. ${SITE.coach} adds new workouts regularly.`));
    fill(chips, kinds.size > 1 ? [['', 'All workouts'], ['own', `${firstName()}’s workouts`], ['class', 'From classes']].map(([v, label]) => chip(v, v === from, label, (x) => { from = x; })) : null,
      anyBare ? chip(true, bare, '🧰 No equipment', () => { bare = !bare; }) : null);
    fill(typeChips, ['', ...types].map((c) => chip(c, c === type, c || 'All types', (v) => { type = v; })));
    drawBar();
  };
  show(
    h('h1', {}, 'Workouts'),
    fresh.size ? h('p', { class: 'okline' }, `${fresh.size} new workout${fresh.size === 1 ? '' : 's'} since your last visit.`) : null,
    h('p', { class: 'muted' }, `Every workout ${SITE.coach} has put up, newest first. They are for everyone: at home, outdoors or at any gym. Tap one to do it, or download one or as many as you like: each download opens on any device without internet and can be printed.`),
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', placeholder: 'Search by name, type, exercise or equipment', 'aria-label': 'Search workouts', oninput: (e) => { query = e.target.value; draw(); } }),
      kinds.size > 1 || anyBare ? chips : null,
      types.length > 1 ? typeChips : null),
    box,
    workouts.length ? bar : null,
    status,
    supportCard());
  draw();
}

// Offline: the workouts saved on this device
function offlineView() {
  setTab('workouts');
  const saved = Object.values(savedAll());
  setBanner('You are offline. Showing the workouts saved on this device.');
  show(h('h1', {}, 'Saved workouts'),
    saved.length ? groupedByDay(saved) : h('p', { class: 'muted' }, 'Nothing is saved on this device yet. When you are online, open a workout and tap “Save for offline use”.'));
}

function detailView(id, openLog = false) {
  setTab('workouts');
  const w = byId(id);
  if (w && data?.workouts && seenIds()) { markSeen([w.id]); drawNewBadge(); }
  setBanner(!data && w ? 'You are offline. Showing your saved copy.' : '');
  if (!w) { show(h('p', { class: 'pad' }, 'This workout is not available.'), h('a', { class: 'pad', href: '#/workouts' }, '← Workouts')); return; }
  const plan = workoutPlan(w);
  show(
    h('a', { class: 'back', href: '#/workouts' }, '← Workouts'),
    h('article', { class: 'detail' },
      h('h1', {}, w.title),
      w.kind === 'class'
        ? h('p', { class: 'class-line' }, `From ${firstName()}’s class`, w.club ? ` at ${w.club}` : '', w.date ? `, ${niceDate(w.date)}` : '', w.time ? ` · ${w.time}` : '', '. ', h('a', { href: '#/week' }, 'See the classes'))
        : h('p', { class: 'class-line' }, `By ${SITE.coach}`, w.date ? ` · ${niceDate(w.date)}` : ''),
      h('section', { class: 'glance' }, h('h2', {}, 'At a glance'), kv(plan.glance, 'glance-facts')),
      kitView(w),
      timerPanel(w),
      workoutActions(w),
      w.about ? h('p', { class: 'about' }, h('b', {}, `About ${w.category}: `), w.about) : null,
      notesView(w, plan),
      h('p', { class: 'health-note' }, '⚕️ ', HEALTH_NOTE),
      planView(w, plan),
      photoGallery(w),
      playlist(w),
      logPanel(w, openLog),
      socialOn() ? h('section', { class: 'comment-on' }, h('h2', {}, '💬 Comment on this workout'), socialButtons()) : null,
      data ? comments(w) : null,
      reportLink(`w:${w.id}`, 'Something wrong in this workout? Report it')));
  if (openLog) document.getElementById('log')?.scrollIntoView();
}

// ---------- home: what Apex Training is, at a glance ----------
// Kept short on purpose: one big next step, the music, one move to try, and three steps.
const STRIP = [1, 88, 74, 13, 40, 36, 12, 59, 84]; // pictures shown on the home screen
const today = () => new Date().toISOString().slice(0, 10);
function musicCard(m) {
  return h('a', { class: 'music-card', href: m.url, target: '_blank', rel: 'noopener noreferrer' },
    h('span', { class: 'music-icon', 'aria-hidden': 'true' }, '🎵'),
    h('span', {}, h('strong', {}, m.title || 'Today’s playlist'), h('span', { class: 'sub' }, 'Tap to play it on YouTube')));
}
function homeView() {
  setTab('home');
  setBanner('');
  const lib = (data.library.exercises || []).filter((x) => x.image);
  const strip = STRIP.map((id) => lib.find((x) => x.id === id)).filter(Boolean);
  const n = [...today()].reduce((a, c) => a + c.charCodeAt(0), 0);
  const move = lib.length ? lib[n % lib.length] : null; // a different move each day
  const latest = [...data.workouts].sort(byDate)[0];
  const music = data.settings.music;
  show(
    h('section', { class: 'home-hero' },
      // the Apex logo, exactly as supplied, merged into the red circle
      h('span', { class: 'hero-logo' }, h('img', { src: 'icons/apex-logo.jpg', alt: 'Apex by Breeze logo', width: 1000, height: 916 })),
      h('p', { class: 'kicker' }, 'Apex Training'),
      h('h1', {}, h('span', { class: 'hero-first' }, `${firstName()}’s workouts.`), h('span', { class: 'hl' }, 'Any time. Free.')),
      h('p', { class: 'hero-sub' }, 'For everyone: at home, outdoors or at any gym. Each workout has a timer, music, what you need and how to do every move.'),
      h('a', { class: 'btn hero-go', href: latest ? `#/w/${latest.id}` : '#/workouts' }, latest ? '▶  Start the latest workout' : 'See the workouts'),
      strip.length ? h('div', { class: 'strip', 'aria-label': 'Some of the moves' }, strip.map((x) =>
        h('a', { class: 'strip-card', href: `#/e/${x.id}` }, h('img', { src: x.image, alt: x.name, loading: 'lazy' })))) : null),
    music?.url ? musicCard(music) : null,
    move ? h('a', { class: 'move', href: `#/e/${move.id}` },
      h('img', { src: move.image, alt: '' }),
      h('span', {}, h('span', { class: 'kicker' }, 'Move of the day'), h('strong', {}, move.name), h('span', { class: 'sub' }, move.summary || 'Tap to see how to do it'))) : null,
    h('div', { class: 'home-steps' }, [
      ['1', 'Pick a workout', '#/workouts'],
      ['2', 'Press start', latest ? `#/w/${latest.id}` : '#/workouts'],
      ['3', 'Learn the moves', '#/exercises'],
    ].map(([num, label, href]) => h('a', { class: 'home-step', href }, h('span', { class: 'num', 'aria-hidden': 'true' }, num), h('span', {}, label)))),
    inPerson(),
    supportCard());
}

// A small note at the bottom of home: the coach also runs classes in person. The app is for everyone, so this stays low-key.
function inPerson() {
  const c = nextClass();
  const clubs = [...new Set((data.classes.weekly || []).map((x) => x.club).filter(Boolean))];
  if (!c && !clubs.length) return null;
  const where = clubs.length && clubs.every((x) => /^Virgin Active/i.test(x)) ? 'Virgin Active' : clubs.length === 1 ? clubs[0] : 'the gym';
  const text = (tap) => [h('span', { class: 'in-icon', 'aria-hidden': 'true' }, '📅'),
    h('span', {}, h('span', { class: 'kicker' }, `Train with ${firstName()} in person`),
      h('strong', {}, `${firstName()} also coaches classes at ${where}.`),
      h('span', { class: 'sub' }, [c ? `Next: ${c.type}, ${c.when} ${c.time}.` : '', tap].filter(Boolean).join(' ')))];
  if (!vaLink()) return h('a', { class: 'move in-person', href: '#/week' }, text('Tap to see the classes.'));
  return h('div', { class: 'move in-person has-links' }, h('div', { class: 'in-top' }, text('')),
    h('div', { class: 'actions' }, vaButton(), h('a', { class: 'btn ghost small', href: '#/week' }, 'This week’s timetable')));
}
// The coach's own link to their classes on Virgin Active's site (coach app → Schedule)
const vaLink = () => data?.settings?.va_link || '';
const vaButton = () => (vaLink() ? h('a', { class: 'btn small va-link', href: vaLink(), target: '_blank', rel: 'noopener noreferrer' }, `${firstName()}’s classes at Virgin Active ↗`) : null);

// ---------- music library: every class's playlist, newest first ----------
// Links open YouTube (on phones, the YouTube app), so members play them in their own YouTube account.
function musicItems() {
  if (!data) return [];
  const seen = new Set();
  const items = [];
  for (const w of [...data.workouts].sort(byDate)) {
    for (const p of w.playlist || []) {
      if (!p.url || seen.has(p.url)) continue;
      seen.add(p.url);
      items.push({ url: p.url, title: p.title || `${w.title} playlist`, w });
    }
  }
  return items;
}
function musicView() {
  setTab('classes');
  setBanner('');
  const today = data.settings.music;
  const items = musicItems();
  let query = '';
  const box = h('div', { class: 'music-list' });
  const draw = () => {
    const q = query.toLowerCase();
    const shown = items.filter((x) => !q || [x.title, x.w.title, x.w.category, x.w.club, niceDate(x.w.date)].join(' ').toLowerCase().includes(q));
    fill(box, shown.length ? shown.map((x) => h('div', { class: 'music-item' },
      h('a', { class: 'music-play', href: x.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'music-dot', 'aria-hidden': 'true' }, '▶'),
        h('span', {}, h('strong', {}, x.title), h('span', { class: 'sub muted' }, `📅 ${[niceDate(x.w.date), x.w.time].filter(Boolean).join(' · ')}`), h('span', { class: 'sub muted' }, `${x.w.title}${x.w.club ? ` · 📍 ${x.w.club}` : ''}`))),
      h('a', { class: 'music-class', href: `#/w/${x.w.id}` }, 'Open the class →')))
      : h('p', { class: 'muted' }, items.length ? 'No playlists match.' : `${SITE.coach} adds the playlist to each class after it has been run.`));
  };
  show(
    classNav('music'),
    h('h1', {}, '🎵 Playlists'),
    h('p', { class: 'muted' }, 'Tap a playlist to play it on YouTube. If you are signed in to YouTube, it opens in your own account.'),
    today?.url ? [h('h2', {}, 'Today'), musicCard(today)] : null,
    h('h2', {}, 'From the classes'),
    items.length > 6 ? h('input', { type: 'search', placeholder: 'Search by class, date or playlist', 'aria-label': 'Search music', oninput: (e) => { query = e.target.value; draw(); } }) : null,
    box);
  draw();
}

// ---------- this week: the coach's classes, Monday to Sunday ----------
function nextClass() {
  const now = nowIn(SITE.timezone);
  for (let i = 0; i < 8; i++) {
    const day = addDays(now.date, i);
    const c = classesOn(data.classes, day).find((x) => i > 0 || x.time >= now.time);
    if (c) return { ...c, when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : niceDate(day).split(',')[0], dateText: niceDate(day) };
  }
  return null;
}
function weekView() {
  setTab('classes');
  setBanner('');
  const now = nowIn(SITE.timezone);
  const monday = addDays(now.date, -((weekdayOf(now.date) + 6) % 7));
  const days = [...Array(7)].map((_, i) => addDays(monday, i));
  const shortDay = (d) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${d}T00:00:00Z`));
  const count = days.reduce((a, d) => a + classesOn(data.classes, d).length, 0);
  show(
    classNav('week'),
    h('h1', {}, 'Weekly classes'),
    h('p', { class: 'muted' }, count ? `${SITE.coach} also coaches classes in person: ${count} this week. Tap one to see what it is.` : 'No classes on the timetable this week.'),
    vaLink() ? h('div', { class: 'actions' }, vaButton()) : null,
    h('p', { class: 'muted note' }, 'Can’t make a class, or not a member of the gym? Every workout in this app is for everyone, free: ', h('a', { href: '#/workouts' }, 'see the workouts'), '.'),
    days.map((d) => {
      const list = classesOn(data.classes, d);
      const today = d === now.date;
      return h('section', { class: `week-day${today ? ' today' : ''}${d < now.date ? ' past' : ''}` },
        h('h2', { class: 'day-head' }, today ? `Today · ${shortDay(d)}` : shortDay(d)),
        list.length ? list.map((c) => {
          const t = typeInfo(data.classes, c.type);
          const w = data.workouts.find((x) => sameClass(x, c));
          const done = d < now.date || (today && c.time < now.time);
          return h('details', { class: 'week-class' },
            h('summary', {},
              h('span', { class: 'wc-time' }, c.time),
              h('span', { class: 'wc-main' }, h('strong', {}, c.type),
                h('span', { class: 'sub muted' }, [`📍 ${[c.club, c.place].filter(Boolean).join(', ')}`, t?.minutes ? `${t.minutes} min` : '', c.adhoc ? 'extra class' : ''].filter(Boolean).join(' · '))),
              w ? h('span', { class: 'wc-tag' }, 'Workout ✓') : null),
            h('p', { class: 'class-line' }, `📅 ${shortDay(d)}, ${c.time}`, h('br'), `📍 ${[c.club, c.place].filter(Boolean).join(', ')}`),
            t?.description ? h('p', {}, t.description) : h('p', { class: 'muted' }, `Ask ${SITE.coach} about this class.`),
            h('div', { class: 'actions' },
              w ? h('a', { class: 'btn', href: `#/w/${w.id}` }, done ? '▶ Redo this class' : '▶ Open the workout') : null,
              t?.link ? h('a', { class: 'btn ghost', href: t.link, target: '_blank', rel: 'noopener noreferrer' }, 'Virgin Active page') : null));
        }) : h('p', { class: 'muted rest' }, 'No classes'));
    }));
}

// ---------- class timer ----------
// Pictures and screenshots the coach added for the class; tap one to see it full size.
function photoGallery(w) {
  if (!w.photos?.length) return null;
  return h('section', { class: 'gallery' },
    h('h2', {}, w.kind === 'class' ? '📷 From the class' : '📷 Pictures'),
    w.photos.map((p, i) => h('figure', {},
      h('a', { href: p.image, target: '_blank', rel: 'noopener' }, h('img', { src: p.image, alt: p.caption || `Picture ${i + 1} from the class`, loading: 'lazy' })),
      p.caption ? h('figcaption', { class: 'muted' }, p.caption) : null)));
}

function timerPanel(w) {
  const summary = timerSummary(w.timer);
  const segs = buildSegments(w.timer, w.exercises.map((e) => e.name));
  if (!summary && !w.timer?.notes && !w.timer?.image) return null;
  const total = totalSeconds(segs);
  return h('section', { class: 'timer-panel' },
    h('h2', {}, '⏱ Class timer'),
    summary ? h('p', { class: 'facts' }, summary, total ? h('span', { class: 'muted' }, ` · about ${secLabel(total)}`) : null) : null,
    w.timer?.notes ? h('p', {}, w.timer.notes) : null,
    w.timer?.image ? h('img', { src: w.timer.image, alt: `${SITE.coach}’s timer settings`, loading: 'lazy' }) : null,
    segs.length ? h('a', { class: 'btn', href: `#/t/${w.id}` }, '▶ Start the timer') : null);
}

let stopTimer = null; // cleans up a running timer when you leave the page

function timerView(id) {
  setTab('workouts');
  const w = byId(id);
  const segs = w ? buildSegments(w.timer, w.exercises.map(timerName)) : [];
  if (!w || !segs.length) { show(h('p', { class: 'pad' }, 'This workout has no timer.'), h('a', { class: 'pad', href: '#/workouts' }, '← Workouts')); return; }
  setBanner('');
  let i = 0;
  let left = segs[0].sec;       // seconds left in this step (or seconds so far, for a stopwatch)
  let running = false;
  let last = 0;
  let tick = null;
  let lock = null;
  let audio = null;
  let sound = true;
  const clock = h('div', { class: 'timer-clock', role: 'timer', 'aria-live': 'off' });
  const phase = h('div', { class: 'timer-phase' });
  const label = h('div', { class: 'timer-label' });
  const nextEl = h('p', { class: 'muted' });
  const step = h('p', { class: 'muted' });
  const box = h('div', { class: 'timer-box' }, phase, clock, label, nextEl, step);
  // the bottom half: what you are doing now (its demo), and what comes next
  const nowPanel = h('section', { class: 'tex tex-now', 'aria-live': 'polite' });
  const nextPanel = h('section', { class: 'tex tex-next' });
  const workAfter = (k) => { for (let j = k + 1; j < segs.length; j++) if (segs[j].phase === 'work') return j; return -1; };
  const roundOf = (sg) => [blockName(sg.block), sg.round && sg.rounds > 1 ? `Round ${sg.round} of ${sg.rounds}` : '', sg.varies ? secLabel(sg.sec) : ''].filter(Boolean).join(' · ');
  const sameAs = (a, b) => !!a && !!b && a.block === b.block && a.label === b.label;
  const fillPanel = (panel, tag, k, after = -1) => {
    const sg = segs[k];
    const list = (sg?.ex || []).map((x) => w.exercises[x]).filter(Boolean);
    panel.replaceChildren(h('p', { class: 'tex-tag' }, tag));
    if (!sg) { panel.append(h('p', { class: 'tex-name' }, 'Finish')); return; }
    // the same exercise again (the next round): no need to show it twice, just the round
    if (after >= 0 && sameAs(sg, segs[after])) {
      panel.append(h('p', { class: 'tex-name' }, roundOf(sg)), h('p', { class: 'tex-round' }, 'Same exercise again'));
      return;
    }
    const gap = after >= 0 && segs.slice(after + 1, k).find((x) => x.recovery);
    if (gap) panel.append(h('p', { class: 'tex-round' }, `After a ${secLabel(gap.sec)} recovery`));
    const pics = list.filter((e) => e.image);
    panel.append(h('div', { class: 'tex-row' },
      pics.length ? h('div', { class: 'tex-pics' }, pics.map((e) => h('img', { src: e.image, alt: `How to do ${e.name}` }))) : null,
      h('div', { class: 'tex-text' },
        // one line per exercise: its name, then its reps or time
        list.length ? list.map((e) => {
          const f = exerciseFacts(e).filter(([key]) => key !== 'Sets').map(([key, v]) => `${key} ${v}`).join(' · ');
          return h('div', { class: list.length > 1 ? 'tex-one multi' : 'tex-one' }, h('p', { class: 'tex-name' }, timerName(e)), f ? h('p', { class: 'tex-facts' }, f) : null);
        }) : h('p', { class: 'tex-name' }, sg.label),
        roundOf(sg) ? h('p', { class: 'tex-round' }, roundOf(sg)) : null)));
  };
  let drawn = -1;
  const drawPanels = () => {
    if (drawn === i) return;
    drawn = i;
    const s = segs[i];
    const nowK = s.phase === 'work' ? i : workAfter(i);
    fillPanel(nowPanel, s.phase === 'work' ? 'Now' : 'Get ready for', nowK);
    fillPanel(nextPanel, 'Next', nowK < 0 ? -1 : workAfter(nowK), nowK);
  };
  const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  // the phone's own voice (free, works offline): the exercise, the round, rest and what is next, and 3-2-1
  const voice = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined' ? speechSynthesis : null;
  const say = (text, cut = false) => {
    if (!sound || !voice || !text) return;
    try {
      if (cut) voice.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-ZA'; u.rate = 1.05;
      voice.speak(u);
    } catch { /* no voice on this phone: the beeps still play */ }
  };
  // The coach's own recordings (data/voice.json), played one after the other; a phrase not recorded is said by the phone.
  // Members can choose the phone's voice instead (kept on this phone).
  const VOICE_PREF = 'apex.voice';
  const clipPaths = data?.voice?.clips || {};
  const hasCoachVoice = Object.keys(clipPaths).length > 0;
  let coachVoice = (() => { try { return localStorage.getItem(VOICE_PREF) !== 'phone'; } catch { return true; } })();
  const clips = new Map(); // key -> AudioBuffer, fetched and decoded while the page opens, so they are ready at Start
  const wanted = [...new Set(segs.flatMap((_, k) => spokenParts(segs, k)).concat(['Halfway', '3', '2', '1', 'Done. Great work!']).map(voiceKey))].filter((k) => clipPaths[k]);
  if (hasCoachVoice && typeof OfflineAudioContext !== 'undefined') {
    let decoder = null; // decoding needs no sound yet (no tap needed); the buffers play on the timer's own audio later
    try { decoder = new OfflineAudioContext(1, 1, 22050); } catch { decoder = null; }
    if (decoder) for (const k of wanted) fetch(clipPaths[k]).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => b && decoder.decodeAudioData(b)).then((buf) => { if (buf) clips.set(k, buf); }).catch(() => {});
  }
  let talkId = 0;
  let playing = null;
  const hush = () => { talkId++; try { playing?.stop(); } catch { /* already stopped */ } playing = null; voice?.cancel(); };
  const talk = (parts, text, cut = true) => {
    if (!sound) return;
    if (!coachVoice || !audio || !parts.some((p) => clips.has(voiceKey(p)))) { say(text ?? parts.join('. '), cut); return; }
    hush();
    const id = talkId;
    const next = (k) => {
      if (id !== talkId || k >= parts.length) return;
      const buf = clips.get(voiceKey(parts[k]));
      if (buf) {
        const src = audio.createBufferSource();
        src.buffer = buf; src.connect(audio.destination);
        src.onended = () => setTimeout(() => next(k + 1), 70);
        playing = src; src.start();
      } else if (voice) {
        try {
          const u = new SpeechSynthesisUtterance(parts[k]);
          u.lang = 'en-ZA'; u.rate = 1.05; u.onend = u.onerror = () => next(k + 1);
          voice.speak(u);
        } catch { next(k + 1); }
      } else next(k + 1);
    };
    next(0);
  };
  const beep = (freq, ms) => {
    if (!sound || !audio) return;
    const o = audio.createOscillator(); const g = audio.createGain();
    o.frequency.value = freq; g.gain.value = 0.2;
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + ms / 1000);
  };
  const paint = () => {
    const s = segs[i];
    box.dataset.phase = s.phase;
    phase.textContent = s.phase === 'work' ? (s.countUp ? 'GO' : 'WORK') : s.recovery ? 'RECOVERY' : s.phase === 'rest' ? 'REST' : 'GET READY';
    clock.textContent = fmt(left);
    label.textContent = s.recovery ? 'Catch your breath, have some water' : s.label;
    const nk = workAfter(i);
    const prevK = s.phase === 'work' ? i : segs.slice(0, i).map((x, j) => (x.phase === 'work' ? j : -1)).filter((j) => j >= 0).at(-1);
    const nextText = nk < 0 ? '' : sameAs(segs[nk], segs[prevK]) ? `${roundOf(segs[nk])} (same exercise)` : s.next;
    nextEl.textContent = nextText ? `${s.phase === 'work' ? 'Then' : 'Next'}: ${nextText}` : '';
    step.textContent = roundOf(s);
    drawPanels();
  };
  const go = (k, announce = false) => {
    i = Math.max(0, Math.min(segs.length - 1, k));
    left = segs[i].countUp ? 0 : segs[i].sec;
    paint();
    if (announce && running) talk(spokenParts(segs, i), spokenFor(segs, i));
  };
  const finish = () => {
    running = false;
    clearInterval(tick);
    box.dataset.phase = 'done';
    phase.textContent = 'DONE';
    clock.textContent = segs[i].countUp ? fmt(left) : '0:00';
    label.textContent = 'Great work!';
    nextEl.textContent = '';
    step.textContent = '';
    drawn = -1;
    nowPanel.replaceChildren(h('p', { class: 'tex-tag' }, 'Done'), h('p', { class: 'tex-name' }, 'Great work! Log it below, or start again.'));
    nextPanel.replaceChildren();
    beep(660, 700);
    talk(['Done. Great work!'], 'Done. Great work!');
    startBtn.textContent = '↺ Start again';
    logBtn.hidden = false;
    lock?.release?.().catch(() => {}); lock = null;
  };
  const loop = () => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    const s = segs[i];
    if (s.countUp) {
      left += dt;
      if (s.sec && left >= s.sec) { finish(); return; }
    } else {
      const before = Math.ceil(left);
      const was = left;
      left -= dt;
      const after = Math.ceil(left);
      const half = halfwayAt(s);
      if (half !== null && was > half && left <= half && left > 3) { if ((voice || clips.size) && sound) talk(['Halfway'], 'Halfway', false); else beep(660, 150); }
      if (after !== before && after > 0 && after <= 3) { if ((voice || clips.has(String(after))) && sound && s.sec >= 6) talk([String(after)], String(after)); else beep(880, 120); }
      if (left <= 0) {
        if (i === segs.length - 1) { finish(); return; }
        go(i + 1);
        beep(segs[i].phase === 'work' ? 1320 : 520, 400);
        talk(spokenParts(segs, i), spokenFor(segs, i));
      }
    }
    paint();
  };
  const wake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; } };
  const onVisible = () => { if (running && document.visibilityState === 'visible') wake(); };
  const startBtn = h('button', { class: 'btn', type: 'button', onclick: () => {
    if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; } }
    if (box.dataset.phase === 'done') go(0);
    running = !running;
    if (running) { last = performance.now(); tick = setInterval(loop, 100); wake(); if (left === (segs[i].countUp ? 0 : segs[i].sec)) talk(spokenParts(segs, i), spokenFor(segs, i)); } // a tap starts the voice (iPhone needs one)
    else { clearInterval(tick); lock?.release?.().catch(() => {}); lock = null; hush(); }
    startBtn.textContent = running ? '⏸ Pause' : '▶ Resume';
  } }, '▶ Start');
  const logBtn = h('a', { class: 'btn log-done', href: `#/w/${w.id}/log`, hidden: true }, '✓ Log this workout');
  const soundBtn = h('button', { class: 'btn ghost', type: 'button', 'aria-pressed': 'true', onclick: () => {
    sound = !sound; soundBtn.textContent = sound ? '🔊 Sound on' : '🔇 Sound off'; soundBtn.setAttribute('aria-pressed', String(sound));
    if (!sound) hush();
  } }, '🔊 Sound on');
  const voiceLabel = () => (coachVoice ? '🗣 Coach’s voice' : '📱 Phone voice');
  const voiceBtn = hasCoachVoice ? h('button', { class: 'btn ghost voicebtn', type: 'button', 'aria-label': 'Voice: coach or phone', onclick: () => {
    coachVoice = !coachVoice; voiceBtn.textContent = voiceLabel(); hush();
    try { localStorage.setItem(VOICE_PREF, coachVoice ? 'coach' : 'phone'); } catch { /* fine */ }
  } }, voiceLabel()) : null;
  const stage = h('div', { class: 'timer-stage' });
  const fullBtn = h('button', { class: 'btn ghost fullbtn', type: 'button', 'aria-pressed': 'false', onclick: () => setFull(!stage.classList.contains('full')) }, '⛶ Full screen');
  // Full screen: the whole phone shows the timer (top half) and the exercises (bottom half). Where the phone
  // cannot do real full screen (iPhone), the page still covers everything.
  const setFull = (on) => {
    stage.classList.toggle('full', on);
    document.body.classList.toggle('timer-full', on);
    fullBtn.textContent = on ? '✕ Exit' : '⛶ Full screen';
    fullBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    fullBtn.setAttribute('aria-pressed', String(on));
    try {
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch?.(() => {});
      if (!on && document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
    } catch { /* the overlay still covers the screen */ }
  };
  const onFsChange = () => { if (!document.fullscreenElement && stage.classList.contains('full')) setFull(false); };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('visibilitychange', onVisible);
  stage.append(
    h('div', { class: 'timer-top' }, box,
      h('div', { class: 'actions timer-controls' },
        h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Previous step', onclick: () => go(i - 1, true) }, '⏮'),
        startBtn,
        h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Next step', onclick: () => go(i + 1, true) }, '⏭'),
        soundBtn, voiceBtn, fullBtn)),
    nowPanel, nextPanel);
  stopTimer = () => { document.removeEventListener('fullscreenchange', onFsChange); if (stage.classList.contains('full')) setFull(false); clearInterval(tick); hush(); lock?.release?.().catch(() => {}); document.removeEventListener('visibilitychange', onVisible); audio?.close?.().catch(() => {}); };
  go(0);
  show(
    h('a', { class: 'back', href: `#/w/${w.id}` }, `← ${w.title}`),
    h('p', { class: 'muted' }, timerSummary(w.timer)),
    stage,
    logBtn,
    h('p', { class: 'muted note' }, 'Keep this page open while you train. The screen stays on where your phone allows it. Tap ⛶ Full screen to fill the whole phone. With sound on, the timer calls out each exercise, says “Halfway” in the middle of each work round, and counts down 3, 2, 1 (turn your phone’s volume up).'),
    h('p', { class: 'health-note' }, '⚕️ ', HEALTH_NOTE));
}

// ---------- my progress: kept only on this phone (no sign-in, no profile) ----------
const niceShort = (iso) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
const setLine = (s) => [s.weight && (/^\d+([.,]\d+)?$/.test(s.weight.trim()) ? `${s.weight.trim()} kg` : s.weight), s.reps && `× ${s.reps}`].filter(Boolean).join(' ');
const label = (text, input) => h('label', { class: 'field' }, h('span', {}, text), input);

function lastTimeLine(e) {
  if (!e.name) return null;
  const [last] = history(readLog(), exKey(e));
  return last ? h('p', { class: 'last-time' }, `Your last time: ${setLine(last)} · ${niceShort(last.day)}`) : null;
}

// Lift Club "@ 70%": the member's own weights, from their best lift (kept on this phone with their progress)
function percentLine(e) {
  const pcts = percentsIn(`${e.reps || ''} ${e.cues || ''}`);
  if (!pcts.length || !e.name) return null;
  const key = exKey(e);
  const box = h('div', { class: 'pct' });
  const kg = (n) => `${String(n).replace(/\.0$/, '')} kg`;
  const draw = (msg = '') => {
    const best = bestMax(readLog(), key);
    if (!best) {
      fill(box, h('p', {}, h('b', {}, `Weights for ${pcts.map((x) => `${x}%`).join(', ')}: `), 'add your best lift and the app works them out.'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: form }, 'Add my best lift'), msg ? h('p', { class: 'okline', role: 'status' }, msg) : null);
      return;
    }
    const from = best.reps > 1 ? `estimated from ${kg(best.kg)} × ${best.reps}` : kg(best.kg);
    fill(box,
      h('p', {}, h('b', {}, 'Your weights: '), pcts.map((x) => `${x}% = ${kg(roundKg((best.oneRm * x) / 100))}`).join(' · ')),
      h('p', { class: 'muted' }, `From your best: ${best.reps > 1 ? `about ${kg(roundKg(best.oneRm))}, ${from}` : from}${best.from === 'log' ? ' (from what you logged)' : ''}. Rounded to 2.5 kg. `,
        h('button', { class: 'linkish', type: 'button', onclick: form }, 'Change')),
      msg ? h('p', { class: 'okline', role: 'status' }, msg) : null);
  };
  function form() {
    const cur = readLog().maxes?.[key];
    const w = h('input', { type: 'text', inputmode: 'decimal', maxlength: 6, value: cur ? String(cur.kg) : '', placeholder: 'e.g. 60', 'aria-label': `${e.name}: heaviest weight in kg` });
    const r = h('input', { type: 'number', min: 1, max: 12, inputmode: 'numeric', value: cur ? String(cur.reps) : '1', 'aria-label': `${e.name}: reps with that weight` });
    const err = h('p', { class: 'muted', role: 'status' });
    fill(box,
      h('p', {}, h('b', {}, `Your best ${e.name}`), ': the heaviest weight you have lifted with good form, and how many reps. Not sure? Use a weight you can do for 3 to 5 good reps.'),
      h('div', { class: 'row' }, h('label', {}, 'Weight (kg)', w), h('label', {}, 'Reps', r)),
      h('div', { class: 'actions' },
        h('button', { class: 'btn small', type: 'button', onclick: () => {
          const n = Number(w.value.replace(',', '.')); const reps = Number(r.value) || 1;
          if (!(n > 0 && n < 1000)) { err.textContent = 'Type the weight in kilograms, e.g. 60.'; return; }
          if (!Number.isInteger(reps) || reps < 1 || reps > 12) { err.textContent = 'Reps: a number from 1 to 12.'; return; }
          writeLog(setMax(readLog(), key, { name: e.name, kg: n, reps }));
          draw('Saved on this phone.');
        } }, 'Save'),
        cur ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { writeLog(removeMax(readLog(), key)); draw('Removed.'); } }, 'Remove') : null,
        h('button', { class: 'btn ghost small', type: 'button', onclick: () => draw() }, 'Cancel')),
      err);
    w.focus();
  }
  draw();
  return box;
}

// "Did this workout?": log it with the weights used
function logPanel(w, open = false) {
  const box = h('section', { class: 'log-panel', id: 'log' });
  const draw = (msg = '') => {
    const done = readLog().log.filter((x) => x.workout_id === w.id);
    fill(box, h('h2', {}, '✅ Did this workout?'),
      h('p', { class: 'muted' }, done.length ? `You have done it ${done.length === 1 ? 'once' : `${done.length} times`}, last on ${niceDate(done[0].day)}.` : 'Log it to see your progress. It stays on this phone.'),
      msg ? h('p', { class: 'okline', role: 'status' }, msg) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: form }, done.length ? '✓ Log it again' : '✓ I did this workout'),
        h('a', { class: 'btn ghost', href: '#/progress' }, 'My progress')));
  };
  function form() {
    const log = readLog();
    const day = h('input', { type: 'date', value: saToday(), max: saToday() });
    const rows = w.exercises.filter((e) => e.name).slice(0, 40).map((e) => {
      const [last] = history(log, exKey(e));
      const weight = h('input', { type: 'text', inputmode: 'decimal', maxlength: 30, placeholder: last?.weight ? `last ${last.weight}` : 'kg', 'aria-label': `${e.name}: weight` });
      const reps = h('input', { type: 'text', maxlength: 30, placeholder: last?.reps ? `last ${last.reps}` : 'reps', 'aria-label': `${e.name}: reps` });
      return { e, weight, reps };
    });
    const note = h('textarea', { rows: 2, maxlength: 500, placeholder: 'How did it go? (optional)' });
    const status = h('p', { role: 'status', class: 'err' });
    fill(box, h('h2', {}, '✅ Log this workout'),
      label('Date', day),
      rows.length ? h('div', { class: 'log-rows' },
        h('p', { class: 'muted note' }, 'Weights and reps are optional: fill in what you want to track.'),
        h('div', { class: 'log-row log-head', 'aria-hidden': 'true' }, h('span', {}, 'Exercise'), h('span', {}, 'Weight'), h('span', {}, 'Reps')),
        rows.map((r) => h('div', { class: 'log-row' }, h('span', {}, r.e.name), r.weight, r.reps))) : null,
      label('Note', note),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => {
          if (!/^\d{4}-\d\d-\d\d$/.test(day.value) || day.value > saToday()) { status.textContent = 'Pick a date up to today.'; return; }
          const sets = {};
          for (const r of rows) if (r.weight.value.trim() || r.reps.value.trim()) sets[exKey(r.e)] = { name: r.e.name, weight: r.weight.value, reps: r.reps.value };
          const before = new Map(bests(log).map((b) => [b.key, b.kg]));
          if (!writeLog(addEntry(log, { day: day.value, workout: w, sets, note: note.value }))) { status.textContent = 'Your browser would not let us save on this phone.'; return; }
          navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear it when space runs low
          const pbs = Object.entries(sets).filter(([k, x]) => kgOf(x.weight) !== null && before.has(k) && kgOf(x.weight) > before.get(k)).map(([, x]) => `${x.name} ${kgOf(x.weight)} kg`);
          draw(`Logged for ${niceDate(day.value)}. Well done!${pbs.length ? ` 🏆 New personal best: ${pbs.join(', ')}.` : ''}`);
        } }, 'Save'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => draw() }, 'Cancel')),
      status);
  }
  if (open) form(); else draw();
  return box;
}

// On an exercise page: your best and your last few times
function myExercise(x) {
  const list = history(readLog(), `l:${x.id}`);
  if (!list.length) return null;
  const best = bests(readLog()).find((b) => b.key === `l:${x.id}`);
  return h('section', { class: 'mine' }, h('h2', {}, 'Your record'),
    best ? h('p', {}, h('b', {}, '🏆 Your best: '), `${best.kg} kg`, best.reps ? ` × ${best.reps}` : '', ` · ${niceDate(best.day)}`) : null,
    h('ul', {}, list.slice(0, 5).map((r) => h('li', {}, `${niceShort(r.day)}: ${setLine(r) || 'done'}`, r.title ? h('span', { class: 'muted' }, ` · ${r.title}`) : null))));
}

function progressView() {
  setTab('progress');
  setBanner('');
  const d = readLog();
  const s = stats(d);
  const status = h('p', { role: 'status', class: 'muted' });
  const tile = (n, text, sub) => h('div', { class: 'tile' }, h('strong', {}, String(n)), h('span', {}, text), sub ? h('span', { class: 'sub muted' }, sub) : null);
  const short = (day, opts) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', ...opts }).format(new Date(`${day}T00:00:00Z`)).replace(/^0/, ''); // "7 Dec"
  // streaks that apply: two or more in a row, and the best ever when it is longer than now
  const streaks = [
    s.streak >= 2 ? tile(`🔥 ${s.streak}`, 'weeks in a row', 'at least one workout each week') : null,
    s.dayStreak >= 2 ? tile(`⚡ ${s.dayStreak}`, 'days in a row') : null,
    s.best >= 2 && s.best > s.streak ? tile(`🏅 ${s.best}`, 'weeks in a row', 'your best ever') : null,
    s.bestDays >= 2 && s.bestDays > s.dayStreak ? tile(`🏅 ${s.bestDays}`, 'days in a row', 'your best ever') : null,
  ].filter(Boolean);
  const known = (id) => data?.workouts.some((w) => w.id === id) || isSaved(id);
  const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'backup-file', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const r = mergeBackup(readLog(), await f.text());
      writeLog(r.data);
      progressView();
      setBanner(r.added ? `Loaded ${r.added} workout${r.added === 1 ? '' : 's'} from the backup.` : 'Everything in that backup was already on this phone.');
    } catch (err) { status.textContent = err.message; status.className = 'err'; }
  } });
  const saveBackup = () => {
    const url = URL.createObjectURL(new Blob([backupFile(readLog())], { type: 'application/json' }));
    const a = h('a', { href: url, download: `apex-progress-${saToday()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = 'Backup saved. Keep it somewhere safe, for example Google Drive, or send it to yourself on WhatsApp.';
  };
  show(
    h('h1', {}, 'My progress'),
    h('p', { class: 'muted' }, '🔒 Kept only on this phone. No sign-in, and nobody else can see it.'),
    d.log.length ? [
      h('section', { class: 'this-week' },
        h('h2', {}, 'This week ', h('span', { class: 'muted' }, `· ${short(s.weekStart, { day: 'numeric', month: 'short' })} to ${short(s.days[6].day, { day: 'numeric', month: 'short' })}`)),
        h('p', { class: 'week-count' }, s.week ? `${s.week} workout${s.week === 1 ? '' : 's'} so far` : 'No workouts yet this week'),
        h('ol', { class: 'week-days', 'aria-label': 'This week, Monday to Sunday' }, s.days.map((x) => h('li', {
          class: `${x.count ? 'done' : ''}${x.today ? ' today' : ''}${x.future ? ' future' : ''}`.trim(),
          'aria-label': `${short(x.day, { weekday: 'long' })}${x.today ? ' (today)' : ''}: ${x.count ? `${x.count} workout${x.count === 1 ? '' : 's'}` : 'no workout'}`,
        }, h('span', { class: 'wd' }, short(x.day, { weekday: 'short' }).slice(0, 3)), h('span', { class: 'mark', 'aria-hidden': 'true' }, x.count ? (x.count > 1 ? `✓${x.count}` : '✓') : '·'))))),
      h('section', { class: 'streaks' },
        h('h2', {}, '🔥 Streaks'),
        streaks.length ? h('div', { class: 'tiles' }, streaks)
          : h('p', { class: 'muted' }, s.streak === 1 ? 'Do a workout next week too, and you have a streak going.' : 'Train on two days in a row, or in two weeks in a row, to start a streak.')),
      s.thisWeek.length ? h('section', {}, h('h2', {}, 'This week’s workouts'), h('div', { class: 'history' }, s.thisWeek.map((x) => h('div', { class: 'hist' },
          h('div', { class: 'hist-head' }, h('strong', {}, niceDate(x.day)), ' ', x.workout_id && known(x.workout_id) ? h('a', { href: `#/w/${x.workout_id}` }, x.title) : h('span', {}, x.title)),
          Object.values(x.sets).length ? h('p', { class: 'muted' }, Object.values(x.sets).map((v) => `${v.name}: ${setLine(v)}`).join(' · ')) : null,
          x.note ? h('p', {}, x.note) : null,
          confirmDelete('Delete', 'Delete this entry?', () => { writeLog(removeEntry(readLog(), x.id)); progressView(); }))))) : null,
      (() => {
        const pb = bests(d);
        return pb.length ? h('section', {}, h('h2', {}, '🏆 Personal bests'), h('ul', { class: 'pbs' }, pb.map((b) => h('li', {},
          /^l:\d+$/.test(b.key) && data?.index.get(Number(b.key.slice(2))) ? h('a', { href: `#/e/${b.key.slice(2)}` }, b.name) : b.name,
          h('strong', {}, ` ${b.kg} kg`), b.reps ? ` × ${b.reps}` : '', h('span', { class: 'muted' }, ` · ${niceShort(b.day)}`))))) : null;
      })(),
    ] : h('div', { class: 'panel' }, h('p', {}, 'Nothing logged yet.'), h('p', { class: 'muted' }, 'Open a workout and tap “✓ I did this workout”, or finish the class timer. Add the weights you used to see your personal bests.'),
      h('a', { class: 'btn', href: '#/workouts' }, 'Pick a workout')),
    Object.keys(d.maxes || {}).length ? h('section', {}, h('h2', {}, '🏋️ Best lifts for % weights'),
      h('p', { class: 'muted' }, 'Used to work out “@ 70%” on Lift Club workouts. Change one on a workout that uses it.'),
      h('ul', { class: 'pbs' }, Object.entries(d.maxes).map(([k, m]) => h('li', {},
        /^l:\d+$/.test(k) && data?.index.get(Number(k.slice(2))) ? h('a', { href: `#/e/${k.slice(2)}` }, m.name || 'Exercise') : m.name || 'Exercise',
        h('strong', {}, ` ${m.kg} kg`), m.reps > 1 ? ` × ${m.reps}` : '',
        ' ', h('button', { class: 'linkish', type: 'button', 'aria-label': `Remove ${m.name}`, onclick: () => { writeLog(removeMax(readLog(), k)); progressView(); } }, 'Remove'))))) : null,
    h('section', { class: 'backup' },
      h('h2', {}, 'Backup'),
      h('p', { class: 'muted' }, 'Your progress is only on this phone, so if you clear your browser or change phones it is gone. Save a backup file now and then, and load it on your new phone.'),
      h('div', { class: 'actions' },
        d.log.length || Object.keys(d.maxes || {}).length ? h('button', { class: 'btn ghost', type: 'button', onclick: saveBackup }, 'Save a backup file') : null,
        h('label', { class: 'btn ghost', for: 'backup-file' }, 'Load a backup file'), file),
      d.log.length ? confirmDelete('Delete all my progress', 'Delete everything on this phone? This cannot be undone.', () => { writeLog({ log: [] }); progressView(); }) : null,
      status));
}

// A delete button that asks "Are you sure?" inside the page
function confirmDelete(text, question, onYes) {
  const box = h('div', { class: 'confirm' });
  const ask = () => fill(box, h('span', { class: 'err' }, `${question} `),
    h('button', { class: 'btn danger small', type: 'button', onclick: onYes }, 'Yes, delete'), ' ',
    h('button', { class: 'btn ghost small', type: 'button', onclick: idle }, 'Cancel'));
  function idle() { fill(box, h('button', { class: 'btn ghost small', type: 'button', onclick: ask }, text)); }
  idle();
  return box;
}

// ---------- report a problem: goes to the coach page ----------
const KINDS = [['demo', 'A demo or picture is wrong'], ['workout', 'A workout has a mistake'], ['app', 'The app is not working'], ['other', 'Something else']];
function reportLink(page, text) { return inboxOn() ? h('p', { class: 'report-line' }, h('a', { href: `#/report/${page}` }, `⚑ ${text}`)) : null; }
function aboutName(page) {
  const [k, id] = page.split(':');
  const n = Number(id);
  if (k === 'w' || k === 't') return byId(n)?.title || 'a workout';
  if (k === 'e') return data?.index.get(n)?.name || 'an exercise';
  return '';
}
function reportView(page) {
  setTab('');
  setBanner('');
  if (!inboxOn()) { show(h('h1', {}, 'Report a problem'), h('p', {}, socialOn() ? `Please tell ${SITE.coach} on Facebook or Instagram.` : `Please tell ${SITE.coach} at your next class.`), socialButtons()); return; }
  let kind = page.startsWith('e:') ? 'demo' : page.startsWith('w:') ? 'workout' : '';
  let about = page;
  const msg = h('textarea', { rows: 5, maxlength: 2000, 'aria-required': 'true', placeholder: 'What is wrong? For example: “The video for Kettlebell swing shows a squat.”' });
  const trap = h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', class: 'trap', 'aria-hidden': 'true' }); // only robots fill this in
  const status = h('p', { role: 'status', class: 'muted' });
  const kinds = h('div', { class: 'chips', role: 'group', 'aria-label': 'What kind of problem?' });
  const aboutBox = h('div');
  const drawKinds = () => fill(kinds, KINDS.map(([k, text]) => h('button', { type: 'button', class: `chip${k === kind ? ' on' : ''}`, 'aria-pressed': String(k === kind), onclick: () => { kind = k; drawKinds(); } }, text)));
  const drawAbout = () => fill(aboutBox, about ? h('p', { class: 'about-line' }, 'About: ', h('strong', {}, aboutName(about)), ' ',
    h('button', { class: 'btn ghost small', type: 'button', onclick: () => { about = ''; drawAbout(); } }, 'Not about this')) : null);
  const send = h('button', { class: 'btn', type: 'submit' }, 'Send');
  drawKinds();
  drawAbout();
  show(
    h('h1', {}, 'Report a problem'),
    h('p', {}, `Something not working, a wrong demo, or a mistake in a workout? Tell ${SITE.coach} here.`),
    h('form', { class: 'panel report', onsubmit: async (e) => {
      e.preventDefault();
      if (msg.value.trim().length < 3) { status.textContent = 'Please say what is wrong.'; status.className = 'err'; return; }
      send.disabled = true;
      status.className = 'muted'; status.textContent = 'Sending…';
      try {
        const r = await sendReport({ kind: kind || 'other', message: msg.value, page: about, website: trap.value });
        status.className = 'okline';
        status.textContent = r === 'sent' ? `Thank you! ${SITE.coach} will see it.` : 'You are offline. Your report is kept on this phone and sent when you are back online.';
        msg.value = '';
      } catch (err) { status.className = 'err'; status.textContent = err.message; }
      send.disabled = false;
    } },
      h('p', { class: 'field-label' }, 'What kind of problem?'), kinds,
      aboutBox,
      label('What happened?', msg),
      trap,
      h('p', { class: 'muted note' }, '🔒 Reports do not say who sent them. Please don’t put your name, phone number or health details in. Your phone type (for example “Android · Chrome”) is added to help fix app problems. ', h('a', { href: '#/privacy' }, 'Privacy')),
      h('div', { class: 'actions' }, send),
      status),
    waitingReports() ? h('p', { class: 'muted' }, `${waitingReports()} report(s) waiting to be sent when you are online.`) : null);
}

// ---------- privacy (POPIA) ----------
function privacyView() {
  setTab('');
  setBanner('');
  const off = countingOff();
  const gpc = navigator.globalPrivacyControl === true;
  const box = h('input', { type: 'checkbox', id: 'count-me', checked: !off, disabled: gpc, onchange: (e) => { setCounting(e.target.checked); privacyView(); } });
  show(
    h('h1', {}, 'Privacy'),
    h('p', {}, `Apex Training is run by ${SITE.coach}. It is free and needs no sign-in. This page explains, in plain words, what the app keeps and why (as the Protection of Personal Information Act, POPIA, asks).`),
    h('h2', {}, 'Counting visits'),
    h('p', {}, 'To know which workouts and exercises are useful, the app counts how many times each page is opened per day, and how many phones visited that day. It sends only the page (for example “workout 12”) and whether this is the phone’s first visit today.'),
    h('ul', {}, h('li', {}, 'No names, email addresses or phone numbers.'), h('li', {}, 'No cookies, no advertising, no tracking on other websites.'),
      h('li', {}, 'Your internet address (IP address) is not stored, and nothing can link a count back to you or your phone.')),
    inboxOn() ? h('p', { class: 'panel' }, box, ' ', h('label', { for: 'count-me' }, 'Count my visits on this phone'),
      gpc ? h('span', { class: 'muted note' }, ' Your browser asks websites not to track you (Global Privacy Control), so this phone is never counted.') : null) : h('p', { class: 'muted' }, 'Visit counting is not switched on yet.'),
    h('h2', {}, 'Problem reports'),
    h('p', {}, `When you use “Report a problem”, ${SITE.coach} receives what you type, the page it is about, the date, and your phone type (for example “Android · Chrome”). Reports do not say who sent them, so please don’t put personal details in them. They are deleted after 12 months, or sooner once the problem is fixed.`),
    h('h2', {}, 'My progress'),
    h('p', {}, 'The workouts you log and the weights you use are kept only on your phone. They are never sent to anyone, including Apex Training. You can delete them at any time on the My progress page.'),
    h('p', {}, 'To mark new workouts, your phone remembers which workouts you have already seen. That list also stays on your phone and is never sent anywhere. So does your choice of the coach’s voice or the phone’s voice on the timer.'),
    h('h2', {}, 'Where it is kept'),
    h('p', {}, 'The visit counts and reports are kept on Cloudflare (an internet company whose servers may be outside South Africa). The app itself is hosted on GitHub Pages. Comments you post on Facebook, Instagram or GitHub follow those companies’ own privacy rules.'),
    h('h2', {}, 'Questions'),
    h('p', {}, `Ask ${SITE.coach} on Facebook or Instagram, for example to have a report you sent deleted.`),
    socialButtons());
}

// ---------- exercise library ----------
function sourceLinks(list) {
  if (!list?.length) return null;
  return h('p', { class: 'muted note' }, 'Guidance: ', list.map((s, i) => [i ? ' · ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title)]));
}

function libraryView() {
  setTab('exercises');
  setBanner('');
  const lib = data.library;
  const groups = (lib.equipment || []).map((q) => q.name);
  for (const x of lib.exercises) if (x.equipment && !groups.includes(x.equipment)) groups.push(x.equipment);
  let query = '';
  let group = '';
  const list = h('div');
  const online = h('div');
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Equipment' });
  const draw = () => {
    const q = query.trim();
    // the library's exercises by name (other names and plurals work too); best matches first
    const shown = q ? searchLibrary(lib.exercises, q, group) : lib.exercises.filter((x) => !group || x.equipment === group);
    const card = (x) => h('a', { class: 'card', href: `#/e/${x.id}` },
      x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, '🏋️'),
      h('div', { class: 'card-body' }, h('h3', {}, x.name), x.summary ? h('p', { class: 'muted summary' }, x.summary) : null));
    const sections = groups.filter((g) => !group || g === group).map((g) => {
      const items = shown.filter((x) => x.equipment === g);
      if (!items.length) return null;
      const note = lib.equipment?.find((x) => x.name === g)?.note;
      return h('section', { class: 'lib-group' },
        h('h2', {}, g, ' ', h('span', { class: 'muted' }, `(${items.length})`)),
        note ? h('p', { class: 'muted note' }, note) : null,
        h('div', { class: 'grid' }, items.map(card)));
    });
    const close = shown.length || !q ? [] : closeMatches(lib.exercises, q, group);
    // not in the library: search Google for it, and show anything similar that is
    fill(list, sections.some(Boolean) ? sections : q ? h('div', { class: 'not-found' },
      h('p', {}, h('strong', {}, `“${q}” is not in the library${group ? ` under ${group}` : ''}.`)),
      h('a', { class: 'btn', href: googleUrl(q), target: '_blank', rel: 'noopener noreferrer' }, `Search Google for “${q}”`),
      close.length ? h('section', { class: 'lib-group' }, h('h2', {}, 'Similar in the library'), h('div', { class: 'grid' }, close.map(card))) : null)
      : h('p', { class: 'muted pad' }, 'The exercise library is empty.'));
    fill(online, q && shown.length ? h('p', { class: 'google-search' }, 'Not what you need? ', googleLink(q)) : null);
    fill(chips, ['', ...groups].map((g) => h('button', { class: `chip${g === group ? ' on' : ''}`, 'aria-pressed': g === group ? 'true' : 'false', onclick: () => { group = g; draw(); } },
      g || 'All', ' ', h('span', { class: 'chip-n' }, String(g ? lib.exercises.filter((x) => x.equipment === g).length : lib.exercises.length)))));
  };
  show(
    h('h1', {}, 'Exercise library'),
    h('p', { class: 'muted' }, 'Tap an exercise to see how to do it. Can’t find one? Search, then use “Search Google”.'),
    lib.guide?.intro ? h('details', { class: 'about' }, h('summary', {}, 'About these exercises'), h('p', { class: 'muted' }, lib.guide.intro)) : null,
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: (e) => { query = e.target.value; draw(); } }),
      online,
      chips),
    list);
  draw();
}

function exerciseView(id) {
  setTab('exercises');
  setBanner('');
  const x = data.index.get(id);
  if (!x) { show(h('p', { class: 'pad' }, 'This exercise is not in the library.'), h('a', { class: 'pad', href: '#/exercises' }, '← Exercise library')); return; }
  const note = data.library.equipment?.find((q) => q.name === x.equipment);
  const usedIn = data.workouts.filter((w) => w.exercises.some((e) => e.library_id === id));
  show(
    h('a', { class: 'back', href: '#/exercises' }, '← Exercise library'),
    h('article', { class: 'detail' },
      h('h1', {}, x.name),
      x.equipment ? h('span', { class: 'chip static' }, x.equipment) : null,
      x.image ? h('img', { class: 'hero', src: x.image, alt: `How to do ${x.name}` }) : null,
      x.summary ? h('p', { class: 'lead' }, x.summary) : null,
      x.key_points?.length ? [h('h2', {}, 'Key points'), keyPointList(x.key_points)] : null,
      h('h2', {}, 'How to do it'),
      h('p', {}, x.movement),
      note?.note ? h('p', { class: 'support-card' }, h('b', {}, `${x.equipment}: `), note.note) : null,
      sourceLinks(x.sources),
      myExercise(x),
      usedIn.length ? h('div', {}, h('h2', {}, 'In these workouts'), h('ul', {}, usedIn.map((w) => h('li', {}, h('a', { href: `#/w/${w.id}` }, w.title))))) : null,
      reportLink(`e:${x.id}`, 'Demo or description wrong? Report it')));
}

// "062 531 1081" -> a WhatsApp chat with that number, with a first message ready to send
const waLink = (p) => `https://wa.me/27${p.replace(/\D/g, '').slice(1)}?text=${encodeURIComponent(`Hi Coach ${firstName()}, I would like to support you with a donation. Please send me the details.`)}`;
// Donations are on with a payment link or phone numbers to contact the coach
const donateOn = () => !!(data?.settings.donate?.url || data?.settings.donate?.phones?.length);
function supportView() {
  setTab('');
  setBanner('');
  const d = data.settings.donate || {};
  const phones = d.phones || [];
  const call = phones.length ? h('section', { class: 'donate-call' },
    h('p', {}, `If you would like to support Coach ${firstName()} with a donation, contact him directly at `,
      phones.flatMap((p, i) => [i ? (i === phones.length - 1 ? ' or ' : ', ') : '', h('strong', {}, p)]), ' for details.'),
    h('div', { class: 'actions' }, phones.map((p) => h('a', { class: 'btn whatsapp', href: waLink(p), target: '_blank', rel: 'noopener noreferrer' }, `WhatsApp ${p}`)))) : null;
  if (!d.url && phones.length) {
    show(
      h('h1', {}, `Support Coach ${firstName()}`),
      h('p', {}, h('strong', {}, 'Apex Training is free to use.'), ' A donation is completely optional and does not unlock anything.'),
      d.message ? h('p', {}, d.message) : null,
      call,
      h('a', { class: 'back', href: '#/' }, '← Back'));
    return;
  }
  if (!d.url) {
    show(h('h1', {}, 'Apex Training is free'), h('p', {}, 'Everything here is free to use. Thank you for training with us.'), h('a', { class: 'btn ghost', href: '#/workouts' }, 'See all workouts'));
    return;
  }
  const out = { target: '_blank', rel: 'noopener noreferrer' };
  const host = new URL(d.url).hostname;
  const presets = d.amount_url ? d.amounts.map((n) => h('a', { class: 'btn', href: d.amount_url.split('{amount}').join(String(n)), ...out }, `R${n}`)) : [];
  show(
    h('h1', {}, `Support Coach ${firstName()}`),
    h('p', {}, h('strong', {}, 'Apex Training is free to use.')),
    h('p', {}, d.message || 'If these workouts help you, you can say thanks with a donation of any size. It is completely optional and does not unlock anything.'),
    presets.length ? h('div', { class: 'amounts', role: 'group', 'aria-label': 'Choose an amount' }, presets) : null,
    h('a', { class: presets.length ? 'btn ghost' : 'btn', href: d.url, ...out }, presets.length ? 'Choose another amount' : 'Donate'),
    h('p', { class: 'muted note' }, `You pay on the secure ${host} page, not here. Apex Training never sees your card or bank details. Donations are voluntary gifts.`),
    call,
    h('a', { class: 'back', href: '#/' }, '← Back'));
}

async function route() {
  const path = (location.hash || '#/').slice(1);
  stopTimer?.(); stopTimer = null;
  if (!data) await loadData();
  let m;
  if ((m = path.match(/^\/w\/(\d+)(\/log)?$/))) detailView(Number(m[1]), !!m[2]);
  else if (path === '/progress') progressView();         // these three work offline too
  else if (path === '/privacy') privacyView();
  else if ((m = path.match(/^\/report(?:\/([a-z]+:\d+))?$/))) reportView(m[1] || '');
  else if ((m = path.match(/^\/t\/(\d+)$/))) timerView(Number(m[1]));
  else if (!data) offlineView();                       // offline and nothing cached: show what is saved
  else if (path === '/' || path === '') homeView();
  else if (path === '/workouts') listView();
  else if (path === '/week' || path === '/classes') weekView();
  else if (path === '/music') musicView();
  else if (path === '/exercises') libraryView();
  else if ((m = path.match(/^\/e\/(\d+)$/))) exerciseView(Number(m[1]));
  else if (path === '/support') supportView();
  else if (path === '/comments') commentsView();
  else listView();
  document.getElementById('support-link').hidden = !donateOn();
  const ml = document.getElementById('music-link'); // the music library, on every page
  ml.hidden = !musicItems().length && !data?.settings.music?.url;
  ml.classList.toggle('on', path === '/music');
  const rl = document.getElementById('report-link'); // "Report a problem" on every page, about the page you are on
  rl.hidden = !inboxOn();
  rl.href = pageOf(path) && /:/.test(pageOf(path)) ? `#/report/${pageOf(path)}` : '#/report';
  if (!(path.endsWith('/log'))) window.scrollTo(0, 0);
  countVisit(path);
}
addEventListener('hashchange', route);
route();
sendWaiting();
addEventListener('online', () => sendWaiting());

// ---------- install + offline ----------
const installBtn = document.getElementById('install');
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let deferred;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; installBtn.hidden = false; });
addEventListener('appinstalled', () => { installBtn.hidden = true; });
if (ios && !standalone) installBtn.hidden = false;
installBtn.addEventListener('click', async () => {
  if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; installBtn.hidden = true; }
  else setBanner('To install on iPhone or iPad: tap the Share button, then “Add to Home Screen”.');
});
if ('serviceWorker' in navigator) {
  // a new version was published: load it straight away, unless the member is in the middle of the timer or a report
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOne) return; // the first visit, not an update
    if (/^#\/(t|report)\b|\/log$/.test(location.hash) || document.activeElement?.matches?.('input, textarea, select')) setBanner('A new version of Apex Training is ready. Tap ↻ Refresh at the bottom when you are done.');
    else location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ↻ Refresh: a hard refresh (the installed app has no browser refresh button)
document.getElementById('refresh').addEventListener('click', (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = '↻ Refreshing…'; hardRefresh(); });
