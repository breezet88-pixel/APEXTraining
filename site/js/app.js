// Apex Training member app. Free, no account needed: browse the Workout Library (the coach's own workouts, and
// workouts from the classes the coach runs),
// download or save any workout for offline use, look up exercises, and read and post comments.
// Display only: the content comes from the data files the coach publishes.
import { SITE, ART, kitArt } from './config.js';
import { hardRefresh, h, fill, metaLine, libraryIndex, resolveWorkout, nowIn, searchLibrary, closeMatches, HEALTH_NOTE, STRETCH_HOW, moveOfDay, saDay, msToSaMidnight } from './common.js';
import { buildWorkoutPage, buildWorkoutsPage, fileName, manyFileName } from './download.js';
import { typeInfo, classesOn, addDays, weekdayOf, awayOn } from './classes.js';
import { buildSegments, timerSummary, totalSeconds, secLabel, spokenFor, blockName, halfwayAt, timerName, COUNTDOWN_SEC, aboutTime } from './timer.js';
import { kitOf, noKit } from './kit.js';
import { countingOn, countVisit, countingOff, setCounting } from './count.js';
import { workoutPlan, exerciseFacts, noteLines } from './plan.js';
import { BUILD_FORMATS, buildFormat, settingOf, choicesOf, buildTimer, makeWorkout, roundsOf, MAX_EXERCISES } from './builder.js';
import { readLog, writeLog, addEntry, removeEntry, stats, history, exKey, backupFile, mergeBackup, saToday, percentsIn, bestMax, setMax, removeMax, roundKg } from './progress.js';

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
    const [w, st, lib, cls] = await Promise.all([getJson('workouts.json'), getJson('settings.json'),
      getJson('exercises.json').catch(() => ({ exercises: [] })), getJson('classes.json').catch(() => ({ types: [] }))]);
    const index = libraryIndex(lib);
    // "about": the coach's short description of the class type (Grid, Lift Club…), only when the workout category matches a class name, kept with the workout so it also works offline
    const withAbout = (x) => ({ ...x, about: typeInfo(cls, x.category)?.description || '' });
    data = { workouts: (w.workouts || []).filter((x) => x.published).map((x) => withAbout(resolveWorkout({ ...x, kind: x.kind || (x.club || x.time ? 'class' : 'own') }, index))), settings: st, library: lib, index, classes: cls };
    return true;
  } catch { return false; }
}

const byId = (id) => data?.workouts.find((w) => w.id === id) || mineAll()[id] || savedAll()[id] || null;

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
const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '') || b.id - a.id;

// "🧰 No equipment" or "🧰 Dumbbells, a kettlebell"
function kitLine(w) {
  const list = kitOf(w);
  if (noKit(list)) return '🧰 No equipment needed';
  const items = list.filter((k) => k.item !== 'A mat' && k.item !== 'Water and a towel').map((k, i) => { const t = k.item.replace(/^an? /i, ''); return i && !/^(Skillmill|SkiErg)\b/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t.charAt(0).toUpperCase() + t.slice(1); }); // names stay capitalised
  return `🧰 ${items.join(', ')}`;
}
// What you need, and what to use if you don't have it
// One of the coach's drawings as a faint watermark behind a section (the section has class 'has-wm')
const wm = (src) => (src ? h('img', { class: 'wm', src, alt: '', 'aria-hidden': 'true', loading: 'lazy' }) : null);
// A page title with a watermark behind it
// A page title with a small drawing in front of it
const miniTitle = (src, text, tag = 'h1') => h(tag, { class: 'mini-h' }, h('img', { class: 'mini-art', src, alt: '' }), h('span', {}, text));
const headArt = (src, ...text) => h('div', { class: 'head-art has-wm' }, wm(src), ...text);
function kitView(w) {
  const list = kitOf(w);
  return h('section', { class: 'kit' },
    h('h2', {}, '🧰 What you need'),
    noKit(list) ? h('p', { class: 'okline' }, 'No equipment needed: you can do this one anywhere.') : null,
    h('ul', { class: 'kit-list' }, list.map((k) => h('li', { class: kitArt(k.item) ? 'has-wm' : null }, wm(kitArt(k.item)), h('strong', {}, k.item), k.instead ? h('span', { class: 'sub' }, k.instead) : null))));
}
function card(w) {
  const demos = demosOf(w);
  const cover = demos.length ? null : w.photos?.[0]?.image;
  return h('a', { class: `card${demos.length ? ' wcard' : ''}`, href: `#/w/${w.id}` },
    demos.length ? h('div', { class: `card-demos n${demos.length}` }, demos.map((e) => h('img', { src: e.image, alt: e.name, loading: 'lazy' })))
      : cover ? h('img', { src: cover, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, '🏋️'),
    h('div', { class: 'card-body' },
      h('h3', {}, w.title),
      w.kind === 'class' && w.club ? h('p', { class: 'class-line' }, `From a class · ${w.club}`) : null, // the date is the group heading
      h('p', { class: 'muted' }, [typeLabel(w.category), metaLine(w)].filter(Boolean).join(' · ')),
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
// A little picture for each kind of fact, workout type, timing and class, to make the pages easier to scan
const FACT_ICON = { 'Workout type': '🏷️', Timer: '⏱️', Blocks: '🧱', 'Recovery between blocks': '💧', 'Rest between rounds': '💧', 'Rounds per block': '🔁', 'Reps of each': '🔢', 'Rest between blocks': '💧', Exercises: '🏋️', 'Total time': '⌛',
  Every: '⏰', Rounds: '🔁', 'Block time': '⌛', Rest: '⏸️', Order: '↪️', Sets: '🔢', Reps: '🔢', Time: '⏱️', Work: '🔥', Format: '📋', Calories: '🔥', Level: '📶', Weight: '🏋️' };
const TYPE_ICON = { Conditioning: '🔥', 'Strength and Power': '💪' };
const typeLabel = (c) => (TYPE_ICON[c] ? `${TYPE_ICON[c]} ${c}` : c);
const FORMAT_ICON = { amrap: '🔁', tabata: '⚡', emom: '⏱️', e2mom: '⏲️', i40: '🔥', i45: '💥', acc50: '📈' };
const icon = (e) => h('span', { class: 'ic', 'aria-hidden': 'true' }, e);
// The workout's own demos (each picture once), for its card: tapping any of them opens that workout
const demosOf = (w, max = 4) => [...new Map(w.exercises.filter((e) => e.image).map((e) => [e.image, e])).values()].slice(0, max);
const kv = (pairs, cls = '') => (pairs.length ? h('dl', { class: `kv ${cls}`.trim() }, pairs.map(([k, v]) => h('div', {},
  h('dt', {}, FACT_ICON[k] ? icon(FACT_ICON[k]) : null, k), h('dd', {}, k === 'Workout type' ? typeLabel(v) : v)))) : null);

function exerciseCard(e) {
  return h('li', { class: 'ex' },
    h('h3', {}, e.library_id && data ? h('a', { href: `#/e/${e.library_id}` }, e.name) : e.name),
    kv(exerciseFacts(e), 'ex-facts'),
    e.image ? h('img', { src: e.image, alt: `How to do ${e.name}`, loading: 'lazy' }) : null,
    e.summary ? h('p', { class: 'demo-how' }, h('b', {}, '📖 How: '), e.summary) : null,
    e.muscles ? h('p', {}, h('b', {}, '💪 Muscles: '), e.muscles) : null,
    e.benefit ? h('p', {}, h('b', {}, '✅ Why it helps: '), e.benefit) : null,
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
        h('h2', {}, /warm/i.test(b.heading) ? '🤸 ' : /cool/i.test(b.heading) ? '🧘 ' : '🔥 ', b.heading),
        kv(b.facts, 'block-facts'),
        b.how ? h('p', { class: 'block-how' }, b.how) : null,
        b.again?.length ? h('p', { class: 'block-again' }, '🔁 ', b.exercises.length ? 'Also: ' : 'Again: ', b.again.join(', '), ' (shown above)') : null,
        b.exercises.length ? cards(b.exercises)
          : b.again?.length ? null
          : b.notes?.length ? h('ul', { class: 'note-lines block-notes' }, b.notes.map((l) => h('li', {}, l)))
            : h('p', { class: 'muted' }, 'See the coach’s notes for this block.')))),
    plan.others.length ? h('section', { class: 'block-sec' }, plan.blocks.length ? h('h2', {}, '🏋️ Other exercises') : h('h2', {}, '🏋️ Exercises'), cards(plan.others)) : null);
}

// The warm-up before the workout and the cool-down after it: library stretches picked for the muscles it works
function stretchView(list, kind) {
  if (!list?.length) return null;
  const [title, how] = STRETCH_HOW[kind];
  return h('section', { class: `block-sec stretch-sec ${kind}` }, h('h2', {}, title), h('p', { class: 'block-how' }, how),
    h('div', { class: 'grid lib-grid stretch-grid' }, list.map((x) => h('a', { class: 'card', href: `#/e/${x.id}` },
      x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, '🧘'),
      h('div', { class: 'card-body' }, h('h3', {}, x.name), x.muscles ? h('p', { class: 'card-muscles' }, '💪 ', x.muscles) : null)))));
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
    await Promise.all([...w.exercises.map((e) => e.image), ...[...(w.warmupMoves || []), ...(w.cooldownMoves || [])].map((x) => x.image), w.timer?.image, ...(w.photos || []).map((p) => p.image)].filter(Boolean).map((p) => cache.add(p).catch(() => {})));
  }
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ ...savedAll(), [w.id]: w })); }
  catch { throw new Error('Your browser would not let us save on this device.'); }
}

function removeSaved(w) {
  const all = savedAll();
  delete all[w.id];
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

// ---------- the member's own workouts (Create my own workout): kept on this phone only ----------
const MINE_KEY = 'apex.mine'; // { id: workout }; ids from 900001 so they never clash with the coach's
const MINE_FROM = 900001;
function mineAll() { try { return JSON.parse(localStorage.getItem(MINE_KEY) || '{}') || {}; } catch { return {}; } }
function putMine(w) {
  try { localStorage.setItem(MINE_KEY, JSON.stringify({ ...mineAll(), [w.id]: w })); return true; } catch { return false; }
}
function dropMine(id) {
  const all = mineAll(); delete all[id];
  try { localStorage.setItem(MINE_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}
const nextMineId = () => Math.max(MINE_FROM - 1, ...Object.keys(mineAll()).map(Number).filter(Number.isFinite)) + 1;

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
  return h('section', { class: 'reviews' }, h('h2', {}, '💬 Comments & reviews'), postNote(), commentThread(`workout-${w.id}`));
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
      : h('p', {}, 'Comments are not open yet.'),
    socialButtons(),
    commentsOn() ? h('section', { class: 'reviews' }, postNote(), commentThread('member-comments')) : null);
}

function supportCard() {
  if (!donateOn()) return null;
  return h('section', { class: 'support-card' },
    h('span', { class: 'sc-heart', 'aria-hidden': 'true' }, '❤️'),
    h('h2', {}, `Support Coach ${firstName()}`),
    h('p', {}, `Apex Training is free to use. If you would like to make a contribution or support the app, message ${firstName()} for details on how to contribute.`),
    h('a', { class: 'sc-btn', href: '#/support' }, '♥ How to contribute'));
}

// ---------- Apex branded apparel: coming soon (nothing can be ordered or paid for yet) ----------
const MERCH = [
  { icon: '👕', name: 'T-shirts', sub: 'With the Apex logo, for training and every day.' },
  { icon: '🧢', name: 'Caps', sub: 'The Apex logo on the front.' },
  { icon: '🩳', name: 'Shorts', sub: 'Training shorts with the Apex logo.' },
];
const merchCard = () => h('a', { class: 'build-card merch-card', href: '#/apparel' },
  h('span', { class: 'bc-icon', 'aria-hidden': 'true' }, '🛍️'),
  h('span', {}, h('strong', {}, 'Apex branded apparel ', h('span', { class: 'soon-pill' }, 'Coming soon')), h('span', { class: 'sub' }, 'T-shirts, caps and shorts with the Apex logo.')));
function merchView() {
  setTab('');
  setBanner('');
  const p = coachPhone();
  show(
    h('section', { class: 'merch-hero' },
      h('span', { class: 'hero-logo' }, h('img', { src: 'icons/apex-logo.jpg', alt: 'Apex by Breeze logo', width: 1000, height: 916 })),
      h('h1', {}, '🛍️ Apex branded apparel'),
      h('p', { class: 'soon-big' }, 'Coming soon'),
      h('p', {}, 'Apex T-shirts, caps and shorts are on the way. You can’t order yet: this page will open for orders when the apparel is ready.')),
    h('div', { class: 'merch-grid' }, MERCH.map((m) => h('div', { class: 'merch-item' },
      h('span', { class: 'merch-icon', 'aria-hidden': 'true' }, m.icon),
      h('h2', {}, m.name), h('p', { class: 'sub' }, m.sub), h('span', { class: 'soon-pill' }, 'Coming soon')))),
    p ? h('section', { class: 'panel merch-tell' }, h('h2', {}, '🔔 Want to be the first to know?'),
      h('p', {}, `Message ${firstName()} on WhatsApp and you will hear as soon as the apparel is ready.`),
      h('a', { class: 'btn whatsapp', href: waTo(p, `Hi Coach ${firstName()}, please let me know when the Apex branded apparel is ready. I am interested in: `), target: '_blank', rel: 'noopener noreferrer' }, 'Tell me when it’s ready')) : null,
    h('a', { class: 'back', href: '#/' }, '← Back'));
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
function listView(goalPick = '') {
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
  const goals = (data.library.goals || []).filter((g) => workouts.some((w) => w.goals?.includes(g.id))); // only goals some workout has
  let goal = goals.some((g) => g.id === goalPick) ? goalPick : '';
  let shown = [];
  const box = h('div');
  const bar = h('div', { class: 'dl-bar', role: 'region', 'aria-label': 'Download workouts' });
  const status = h('p', { class: 'muted', role: 'status' });
  const kinds = new Set(workouts.map((w) => w.kind));
  const types = [...new Set(workouts.map((w) => w.category).filter(Boolean))].sort();
  const anyBare = workouts.some((w) => noKit(kitOf(w))) && workouts.some((w) => !noKit(kitOf(w)));
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Show' });
  const typeChips = h('div', { class: 'chips type-tiles', role: 'group', 'aria-label': 'Workout type' });
  const goalChips = h('div', { class: 'chips goal-chips', role: 'group', 'aria-label': 'Goal' });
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
    shown = workouts.filter((w) => (!from || w.kind === from) && (!type || w.category === type) && (!bare || noKit(kitOf(w))) && (!goal || w.goals?.includes(goal))
      && (!q || [w.title, w.category, w.level, w.description, w.club, niceDate(w.date), ...w.exercises.map((e) => e.name), ...kitOf(w).map((k) => k.item)].join(' ').toLowerCase().includes(q)));
    fill(box, shown.length ? groupedByDay(shown, pickCard) : h('p', { class: 'muted pad' }, workouts.length ? 'No workouts match.' : `No workouts yet. ${SITE.coach} adds new workouts regularly.`));
    fill(chips, kinds.size > 1 ? [['', 'All workouts'], ['own', `⭐ ${firstName()}’s workouts`], ['class', '🏟️ From classes']].map(([v, label]) => chip(v, v === from, label, (x) => { from = x; })) : null,
      anyBare ? chip(true, bare, '🧰 No equipment', () => { bare = !bare; }) : null);
    // picture tiles (tap again to show all types); plain chips if a type has no picture
    fill(typeChips, (types.every((c) => ART.types[c]) ? types : ['', ...types]).map((c) => (c && ART.types[c]
      ? h('button', { class: `type-tile has-wm${c === type ? ' on' : ''}`, 'aria-pressed': c === type ? 'true' : 'false', onclick: () => { type = c === type ? '' : c; draw(); } },
        wm(ART.types[c]), h('span', {}, typeLabel(c)))
      : chip(c, c === type, c ? typeLabel(c) : 'All types', (v) => { type = v; }))));
    fill(goalChips, h('span', { class: 'lib-by-label' }, '🎯 Goal:'), chip('', !goal, 'All', () => { goal = ''; }),
      goals.map((g) => chip(g.id, g.id === goal, `${g.icon ? `${g.icon} ` : ''}${g.name}`, (v) => { goal = v; })));
    drawBar();
  };
  show(
    headArt(ART.workouts, miniTitle(ART.mini.workouts, 'Workouts'),
      fresh.size ? h('p', { class: 'okline' }, `${fresh.size} new workout${fresh.size === 1 ? '' : 's'} since your last visit.`) : null,
      h('p', { class: 'muted' }, `Every workout ${SITE.coach} has put up, newest first. They are for everyone: at home, outdoors or at any gym. Tap one to do it, or download one or as many as you like: each download opens on any device without internet and can be printed.`)),
    buildCard(),
    mySection(),
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', placeholder: 'Search by name, type, exercise or equipment', 'aria-label': 'Search workouts', oninput: (e) => { query = e.target.value; draw(); } }),
      kinds.size > 1 || anyBare ? chips : null,
      types.length > 1 ? typeChips : null,
      goals.length ? goalChips : null),
    box,
    workouts.length ? bar : null,
    status,
    askCoach(),
    supportCard());
  draw();
}

// Offline: the workouts saved on this device
function offlineView() {
  setTab('workouts');
  const saved = Object.values(savedAll());
  setBanner('You are offline. Showing the workouts saved on this device.');
  show(h('h1', {}, '💾 Saved workouts'),
    saved.length ? groupedByDay(saved) : h('p', { class: 'muted' }, 'Nothing is saved on this device yet. When you are online, open a workout and tap “Save for offline use”.'));
}

// Your own workout: change it, delete it, or download it
function mineActions(w) {
  const status = h('p', { class: 'muted', role: 'status' });
  return h('div', {},
    h('div', { class: 'actions' },
      data ? h('a', { class: 'btn ghost', href: `#/build/${w.id}` }, '✏️ Edit') : null,
      h('button', { class: 'btn ghost', type: 'button', onclick: async (e) => {
        e.target.disabled = true; status.textContent = 'Preparing your download…';
        try { await download(w); status.textContent = 'Downloaded. Open the file on any device, or print it to PDF.'; }
        catch { status.textContent = 'Could not download. Check your connection and try again.'; }
        e.target.disabled = false;
      } }, 'Download'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => {
        if (!confirm(`Delete “${w.title}” from this phone?`)) return;
        dropMine(w.id); location.hash = '#/workouts';
      } }, '🗑 Delete')),
    status);
}
// The way in: on the home page and at the top of Workouts
const buildCard = () => h('a', { class: 'build-card', href: '#/build' },
  h('img', { class: 'bc-icon mini-art', src: ART.mini.build, alt: '' }),
  h('span', {}, h('strong', {}, 'Create my own workout'), h('span', { class: 'sub' }, 'Choose your exercises and your timing: AMRAP, Tabata, EMOM, E2MOM, 40:20, 45:15 or Accumulator.')));
function mySection() {
  const list = Object.values(mineAll()).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);
  return list.length ? h('section', { class: 'mine' }, h('h2', { class: 'day-head' }, '⭐ My workouts', h('span', { class: 'muted' }, ` · on this phone`)),
    h('div', { class: 'grid' }, list.map(card))) : null;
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
      demoNote(),
      h('h1', {}, w.title),
      w.kind === 'class'
        ? h('p', { class: 'class-line' }, `From ${firstName()}’s class`, w.club ? ` at ${w.club}` : '', w.date ? `, ${niceDate(w.date)}` : '', w.time ? ` · ${w.time}` : '', '.')
        : w.kind === 'mine' ? h('p', { class: 'class-line' }, 'Your own workout, saved on this phone', w.date ? ` · ${niceDate(w.date)}` : '')
        : h('p', { class: 'class-line' }, `By ${SITE.coach}`, w.date ? ` · ${niceDate(w.date)}` : ''),
      w.kind === 'mine' ? mineActions(w) : null,
      h('section', { class: 'glance has-wm' }, wm(ART.types[w.category]), h('h2', {}, '⚡ At a glance'), kv(plan.glance, 'glance-facts'), goodFor(w.goals, 'workouts')),
      kitView(w),
      timerPanel(w),
      w.kind === 'mine' ? null : workoutActions(w),
      w.about ? h('p', { class: 'about' }, h('b', {}, `About ${w.category}: `), w.about) : null,
      notesView(w, plan),
      h('p', { class: 'health-note' }, '⚕️ ', HEALTH_NOTE),
      stretchView(w.warmupMoves, 'warm'),
      planView(w, plan),
      stretchView(w.cooldownMoves, 'cool'),
      photoGallery(w),
      playlist(w),
      logPanel(w, openLog),
      socialOn() && w.kind !== 'mine' ? h('section', { class: 'comment-on' }, h('h2', {}, '💬 Comment on this workout'), socialButtons()) : null,
      data && w.kind !== 'mine' ? comments(w) : null));
  if (openLog) document.getElementById('log')?.scrollIntoView();
}

// ---------- Create my own workout: pick a timing and exercises; it saves on this phone ----------
function buildView(editId = 0) {
  setTab('workouts');
  setBanner('');
  const old = editId ? mineAll()[editId] : null;
  const lib = data.library.exercises || [];
  const libById = new Map(lib.map((x) => [x.id, x]));
  const st = {
    format: old?.build?.format || 'i40',
    value: old?.build?.value ?? '',
    choices: { ...(old?.build?.choices || old?.build?.rests || {}) },
    title: old?.title || '',
    picks: (old?.build?.picks || []).filter((p) => libById.has(p.library_id)).map((p) => ({ ...p })),
  };
  let query = ''; let group = ''; let more = 0;
  const groups = (data.library.equipment || []).map((g) => g.name);
  const fmtBox = h('div', { class: 'build-formats', role: 'radiogroup', 'aria-label': 'Timing' });
  const fmtInfo = h('div', { class: 'build-info' });
  const chosenBox = h('div', { class: 'build-chosen' });
  const results = h('div', { class: 'build-results' });
  const summary = h('p', { class: 'build-summary', role: 'status' });
  const msg = h('p', { class: 'muted', role: 'status' });
  const accRounds = h('p', { class: 'acc-rounds' }); // the accumulator: one round per exercise
  const f = () => buildFormat(st.format);
  const max = () => f()?.max || MAX_EXERCISES;
  const selectOf = (s, value, set) => h('label', { class: 'build-set' }, h('span', {}, s.label),
    h('select', { onchange: (e) => { set(Number(e.target.value)); drawSummary(); } },
      s.options.map((o) => h('option', { value: o, selected: o === value ? true : null }, s.unit === 'sec' ? (o ? secLabel(o) : 'No rest') : `${o} ${s.unit}`))));
  const drawFormats = () => {
    fill(fmtBox, BUILD_FORMATS.map((x) => h('button', { type: 'button', class: `chip${x.id === st.format ? ' on' : ''}`, role: 'radio', 'aria-checked': x.id === st.format ? 'true' : 'false',
      onclick: () => { st.format = x.id; st.value = ''; st.choices = {}; drawFormats(); drawChosen(); } }, icon(FORMAT_ICON[x.id] || '⏱️'), x.label)));
    const fx = f();
    const more = choicesOf(fx, st.choices);
    fill(fmtInfo, h('p', {}, fx.how),
      h('div', { class: 'build-sets' },
        fx.setting ? selectOf(fx.setting, settingOf(fx, st.value), (v) => { st.value = v; }) : null,
        fx.id === 'acc50' ? h('div', { class: 'build-set' }, h('span', {}, 'Rounds'), accRounds) : null,
        (fx.choices || []).map((r) => selectOf(r, more[r.key], (v) => { st.choices[r.key] = v; }))),
      fx.max ? h('p', { class: 'muted note' }, `Up to ${fx.max} exercises for this one.`) : null);
    drawSummary();
  };
  const drawSummary = () => {
    const n = Math.min(st.picks.length, max());
    accRounds.textContent = n ? `${n} (one per exercise)` : 'One per exercise';
    const names = st.picks.slice(0, n).map((p) => libById.get(p.library_id)?.name || '');
    const r = roundsOf(st.format, st.value, n, st.choices, (t) => (t ? totalSeconds(buildSegments(t, names)) : 0));
    const time = (sec) => secLabel(sec);
    // "1 round: 6 exercises = 6 min, then 1 min rest. 3 rounds = 20 min in total."
    fill(summary, !n || !r ? 'Add at least one exercise.' : [
      h('span', { class: 'bs-line' }, r.roundSec ? `1 round: ${n} exercise${n === 1 ? '' : 's'} = ${time(r.roundSec)}${r.restSec ? `, then ${secLabel(r.restSec)} rest` : ''}.` : `${r.rounds} rounds, one more exercise each round.`),
      h('span', { class: 'bs-line' }, `${r.rounds} round${r.rounds === 1 ? '' : 's'} = ${time(r.totalSec)} in total${r.rounds > 1 && r.restSec ? ' (no rest needed after the last round)' : ''}.`)]);
  };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= st.picks.length) return; [st.picks[i], st.picks[j]] = [st.picks[j], st.picks[i]]; drawChosen(); };
  const drawChosen = () => {
    const fx = f();
    fill(chosenBox, st.picks.length ? h('ol', { class: 'build-list' }, st.picks.map((p, i) => {
      const x = libById.get(p.library_id);
      return h('li', { class: i >= max() ? 'over' : '' },
        x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('span', { class: 'ph', 'aria-hidden': 'true' }, '🏋️'),
        h('div', { class: 'bl-main' }, h('strong', {}, x.name),
          fx.reps ? h('input', { type: 'text', value: p.reps || '', maxlength: 40, placeholder: 'Reps, e.g. 10 reps or 12 cals', 'aria-label': `Reps for ${x.name}`, oninput: (e) => { p.reps = e.target.value; } }) : null,
          i >= max() ? h('span', { class: 'sub' }, `Not used: ${fx.label} takes up to ${max()}.`) : null),
        h('div', { class: 'bl-btns' },
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${x.name} up`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${x.name} down`, disabled: i === st.picks.length - 1, onclick: () => move(i, 1) }, '↓'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${x.name}`, onclick: () => { st.picks.splice(i, 1); drawChosen(); drawResults(); } }, '✕')));
    })) : h('p', { class: 'muted' }, 'No exercises yet. Find them below and tap + to add them, in the order you want to do them.'));
    drawSummary();
  };
  const drawResults = () => {
    const list = searchLibrary(lib, query, group);
    const shownN = 24 + more;
    const full = st.picks.length >= MAX_EXERCISES;
    fill(results, list.length ? [h('div', { class: 'grid lib-grid build-grid' }, list.slice(0, shownN).map((x) => {
      const n = st.picks.filter((p) => p.library_id === x.id).length;
      return h('button', { type: 'button', class: `card build-pick${n ? ' picked' : ''}`, disabled: full, 'aria-label': `Add ${x.name}`,
        onclick: () => { if (st.picks.length >= MAX_EXERCISES) return; st.picks.push({ library_id: x.id, reps: '' }); drawChosen(); drawResults(); } },
        x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, / stretches$/.test(x.equipment) ? '🧘' : '🏋️'),
        h('div', { class: 'card-body' }, h('h3', {}, x.name), x.summary ? h('p', { class: 'muted summary' }, x.summary) : null, h('span', { class: 'add-tag' }, n ? `✓ Added${n > 1 ? ` ×${n}` : ''} · + again` : '+ Add')));
    })), list.length > shownN ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { more += 24; drawResults(); } }, `Show more (${list.length - shownN} more)`) : null]
      : h('p', { class: 'muted' }, `Nothing found for “${query}”.`), full ? h('p', { class: 'muted note' }, `That is the most: ${MAX_EXERCISES} exercises.`) : null);
  };
  const save = (start) => {
    const n = Math.min(st.picks.length, max());
    if (!n) { msg.textContent = 'Add at least one exercise first.'; return; }
    const raw = makeWorkout({ id: old?.id || nextMineId(), title: st.title, format: st.format, value: st.value, choices: st.choices, picks: st.picks }, old?.date || saToday());
    const w = resolveWorkout(raw, data.index);
    w.duration_min = Math.max(1, Math.round(totalSeconds(buildSegments(w.timer, w.exercises.map(timerName))) / 60));
    if (!putMine(w)) { msg.textContent = 'Your browser would not let us save on this phone.'; return; }
    location.hash = start ? `#/t/${w.id}` : `#/w/${w.id}`;
  };
  show(
    h('a', { class: 'back', href: '#/workouts' }, '← Workouts'),
    headArt(ART.create, miniTitle(ART.mini.build, old ? 'Edit my workout' : 'Create my own workout'),
      h('p', { class: 'muted' }, 'Choose your own exercises and your timing, then start the timer. It saves on this phone only.')),
    h('section', { class: 'build-step' }, h('h2', {}, '⏱️ 1. Choose your timing'), fmtBox, fmtInfo),
    h('section', { class: 'build-step' }, h('h2', {}, '🏋️ 2. Your exercises'), chosenBox,
      h('h3', { class: 'build-find' }, '🔎 Add exercises'),
      h('div', { class: 'toolbar' },
        h('input', { type: 'search', placeholder: 'Search the exercise library', 'aria-label': 'Search the exercise library', oninput: (e) => { query = e.target.value; more = 0; drawResults(); } }),
        h('select', { 'aria-label': 'Group', onchange: (e) => { group = e.target.value; more = 0; drawResults(); } },
          h('option', { value: '' }, 'All groups'), groups.map((g) => h('option', { value: g }, g)))),
      results),
    h('section', { class: 'build-step' }, h('h2', {}, '💾 3. Name it and save'),
      h('input', { type: 'text', value: st.title, maxlength: 80, placeholder: 'Name (optional), e.g. Monday legs', 'aria-label': 'Workout name', oninput: (e) => { st.title = e.target.value; } }),
      summary,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => save(true) }, '▶ Save and start the timer'),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => save(false) }, 'Save')),
      msg),
    h('p', { class: 'health-note' }, '⚕️ ', HEALTH_NOTE));
  drawFormats(); drawChosen(); drawResults();
}

// ---------- home: what Apex Training is, at a glance ----------
// Kept short on purpose: one big next step, the music, and one move to try.
let midnightTimer = 0; // Move of the day: see moveOfDay in common.js
// The day's move is also kept on the phone, so it can never change before 12am, even if the library changes
function todaysMove(lib) {
  const day = saDay();
  try {
    const kept = JSON.parse(localStorage.getItem('apex.move') || 'null');
    const x = kept?.day === day && lib.find((e) => e.id === kept.id);
    if (x) return x;
  } catch { /* nothing kept */ }
  const x = moveOfDay(lib);
  try { if (x) localStorage.setItem('apex.move', JSON.stringify({ day, id: x.id })); } catch { /* private browsing */ }
  return x;
}
function musicCard(m) {
  return h('a', { class: 'music-card', href: m.url, target: '_blank', rel: 'noopener noreferrer' },
    h('span', { class: 'music-icon', 'aria-hidden': 'true' }, '🎵'),
    h('span', {}, h('strong', {}, m.title || 'Today’s playlist'), h('span', { class: 'sub' }, 'Tap to play it on YouTube')));
}
function homeView() {
  setTab('home');
  setBanner('');
  const lib = (data.library.exercises || []).filter((x) => x.image);
  const move = todaysMove(lib); // a different move each day, from 12am SA time, the same all day
  // left open overnight: show the new move at 12am
  clearTimeout(midnightTimer);
  midnightTimer = setTimeout(() => { if (/^#?\/?$/.test(location.hash)) homeView(); }, msToSaMidnight() + 1000);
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
      // the moves in the latest workout: tap any of them to open that workout
      latest && demosOf(latest, 12).length ? h('div', { class: 'strip', 'aria-label': `The moves in ${latest.title}` }, demosOf(latest, 12).map((e) =>
        h('a', { class: 'strip-card', href: `#/w/${latest.id}` }, h('img', { src: e.image, alt: e.name, loading: 'lazy' })))) : null),
    music?.url ? musicCard(music) : null,
    move ? h('a', { class: 'move', href: `#/e/${move.id}` },
      h('img', { src: move.image, alt: '' }),
      h('span', {}, h('span', { class: 'kicker' }, '⭐ Move of the day'), h('strong', {}, move.name), h('span', { class: 'sub' }, move.summary || 'Tap to see how to do it'))) : null,
    buildCard(),
    merchCard(),
    supportCard(),
    askCoach(),
    inPerson());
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
      h('span', { class: 'sub' }, [awayOn(data.classes, nowIn(SITE.timezone).date) ? `${firstName()} is on leave.` : '', c ? `Next: ${c.type}, ${c.when} ${c.time}.` : '', tap].filter(Boolean).join(' ')))];
  if (!vaLink()) return h('a', { class: 'move in-person', href: '#/week' }, text('Tap to see the classes.'));
  return h('div', { class: 'move in-person has-links' }, h('div', { class: 'in-top' }, text('')),
    h('div', { class: 'actions' }, vaButton(), h('a', { class: 'btn ghost small', href: '#/week' }, 'This week’s timetable')));
}
// The coach's own link to their classes on Virgin Active's site (coach app → Schedule)
const vaLink = () => data?.settings?.va_link || '';
const vaButton = () => (vaLink() ? h('a', { class: 'btn small va-link', href: vaLink(), target: '_blank', rel: 'noopener noreferrer' }, `${firstName()}’s classes at Virgin Active ↗`) : null);

// ---------- music: the coach's YouTube playlists, newest first ----------
// Just links to YouTube (on phones, the YouTube app), not tied to any workout, so members play them in their own YouTube account.
function musicItems() {
  if (!data) return [];
  const seen = new Set();
  const urls = [];
  for (const w of [...data.workouts].sort((x, y) => -byDate(x, y))) { // oldest first, so a playlist keeps its number
    for (const p of w.playlist || []) {
      if (!p.url || seen.has(p.url)) continue;
      seen.add(p.url);
      urls.push(p);
    }
  }
  return urls.map((p, i) => ({ url: p.url, title: p.title || `Playlist ${i + 1}` })).reverse();
}
function musicView() {
  setTab('');
  setBanner('');
  const today = data.settings.music;
  const items = musicItems();
  show(
    headArt(ART.music, h('h1', {}, '🎵 Music'),
      h('p', { class: 'muted' }, 'Tap a playlist to play it on YouTube. If you are signed in to YouTube, it opens in your own account.')),
    today?.url ? musicCard(today) : null,
    h('div', { class: 'music-list' }, items.length ? items.map((x) => h('div', { class: 'music-item' },
      h('a', { class: 'music-play', href: x.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'music-dot', 'aria-hidden': 'true' }, '▶'),
        h('span', {}, h('strong', {}, x.title), h('span', { class: 'sub muted' }, 'Tap to play it on YouTube')))))
      : h('p', { class: 'muted' }, `${SITE.coach} adds playlists here.`)));
}

// ---------- this week: the coach's classes, Monday to Sunday ----------
function nextClass() {
  const now = nowIn(SITE.timezone);
  for (let i = 0; i < 90; i++) { // up to 90 days ahead, so a class after the coach's leave is found
    const day = addDays(now.date, i);
    const c = classesOn(data.classes, day).find((x) => i > 0 || x.time >= now.time);
    if (c) return { ...c, when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayMonth(day), dateText: niceDate(day) };
  }
  return null;
}
// "Mon 12 Jan"
const dayMonth = (d) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${d}T00:00:00Z`)).replace(',', '');
// The coach is on leave today (or the leave starts within the week shown): what to tell members
function leaveNote(days) {
  const a = days.map((d) => awayOn(data.classes, d)).find(Boolean);
  if (!a) return null;
  const c = nextClass();
  const back = addDays(a.to, 1);
  return h('p', { class: 'leave-note' }, h('strong', {}, `🌴 ${firstName()} is on leave. `),
    `No classes until ${dayMonth(back)}.`, c && c.date >= back ? ` First class back: ${c.type}, ${dayMonth(c.date)} at ${c.time}, ${c.club}.` : '',
    a.note ? ` ${a.note}` : '', ' Every workout in this app is still here, free, any time.');
}
// This week or next week ("#/classes/next"), Monday to Sunday in South African time
function weekView(next = false) {
  setTab('classes');
  setBanner('');
  const now = nowIn(SITE.timezone);
  const monday = addDays(now.date, -((weekdayOf(now.date) + 6) % 7) + (next ? 7 : 0));
  const days = [...Array(7)].map((_, i) => addDays(monday, i));
  const shortDay = (d) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${d}T00:00:00Z`));
  const count = days.reduce((a, d) => a + classesOn(data.classes, d).length, 0);
  const which = next ? 'next week' : 'this week';
  show(
    h('h1', {}, '📅 Weekly classes'),
    h('nav', { class: 'seg seg-2', 'aria-label': 'Which week' },
      h('a', { href: '#/classes', class: next ? '' : 'on', 'aria-current': next ? null : 'page' }, 'This week'),
      h('a', { href: '#/classes/next', class: next ? 'on' : '', 'aria-current': next ? 'page' : null }, 'Next week →')),
    h('p', { class: 'muted' }, `${shortDay(days[0])} to ${shortDay(days[6])}. `, count ? `${SITE.coach} also coaches classes in person: ${count} ${which}. Tap one to see what it is.` : `No classes on the timetable ${which}.`),
    leaveNote(days.filter((d) => d >= now.date)),
    vaLink() ? h('div', { class: 'actions' }, vaButton()) : null,
    h('p', { class: 'muted note' }, 'Can’t make a class, or not a member of the gym? Every workout in this app is for everyone, free, under Workouts.'),
    days.map((d) => {
      const list = classesOn(data.classes, d);
      const today = d === now.date;
      return h('section', { class: `week-day${today ? ' today' : ''}${d < now.date ? ' past' : ''}` },
        h('h2', { class: 'day-head' }, today ? `Today · ${shortDay(d)}` : shortDay(d)),
        list.length ? list.map((c) => {
          const t = typeInfo(data.classes, c.type);
          return h('details', { class: 'week-class' },
            h('summary', { class: t?.image ? 'has-wm' : null }, wm(t?.image),
              h('span', { class: 'wc-time' }, c.time),
              h('span', { class: 'wc-main' }, h('strong', {}, c.type),
                h('span', { class: 'sub muted' }, [`📍 ${[c.club, c.place].filter(Boolean).join(', ')}`, t?.minutes ? `${t.minutes} min` : '', c.adhoc ? 'extra class' : ''].filter(Boolean).join(' · ')))),
            h('p', { class: 'class-line' }, `📅 ${shortDay(d)}, ${c.time}`, h('br'), `📍 ${[c.club, c.place].filter(Boolean).join(', ')}`),
            t?.description ? h('p', {}, t.description) : h('p', { class: 'muted' }, `Ask ${SITE.coach} about this class.`),
            h('div', { class: 'actions' },
              t?.link ? h('a', { class: 'btn ghost', href: t.link, target: '_blank', rel: 'noopener noreferrer' }, 'Virgin Active page') : null));
        }) : h('p', { class: 'muted rest' }, awayOn(data.classes, d) ? `🌴 No classes: ${firstName()} is on leave` : '😴 No classes'));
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
    h('h2', {}, w.kind === 'own' ? '⏱ Timer' : '⏱ Class timer'),
    summary ? h('p', { class: 'facts' }, summary, total ? h('span', { class: 'muted' }, ` · ${aboutTime(total)}`) : null) : null,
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
          return h('div', { class: list.length > 1 ? 'tex-one multi' : 'tex-one' }, h('p', { class: 'tex-name' }, timerName(e)), f ? h('p', { class: 'tex-facts' }, f) : null,
            tag !== 'Next' && list.length <= 2 && (e.variation ? e.cues : e.summary) ? h('p', { class: 'tex-how' }, e.variation ? e.cues : e.summary) : null); // a variation: the coach's note, not the base move's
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
  const hush = () => voice?.cancel();
  const talk = (text, cut = true) => { if (sound) say(text, cut); };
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
    phase.textContent = s.phase === 'work' ? (s.countUp ? '🔥 GO' : '🔥 WORK') : s.recovery ? '💧 RECOVERY' : s.phase === 'rest' ? '😮‍💨 REST' : '⏳ GET READY';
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
    if (box.dataset.phase === 'done') { nextPanel.hidden = false; logSlot.replaceChildren(); } // starting again
    i = Math.max(0, Math.min(segs.length - 1, k));
    left = segs[i].countUp ? 0 : segs[i].sec;
    paint();
    if (announce && running) talk(spokenFor(segs, i));
  };
  const finish = () => {
    running = false;
    clearInterval(tick);
    box.dataset.phase = 'done';
    phase.textContent = '🎉 DONE';
    clock.textContent = segs[i].countUp ? fmt(left) : '0:00';
    label.textContent = 'Great work!';
    nextEl.textContent = '';
    step.textContent = '';
    drawn = -1;
    nowPanel.classList.add('has-wm');
    nowPanel.replaceChildren(wm(ART.done), h('p', { class: 'tex-tag' }, 'Done'), h('p', { class: 'tex-name' }, 'Great work! Log it below, or start again.'));
    nextPanel.replaceChildren();
    nextPanel.hidden = true;
    beep(660, 700);
    talk('Done. Great work!');
    startBtn.textContent = '↺ Start again';
    // the log form, right under the timer (full screen closes so it can be seen)
    if (stage.classList.contains('full')) setFull(false);
    logSlot.replaceChildren(logPanel(w, true));
    setTimeout(() => logSlot.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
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
      if (half !== null && was > half && left <= half && left > COUNTDOWN_SEC) { if (voice && sound) talk('Halfway', false); else beep(660, 150); }
      if (after !== before && after > 0 && after <= COUNTDOWN_SEC) { if (voice && sound && s.sec >= COUNTDOWN_SEC + 3) talk(String(after)); else beep(880, 120); }
      if (left <= 0) {
        if (i === segs.length - 1) { finish(); return; }
        const over = -left; // the bit of time past zero carries into the next step, so the timer keeps true time
        go(i + 1);
        left = segs[i].countUp ? over : left - over;
        beep(segs[i].phase === 'work' ? 1320 : 520, 400);
        talk(spokenFor(segs, i));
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
    if (running) { last = performance.now(); tick = setInterval(loop, 100); wake(); if (left === (segs[i].countUp ? 0 : segs[i].sec)) talk(spokenFor(segs, i)); } // a tap starts the voice (iPhone needs one)
    else { clearInterval(tick); lock?.release?.().catch(() => {}); lock = null; hush(); }
    startBtn.textContent = running ? '⏸ Pause' : '▶ Resume';
  } }, '▶ Start');
  const logSlot = h('div', { class: 'log-slot' }); // the log form appears here when the timer is done
  const soundBtn = h('button', { class: 'btn ghost', type: 'button', 'aria-pressed': 'true', onclick: () => {
    sound = !sound; soundBtn.textContent = sound ? '🔊 Sound on' : '🔇 Sound off'; soundBtn.setAttribute('aria-pressed', String(sound));
    if (!sound) hush();
  } }, '🔊 Sound on');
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
        soundBtn, fullBtn)),
    nowPanel, nextPanel);
  stopTimer = () => { document.removeEventListener('fullscreenchange', onFsChange); if (stage.classList.contains('full')) setFull(false); clearInterval(tick); hush(); lock?.release?.().catch(() => {}); document.removeEventListener('visibilitychange', onVisible); audio?.close?.().catch(() => {}); };
  go(0);
  show(
    h('a', { class: 'back', href: `#/w/${w.id}` }, `← ${w.title}`),
    h('p', { class: 'muted' }, timerSummary(w.timer)),
    stage,
    logSlot,
    h('p', { class: 'muted note' }, 'Keep this page open while you train. The screen stays on where your phone allows it. Tap ⛶ Full screen to fill the whole phone. With sound on, the timer calls out each exercise, says “Halfway” in the middle of each work round, and counts down 4, 3, 2, 1 at the end of every interval (turn your phone’s volume up).'),
    h('p', { class: 'health-note' }, '⚕️ ', HEALTH_NOTE));
}

// ---------- my progress: kept only on this phone (no sign-in, no profile) ----------
const niceShort = (iso) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
const setLine = (s) => { const kg = s.weight && (/^\d+([.,]\d+)?$/.test(s.weight.trim()) ? `${s.weight.trim()} kg` : s.weight); return [kg, s.reps && (kg ? `× ${s.reps}` : s.reps)].filter(Boolean).join(' '); };
const label = (text, input) => h('label', { class: 'field' }, h('span', {}, text), input);

function lastTimeLine(e) {
  if (!e.name) return null;
  const [last] = history(readLog(), exKey(e));
  return last ? h('p', { class: 'last-time' }, `Your last time: ${setLine(last)} · ${niceShort(last.day)}`) : null;
}

// Strength and Power "@ 70%": the member's own weights, from their best lift (kept on this phone with their progress)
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
      done.length ? h('div', { class: 'past' }, h('h3', {}, 'Your results'), h('div', { class: 'history' }, done.slice(0, 10).map((x) => h('div', { class: 'hist' },
        h('div', { class: 'hist-head' }, h('strong', {}, niceDate(x.day))),
        Object.values(x.sets).length ? h('ul', { class: 'hist-sets' }, Object.values(x.sets).map((v) => h('li', {}, `${v.name}: `, h('strong', {}, setLine(v))))) : h('p', { class: 'muted' }, 'Done (no weights or reps logged).'),
        x.note ? h('p', { class: 'hist-note' }, `“${x.note}”`) : null))),
        done.length > 10 ? h('p', { class: 'muted' }, `Showing your last 10 of ${done.length}.`) : null) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: form }, done.length ? '✓ Log it again' : '✓ I did this workout'),
        h('a', { class: 'btn ghost', href: '#/progress' }, 'My progress')));
  };
  function form() {
    const log = readLog();
    const day = h('input', { type: 'date', value: saToday(), max: saToday() });
    const rows = w.exercises.filter((e) => e.name).slice(0, 40).map((e) => {
      const [last] = history(log, exKey(e));
      const weight = h('input', { type: 'text', inputmode: 'decimal', maxlength: 30, placeholder: last?.weight ? `last ${last.weight}` : 'kg', 'aria-label': `${e.name}: weight` });
      const timed = /\b(sec|min)\b/.test(e.reps || '');
      const reps = h('input', { type: 'text', maxlength: 30, placeholder: last?.reps ? `last ${last.reps}` : timed ? 'result' : 'reps', 'aria-label': `${e.name}: ${timed ? 'reps, calories or metres' : 'reps'}` });
      return { e, weight, reps };
    });
    const note = h('textarea', { rows: 2, maxlength: 500, placeholder: 'How did it go? (optional)' });
    const status = h('p', { role: 'status', class: 'err' });
    fill(box, h('h2', {}, '✅ Log this workout'),
      label('Date', day),
      rows.length ? h('div', { class: 'log-rows' },
        h('p', { class: 'muted note' }, 'Fill in what you want to track, for example the weight and reps, or the calories or metres on a machine. Next time you see it here and on the workout page.'),
        h('div', { class: 'log-row log-head', 'aria-hidden': 'true' }, h('span', {}, 'Exercise'), h('span', {}, 'Weight'), h('span', {}, 'Result')),
        rows.map((r) => h('div', { class: 'log-row' }, h('span', {}, r.e.name), r.weight, r.reps))) : null,
      label('Note', note),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => {
          if (!/^\d{4}-\d\d-\d\d$/.test(day.value) || day.value > saToday()) { status.textContent = 'Pick a date up to today.'; return; }
          const sets = {};
          for (const r of rows) if (r.weight.value.trim() || r.reps.value.trim()) sets[exKey(r.e)] = { name: r.e.name, weight: r.weight.value, reps: r.reps.value };
          if (!writeLog(addEntry(log, { day: day.value, workout: w, sets, note: note.value }))) { status.textContent = 'Your browser would not let us save on this phone.'; return; }
          navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear it when space runs low
          draw(`Logged for ${niceDate(day.value)}. Well done!`);
        } }, 'Save'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => draw() }, 'Cancel')),
      status);
  }
  if (open) form(); else draw();
  return box;
}

// On an exercise page: your last few times
function myExercise(x) {
  const list = history(readLog(), `l:${x.id}`);
  if (!list.length) return null;
  return h('section', { class: 'mine' }, h('h2', {}, '📋 Your record'),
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
    headArt(ART.progress, miniTitle(ART.mini.progress, 'My progress'),
      h('p', { class: 'muted' }, '🔒 Kept only on this phone. No sign-in, and nobody else can see it.')),
    d.log.length ? [
      h('section', { class: 'this-week' },
        h('h2', {}, '📅 This week ', h('span', { class: 'muted' }, `· ${short(s.weekStart, { day: 'numeric', month: 'short' })} to ${short(s.days[6].day, { day: 'numeric', month: 'short' })}`)),
        h('p', { class: 'week-count' }, s.week ? `${s.week} workout${s.week === 1 ? '' : 's'} so far` : 'No workouts yet this week'),
        h('ol', { class: 'week-days', 'aria-label': 'This week, Monday to Sunday' }, s.days.map((x) => h('li', {
          class: `${x.count ? 'done' : ''}${x.today ? ' today' : ''}${x.future ? ' future' : ''}`.trim(),
          'aria-label': `${short(x.day, { weekday: 'long' })}${x.today ? ' (today)' : ''}: ${x.count ? `${x.count} workout${x.count === 1 ? '' : 's'}` : 'no workout'}`,
        }, h('span', { class: 'wd' }, short(x.day, { weekday: 'short' }).slice(0, 3)), h('span', { class: 'mark', 'aria-hidden': 'true' }, x.count ? (x.count > 1 ? `✓${x.count}` : '✓') : '·'))))),
      h('section', { class: 'streaks' },
        h('h2', {}, '🔥 Streaks'),
        streaks.length ? h('div', { class: 'tiles' }, streaks)
          : h('p', { class: 'muted' }, s.streak === 1 ? 'Do a workout next week too, and you have a streak going.' : 'Train on two days in a row, or in two weeks in a row, to start a streak.')),
      s.thisWeek.length ? h('section', {}, h('h2', {}, '✅ This week’s workouts'), h('div', { class: 'history' }, s.thisWeek.map((x) => h('div', { class: 'hist' },
          h('div', { class: 'hist-head' }, h('strong', {}, niceDate(x.day)), ' ', x.workout_id && known(x.workout_id) ? h('a', { href: `#/w/${x.workout_id}` }, x.title) : h('span', {}, x.title)),
          Object.values(x.sets).length ? h('p', { class: 'muted' }, Object.values(x.sets).map((v) => `${v.name}: ${setLine(v)}`).join(' · ')) : null,
          x.note ? h('p', {}, x.note) : null,
          confirmDelete('Delete', 'Delete this entry?', () => { writeLog(removeEntry(readLog(), x.id)); progressView(); }))))) : null,
    ] : h('div', { class: 'panel has-wm start-panel' }, wm(ART.start), h('p', {}, h('strong', {}, '🏁 Nothing logged yet.')), h('p', { class: 'muted' }, 'Open a workout and tap “✓ I did this workout”, or finish the class timer.'),
      h('a', { class: 'btn', href: '#/workouts' }, 'Pick a workout')),
    Object.keys(d.maxes || {}).length ? h('section', {}, h('h2', {}, '🏋️ Best lifts for % weights'),
      h('p', { class: 'muted' }, 'Used to work out “@ 70%” on Strength and Power workouts. Change one on a workout that uses it.'),
      h('ul', { class: 'pbs' }, Object.entries(d.maxes).map(([k, m]) => h('li', {},
        /^l:\d+$/.test(k) && data?.index.get(Number(k.slice(2))) ? h('a', { href: `#/e/${k.slice(2)}` }, m.name || 'Exercise') : m.name || 'Exercise',
        h('strong', {}, ` ${m.kg} kg`), m.reps > 1 ? ` × ${m.reps}` : '',
        ' ', h('button', { class: 'linkish', type: 'button', 'aria-label': `Remove ${m.name}`, onclick: () => { writeLog(removeMax(readLog(), k)); progressView(); } }, 'Remove'))))) : null,
    h('section', { class: 'backup' },
      h('h2', {}, '💾 Backup'),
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

// ---------- privacy (POPIA) ----------
function privacyView() {
  setTab('');
  setBanner('');
  const gpc = navigator.globalPrivacyControl === true;
  const box = h('input', { type: 'checkbox', id: 'count-me', checked: !countingOff(), disabled: gpc, onchange: (e) => { setCounting(e.target.checked); privacyView(); } });
  show(
    h('h1', {}, '🔒 Privacy'),
    h('p', {}, `Apex Training is run by ${SITE.coach}. It is free and needs no sign-in. This page explains, in plain words, what the app keeps and why (as the Protection of Personal Information Act, POPIA, asks).`),
    ...(countingOn() ? [
      h('h2', {}, '👀 Counting visits'),
      h('p', {}, `To know which workouts and exercises are useful, the app counts how many times each page is opened per day, and how many phones visited that day. It sends only the page (for example “workout 12”) and whether this is the phone’s first visit today. ${SITE.coach} sees totals only.`),
      h('ul', {}, h('li', {}, 'No names, email addresses or phone numbers.'), h('li', {}, 'No cookies, no advertising, no tracking on other websites.'),
        h('li', {}, 'Your internet address (IP address) is not stored, and nothing can link a count back to you or your phone.')),
      h('p', { class: 'panel' }, box, ' ', h('label', { for: 'count-me' }, 'Count my visits on this phone'),
        gpc ? h('span', { class: 'muted note' }, ' Your browser asks websites not to track you (Global Privacy Control), so this phone is never counted.') : null),
    ] : [
      h('h2', {}, '🚫 Nothing is collected'),
      h('p', {}, 'The app does not count visits and sends nothing about you anywhere.'),
      h('ul', {}, h('li', {}, 'No names, email addresses or phone numbers.'), h('li', {}, 'No cookies, no advertising, no tracking on other websites.')),
    ]),
    h('h2', {}, '📈 My progress'),
    h('p', {}, 'The workouts you log and the weights you use are kept only on your phone. They are never sent to anyone, including Apex Training. You can delete them at any time on the My progress page.'),
    h('p', {}, 'To mark new workouts, your phone remembers which workouts you have already seen. That list also stays on your phone and is never sent anywhere.'),
    h('h2', {}, '🌐 Where it is kept'),
    h('p', {}, `The app is hosted on GitHub Pages${countingOn() ? ', and the visit totals are kept by Cloudflare, a web hosting company' : ''}. Comments you post on Facebook, Instagram or GitHub, and WhatsApp messages you send, follow those companies’ own privacy rules.`),
    h('h2', {}, '💬 Questions'),
    h('p', {}, `Ask ${SITE.coach} on Facebook or Instagram.`),
    socialButtons());
}

// ---------- exercise library ----------
function sourceLinks(list) {
  if (!list?.length) return null;
  return h('p', { class: 'muted note' }, 'Guidance: ', list.map((s, i) => [i ? ' · ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title)]));
}

// Other versions of the same exercise (linked with variation_of): the original and every variation of it
function variationsOf(x) {
  const base = x.variation_of || x.id;
  const list = (data.library.exercises || []).filter((e) => e.id !== x.id && (e.id === base || e.variation_of === base));
  if (!list.length) return null;
  return h('section', { class: 'variations' }, h('h2', {}, '🔁 Variations'),
    h('div', { class: 'grid lib-grid' }, list.map((e) => h('a', { class: 'card', href: `#/e/${e.id}` },
      e.image ? h('img', { src: e.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, '🏋️'),
      h('div', { class: 'card-body' }, h('h3', {}, e.name))))));
}
// "Good for: 🔥 Weight loss ⚡ Conditioning": each goal opens the workouts or exercises for that goal
function goodFor(ids, where) {
  const list = (data.library.goals || []).filter((g) => ids?.includes(g.id));
  return list.length ? h('p', { class: 'ex-goals' }, h('b', {}, '🎯 Good for: '), list.map((g) =>
    h('a', { class: 'chip goal-chip', href: `#/${where}/goal/${g.id}` }, `${g.icon ? `${g.icon} ` : ''}${g.name}`))) : null;
}
// The library can be viewed by equipment or by goal; the choice is remembered on the phone
const LIB_BY = 'apex.libby';
const libBy = () => { try { return localStorage.getItem(LIB_BY) === 'goal' ? 'goal' : 'equipment'; } catch { return 'equipment'; } };
function libraryView(goalOpen = '') {
  setTab('exercises');
  setBanner('');
  const lib = data.library;
  const groups = (lib.equipment || []).map((q) => q.name);
  for (const x of lib.exercises) if (x.equipment && !groups.includes(x.equipment)) groups.push(x.equipment);
  const goals = lib.goals || [];
  let by = goals.length && (goalOpen || libBy() === 'goal') ? 'goal' : 'equipment';
  let query = '';
  const group = ''; // every group shows, each as its own drop-down
  const list = h('div');
  const online = h('div');
  const byChips = h('div', { class: 'chips lib-by', role: 'group', 'aria-label': 'View the exercises by' });
  const drawBy = () => fill(byChips, h('span', { class: 'lib-by-label' }, 'View by:'), [['equipment', '🏋️ Equipment'], ['goal', '🎯 Goal']].map(([k, label]) =>
    h('button', { type: 'button', class: `chip${by === k ? ' on' : ''}`, 'aria-pressed': String(by === k),
      onclick: () => { by = k; goalOpen = ''; try { localStorage.setItem(LIB_BY, k); } catch { /* private window */ } drawBy(); draw(); } }, label)));
  const draw = () => {
    const q = query.trim();
    // the library's exercises by name (other names and plurals work too); best matches first
    const shown = q ? searchLibrary(lib.exercises, q, group) : lib.exercises.filter((x) => !group || x.equipment === group);
    const card = (x) => h('a', { class: 'card', href: `#/e/${x.id}` },
      x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('div', { class: 'ph', 'aria-hidden': 'true' }, / stretches$/.test(x.equipment) ? '🧘' : '🏋️'),
      h('div', { class: 'card-body' }, h('h3', {}, x.name), x.summary ? h('p', { class: 'muted summary' }, x.summary) : null,
        x.muscles ? h('p', { class: 'card-muscles' }, '💪 ', x.muscles) : null));
    // a drop-down per group: closed until tapped, open when searching
    const drop = (title, items, note, art, open) => items.length ? h('details', { class: 'lib-group lib-drop', open: !!q || open },
      h('summary', { class: art ? 'has-wm' : null }, wm(art), h('h2', { class: 'group-head' },
        h('span', { class: 'group-name' }, title), h('span', { class: 'chip-n' }, String(items.length)))),
      note ? h('p', { class: 'muted note' }, note) : null,
      h('div', { class: 'grid lib-grid' }, items.map(card))) : null;
    const byKit = (g, note) => drop(g, shown.filter((x) => x.equipment === g), note ?? lib.equipment?.find((x) => x.name === g)?.note, ART.groups[g]);
    // by goal: the four goals (an exercise can be in more than one), then the stretches, which suit every goal
    const sections = by === 'goal'
      ? [...goals.map((g) => drop(`${g.icon ? `${g.icon} ` : ''}${g.name}`, shown.filter((x) => x.goals?.includes(g.id)), g.note, null, g.id === goalOpen)),
        ...groups.filter((g) => / stretches$/.test(g)).map((g) => byKit(g, `For every goal. ${lib.equipment?.find((x) => x.name === g)?.note || ''}`.trim()))]
      : groups.filter((g) => !group || g === group).map((g) => byKit(g));
    const close = shown.length || !q ? [] : closeMatches(lib.exercises, q, group);
    // not in the library: search Google for it, and show anything similar that is
    fill(list, sections.some(Boolean) ? sections : q ? h('div', { class: 'not-found' },
      h('p', {}, h('strong', {}, `“${q}” is not in the library${group ? ` under ${group}` : ''}.`)),
      h('a', { class: 'btn', href: googleUrl(q), target: '_blank', rel: 'noopener noreferrer' }, `Search Google for “${q}”`),
      close.length ? h('section', { class: 'lib-group' }, h('h2', {}, 'Similar in the library'), h('div', { class: 'grid lib-grid' }, close.map(card))) : null)
      : h('p', { class: 'muted pad' }, 'The exercise library is empty.'));
    fill(online, q && shown.length ? h('p', { class: 'google-search' }, 'Not what you need? ', googleLink(q)) : null);
  };
  show(
    demoNote(),
    headArt(ART.exercises, miniTitle(ART.mini.library, 'Exercise library'),
      h('p', { class: 'muted' }, 'Tap an exercise to see how to do it. Can’t find one? Search, then use “Search Google”.')),
    lib.guide?.intro ? h('details', { class: 'about' }, h('summary', {}, 'About these exercises'), h('p', { class: 'muted' }, lib.guide.intro)) : null,
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: (e) => { query = e.target.value; draw(); } }),
      online, goals.length ? byChips : null),
    list);
  drawBy();
  draw();
  if (goalOpen) setTimeout(() => list.querySelector('details[open]')?.scrollIntoView({ block: 'start' }), 0); // after the page's scroll to the top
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
      x.image ? demoNote(x.name) : null,
      h('h1', {}, x.name),
      x.equipment ? h('span', { class: 'chip static' }, x.equipment) : null,
      x.image ? h('img', { class: 'hero', src: x.image, alt: `How to do ${x.name}` }) : null,
      x.summary ? h('p', { class: 'lead' }, x.summary) : null,
      x.muscles || x.benefit ? h('div', { class: 'stretch-info' },
        x.muscles ? h('p', {}, h('b', {}, '💪 Muscles: '), x.muscles) : null,
        x.benefit ? h('p', {}, h('b', {}, '✅ Why it helps: '), x.benefit) : null) : null,
      goodFor(x.goals, 'exercises'),
      variationsOf(x),
      x.key_points?.length ? [h('h2', {}, '🎯 Key points'), keyPointList(x.key_points)] : null,
      h('h2', {}, '📝 How to do it'),
      h('p', {}, x.movement),
      note?.note ? h('p', { class: `group-note${ART.groups[x.equipment] ? ' has-wm' : ''}` }, wm(ART.groups[x.equipment]), h('b', {}, `${x.equipment}: `), note.note) : null,
      sourceLinks(x.sources),
      myExercise(x),
      usedIn.length ? h('div', {}, h('h2', {}, '🏋️ In these workouts'), h('ul', {}, usedIn.map((w) => h('li', {}, h('a', { href: `#/w/${w.id}` }, w.title))))) : null));
}

// "062 531 1081" -> a WhatsApp chat with that number, with a first message ready to send
const waTo = (p, text) => `https://wa.me/27${p.replace(/\D/g, '').slice(1)}?text=${encodeURIComponent(text)}`;
const waLink = (p) => waTo(p, `Hi Coach ${firstName()}, I would like to make a contribution to Apex Training. Please send me the details.`);
// Request a workout / ask for advice: WhatsApp the coach (the first number in settings), with a first message ready to finish
const coachPhone = () => data?.settings.donate?.phones?.[0] || '';
// The moving demos are drawn, so a few are not exactly right: the written steps are the guide, and members can ask the coach
function demoNote(name) {
  const p = coachPhone();
  const ask = p ? h('a', { href: waTo(p, name ? `Hi Coach ${firstName()}, I am not sure how to do the ${name}. ` : `Hi Coach ${firstName()}, I am not sure how to do this exercise: `), target: '_blank', rel: 'noopener noreferrer' }, `ask ${firstName()}`) : `ask ${firstName()}`;
  return h('p', { class: 'demo-note' }, '⚠️ ', h('strong', {}, 'Some of the demos are not 100% accurate.'), ' Read the description. If you are not sure, ', ask, '.');
}
function askCoach() {
  const p = coachPhone();
  if (!p) return null;
  const out = { target: '_blank', rel: 'noopener noreferrer' };
  return h('section', { class: 'ask-coach' },
    h('img', { class: 'coach-wave', src: ART.coachWave, alt: '', 'aria-hidden': 'true', loading: 'lazy' }),
    h('h2', {}, `💬 Ask Coach ${firstName()}`),
    h('p', {}, `Want a workout made for you, or have a question about your training? Message ${firstName()} on WhatsApp.`),
    h('div', { class: 'actions' },
      h('a', { class: 'btn whatsapp', href: waTo(p, `Hi Coach ${firstName()}, I would like to request a workout. Here is what I am looking for: `), ...out }, 'Request a workout'),
      h('a', { class: 'btn whatsapp', href: waTo(p, `Hi Coach ${firstName()}, I would like some advice about: `), ...out }, 'Ask for advice')));
}
// Donations are on with a payment link or phone numbers to contact the coach
const donateOn = () => !!(data?.settings.donate?.url || data?.settings.donate?.phones?.length);
function supportView() {
  setTab('');
  setBanner('');
  const d = data.settings.donate || {};
  const phones = d.phones || [];
  const call = phones.length ? h('section', { class: 'donate-call' },
    h('p', {}, `Message ${firstName()} on `,
      phones.flatMap((p, i) => [i ? (i === phones.length - 1 ? ' or ' : ', ') : '', h('strong', {}, p)]), ':'),
    h('div', { class: 'actions' }, phones.map((p) => h('a', { class: 'btn whatsapp', href: waLink(p), target: '_blank', rel: 'noopener noreferrer' }, `WhatsApp ${p}`)))) : null;
  if (!d.url && phones.length) {
    show(
      headArt(ART.thanks, h('h1', {}, `❤️ Support Coach ${firstName()}`),
        h('p', {}, h('strong', {}, 'Apex Training is free to use.'), ` If you would like to make a contribution or support the app, message ${firstName()} for details on how to contribute.`)),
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
    headArt(ART.thanks, h('h1', {}, `❤️ Support Coach ${firstName()}`),
      h('p', {}, h('strong', {}, 'Apex Training is free to use.')),
      h('p', {}, d.message || 'If you would like to make a contribution or support the app, you can do it here.')),
    presets.length ? h('div', { class: 'amounts', role: 'group', 'aria-label': 'Choose an amount' }, presets) : null,
    h('a', { class: presets.length ? 'btn ghost' : 'btn', href: d.url, ...out }, presets.length ? 'Choose another amount' : 'Contribute'),
    h('p', { class: 'muted note' }, `You pay on the secure ${host} page, not here. Apex Training never sees your card or bank details. Contributions are voluntary gifts.`),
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
  else if ((m = path.match(/^\/t\/(\d+)$/))) timerView(Number(m[1]));
  else if (!data) offlineView();                       // offline and nothing cached: show what is saved
  else if (path === '/' || path === '') homeView();
  else if (path === '/workouts') listView();
  else if ((m = path.match(/^\/workouts\/goal\/([a-z-]{1,40})$/))) listView(m[1]);
  else if (path === '/build') buildView();
  else if ((m = path.match(/^\/build\/(\d+)$/))) buildView(Number(m[1]));
  else if (path === '/week' || path === '/classes') weekView();
  else if (path === '/week/next' || path === '/classes/next') weekView(true);
  else if (path === '/music') musicView();
  else if (path === '/exercises') libraryView();
  else if ((m = path.match(/^\/exercises\/goal\/([a-z-]{1,40})$/))) libraryView(m[1]);
  else if ((m = path.match(/^\/e\/(\d+)$/))) exerciseView(Number(m[1]));
  else if (path === '/support') supportView();
  else if (path === '/apparel' || path === '/merch') merchView();
  else if (path === '/comments') commentsView();
  else listView();
  document.getElementById('support-link').hidden = !donateOn();
  const ml = document.getElementById('music-link'); // the music library, on every page
  ml.hidden = !musicItems().length && !data?.settings.music?.url;
  ml.classList.toggle('on', path === '/music');
  if (!(path.endsWith('/log'))) window.scrollTo(0, 0);
  countVisit(path);
}
addEventListener('hashchange', route);
route();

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
  // a new version was published: load it straight away, unless the member is in the middle of the timer or typing
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOne) return; // the first visit, not an update
    if (/^#\/t\b|\/log$/.test(location.hash) || document.activeElement?.matches?.('input, textarea, select')) setBanner('A new version of Apex Training is ready. Tap ↻ Refresh at the bottom when you are done.');
    else location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // an app left open in the background checks for a new version when it comes back, and every 30 minutes
  const check = () => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(check, 30 * 60 * 1000);
}

// A hard refresh on every phone, once: when this value changes, each phone does one ↻ Refresh by itself the next
// time Apex Training opens (not during the timer or while logging). Change it to make everyone refresh again.
const HARD_REFRESH_ALL = '2026-12-10';
try {
  if (navigator.onLine !== false && localStorage.getItem('apex.hardRefresh') !== HARD_REFRESH_ALL && !/^#\/t\b|\/log$/.test(location.hash)) {
    localStorage.setItem('apex.hardRefresh', HARD_REFRESH_ALL); // saved first, so it can never loop
    // a first visit is already fresh; only phones that hold an older copy refresh
    if (localStorage.getItem('apex.hardRefresh') === HARD_REFRESH_ALL && navigator.serviceWorker?.controller) hardRefresh();
  }
} catch { /* storage blocked: no automatic refresh */ }

// ↻ Refresh: a hard refresh (the installed app has no browser refresh button)
document.getElementById('refresh').addEventListener('click', (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = '↻ Refreshing…'; hardRefresh(); });
