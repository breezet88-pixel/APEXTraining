// Apex Training coach page. The only place anything is added, changed or removed.
// Each save is a commit to the GitHub repository (see github.js); GitHub Pages republishes the site.
import { SITE } from './config.js';
import { h, fill, todayIn, nowIn, libraryIndex, resolveWorkout, searchLibrary, closeMatches, googleUrl } from './common.js';
import { neededPhrases, voiceKey, tidyClip, encodeWav, VOICE_RATE } from './voice.js';
import { cleanVaLink, cleanWorkouts, cleanClasses, cleanSettings, cleanDonate, cleanMusic, cleanSocial, cleanLibrary, cleanVoice, checkLinks, usedImages, addOnce, IMAGE_PATH, VOICE_PATH, DataError } from './validate.js';
import { DAY_NAMES, WEEK_ORDER, classesOn, sameClass, suggestClass, typeInfo, clubsOf, addDays } from './classes.js';
import { TIMER_TYPES, timerSummary, buildSegments, totalSeconds, secLabel, effective, blockTitles, blockSeconds, BLOCK_REST_SEC, ladderLabel } from './timer.js';
import { FORMATS, formatOf, quickBlock } from './formats.js';
import { createGitHub, bytesToBase64, GitHubError, keyFix } from './github.js';
import { draftWorkout } from './draft.js';
import { autoKit } from './kit.js';

const app = document.getElementById('app');
const tabs = document.getElementById('admin-tabs');
const show = (...nodes) => fill(app, ...nodes);
const KEY_STORE = 'apex.coachKey';
const STYLE_KEY = 'apex.imageStyle';
const MAX_PICTURE = 5 * 1024 * 1024;
const DATA = (f) => `${SITE.root}/data/${f}`;

const state = {
  gh: null,
  head: null,               // commit the data below was loaded from
  workouts: null, classes: null, settings: null, library: null,
  pending: new Map(),       // new pictures not saved yet: path -> base64
  previews: new Map(),      // path -> blob: URL, so new pictures show before GitHub Pages republishes
};

// ---------- key storage (this device only) ----------
const keyGet = () => { try { return localStorage.getItem(KEY_STORE) || sessionStorage.getItem(KEY_STORE) || ''; } catch { return ''; } };
const keySet = (k, remember) => { try { (remember ? localStorage : sessionStorage).setItem(KEY_STORE, k); } catch { /* ignore */ } };
const keyClear = () => { try { localStorage.removeItem(KEY_STORE); sessionStorage.removeItem(KEY_STORE); } catch { /* ignore */ } };

const say = (el, msg, bad) => { el.textContent = msg; el.className = bad ? 'err' : 'muted'; };
const clone = (x) => JSON.parse(JSON.stringify(x));
const picSrc = (path) => state.previews.get(path) || path;
let fieldSeq = 0;
function field(label, input) { const id = `f${++fieldSeq}`; input.id = id; return h('div', {}, h('label', { for: id }, label), input); }

// ---------- unsaved workouts are kept on this phone ----------
// Phones sometimes close the page while the camera is open, or a tap leaves the page by mistake. The workout
// being edited, with its new pictures, is kept on this device (IndexedDB) every few seconds until it is saved.
let onPictureAdded = () => {};
let stopEditor = () => {};
function draftOp(mode, fn) {
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open('apex-admin', 1); } catch { resolve(undefined); return; }
    req.onupgradeneeded = () => req.result.createObjectStore('drafts');
    req.onerror = () => resolve(undefined);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction('drafts', mode);
        const r = fn(tx.objectStore('drafts'));
        tx.oncomplete = () => { db.close(); resolve(r?.result); };
        tx.onerror = tx.onabort = () => { db.close(); resolve(undefined); };
      } catch { db.close(); resolve(undefined); }
    };
  });
}
const draftGet = (k) => draftOp('readonly', (st) => st.get(k));
const draftPut = (k, v) => draftOp('readwrite', (st) => st.put(v, k));
const draftDel = (k) => draftOp('readwrite', (st) => st.delete(k));
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const base64ToBlob = (b64, type) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
const workoutImages = (w) => [w.timer?.image, ...(w.photos || []).map((p) => p.image), ...(w.exercises || []).map((e) => e.image)].filter(Boolean);

// ---------- image prompt (paste into your AI image tool) ----------
const DEFAULT_STYLE =
  'Clean flat vector illustration in a consistent style: the same adult athlete in every picture, plain face, dark grey fitted sportswear, ' +
  'solid white background, soft ground shadow. Small teal (#0f766e) arrows show the direction of movement. ' +
  'Same character, same line weight and same colours across the whole series. Landscape 4:3.';
const DEFAULT_RULES = 'Show the same adult athlete in two separate panels: starting position and main movement or finishing position. ' +
  'Use additional panels for exercises with several stages. Keep the entire body and equipment visible, with small arrows indicating movement.';
const SAFE = 'Anatomically correct proportions and natural joint angles, exactly two arms and two legs, correct number of fingers. ' +
  'No text or labels, no watermark, no extra people or equipment.';
const getStyle = () => { try { return localStorage.getItem(STYLE_KEY) || DEFAULT_STYLE; } catch { return DEFAULT_STYLE; } };
const setStyle = (v) => { try { localStorage.setItem(STYLE_KEY, v); } catch { /* ignore */ } };
const rules = () => state.library?.guide?.image_rules || DEFAULT_RULES;
const withKit = (x) => (x.equipment && !/bodyweight/i.test(x.equipment) ? ` (equipment: ${x.equipment})` : '');
// A library exercise: uses its image cue and movement description.
function libraryPrompt(x, style) {
  return [
    `Instructional fitness illustration of the exercise "${x.name || 'the exercise'}"${withKit(x)}.`,
    rules(),
    x.image_cue ? `What to show: ${x.image_cue}` : '',
    x.movement ? `How the movement is done: ${x.movement}` : '',
    SAFE,
    `Style: ${style}`,
  ].filter(Boolean).join('\n\n');
}
// A one-off exercise typed into a workout.
function buildPrompt(ex, style) {
  return [
    `Instructional fitness illustration of the exercise "${ex.name || 'the exercise'}"${withKit(ex)}.`,
    rules(),
    ex.muscles ? `Working muscles: ${ex.muscles}.` : '',
    ex.cues ? `Correct form to show: ${ex.cues}` : '',
    SAFE,
    `Style: ${style}`,
  ].filter(Boolean).join('\n\n');
}

// ---------- shared editor pieces ----------
function sniff(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  const ascii = (s, e) => String.fromCharCode(...b.subarray(s, e));
  if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length > 6 && ascii(0, 4) === 'GIF8') return 'gif';
  return null;
}

// Phone photos in Apple/Samsung "high efficiency" format (HEIC/HEIF): an ISO box file with a heic-type brand.
const isHeic = (b) => b.length > 12 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp'
  && /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif)$/.test(String.fromCharCode(...b.subarray(8, 12)));

// Opens a picture the way the phone shows it (the right way up), in whatever format this browser can read.
function openPicture(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('cannot open')); };
    img.src = url;
  });
}

// Photos from the camera or the gallery and screenshots are made smaller before upload (longest side
// 1600 px, JPEG), so pages stay fast on phone data and the repository stays small. Photos in a format
// the site cannot show (e.g. HEIC) are converted to JPEG when this phone can open them.
// Returns a new picture path, waiting to be saved.
const MAX_SIDE = 1600;
async function addPicture(file) {
  const raw = new Uint8Array(await file.arrayBuffer());
  const name = file.name || 'This picture';
  let kind = sniff(raw);
  let bytes = raw;
  let blob = file;
  if (kind !== 'gif') {
    let opened = null;
    try { opened = await openPicture(file); } catch { /* this browser cannot open it */ }
    if (opened) {
      const { img, url } = opened;
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        if (!kind || scale < 1 || raw.length > 1024 * 1024) {
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
          if (out && out.size && (!kind || out.size < raw.length)) { blob = out; bytes = new Uint8Array(await out.arrayBuffer()); kind = 'jpg'; }
        }
      } catch { /* keep the original */ }
      URL.revokeObjectURL(url);
    }
  }
  if (!kind) {
    throw new DataError(isHeic(raw)
      ? `“${name}” is a HEIC photo, which this browser cannot open. Take a screenshot of the photo and upload the screenshot, or set your camera to save JPG (iPhone: Settings → Camera → Formats → Most Compatible).`
      : `“${name}” is not a picture this page can use. Use a photo (JPG or PNG) or a screenshot.`);
  }
  if (bytes.length > MAX_PICTURE) throw new DataError(`“${name}” is too big to upload (over 5 MB) and this phone could not make it smaller. Take a screenshot of it and upload that instead.`);
  const path = `images/${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${kind}`;
  state.pending.set(path, bytesToBase64(bytes));
  state.previews.set(path, URL.createObjectURL(blob));
  onPictureAdded();
  return path;
}

// Two buttons: take a photo now with the camera, or choose from the gallery (several at once where allowed).
// The file inputs stay in the page (not display:none) so phones open them reliably.
function picturePicker(label, onFiles, { multiple = false } = {}) {
  const input = (camera) => h('input', { type: 'file', accept: 'image/*', class: 'pick-input',
    capture: camera ? 'environment' : null, multiple: multiple && !camera,
    'aria-label': camera ? `${label}: take a photo` : label,
    onchange: async (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await onFiles(files); } });
  return h('div', { class: 'pick' },
    h('p', { class: 'pick-label' }, label),
    h('div', { class: 'toolrow' },
      h('label', { class: 'btn ghost pick-btn' }, '📷 Take a photo', input(true)),
      h('label', { class: 'btn ghost pick-btn' }, multiple ? '🖼 Choose from gallery' : '🖼 Choose a picture', input(false))));
}

// Picture upload + preview + remove, for any object with an `image` field.
function pictureEditor(obj, label, status, redraw) {
  const preview = h('img', { class: 'thumb', alt: 'Picture', hidden: !obj.image, src: obj.image ? picSrc(obj.image) : undefined });
  const picker = picturePicker(label, async ([f]) => {
    say(status, 'Adding the picture…');
    let name;
    try { name = await addPicture(f); } catch (err) { say(status, err.message, true); return; }
    obj.image = name;
    preview.src = picSrc(name);
    preview.hidden = false;
    remove.hidden = false;
    say(status, 'Picture added. It goes online when you save.');
  });
  const remove = h('button', { class: 'btn danger small', type: 'button', hidden: !obj.image, onclick: () => { obj.image = ''; redraw(); } }, 'Remove picture');
  return h('div', {}, picker, preview, remove);
}

// "✨ Create image prompt" button with a copyable box.
function promptEditor(makeText, status) {
  const box = h('textarea', { readonly: true, rows: 10, 'aria-label': 'Image prompt' });
  const wrap = h('div', { hidden: true }, box,
    h('div', { class: 'toolrow' }, h('button', { class: 'btn small', type: 'button', onclick: async () => {
      box.select();
      try { await navigator.clipboard.writeText(box.value); say(status, 'Prompt copied. Paste it into your image tool.'); }
      catch { say(status, 'Select the text and copy it.'); }
    } }, 'Copy prompt')));
  return h('div', {}, h('div', { class: 'toolrow' }, h('button', { class: 'btn ghost small', type: 'button', onclick: () => { box.value = makeText(); wrap.hidden = false; } }, '✨ Create image prompt')), wrap);
}

const styleEditor = () => h('details', { class: 'panel' }, h('summary', {}, 'Picture style used in every prompt'),
  h('p', { class: 'muted' }, 'Keep this the same for every exercise so all your pictures look like one set.'),
  h('textarea', { rows: 4, value: getStyle(), 'aria-label': 'Picture style', oninput: (e) => setStyle(e.target.value) }));

// ---------- loading and saving ----------
async function loadAll() {
  const head = await state.gh.headSha();
  const read = async (f, fallback) => { const t = await state.gh.readText(DATA(f), head); return t ? JSON.parse(t) : fallback; };
  const workouts = cleanWorkouts(await read('workouts.json', { workouts: [] }));
  const library = cleanLibrary(await read('exercises.json', { exercises: [] }));
  checkLinks(workouts, library);
  Object.assign(state, {
    head,
    workouts,
    library,
    classes: cleanClasses(await read('classes.json', {})),
    settings: cleanSettings(await read('settings.json', {})),
    voice: cleanVoice(await read('voice.json', null)),
  });
}

// Apply a change to copies of the data, check it, and save it all as one commit.
async function save(message, change, progress = () => {}) {
  const next = { workouts: clone(state.workouts), classes: clone(state.classes), settings: clone(state.settings), library: clone(state.library) };
  change(next);
  const workouts = cleanWorkouts(next.workouts);
  const library = cleanLibrary(next.library);
  checkLinks(workouts, library);
  const classes = cleanClasses(next.classes);
  const settings = cleanSettings(next.settings);

  const used = usedImages(workouts, library);
  const stored = (await state.gh.listFiles(`${SITE.root}/images`, state.head)).map((p) => p.slice(SITE.root.length + 1));
  for (const p of used) if (!stored.includes(p) && !state.pending.has(p)) throw new DataError(`A picture is missing (${p}). Upload it again.`);
  const json = (x) => `${JSON.stringify(x, null, 2)}\n`;
  const files = [
    { path: DATA('workouts.json'), text: json(workouts) },
    { path: DATA('classes.json'), text: json(classes) },
    { path: DATA('settings.json'), text: json(settings) },
    { path: DATA('exercises.json'), text: json(library) },
    ...[...state.pending].filter(([p]) => used.has(p)).map(([p, b64]) => ({ path: `${SITE.root}/${p}`, base64: b64 })),
  ];
  const deletes = stored.filter((p) => IMAGE_PATH.test(p) && !used.has(p)).map((p) => `${SITE.root}/${p}`);

  const sha = await state.gh.commit({ message: `Coach: ${message}`, files, deletes, expectedHead: state.head, progress });
  Object.assign(state, { head: sha, workouts, classes, settings, library });
  for (const [p] of [...state.pending]) if (used.has(p)) state.pending.delete(p);
}

// Runs a save and reports the result in `status`. Returns true if it worked.
let lastSaved = '';
async function trySave(status, message, change, okText) {
  say(status, 'Saving to GitHub…');
  const progress = (m) => say(status, m);
  try {
    // If something else was saved since this page loaded (another device, an app update, or this phone's own
    // save whose answer was lost on weak signal), load the latest data and apply this change to it, up to 3 times.
    for (let tries = 1; ; tries++) {
      try {
        await save(message, change, progress);
        break;
      } catch (e) {
        if (!(e instanceof GitHubError && e.status === 409) || tries === 3) throw e;
        say(status, 'Getting the latest data from GitHub, then saving again…');
        await loadAll();
      }
    }
    lastSaved = okText || 'Saved. Members see it in about a minute, once GitHub Pages has updated.';
    say(status, lastSaved);
    return true;
  } catch (e) {
    if (e instanceof GitHubError && e.status === 409) {
      fill(status, e.message, ' ', h('button', { class: 'btn small', onclick: () => location.reload() }, 'Reload'));
      status.className = 'err';
    } else say(status, e.message || 'Could not save.', true);
    return false;
  }
}

// ---------- connect ----------
function connectView(message, canRetry = false) {
  tabs.hidden = true;
  const msg = h('p', { class: 'err', role: 'alert' }, message || '');
  // the same key works again once its permissions are fixed on GitHub, so no need to paste it again
  const retry = canRetry && keyGet() ? h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'button', onclick: () => start() }, "I've fixed the key: try again")) : null;
  const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', required: true, placeholder: 'github_pat_…' });
  // in the installed Apex Training Admin app on your own phone, stay signed in by default
  const remember = h('input', { type: 'checkbox', id: 'remember', checked: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone });
  const tokenUrl = 'https://github.com/settings/personal-access-tokens/new';
  show(h('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    say(msg, 'Checking with GitHub…');
    try {
      const gh = createGitHub({ token: key.value.trim(), repo: SITE.repo, branch: SITE.branch });
      const c = await gh.check();
      if (!c.canSave) { say(msg, keyFix(SITE.repo), true); return; }
      keySet(key.value.trim(), remember.checked);
      await start();
    } catch (err) { say(msg, err.message, true); }
  } },
  h('h1', {}, 'Coach sign in'),
  h('p', {}, 'The coach page saves straight to your GitHub repository, so it signs in with a GitHub key that only you have.'),
  h('ol', { class: 'steps' },
    h('li', {}, 'Open ', h('a', { href: tokenUrl, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub → new fine-grained token'), ' (signed in as the repository owner).'),
    h('li', {}, 'Name it "Apex Training Admin". Pick an expiry date (for example 1 year).'),
    h('li', {}, 'Repository access: ', h('b', {}, 'Only select repositories'), ' → ', h('code', {}, SITE.repo), '.'),
    h('li', {}, 'Permissions → Repository: add ', h('b', {}, 'Contents'), ' and change it from Read-only to ', h('b', {}, 'Read and write'), '. Add ', h('b', {}, 'Discussions: Read'), '.'),
    h('li', {}, 'Generate, copy the key and paste it here.')),
  field('GitHub key', key),
  h('p', {}, remember, ' ', h('label', { for: 'remember' }, 'Remember on this device (only on your own phone or computer)')),
  h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Sign in')), msg, retry));
  key.focus();
}

// ---------- workouts ----------
const niceDay = (iso) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
// "Friday 05:30 Grid": different for each class, even with three Grid classes on one day
const autoTitle = (c) => [c.date && DAY_NAMES[new Date(`${c.date}T00:00:00Z`).getUTCDay()], c.time, c.type || c.category].filter(Boolean).join(' ');
let presetClass = null; // the class chosen with "+ Add workout", used by the next new workout

function workoutsView(saved = '') {
  const status = h('p', { role: 'status', class: 'muted' }, saved);
  const now = nowIn(SITE.timezone);
  const all = state.workouts.workouts;
  const list = [...all].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.time || '').localeCompare(b.time || '') || b.id - a.id);
  // today's and yesterday's classes from the schedule, each with its workout or an "Add workout" button
  const recent = [now.date, addDays(now.date, -1)].flatMap((d) => classesOn(state.classes, d).map((c) => ({ ...c, d })));
  const days = new Map();
  for (const w of list) { const k = w.date || ''; if (!days.has(k)) days.set(k, []); days.get(k).push(w); }
  show(
    reportsBanner(),
    h('div', { class: 'list-item' }, h('h1', {}, 'Workout Library'), h('a', { class: 'btn', href: '#/workouts/new' }, '+ New workout')),
    h('p', { class: 'muted' }, 'Add your own workouts any time with “+ New workout”. After a class, you can also tap “+ Add workout” on it below.'),
    recent.length ? h('div', { class: 'panel' }, h('h2', {}, 'Your classes'),
      recent.map((c) => {
        const w = all.find((x) => sameClass(x, c));
        return h('div', { class: 'list-item' },
          h('div', {}, h('strong', {}, `${c.d === now.date ? 'Today' : 'Yesterday'} ${c.time} · ${c.type}`), h('div', { class: 'muted' }, c.club, c.adhoc ? ' · ad hoc' : '')),
          w ? h('a', { class: 'btn ghost small', href: `#/workouts/${w.id}` }, `✓ ${w.title}`)
            : h('button', { class: 'btn small', onclick: () => { presetClass = c; location.hash = '#/workouts/new'; } }, '+ Add workout'));
      }),
      h('p', { class: 'muted note' }, 'From your ', h('a', { href: '#/classes' }, 'class schedule'), '.')) : null,
    status,
    list.length ? [...days].map(([day, ws]) => h('div', { class: 'panel' },
      h('h2', {}, day ? niceDay(day) : 'No date', ws.length > 1 ? h('span', { class: 'muted' }, ` · ${ws.length} workouts`) : null),
      ws.map((w) => h('div', { class: 'list-item' },
        h('div', {}, h('strong', {}, w.title), ' ', h('span', { class: `tag${w.published ? '' : ' draft'}` }, w.published ? 'Published' : 'Hidden'),
          h('div', { class: 'muted' }, [(w.kind || (w.club || w.time ? 'class' : 'own')) === 'own' ? 'My own workout' : 'From a class', w.time, w.category, w.club, `${w.exercises.length} exercises`, w.timer?.type ? '⏱ timer' : ''].filter(Boolean).join(' · '))),
        h('div', { class: 'toolrow' },
          h('a', { class: 'btn ghost small', href: `#/workouts/${w.id}` }, 'Edit'),
          confirmButton('Delete', `Delete “${w.title}”?`, async () => {
            if (await trySave(status, `delete workout ${w.title}`, (d) => { d.workouts.workouts = d.workouts.workouts.filter((x) => x.id !== w.id); })) workoutsView(lastSaved);
          }))))))
      : h('p', { class: 'panel muted' }, 'No workouts yet. Tap “New workout” to add your first one.'));
}

// A delete button that asks "Are you sure?" inside the page (no pop-ups).
function confirmButton(label, question, onYes) {
  const wrap = h('span', { class: 'toolrow' });
  const ask = () => fill(wrap, h('span', { class: 'err' }, question), ' ',
    h('button', { class: 'btn danger small', onclick: onYes }, `Yes, ${label.toLowerCase()}`),
    h('button', { class: 'btn ghost small', onclick: reset }, 'Cancel'));
  const reset = () => fill(wrap, h('button', { class: 'btn danger small', onclick: ask }, label));
  reset();
  return wrap;
}

function editView(id, restored = null) {
  const existing = id ? state.workouts.workouts.find((w) => w.id === id) : null;
  if (id && !existing) { show(h('p', { class: 'pad' }, 'Workout not found.'), h('a', { href: '#/workouts' }, '← All workouts')); return; }
  const now = nowIn(SITE.timezone);
  const today = now.date;
  // a new workout is your own (for anyone, anywhere) unless you tapped "+ Add workout" on one of your classes
  const pre = existing ? null : presetClass;
  presetClass = null;
  const fresh = existing ? clone(existing) : {
    id: 0, kind: pre ? 'class' : 'own', title: pre ? autoTitle(pre) : '', description: '', category: pre?.type || '', level: '', duration_min: '',
    date: pre?.date || today, time: pre?.time || '', club: pre?.club || '', playlist: [], published: true, exercises: [], timer: { type: '' } };
  const wk = restored ? clone(restored) : fresh;
  for (const x of [fresh, wk]) {
    x.kind = x.kind || (x.club || x.time ? 'class' : 'own');
    x.kit = x.kit || [];
    x.playlist = x.playlist || [];
    x.timer = x.timer || { type: '' };
    x.photos = x.photos || [];
  }

  // keep unsaved changes on this phone (see draftOp)
  let draftKey = `workout:${id || 'new'}`;
  let baseline = JSON.stringify(fresh);
  let lastKept = restored ? '' : baseline;
  const keep = () => {
    const now = JSON.stringify(wk);
    if (now === lastKept) return;
    lastKept = now;
    if (now === baseline) { draftDel(draftKey); return; }
    const pictures = {};
    for (const p of workoutImages(wk)) if (state.pending.has(p)) pictures[p] = state.pending.get(p);
    draftPut(draftKey, { wk: JSON.parse(now), pictures, savedAt: Date.now() });
  };
  const timerId = setInterval(keep, 2000);
  const onHide = () => { if (document.visibilityState === 'hidden') keep(); };
  const onLeave = (e) => { keep(); if (JSON.stringify(wk) !== baseline) { e.preventDefault(); e.returnValue = ''; } };
  document.addEventListener('visibilitychange', onHide);
  addEventListener('beforeunload', onLeave);
  onPictureAdded = () => setTimeout(keep, 300);
  stopEditor = () => {
    keep();
    clearInterval(timerId);
    document.removeEventListener('visibilitychange', onHide);
    removeEventListener('beforeunload', onLeave);
    onPictureAdded = () => {};
    stopEditor = () => {};
  };
  const restoreBox = h('div');
  if (!restored) {
    draftGet(draftKey).then((d) => {
      if (!d?.wk || JSON.stringify(d.wk) === baseline || !app.contains(restoreBox)) return;
      const when = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(d.savedAt));
      fill(restoreBox, h('div', { class: 'panel restore' },
        h('h2', {}, '📝 You have unsaved changes'),
        h('p', {}, `“${d.wk.title || 'Untitled workout'}” from ${when} was not saved (the page may have closed while you were taking a photo). It was kept on this phone.`),
        h('div', { class: 'toolrow' },
          h('button', { class: 'btn', type: 'button', onclick: () => {
            for (const [p, b64] of Object.entries(d.pictures || {})) {
              state.pending.set(p, b64);
              if (!state.previews.has(p)) state.previews.set(p, URL.createObjectURL(base64ToBlob(b64, MIME[p.split('.').pop()] || 'image/jpeg')));
            }
            stopEditor();
            editView(id, d.wk);
          } }, 'Carry on with it'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { draftDel(draftKey); fill(restoreBox); } }, 'Discard it'))));
    });
  }
  const clubs = clubsOf(state.classes, state.workouts.workouts);
  const types = state.classes.types.map((t) => t.name);
  const status = h('p', { role: 'status', class: 'muted' });
  const bodyBox = h('div');
  const questionsBox = h('div');
  const exBox = h('div');
  const bind = (obj, key, el) => { el.addEventListener('input', () => { obj[key] = el.value; }); return el; };
  const text = (obj, key, attrs = {}) => bind(obj, key, h('input', { type: 'text', value: obj[key] ?? '', ...attrs }));
  const clubList = () => [h('datalist', { id: 'club-list' }, clubs.map((c) => h('option', { value: c }))),
    h('datalist', { id: 'type-list' }, [...new Set([...types, 'Full body', 'Upper body', 'Lower body', 'Core', 'HIIT', 'Strength', 'Cardio', 'Mobility'])].map((c) => h('option', { value: c })))];
  const exNames = () => { const lib = libraryIndex(state.library); return wk.exercises.map((e) => (e.library_id ? lib.get(e.library_id)?.name : e.name) || 'Exercise'); };

  // ---- 0. which class: pre-filled from the class schedule ----
  const classBox = h('div');
  function pickClass(c) {
    const wasAuto = !wk.title || wk.title === autoTitle(wk);
    Object.assign(wk, { date: c.date, time: c.time, club: c.club, category: c.type });
    if (wasAuto) wk.title = autoTitle(c);
    drawClasses();
    drawBody();
  }
  function setKind(kind) {
    if (kind === wk.kind) return;
    wk.kind = kind;
    if (kind === 'own') {
      if (wk.title === autoTitle(wk)) wk.title = '';
      Object.assign(wk, { time: '', club: '' });
    } else {
      const c = suggestClass(state.classes, state.workouts.workouts, now, wk.id); // the latest class without a workout yet
      if (c) { pickClass(c); return; }
    }
    drawClasses();
    drawBody();
  }
  function drawClasses() {
    const list = classesOn(state.classes, wk.date);
    const kindPick = h('div', { class: 'panel' },
      h('h2', {}, 'What are you adding?'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'What are you adding?' },
        [['own', '🏋️ My own workout'], ['class', '📅 A workout from one of my classes']].map(([k, label]) =>
          h('button', { type: 'button', class: `chip${wk.kind === k ? ' on' : ''}`, 'aria-pressed': wk.kind === k ? 'true' : 'false', onclick: () => setKind(k) }, label))),
      h('p', { class: 'muted note' }, wk.kind === 'own'
        ? 'Your own workout: for anyone, at home, outdoors or at any gym. It is not tied to a class.'
        : 'Members see it as “From Breeze’s class” with the club, and a link to your classes.'));
    if (wk.kind !== 'class') { fill(classBox, kindPick); return; }
    fill(classBox, kindPick, h('div', { class: 'panel' },
      h('h2', {}, '📅 Which class?'),
      pre && !existing ? h('p', { class: 'muted' }, `Pre-filled from your class schedule: ${niceDay(pre.date)}, ${pre.time} ${pre.type} at ${pre.club}. Wrong class? Pick another.`) : null,
      h('div', { class: 'row' }, field('Class date', h('input', { type: 'date', value: wk.date || '', onchange: (e) => { wk.date = e.target.value; drawClasses(); drawBody(); } }))),
      list.length ? h('div', { class: 'chips class-pick', role: 'group', 'aria-label': 'Classes on this day' }, list.map((c) => {
        const on = sameClass(wk, c);
        const logged = state.workouts.workouts.some((w) => w.id !== wk.id && sameClass(w, c));
        return h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => pickClass(c) },
          `${c.time} ${c.type} · ${c.club}${c.adhoc ? ' (ad hoc)' : ''}${logged ? ' ✓' : ''}`);
      })) : h('p', { class: 'muted' }, 'No classes on your schedule for this day.'),
      h('p', { class: 'muted note' }, '✓ = already in the Workout Library. An extra class? Type its time, club and class type under “The class” below, or add it to ',
        h('a', { href: '#/classes' }, 'Class schedule → Ad hoc classes'), '.')));
  }

  // ---- 1. the class timer: set it first, then explain the workout ----
  const timerBox = h('div');
  function drawTimer() {
    const t = wk.timer;
    const sum = h('p', { class: 'facts' });
    const refresh = () => {
      const segs = buildSegments(t, exNames());
      const total = totalSeconds(segs);
      sum.textContent = t.type ? `${timerSummary(t) || 'Fill in the timer settings.'}${total ? ` · about ${secLabel(total)} with ${wk.exercises.length || 'no'} exercise${wk.exercises.length === 1 ? '' : 's'}` : ''}` : '';
    };
    const num = (key, label, placeholder) => field(label, h('input', { type: 'number', min: 0, inputmode: 'numeric', value: t[key] ?? '', placeholder,
      oninput: (e) => { t[key] = e.target.value; refresh(); } }));
    // a new timer type starts from its own defaults, so numbers from the previous type don't carry over
    const type = h('select', { 'aria-label': 'Timer type', onchange: (e) => {
      t.type = e.target.value;
      Object.assign(t, { work_sec: '', rest_sec: '', rounds: '', round_rest_sec: '', minutes: '' },
        t.type === 'tabata' ? { work_sec: 20, rest_sec: 10, rounds: 8 } : {});
      if (t.type === 'blocks' && !t.blocks?.length) t.blocks = [newBlock('work')];
      drawTimer();
    } },
      Object.entries(TIMER_TYPES).map(([k, v]) => h('option', { value: k }, v)));
    type.value = t.type || '';
    const tab = t.type === 'tabata';
    const order = h('select', { onchange: (e) => { t.order = e.target.value; refresh(); } },
      h('option', { value: 'circuit' }, 'Circuit: every exercise, then the next round'), h('option', { value: 'station' }, 'Station: all rounds of one exercise, then the next'));
    order.value = t.order || 'circuit';
    const upStatus = h('p', { role: 'status', class: 'muted' });
    fill(timerBox, h('details', { class: 'panel', open: !!t.type },
      h('summary', {}, '⏱ Class timer', t.type ? ` · ${TIMER_TYPES[t.type]}` : ' (optional)'),
      h('p', { class: 'muted' }, 'Members get a timer that runs it, calling out each exercise.'),
      field('Timer', type),
      t.type === 'intervals' || tab ? [
        h('div', { class: 'row' }, num('work_sec', 'Work (seconds)', tab ? '20' : '40'), num('rest_sec', 'Rest (seconds)', tab ? '10' : '20'), num('rounds', 'Rounds', tab ? '8' : '4')),
        h('div', { class: 'row' }, num('round_rest_sec', 'Longer rest between rounds (seconds, optional)', '60'), field('Order', order))] : null,
      t.type === 'emom' ? h('div', { class: 'row' }, num('minutes', 'Minutes', '12'), num('work_sec', 'Interval (seconds)', '60')) : null,
      t.type === 'amrap' ? h('div', { class: 'row' }, num('minutes', 'Minutes', '20')) : null,
      t.type === 'fortime' ? h('div', { class: 'row' }, num('minutes', 'Time cap (minutes, optional)', '25')) : null,
      t.type === 'blocks' ? blocksEditor(t, refresh) : null,
      sum,
      field('Timer notes (optional)', bind(t, 'notes', h('input', { type: 'text', maxlength: 300, value: t.notes || '', placeholder: 'e.g. Interval Timer app, preset “Friday Grid”' }))),
      pictureEditor(t, 'Screenshot of your timer (optional)', upStatus, drawTimer),
      upStatus));
    refresh();
  }
  // ---- what members need, and what to use instead: automatic from the exercises, or your own list ----
  const kitBox = h('div');
  function drawKit() {
    const auto = autoKit(resolveWorkout(wk, libraryIndex(state.library)).exercises);
    const own = wk.kit.length > 0;
    const row = (k, i) => h('div', { class: 'kit-row' },
      field('What they need', bind(k, 'item', h('input', { type: 'text', value: k.item, maxlength: 60, placeholder: 'e.g. Dumbbells' }))),
      field('If they don’t have it', bind(k, 'instead', h('input', { type: 'text', value: k.instead, maxlength: 200, placeholder: 'e.g. No dumbbells? Use two filled water bottles.' }))),
      h('div', {}, h('button', { class: 'btn danger small', type: 'button', onclick: () => { wk.kit.splice(i, 1); if (!wk.kit.length) wk.kit.push({ item: '', instead: '' }); drawKit(); } }, 'Remove')));
    fill(kitBox, h('div', { class: 'panel' },
      h('h2', {}, '🧰 What members need'),
      own ? [
        h('p', { class: 'muted' }, 'Your own list. Members see each item with what to use if they don’t have it.'),
        wk.kit.map(row),
        h('div', { class: 'toolrow' },
          wk.kit.length < 15 ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { wk.kit.push({ item: '', instead: '' }); drawKit(); } }, '+ Add an item') : null,
          h('button', { class: 'btn ghost small', type: 'button', onclick: () => { wk.kit = []; drawKit(); } }, '↺ Use the automatic list'))]
        : [
          h('p', { class: 'muted' }, 'Worked out from the exercises. Members see this, with what to use if they don’t have it:'),
          h('ul', { class: 'kit-list' }, auto.map((k) => h('li', {}, h('strong', {}, k.item), k.instead ? h('span', { class: 'sub' }, k.instead) : null))),
          h('button', { class: 'btn ghost small', type: 'button', onclick: () => { wk.kit = auto.map((k) => ({ ...k })); drawKit(); } }, '✏️ Change this list')]));
  }
  const drawExercises = () => {
    fill(exBox, wk.exercises.map((ex, i) => exerciseCard(ex, i)));
    if (app.contains(kitBox) && !wk.kit.length) drawKit();
    if (wk.timer?.type === 'blocks') drawTimer(); // the blocks list the exercises by number
  };
  // exercises moved or removed: the timer blocks keep pointing at the same exercises
  const renumberBlocks = (f) => { for (const b of wk.timer?.blocks || []) if (b.exercises) b.exercises = b.exercises.map(f).filter(Boolean); };

  // ---- timer blocks: as many work and rest blocks as the class needs, each with its own timing ----
  function newBlock(kind) {
    return kind === 'rest' ? { kind, name: '', sec: '' } : { kind, name: '', sec: '', rounds: '', rest_sec: '', exercises: [], mode: 'together' };
  }
  function blocksEditor(t, refresh) {
    const box = h('div', { class: 'blocks' });
    const draw = () => {
      const titles = blockTitles(t.blocks);
      const names = exNames();
      const changed = () => { refresh(); draw(); };
      // a time as minutes and seconds, kept in seconds
      const timeIn = (b, key, label, i) => {
        const cur = b[key] === '' || b[key] === null || b[key] === undefined ? null : Number(b[key]);
        const mins = h('input', { type: 'number', min: 0, inputmode: 'numeric', placeholder: '0', value: cur === null ? '' : Math.floor(cur / 60), 'aria-label': `${titles[i]}: ${label}, minutes` });
        const secs = h('input', { type: 'number', min: 0, max: 59, inputmode: 'numeric', placeholder: '0', value: cur === null ? '' : cur % 60, 'aria-label': `${titles[i]}: ${label}, seconds` });
        const total = h('span', { class: 'muted' });
        const upd = () => {
          b[key] = mins.value === '' && secs.value === '' ? '' : Number(mins.value || 0) * 60 + Number(secs.value || 0);
          total.textContent = b[key] ? ` (${secLabel(b[key])}${b.kind === 'work' && key === 'sec' ? `; whole block ${secLabel(blockSeconds(b, names))}` : ''})` : '';
          refresh();
        };
        mins.addEventListener('input', upd); secs.addEventListener('input', upd);
        const out = h('fieldset', { class: 'time-in' }, h('legend', {}, label, total), h('div', { class: 'row' }, h('label', {}, mins, ' min'), h('label', {}, secs, ' sec')));
        if (b[key]) total.textContent = ` (${secLabel(b[key])}${b.kind === 'work' && key === 'sec' ? `; whole block ${secLabel(blockSeconds(b, names))}` : ''})`;
        return out;
      };
      // Quick add: a ready-made block in one tap (EMOM, AMRAP, Tabata, ratios, ladders, for time); change it after
      const quickAdd = () => {
        const groups = [...new Set(FORMATS.map((f) => f.group))];
        const sel = h('select', { 'aria-label': 'Quick add a block', onchange: (e) => {
          const b = quickBlock(e.target.value);
          if (!b) return;
          t.blocks.push(b);
          changed();
          box.querySelectorAll('.block')[t.blocks.length - 1]?.scrollIntoView({ block: 'center' });
        } },
        h('option', { value: '' }, '⚡ Quick add a block…'),
        groups.map((g) => h('optgroup', { label: g }, FORMATS.filter((f) => f.group === g).map((f) => h('option', { value: f.id }, f.label)))));
        return h('div', { class: 'quick-add' }, field('Quick add', sel),
          h('details', { class: 'how-formats' }, h('summary', {}, 'Which format should I use?'),
            h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Format'), h('th', {}, 'Who sets the rest?'), h('th', {}, 'Best for'))),
              h('tbody', {}, [
                ['EMOM / E2MOM', 'How fast you finish your reps', 'Skill work, heavy lifting, steady pacing'],
                ['AMRAP', 'The member (rest as needed)', 'Mental grit, fitness and stamina'],
                ['Tabata / set work and rest', 'The timer', 'Pure conditioning; beginners who need structure'],
                ['Ladders (pyramid, descending)', 'The timer', 'Variety; pushing harder as rounds get shorter'],
                ['For time', 'The member (as fast as possible)', 'Testing fitness, sprint capacity'],
              ].map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))));
      };
      fill(box, t.blocks.map((b, i) => {
        const move = (d) => () => { const j = i + d; if (j < 0 || j >= t.blocks.length) return; [t.blocks[i], t.blocks[j]] = [t.blocks[j], t.blocks[i]]; changed(); };
        const nameIn = field('Name (optional)', h('input', { type: 'text', maxlength: 40, 'aria-label': `${titles[i]}: name (optional)`, value: b.name || '', placeholder: b.kind === 'rest' ? 'e.g. Water break' : 'e.g. A, Warm up',
          onchange: (e) => { b.name = e.target.value; changed(); } }));
        const head = h('div', { class: 'block-head' },
          h('h3', {}, b.kind === 'rest' ? '⏸ ' : '▶ ', titles[i]),
          h('div', { class: 'actions' },
            h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Move ${titles[i]} up`, onclick: move(-1) }, '↑'),
            h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Move ${titles[i]} down`, onclick: move(1) }, '↓'),
            h('button', { class: 'btn danger small', type: 'button', 'aria-label': `Remove ${titles[i]}`, onclick: () => { t.blocks.splice(i, 1); changed(); } }, 'Remove')));
        if (b.kind === 'rest') return h('div', { class: `block rest` }, head, nameIn, timeIn(b, 'sec', 'Rest time', i));
        b.exercises = b.exercises || [];
        const picks = names.length ? h('div', { class: 'block-ex' }, names.map((nm, k) => h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: b.exercises.includes(k + 1), onchange: (e) => {
            b.exercises = e.target.checked ? [...b.exercises, k + 1].sort((x, y) => x - y) : b.exercises.filter((x) => x !== k + 1);
            changed();
          } }), ` ${k + 1}. ${nm}`)))
          : h('p', { class: 'muted note' }, 'Add the exercises below, then tick the ones done in this block.');
        const mode = h('select', { 'aria-label': `${titles[i]}: how the exercises run`, onchange: (e) => { b.mode = e.target.value; changed(); } },
          h('option', { value: 'together' }, 'All of them in each round'), h('option', { value: 'turns' }, 'One exercise per round, taking turns'));
        mode.value = b.mode === 'turns' ? 'turns' : 'together';
        const fmt = formatOf(b.format);
        // a ladder (pyramid, descending): a work time for each round, typed as a list
        const ladderIn = () => {
          const total = h('span', { class: 'muted' }, ` (${b.ladder.length} rounds; whole block ${secLabel(blockSeconds(b, names))})`);
          const inp = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': `${titles[i]}: work time each round, seconds`, value: b.ladder.join(', '), placeholder: 'e.g. 20, 30, 40, 30, 20',
            onchange: (e) => {
              const list = e.target.value.split(/[\s,;/-]+/).map(Number).filter((x) => Number.isInteger(x) && x > 0);
              if (list.length > 1) { b.ladder = list; b.sec = list[0]; b.rounds = list.length; }
              changed();
            } });
          return h('div', {}, field(h('span', {}, 'Work time each round, in seconds', total), inp),
            h('button', { class: 'btn ghost small', type: 'button', onclick: () => { delete b.ladder; changed(); } }, 'Use the same time every round'));
        };
        // the rest after each round as a list: one number for every round, or one per round ("10, 15, 20")
        const restListIn = () => {
          const cur = b.rest_ladder?.length ? b.rest_ladder.join(', ') : b.rest_sec ? String(b.rest_sec) : '';
          const inp = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': `${titles[i]}: rest after each round, seconds`, value: cur, placeholder: 'e.g. 20, or 10, 15, 20',
            onchange: (e) => {
              const list = e.target.value.split(/[\s,;/-]+/).filter(Boolean).map(Number).filter((x) => Number.isInteger(x) && x >= 0);
              if (list.length > 1) { b.rest_ladder = list; b.rest_sec = 0; } else { delete b.rest_ladder; b.rest_sec = list[0] ?? ''; }
              changed();
            } });
          return field('Rest after each round, in seconds (one number, or one per round: 10, 15, 20)', inp);
        };
        return h('div', { class: 'block work' }, head,
          fmt?.how ? h('p', { class: 'muted note block-how' }, h('b', {}, `${fmt.short}: `), fmt.how) : null,
          nameIn,
          b.ladder?.length ? ladderIn() : h('div', {}, h('div', { class: 'row' }, timeIn(b, 'sec', 'Work time per round', i),
            field('Rounds', h('input', { type: 'number', min: 1, 'aria-label': `${titles[i]}: rounds`, inputmode: 'numeric', placeholder: '1', value: b.rounds ?? '', onchange: (e) => { b.rounds = e.target.value; changed(); } }))),
          h('button', { class: 'linkish', type: 'button', onclick: () => { const r = Math.max(2, Number(b.rounds) || 2); b.ladder = Array(r).fill(Number(b.sec) || 30); changed(); } }, 'Change the work time each round (ladder)')),
          b.ladder?.length || b.rest_ladder?.length ? restListIn() : timeIn(b, 'rest_sec', 'Rest after each round (optional)', i),
          h('p', { class: 'block-label' }, 'Exercises in this block'), picks,
          b.exercises.length > 1 ? field('How the exercises run', mode) : null);
      }),
      quickAdd(),
      h('div', { class: 'actions' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { t.blocks.push(newBlock('work')); changed(); } }, '+ Add a work block'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { t.blocks.push(newBlock('rest')); changed(); } }, '+ Add a rest block')));
    };
    t.blocks = t.blocks || [];
    if (t.block_rest_sec === undefined || t.block_rest_sec === null || t.block_rest_sec === '') t.block_rest_sec = BLOCK_REST_SEC;
    // recovery between blocks: 2 min unless the coach changes it (0 for none)
    const rMin = h('input', { type: 'number', min: 0, inputmode: 'numeric', placeholder: '0', value: Math.floor(t.block_rest_sec / 60), 'aria-label': 'Recovery between blocks, minutes' });
    const rSec = h('input', { type: 'number', min: 0, max: 59, inputmode: 'numeric', placeholder: '0', value: t.block_rest_sec % 60, 'aria-label': 'Recovery between blocks, seconds' });
    const rUpd = () => { t.block_rest_sec = Number(rMin.value || 0) * 60 + Number(rSec.value || 0); refresh(); };
    rMin.addEventListener('input', rUpd); rSec.addEventListener('input', rUpd);
    const recovery = h('fieldset', { class: 'time-in' }, h('legend', {}, 'Recovery between blocks'),
      h('div', { class: 'row' }, h('label', {}, rMin, ' min'), h('label', {}, rSec, ' sec')),
      h('p', { class: 'muted note' }, 'Added automatically between two blocks (not next to a rest block). Set 0 for none.'));
    draw();
    return h('div', {}, h('p', { class: 'muted note' }, 'Add as many work and rest blocks as you need. They are numbered in order (Work 1, Rest 1, Work 2…); give one a name like “A” or “Warm up” if you like. Members’ timer plays them in this order.'), recovery, box);
  }

  // ---- 1. talk it through: speech (where the browser supports it) or typing, then draft ----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const talkStatus = h('p', { role: 'status', class: 'muted' });
  const talk = h('textarea', { rows: 6, 'aria-label': 'Describe the class',
    placeholder: 'e.g. “4 rounds, 40 seconds on 20 off: kettlebell swings, goblet squats, mountain climbers. Then 3 sets of 10 push-ups, rest 60 seconds.” For a class, say when and where: “Today at 6am, Virgin Active Sandton…”' });
  let rec = null;
  let listening = false;
  const micBtn = SR ? h('button', { class: 'btn mic', type: 'button' }, '🎤 Start talking') : null;
  const stopUI = () => { listening = false; if (micBtn) { micBtn.textContent = '🎤 Start talking'; micBtn.classList.remove('live'); } };
  micBtn?.addEventListener('click', () => {
    if (listening) { listening = false; rec?.stop(); say(talkStatus, 'Stopped. Check the text, then tap “Draft my workout”.'); return; }
    const base = talk.value.trim() ? `${talk.value.trim()} ` : '';
    let finals = '';
    rec = new SR();
    rec.lang = 'en-ZA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals += `${r[0].transcript.trim()}. `; else interim += r[0].transcript;
      }
      talk.value = base + finals + interim;
    };
    rec.onerror = (e) => {
      listening = false;
      say(talkStatus, e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'The microphone is blocked for this site. Allow it in your browser settings, or type (your keyboard’s microphone key works too).'
        : `Listening stopped (${e.error}). Tap “Start talking” to carry on.`, true);
    };
    rec.onend = () => { if (listening) { try { rec.start(); } catch { stopUI(); } } else stopUI(); }; // keep going until you tap Stop
    try { rec.start(); } catch { say(talkStatus, 'Could not start the microphone. Type instead.', true); return; }
    listening = true;
    micBtn.textContent = '⏹ Stop';
    micBtn.classList.add('live');
    say(talkStatus, 'Listening… talk through the class: where and when, then each exercise with its reps, time or rest. Tap Stop when you are done.');
  });
  const draftBtn = h('button', { class: 'btn', type: 'button', onclick: () => {
    if (listening) { listening = false; rec?.stop(); }
    const { draft, questions: asked } = draftWorkout(talk.value, { library: state.library, clubs, types, today });
    const spokenTitle = !asked.some((q) => q.key === 'title');
    const auto = autoTitle(wk);
    const dateChanged = draft.date && draft.date !== wk.date;
    // a general word like "AMRAP" (HIIT) never replaces the class type from your schedule (Grid)
    if (draft.category && !types.includes(draft.category) && types.includes(wk.category)) draft.category = '';
    for (const k of ['date', 'time', 'club', 'category', 'level', 'duration_min', 'description']) if (draft[k] !== '' && draft[k] !== undefined) wk[k] = draft[k];
    if (spokenTitle) wk.title = draft.title;
    if (draft.exercises.length) wk.exercises = draft.exercises;
    if (draft.timer) wk.timer = { ...wk.timer, ...draft.timer };
    // with an interval timer the timer sets the work time, so exercises need no rep count
    const tm = effective(wk.timer);
    const timed = tm && ['intervals', 'tabata', 'emom'].includes(tm.type) && tm.work;
    if (timed && tm.type !== 'emom') for (const e of wk.exercises) if (!e.reps && !e.sets) { e.reps = `${tm.work} sec`; e.sets = String(tm.rounds); }
    // a time or a club means a class you ran; otherwise it stays your own workout
    if (draft.time || draft.club) wk.kind = 'class';
    // fill the gaps from the class schedule, e.g. "Grid this morning" -> 06:30 at Virgin Active Rosebank
    const said = { time: draft.time, club: draft.club, type: types.includes(draft.category) ? draft.category : '' };
    const fits = wk.kind === 'class' ? classesOn(state.classes, wk.date).filter((c) => (!said.time || c.time === said.time) && (!said.club || c.club === said.club) && (!said.type || c.type === said.type)) : [];
    if (fits.length === 1) Object.assign(wk, { time: fits[0].time, club: fits[0].club, category: fits[0].type });
    else if (wk.kind === 'class' && (dateChanged || (!fits.length && (said.time || said.club || said.type)))) {
      // what was pre-filled no longer fits what you said: ask instead of guessing
      if (!said.time) wk.time = '';
      if (!said.club) wk.club = '';
      if (!said.type && types.includes(wk.category)) wk.category = '';
    }
    if (!spokenTitle) wk.title = (!wk.title || wk.title === auto) && wk.category && wk.time ? autoTitle(wk) : wk.title || draft.title;
    const questions = asked.filter((q) => !(['date', 'time', 'club'].includes(q.key) && (wk[q.key] || (wk.kind === 'own' && q.key !== 'date'))) && !(q.key === 'title' && wk.title !== draft.title)
      && !(q.key === 'reps' && timed));
    drawClasses();
    drawTimer();
    drawBody();
    drawQuestions(questions);
    say(talkStatus, draft.exercises.length
      ? `Drafted ${draft.exercises.length} exercise${draft.exercises.length === 1 ? '' : 's'}. ${questions.length ? 'Answer the questions below, then check everything and save.' : 'Check everything below, then save.'}`
      : 'No exercises found yet. See the tip below.');
    questionsBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } }, '✍️ Draft my workout');
  const notesFile = h('input', { type: 'file', accept: '.txt,.md,.text,.csv,text/plain,text/markdown', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 200000) { say(talkStatus, 'That file is too big for notes (up to 200 KB of text).', true); return; }
    const txt = (await f.text()).replace(/\r\n?/g, '\n').trim();
    talk.value = talk.value.trim() ? `${talk.value.trim()}\n${txt}` : txt;
    e.target.value = '';
    say(talkStatus, `Added your notes from “${f.name}”. Check them, then tap “Draft my workout”.`);
  } });
  const talkPanel = h(existing ? 'details' : 'div', { class: 'panel talk' },
    existing ? h('summary', {}, '🎤 Talk it through or paste notes (redraft this workout)') : h('h2', {}, '🎤 Talk it through, or paste your notes'),
    h('p', { class: 'muted' }, SR
      ? 'Say or type each exercise with its sets, reps, time or rest, then tap “Draft my workout”.'
      : 'Type each exercise with its sets, reps, time or rest (your keyboard’s microphone key lets you talk), then tap “Draft my workout”.'),
    talk,
    h('div', { class: 'toolrow' }, micBtn, draftBtn),
    field('📄 Or upload notes (a text file from your notes app)', notesFile),
    h('details', { class: 'about' }, h('summary', {}, 'Tips'),
      h('p', { class: 'muted note' }, 'Notes work best one exercise per line, e.g. “Timer: 40/20 x 4”, then “10 kettlebell swings”, “12 goblet squats”. ',
        'From a phone notes app you can also Share → Copy and paste here. Handwritten notes or a screenshot: use your phone’s “copy text from photo” (Google Lens, or Live Text on iPhone) and paste.'),
      h('p', { class: 'muted note' }, 'Programme sheets in blocks work too: “Warm up: Mobility x 5 mins”, “A) Every 2.30 x 4”, “B) E2mom x 4”, “C) 40:20 x 6”, each followed by its exercises. Each block gets its own timing in the class timer, with its exercises ticked.')),
    talkStatus);

  // ---- 2. questions about anything the draft could not work out ----
  function drawQuestions(questions) {
    if (!questions.length) { fill(questionsBox); return; }
    const lib = libraryIndex(state.library);
    const row = (q, input) => h('div', { class: 'question' }, h('label', {}, q.text), input);
    fill(questionsBox, h('div', { class: 'panel questions' }, h('h2', {}, 'A few questions'),
      questions.map((q) => {
        const ex = q.index !== undefined ? wk.exercises[q.index] : null;
        const exName = ex ? (ex.library_id ? lib.get(ex.library_id)?.name : ex.name) : '';
        if (q.key === 'date') return row(q, h('input', { type: 'date', value: wk.date, onchange: (e) => { wk.date = e.target.value; drawBody(); } }));
        if (q.key === 'time') return row(q, h('input', { type: 'time', value: wk.time, onchange: (e) => { wk.time = e.target.value; drawBody(); } }));
        if (q.key === 'club') return row(q, h('input', { type: 'text', value: wk.club, list: 'club-list', placeholder: 'e.g. Virgin Active Sandton', onchange: (e) => { wk.club = e.target.value; drawBody(); } }));
        if (q.key === 'title') return row(q, h('input', { type: 'text', value: wk.title, maxlength: 120, oninput: (e) => { // no redraw: a tap on the next button still counts
          wk.title = e.target.value;
          const own = bodyBox.querySelector('[data-k="title"]');
          if (own) own.value = wk.title;
        } }));
        if (q.key === 'reps' && ex) return row({ text: `Exercise ${q.index + 1} (${exName}): how many reps, or how long?` },
          h('input', { type: 'text', value: ex.reps, placeholder: '10, 40 sec, 8 each side…', onchange: (e) => { ex.reps = e.target.value; drawBody(); } }));
        if (q.key === 'match' && ex) {
          const own = ex.name;
          return row(q, h('select', { onchange: (e) => {
            const v = e.target.value;
            const keep = { sets: ex.sets, reps: ex.reps, rest_sec: ex.rest_sec, cues: ex.cues };
            wk.exercises[q.index] = v === 'own' ? { name: own, muscles: '', equipment: '', image: '', ...keep } : { library_id: Number(v), ...keep };
            drawBody();
          } }, h('option', { value: 'own' }, `Keep “${own}” as my own exercise`),
          q.options.map((o) => h('option', { value: o.id }, `Library: ${o.name}`)),
          state.library.exercises.filter((x) => !q.options.some((o) => o.id === x.id)).map((x) => h('option', { value: x.id }, `Library: ${x.name}`))));
        }
        return h('p', { class: 'muted' }, q.text);
      })));
  }

  // ---- 3. the workout itself (everything editable) ----
  function exerciseCard(ex, i) {
    const upStatus = h('p', { role: 'status', class: 'muted' });
    const move = (d) => () => {
      const j = i + d;
      if (j < 0 || j >= wk.exercises.length) return;
      [wk.exercises[i], wk.exercises[j]] = [wk.exercises[j], wk.exercises[i]];
      renumberBlocks((k) => (k === i + 1 ? j + 1 : k === j + 1 ? i + 1 : k));
      drawExercises();
    };
    const lib = ex.library_id ? libraryIndex(state.library).get(ex.library_id) : null;
    // Change: search the library for another exercise (sets, reps, rest and notes are kept), or make it your own
    const keep = () => ({ sets: ex.sets, reps: ex.reps, rest_sec: ex.rest_sec, cues: ex.cues });
    const changeBox = h('div');
    const openChange = () => {
      const picker = libraryPicker({ label: `Exercise ${i + 1}: search for the exercise`, verb: 'Use', ownVerb: 'Use',
        onPick: (x) => { wk.exercises[i] = { library_id: x.id, ...keep() }; drawExercises(); },
        onOwn: (name) => { wk.exercises[i] = { name, muscles: '', equipment: lib ? '' : ex.equipment || '', image: lib ? '' : ex.image || '', ...keep() }; drawExercises(); } });
      fill(changeBox, h('div', { class: 'lib-change' },
        h('p', { class: 'muted note' }, `Change “${lib ? lib.name : ex.name || 'this exercise'}” to:`),
        picker.el,
        h('div', { class: 'toolrow' },
          lib ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => {
            wk.exercises[i] = { name: lib.name, muscles: '', equipment: lib.equipment || '', image: '', ...keep() };
            drawExercises();
          } }, 'Make it my own exercise (not in the library)') : null,
          h('button', { class: 'btn ghost small', type: 'button', onclick: () => fill(changeBox) }, 'Cancel'))));
      picker.input.focus();
    };
    const head = h('div', { class: 'list-item' }, h('div', { class: 'ex-choose' }, h('strong', {}, `Exercise ${i + 1}`),
      h('span', { class: 'ex-current' }, lib ? lib.name : ex.name || 'My own exercise'),
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Exercise ${i + 1}: change the exercise`, onclick: openChange }, 'Change')),
      h('div', { class: 'toolrow' },
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Move up', onclick: move(-1) }, '↑'),
        h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Move down', onclick: move(1) }, '↓'),
        h('button', { class: 'btn danger small', type: 'button', onclick: () => { wk.exercises.splice(i, 1); renumberBlocks((k) => (k === i + 1 ? 0 : k > i + 1 ? k - 1 : k)); drawExercises(); } }, 'Remove')));
    const setsRow = h('div', { class: 'row' },
      field('Sets / rounds', text(ex, 'sets', { placeholder: '3', maxlength: 20 })),
      field('Reps or time', text(ex, 'reps', { placeholder: '10-12 or 40 sec', maxlength: 40 })),
      field('Rest (seconds)', text(ex, 'rest_sec', { inputmode: 'numeric', placeholder: '60' })));
    if (lib) {
      return h('div', { class: 'panel' }, head, changeBox,
        h('p', { class: 'muted' }, lib.equipment || 'Library exercise', ' · ', h('a', { href: `#/library/${lib.id}` }, 'see in the library'),
          lib.image ? '' : h('span', { class: 'muted' }, ' · no picture yet')),
        lib.image ? h('img', { class: 'thumb', src: picSrc(lib.image), alt: `${lib.name} picture` }) : null,
        setsRow,
        field('Notes for this workout (optional)', bind(ex, 'cues', h('textarea', { maxlength: 1500, value: ex.cues || '', placeholder: 'e.g. Warm-up, or go light this week' }))));
    }
    return h('div', { class: 'panel' }, head, changeBox,
      h('div', { class: 'row' },
        field('Exercise name', text(ex, 'name', { required: true, maxlength: 120 })),
        field('Muscles worked', text(ex, 'muscles', { placeholder: 'Quads, glutes' })),
        field('Equipment', text(ex, 'equipment', { placeholder: 'Dumbbell, or none' }))),
      setsRow,
      field('Notes / how to do it', bind(ex, 'cues', h('textarea', { maxlength: 1500, value: ex.cues || '' }))),
      h('p', { class: 'muted note' }, 'Not in your library, so members see a “Look it up on Google” link.'),
      pictureEditor(ex, 'Picture (optional)', upStatus, drawExercises),
      upStatus);
  }

  // A search over the exercise library: type a few letters (or tap a group), then tap the exercise.
  // Used to add an exercise and to change one, so the coach never scrolls through the whole list.
  function libraryPicker({ label, onPick, onOwn, verb = '+ Add', ownVerb = 'Add' }) {
    let query = '';
    let group = '';
    let all = false;
    const groups = [...new Set(state.library.exercises.map((x) => x.equipment || 'Other'))];
    const results = h('div', { class: 'lib-results' });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Equipment' });
    const input = h('input', { type: 'search', placeholder: 'Search, e.g. swing, lunge, sandbag', 'aria-label': label,
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done',
      oninput: (e) => { query = e.target.value; all = false; draw(); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('.lib-hit')?.click(); } } }); // Enter picks the top match
    const reset = () => { input.value = ''; query = ''; all = false; draw(); };
    const pick = (x) => { reset(); onPick(x); };
    const hit = (x) => h('button', { type: 'button', class: 'lib-hit', onclick: () => pick(x) },
      x.image ? h('img', { src: picSrc(x.image), alt: '', loading: 'lazy' }) : h('span', { class: 'lib-ph', 'aria-hidden': 'true' }, '🏋️'),
      h('span', { class: 'lib-name' }, h('strong', {}, x.name), h('span', { class: 'sub muted' }, x.equipment || '')),
      h('span', { class: 'lib-add', 'aria-hidden': 'true' }, verb));
    function draw() {
      fill(chips, ['', ...groups].map((g) => h('button', { type: 'button', class: `chip${g === group ? ' on' : ''}`, 'aria-pressed': String(g === group),
        onclick: () => { group = g === group ? '' : g; all = false; draw(); } },
      g || 'All', ' ', h('span', { class: 'chip-n' }, String(state.library.exercises.filter((x) => !g || (x.equipment || 'Other') === g).length)))));
      if (!query.trim() && !group) { fill(results); return; }
      const found = searchLibrary(state.library.exercises, query, group);
      const shown = all ? found : found.slice(0, 12);
      const q = query.trim().replace(/\s+/g, ' ').slice(0, 120);
      // not in the library: similar exercises, or make it your own (members get a Google link for it)
      const close = found.length || !q ? [] : closeMatches(state.library.exercises, q, group);
      const own = q.charAt(0).toUpperCase() + q.slice(1);
      fill(results,
        found.length ? shown.map(hit) : h('div', { class: 'lib-none' },
          h('p', {}, h('strong', {}, `“${q}” is not in the library${group ? ` under ${group}` : ''}.`)),
          close.length ? h('div', { class: 'lib-results' }, h('p', { class: 'muted note' }, 'Similar exercises in the library:'), close.map(hit)) : null,
          h('div', { class: 'toolrow' },
            onOwn && q ? h('button', { class: 'btn small', type: 'button', onclick: () => { reset(); onOwn(own); } }, `${ownVerb} “${own}” as your own exercise`) : null,
            q ? h('a', { class: 'btn ghost small', href: googleUrl(q), target: '_blank', rel: 'noopener noreferrer' }, 'Search Google') : null),
          onOwn && q ? h('p', { class: 'muted note' }, 'Members see your own exercises with a “Look it up on Google” link.') : null),
        found.length > shown.length ? h('button', { type: 'button', class: 'btn ghost small', onclick: () => { all = true; draw(); } }, `Show all ${found.length}`) : null);
    }
    draw();
    return { el: h('div', { class: 'lib-picker' }, input, chips, results), input };
  }

  // Add from the library; the search clears and stays ready for the next one
  function libraryAdder() {
    const status = h('p', { role: 'status', class: 'muted' });
    const picker = libraryPicker({ label: 'Search the exercise library', onPick: (x) => {
      wk.exercises.push({ library_id: x.id, sets: '', reps: '', rest_sec: '', cues: '' });
      drawExercises();
      say(status, `✓ Added ${x.name} as exercise ${wk.exercises.length}. Search for the next one.`);
      picker.input.focus();
    }, onOwn: (name) => {
      wk.exercises.push({ name, muscles: '', equipment: '', sets: '', reps: '', rest_sec: '', cues: '', image: '' });
      drawExercises();
      say(status, `✓ Added ${name} as your own exercise ${wk.exercises.length}. Members get a Google link for it.`);
      picker.input.focus();
    } });
    return h('div', { class: 'lib-adder' }, h('h3', {}, 'Add from the library'), picker.el, status);
  }

  // ---- pictures and screenshots for the class: choose several at once ----
  function photoEditor() {
    const box = h('div');
    const photoStatus = h('p', { role: 'status', class: 'muted' });
    const picker = picturePicker('Add pictures or screenshots', async (files) => {
      const room = 20 - wk.photos.length;
      if (room <= 0) { say(photoStatus, 'A workout can have up to 20 pictures.', true); return; }
      say(photoStatus, `Adding ${Math.min(files.length, room)} picture${files.length === 1 ? '' : 's'}…`);
      const problems = [];
      const todo = files.slice(0, room);
      for (const [n, f] of todo.entries()) {
        if (todo.length > 1) say(photoStatus, `Adding picture ${n + 1} of ${todo.length}…`);
        try { wk.photos.push({ image: await addPicture(f), caption: '' }); } catch (err) { problems.push(err.message); }
      }
      draw();
      if (files.length > room) problems.push(`Only the first ${room} were added: a workout can have up to 20 pictures.`);
      say(photoStatus, problems.length ? problems.join(' ') : 'Added. Write a caption if it helps, then save the workout.', problems.length > 0);
    }, { multiple: true });
    const move = (i, d) => () => { const j = i + d; if (j < 0 || j >= wk.photos.length) return; [wk.photos[i], wk.photos[j]] = [wk.photos[j], wk.photos[i]]; draw(); };
    const draw = () => fill(box, wk.photos.map((p, i) => h('div', { class: 'photo-row' },
      h('img', { class: 'thumb', src: picSrc(p.image), alt: `Picture ${i + 1}` }),
      h('div', {},
        field(`Caption for picture ${i + 1} (optional)`, bind(p, 'caption', h('input', { type: 'text', maxlength: 200, value: p.caption || '', placeholder: 'e.g. Whiteboard, or timer settings' }))),
        h('div', { class: 'toolrow' },
          h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Move up', onclick: move(i, -1) }, '↑'),
          h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Move down', onclick: move(i, 1) }, '↓'),
          h('button', { class: 'btn danger small', type: 'button', onclick: () => { wk.photos.splice(i, 1); draw(); } }, 'Remove'))))));
    draw();
    return h('div', { class: 'panel' }, h('h2', {}, '📷 Pictures & screenshots'),
      h('p', { class: 'muted' }, 'Add as many as you need (up to 20): the whiteboard, your timer, your notes, the class. Choose several at once. Members see them on the workout and in downloads. Big photos are made smaller automatically.'),
      picker, photoStatus, box);
  }

  function playlistEditor() {
    const box = h('div');
    const draw = () => fill(box,
      wk.playlist.map((p, i) => h('div', { class: 'row playlist-row' },
        field(`YouTube link ${i + 1}`, bind(p, 'url', h('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: p.url, placeholder: 'Paste the YouTube link' }))),
        field('Name (optional)', bind(p, 'title', h('input', { type: 'text', value: p.title || '', maxlength: 80, placeholder: 'e.g. Friday HIIT mix' }))),
        h('div', {}, h('button', { class: 'btn danger small', type: 'button', onclick: () => { wk.playlist.splice(i, 1); draw(); } }, 'Remove')))),
      wk.playlist.length < 10 ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { wk.playlist.push({ url: '', title: '' }); draw(); } }, '+ Add a YouTube link') : null);
    draw();
    return h('div', { class: 'panel' }, h('h2', {}, '🎵 Playlist'),
      h('p', { class: 'muted' }, 'Paste the YouTube link (playlist or video) of the music for this workout, so members can train to it too.'), box);
  }

  function drawBody() {
    const published = h('input', { type: 'checkbox', id: 'pub', checked: !!wk.published, onchange: (e) => { wk.published = e.target.checked; } });
    drawExercises();
    fill(bodyBox,
      h('div', { class: 'panel' },
        h('h2', {}, wk.kind === 'class' ? 'The class' : 'The workout'),
        wk.kind === 'class' ? h('div', { class: 'row' },
          field('Workout name', text(wk, 'title', { 'data-k': 'title', required: true, maxlength: 120 })),
          field('Date of the class', bind(wk, 'date', h('input', { type: 'date', value: wk.date || '', onchange: () => drawClasses() }))),
          field('Start time', bind(wk, 'time', h('input', { type: 'time', value: wk.time || '' }))),
          field('Club', text(wk, 'club', { list: 'club-list', maxlength: 80, placeholder: 'e.g. Virgin Active Sandton' })))
          : h('div', { class: 'row' },
            field('Workout name', text(wk, 'title', { 'data-k': 'title', required: true, maxlength: 120, placeholder: 'e.g. 20-minute full body, no equipment' })),
            field('Date (newest shows first)', bind(wk, 'date', h('input', { type: 'date', value: wk.date || '' })))),
        clubList(),
        h('div', { class: 'row' },
          field(wk.kind === 'class' ? 'Class type' : 'Workout type', text(wk, 'category', { list: 'type-list', placeholder: wk.kind === 'class' ? types.slice(0, 3).join(', ') || 'Grid, Hyrox, HIIT…' : 'Full body, HIIT, Strength…', maxlength: 40 })),
          field('Level', text(wk, 'level', { placeholder: 'Beginner', maxlength: 40 })),
          field('Duration (minutes)', text(wk, 'duration_min', { inputmode: 'numeric', placeholder: '45' }))),
        typeInfo(state.classes, wk.category)?.description ? h('p', { class: 'muted note' }, `Members also see your description of ${wk.category}: “${typeInfo(state.classes, wk.category).description}”`) : null,
        field('Description', bind(wk, 'description', h('textarea', { maxlength: 2000, value: wk.description || '', placeholder: 'e.g. 4 rounds, 40 seconds on and 20 off.' }))),
        h('p', {}, published, ' ', h('label', { for: 'pub' }, 'Published (shown in the Workout Library)'))),
      photoEditor(),
      h('h2', {}, 'Exercises'),
      exBox,
      h('div', { class: 'panel' },
        libraryAdder(),
        h('div', { class: 'toolrow' },
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { wk.exercises.push({ name: '', muscles: '', equipment: '', sets: '', reps: '', rest_sec: '', cues: '', image: '' }); drawExercises(); } }, '+ Exercise not in the library'))),
      kitBox,
      playlistEditor());
    drawKit();
  }

  const saveBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    saveBtn.disabled = true;
    const isNew = !wk.id;
    const stamp = new Date().toISOString();
    const ok = await trySave(status, `${isNew ? 'add' : 'update'} workout ${wk.title || ''}`.trim(), (d) => {
      const list = d.workouts.workouts;
      const { attempt, ...rest } = wk;
      const item = { ...rest, updated_at: stamp, playlist: wk.playlist.filter((p) => p.url.trim()),
        ...(wk.kind === 'own' ? { time: '', club: '' } : {}),
        kit: wk.kit.filter((k) => k.item.trim()).map((k) => ({ item: k.item.trim(), instead: k.instead.trim() })),
        exercises: wk.exercises.map((e) => ({ ...e, rest_sec: e.rest_sec === '' ? null : e.rest_sec })) };
      if (!isNew) { d.workouts.workouts = list.map((x) => (x.id === wk.id ? item : x)); return; }
      wk.attempt = { id: addOnce(list, item, attempt?.id, (x) => x.updated_at === attempt.stamp), stamp }; // kept with the unsaved draft too
    }, wk.published ? 'Saved. It appears in the Workout Library in about a minute.' : 'Saved as hidden: members do not see it.');
    if (ok && isNew) wk.id = wk.attempt.id;
    if (ok) delete wk.attempt;
    saveBtn.disabled = false;
    if (ok) {
      draftDel(draftKey);
      draftKey = `workout:${wk.id}`;
      draftDel(draftKey);
      baseline = lastKept = JSON.stringify(wk);
    }
    if (ok && isNew) history.replaceState(null, '', `#/workouts/${wk.id}`);
  } }, 'Save workout');

  drawClasses();
  drawTimer();
  drawBody();
  show(
    h('a', { class: 'back', href: '#/workouts' }, '← All workouts'),
    h('h1', {}, existing ? `Edit: ${existing.title}` : 'New workout'),
    restoreBox,
    classBox,
    timerBox,
    talkPanel,
    questionsBox,
    bodyBox,
    h('div', { class: 'save-bar' }, h('div', { class: 'toolrow' }, saveBtn), status));
}

// ---------- exercise library ----------
function libraryView(saved = '') {
  const status = h('p', { role: 'status', class: 'muted' }, saved);
  const lib = state.library.exercises;
  const done = lib.filter((x) => x.image).length;
  let filter = '';
  const listBox = h('div');
  const groups = [...new Set(lib.map((x) => x.equipment || 'Other'))];
  const chips = h('div', { class: 'chips' });
  const draw = () => {
    fill(chips, ['', 'missing', ...groups].map((g) => h('button', { class: `chip${g === filter ? ' on' : ''}`, onclick: () => { filter = g; draw(); } },
      g === '' ? 'All' : g === 'missing' ? 'No picture' : g, ' ',
      h('span', { class: 'chip-n' }, String(g === '' ? lib.length : g === 'missing' ? lib.length - done : lib.filter((x) => (x.equipment || 'Other') === g).length)))));
    const shown = lib.filter((x) => !filter || (filter === 'missing' ? !x.image : (x.equipment || 'Other') === filter));
    fill(listBox, h('div', { class: 'panel' }, shown.length ? shown.map((x) => h('div', { class: 'list-item' },
      h('div', {}, h('strong', {}, `${x.id}. ${x.name}`), ' ', x.image ? h('span', { class: 'tag' }, 'Picture ✓') : h('span', { class: 'tag draft' }, 'No picture'),
        h('div', { class: 'muted' }, x.equipment || '—')),
      h('a', { class: 'btn ghost small', href: `#/library/${x.id}` }, 'Edit'))) : h('p', { class: 'muted' }, 'Nothing here.')));
  };
  draw();
  show(
    h('div', { class: 'list-item' }, h('h1', {}, 'Exercise library'), h('a', { class: 'btn', href: '#/library/new' }, '+ New exercise')),
    h('p', {}, `${lib.length} exercises · pictures added for ${done} of ${lib.length}.`),
    h('p', { class: 'muted' }, 'Upload each exercise’s picture once here; every workout that uses the exercise shows it.'),
    status, chips, listBox);
}

function libraryEditView(id, saved = '') {
  const found = id ? state.library.exercises.find((x) => x.id === id) : null;
  if (id && !found) { show(h('p', { class: 'pad' }, 'Exercise not found.'), h('a', { href: '#/library' }, '← Exercise library')); return; }
  const x = found ? clone(found) : { id: 0, name: '', equipment: '', summary: '', key_points: [], movement: '', image_cue: '', image: '', sources: [] };
  const kp = h('textarea', { rows: 4, maxlength: 800, value: (x.key_points || []).join('\n'), placeholder: 'One per line, e.g.\nHinge: push the hips back\nKeep the back flat' });
  kp.addEventListener('input', () => { x.key_points = kp.value.split('\n').map((s) => s.trim()).filter(Boolean); });
  const status = h('p', { role: 'status', class: 'muted' }, saved);
  const upStatus = h('p', { role: 'status', class: 'muted' });
  const picBox = h('div');
  const drawPic = () => fill(picBox, pictureEditor(x, 'Picture (from your image tool)', upStatus, drawPic));
  drawPic();
  const bind = (key, el) => { el.addEventListener('input', () => { x[key] = el.value; }); return el; };
  const kit = h('datalist', { id: 'kit-list' }, [...new Set(state.library.exercises.map((e) => e.equipment).filter(Boolean))].map((q) => h('option', { value: q })));
  const usedIn = id ? state.workouts.workouts.filter((w) => w.exercises.some((e) => e.library_id === id)) : [];
  const saveBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    saveBtn.disabled = true;
    const isNew = !x.id;
    const ok = await trySave(status, `${isNew ? 'add' : 'update'} library exercise ${x.name}`, (d) => {
      const list = d.library.exercises;
      const { tried, ...item } = clone(x);
      if (!isNew) { d.library.exercises = list.map((e) => (e.id === x.id ? item : e)); return; }
      x.tried = addOnce(list, item, tried, (e) => e.name === x.name);
    });
    if (ok && isNew) x.id = x.tried;
    if (ok) delete x.tried;
    saveBtn.disabled = false;
    // a new exercise now has an id: redraw so the Delete button and "see in the library" links work
    if (ok && isNew) { history.replaceState(null, '', `#/library/${x.id}`); libraryEditView(x.id, status.textContent); }
  } }, 'Save exercise');
  show(
    h('a', { class: 'back', href: '#/library' }, '← Exercise library'),
    h('div', { class: 'panel' },
      h('div', { class: 'row' },
        field('Exercise name', bind('name', h('input', { type: 'text', value: x.name, maxlength: 120, required: true }))),
        field('Equipment', bind('equipment', h('input', { type: 'text', value: x.equipment, maxlength: 40, list: 'kit-list', placeholder: 'Kettlebell, Dumbbell, Mat and bodyweight…' })))),
      kit,
      field('Short how-to (one line: how to do it)', bind('summary', h('input', { type: 'text', maxlength: 200, value: x.summary || '', placeholder: 'e.g. Hold the bell at your chest, sit down between your heels, then stand.' }))),
      field('Key points (up to 5 short cues, one per line, shown to members first)', kp),
      field('Movement (how to do it, shown to members)', bind('movement', h('textarea', { rows: 6, maxlength: 2000, value: x.movement }))),
      field('Image cue (what the picture should show)', bind('image_cue', h('textarea', { rows: 3, maxlength: 1000, value: x.image_cue }))),
      x.sources?.length ? h('p', { class: 'muted note' }, 'Guidance: ', x.sources.map((s, i) => [i ? ' · ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title)])) : null),
    h('div', { class: 'panel' },
      h('h2', {}, 'Picture'),
      promptEditor(() => libraryPrompt(x, getStyle()), upStatus),
      picBox, upStatus),
    styleEditor(),
    h('div', { class: 'toolrow' }, saveBtn,
      x.id ? (usedIn.length
        ? h('span', { class: 'muted' }, `Used in ${usedIn.map((w) => `“${w.title}”`).join(', ')}: remove it from ${usedIn.length > 1 ? 'those workouts' : 'that workout'} before deleting.`)
        : confirmButton('Delete', `Delete “${x.name}” from the library?`, async () => {
          if (await trySave(status, `delete library exercise ${x.name}`, (d) => { d.library.exercises = d.library.exercises.filter((e) => e.id !== x.id); })) { location.hash = '#/library'; }
        })) : null),
    status);
}

// ---------- class schedule ----------
function classesView(saved = '') {
  const c = clone(state.classes);
  const status = h('p', { role: 'status', class: 'muted' }, saved);
  const today = todayIn(SITE.timezone);
  const from = addDays(today, -30);
  const typesBox = h('div');
  const weeklyBox = h('div');
  const extraBox = h('div');
  const clubs = clubsOf(c, state.workouts.workouts);
  const inp = (obj, key, attrs) => { const el = h('input', { value: obj[key] ?? '', ...attrs }); el.addEventListener('input', () => { obj[key] = el.value; }); return el; };
  const remove = (list, i, redraw) => h('div', {}, h('button', { class: 'btn danger small', type: 'button', onclick: () => { list.splice(i, 1); redraw(); } }, 'Remove'));
  const slot = (x) => [
    field('Time', inp(x, 'time', { type: 'time', required: true })),
    field('Class type', inp(x, 'type', { type: 'text', list: 'sched-types', maxlength: 40, placeholder: 'Grid' })),
    field('Club', inp(x, 'club', { type: 'text', list: 'sched-clubs', maxlength: 80, placeholder: 'Virgin Active Rosebank' })),
    field('Studio or room (optional)', inp(x, 'place', { type: 'text', maxlength: 40, placeholder: 'GRID studio' }))];
  const lists = () => [h('datalist', { id: 'sched-types' }, c.types.map((t) => h('option', { value: t.name }))), h('datalist', { id: 'sched-clubs' }, clubs.map((x) => h('option', { value: x })))];

  const drawWeekly = () => fill(weeklyBox, c.weekly.map((x, i) => {
    const day = h('select', { onchange: (e) => { x.day = Number(e.target.value); } }, WEEK_ORDER.map((d) => h('option', { value: d }, DAY_NAMES[d])));
    day.value = String(x.day);
    return h('div', { class: 'row sched-row' }, field('Day', day), slot(x), remove(c.weekly, i, drawWeekly));
  }), h('button', { class: 'btn ghost small', type: 'button', onclick: () => { c.weekly.push({ day: 1, time: '', type: '', club: '' }); drawWeekly(); } }, '+ Add a weekly class'));

  const drawExtra = () => {
    const shown = c.extra.map((x, i) => [x, i]).filter(([x]) => !x.date || x.date >= from);
    const hidden = c.extra.length - shown.length;
    fill(extraBox,
      shown.length ? shown.map(([x, i]) => h('div', { class: 'row sched-row' }, field('Date', inp(x, 'date', { type: 'date', required: true })), slot(x), remove(c.extra, i, drawExtra)))
        : h('p', { class: 'muted' }, 'No ad hoc classes.'),
      hidden ? h('p', { class: 'muted note' }, `${hidden} older ad hoc class${hidden === 1 ? ' is' : 'es are'} kept but not shown.`) : null,
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => { c.extra.push({ date: today, time: '', type: '', club: '' }); drawExtra(); } }, '+ Add an ad hoc class'));
  };

  const drawTypes = () => fill(typesBox, c.types.map((t, i) => h('div', { class: 'panel' },
    h('div', { class: 'row' }, field('Class type', inp(t, 'name', { type: 'text', maxlength: 40, required: true, placeholder: 'Grid' })),
      field('Length (minutes)', inp(t, 'minutes', { type: 'number', min: 1, max: 300, inputmode: 'numeric', placeholder: '45' })), remove(c.types, i, drawTypes)),
    field('Link for members (optional, e.g. the Virgin Active class page)', inp(t, 'link', { type: 'url', maxlength: 500, placeholder: 'https://…' })),
    field('Short description (members see it on every workout of this type)', (() => {
      const el = h('textarea', { maxlength: 500, rows: 3, value: t.description || '', placeholder: 'What the class is and who it suits, in a sentence or two.' });
      el.addEventListener('input', () => { t.description = el.value; });
      return el;
    })()))),
  h('button', { class: 'btn ghost small', type: 'button', onclick: () => { c.types.push({ name: '', description: '' }); drawTypes(); } }, '+ Add a class type'));

  const saveBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    saveBtn.disabled = true;
    if (await trySave(status, 'class schedule', (d) => { d.classes = c; }, 'Saved. New workouts are pre-filled from this schedule.')) classesView(lastSaved);
    else saveBtn.disabled = false;
  } }, 'Save class schedule');

  drawWeekly(); drawExtra(); drawTypes();
  show(
    h('h1', {}, 'Class schedule'),
    h('p', { class: 'muted' }, 'Your classes: when you add a workout, the date, time, club and class type are filled in from here, so you only explain the workout. Several classes on one day is fine.'),
    vaLinkPanel(),
    lists(),
    h('div', { class: 'panel' }, h('h2', {}, 'Weekly timetable'), h('p', { class: 'muted' }, 'The classes you teach every week.'), weeklyBox),
    h('div', { class: 'panel' }, h('h2', {}, 'Ad hoc classes'), h('p', { class: 'muted' }, 'One-off classes: a cover, an extra session or a special event. Same details, with the date instead of the day.'), extraBox),
    h('h2', {}, 'Class types'),
    h('p', { class: 'muted' }, 'A short description of each type of class. Members see it on the workouts, so they know what the class is about.'),
    typesBox,
    h('div', { class: 'save-bar' }, h('div', { class: 'toolrow' }, saveBtn), status),
    h('p', { class: 'muted note' }, 'The schedule is saved in your public repository, like the workouts.'));
}

// The link to your classes on Virgin Active: members see a "My classes at Virgin Active" button on home and Classes.
function vaLinkPanel() {
  const status = h('p', { role: 'status', class: 'muted' });
  const input = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', value: state.settings.va_link || '', placeholder: 'https://www.virginactive.co.za/…', maxlength: 500 });
  return h('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    let url;
    try { url = cleanVaLink(input.value); } catch (err) { say(status, err.message, true); return; }
    await trySave(status, 'Virgin Active link', (d) => { d.settings.va_link = url; },
      url ? 'Saved. Members see “My classes at Virgin Active” in about a minute.' : 'Removed. Members no longer see the button.');
  } },
  h('h2', {}, '🔗 Your classes on Virgin Active'),
  h('p', { class: 'muted' }, 'Paste the link that shows Breeze Kobola’s classes across Virgin Active (from the Virgin Active website or app: open your classes, tap Share, Copy link). Members see a “My classes at Virgin Active” button on the home screen and the Classes page. Leave it empty to hide the button.'),
  field('Link to my Virgin Active classes', input),
  h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Save link')),
  status);
}

// ---------- comments ----------
function commentsView() {
  const c = clone(state.settings.comments);
  const status = h('p', { role: 'status', class: 'muted' });
  const repoId = h('input', { type: 'text', value: c.repo_id, placeholder: 'R_kgDO…' });
  const category = h('input', { type: 'text', value: c.category, placeholder: 'Workout comments' });
  const categoryId = h('input', { type: 'text', value: c.category_id, placeholder: 'DIC_kwDO…' });
  const enabled = h('input', { type: 'checkbox', id: 'cmt-on', checked: c.enabled });
  const found = h('div');
  const repoUrl = `https://github.com/${SITE.repo}`;
  show(
    h('h1', {}, 'Comments & reviews'),
    h('p', {}, 'Members comment under each workout. Comments are stored in your repository’s GitHub Discussions and shown with a free tool called giscus. Reading is open to everyone; posting needs a free GitHub account.'),
    h('div', { class: 'panel' },
      h('h2', {}, 'Set up once'),
      h('ol', { class: 'steps' },
        h('li', {}, 'In ', h('a', { href: `${repoUrl}/settings`, target: '_blank', rel: 'noopener noreferrer' }, 'repository settings'), ' → General → Features, tick ', h('b', {}, 'Discussions'), '.'),
        h('li', {}, 'In ', h('a', { href: `${repoUrl}/discussions/categories`, target: '_blank', rel: 'noopener noreferrer' }, 'Discussions → categories'), ', add a category called ', h('b', {}, 'Workout comments'), ' with the format ', h('b', {}, 'Announcement'), ' (only you and giscus can start threads; members reply).'),
        h('li', {}, 'Install the ', h('a', { href: 'https://github.com/apps/giscus', target: '_blank', rel: 'noopener noreferrer' }, 'giscus app'), ' and give it access to ', h('code', {}, SITE.repo), ' only.'),
        h('li', {}, 'Tap ', h('b', {}, 'Find my settings'), ', pick the category, tick “Show comments” and save.')),
      h('div', { class: 'toolrow' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
        say(status, 'Asking GitHub…');
        try {
          const r = await state.gh.discussionCategories();
          repoId.value = r.repoId;
          if (!r.categories.length) { say(status, 'Discussions has no categories yet. Do steps 1 and 2 first.', true); return; }
          fill(found, h('p', {}, 'Pick the category for comments:'), h('div', { class: 'toolrow' }, r.categories.map((cat) =>
            h('button', { class: 'btn ghost small', type: 'button', onclick: () => { category.value = cat.name; categoryId.value = cat.id; say(status, `Using “${cat.name}”. Tick “Show comments” and save.`); } }, cat.name))));
          say(status, 'Found your repository.');
        } catch (e) { say(status, `${e.message} You can also copy the values from giscus.app instead.`, true); }
      } }, 'Find my settings')),
      found),
    h('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      await trySave(status, 'comment settings', (d) => {
        d.settings.comments = { enabled: enabled.checked, repo_id: repoId.value, category: category.value, category_id: categoryId.value };
      }, enabled.checked ? 'Saved. Comments appear under every workout once GitHub Pages has updated.' : 'Saved. Comments are switched off.');
    } },
    field('Repository ID', repoId), field('Category name', category), field('Category ID', categoryId),
    h('p', {}, enabled, ' ', h('label', { for: 'cmt-on' }, 'Show comments under workouts')),
    h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Save'))),
    status,
    h('div', { class: 'panel' },
      h('h2', {}, 'Moderating'),
      h('p', {}, 'Delete, hide or lock comments, and block people, directly on GitHub: ', h('a', { href: `${repoUrl}/discussions`, target: '_blank', rel: 'noopener noreferrer' }, 'open Discussions'), '. The members’ Comments page is the thread named “member-comments”, and each workout has its own thread named “workout-<number>”.')));
}

// ---------- music: the day's YouTube playlist ----------
function musicView() {
  const m = state.settings.music || { url: '', title: '' };
  const status = h('p', { role: 'status', class: 'muted' });
  const url = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: m.url, placeholder: 'Paste the YouTube link', maxlength: 500 });
  const title = h('input', { type: 'text', value: m.title, placeholder: 'e.g. Friday Grid mix', maxlength: 80 });
  const test = h('a', { class: 'btn ghost', href: m.url || '#', target: '_blank', rel: 'noopener noreferrer', hidden: !m.url }, 'Test the link');
  show(
    h('h1', {}, '🎵 Music'),
    h('p', {}, 'Paste the YouTube playlist for the day. Members get a big “Today’s playlist” button on the home screen and a 🎵 Music button at the top of every page. Change it whenever you like.'),
    h('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      let music;
      try { music = cleanMusic({ url: url.value.trim(), title: title.value.trim() }); } catch (err) { say(status, err.message, true); return; }
      if (await trySave(status, music.url ? 'music for the day' : 'music switched off', (d) => { d.settings.music = music; },
        music.url ? 'Saved. Members see the new playlist in about a minute.' : 'Saved. The music button is hidden until you add a link.')) {
        test.href = music.url || '#'; test.hidden = !music.url;
      }
    } },
    field('YouTube playlist (or video) link', url),
    field('Name (optional)', title),
    h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Save'), test,
      h('button', { class: 'btn danger', type: 'button', onclick: () => { url.value = ''; title.value = ''; } }, 'Clear')),
    status),
    h('p', { class: 'muted note' }, 'Each workout also keeps the playlist you played in that class (under the workout’s “🎵 Class playlist”). All of them appear in the members’ Music library, newest first.'));
}

// ---------- comments on social media ----------
function socialView() {
  const s = state.settings.social || {};
  const status = h('p', { role: 'status', class: 'muted' });
  const fb = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', value: s.facebook || '', placeholder: 'https://www.facebook.com/…', maxlength: 500 });
  const ig = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', value: s.instagram || '', placeholder: 'https://www.instagram.com/…', maxlength: 500 });
  show(
    h('a', { class: 'back', href: '#/more' }, '← More'),
    h('h1', {}, '💬 Comments'),
    h('p', {}, 'Members comment on your social media. Paste your Facebook and Instagram page links. Until a link is added, members see that button as “Coming soon”.'),
    h('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      let social;
      try { social = cleanSocial({ facebook: fb.value.trim(), instagram: ig.value.trim() }); } catch (err) { say(status, err.message, true); return; }
      await trySave(status, 'social media links', (d) => { d.settings.social = social; }, 'Saved. Members see the comment buttons in about a minute.');
    } },
    field('Facebook page link', fb),
    field('Instagram link', ig),
    h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Save')),
    status));
}

// ---------- donations ----------
function donationsView() {
  const d = state.settings.donate;
  const status = h('p', { role: 'status', class: 'muted' });
  const url = h('input', { type: 'url', value: d.url, placeholder: 'https://… (your payment link)', maxlength: 500 });
  const amountUrl = h('input', { type: 'url', value: d.amount_url, placeholder: 'https://…?amount={amount}  (optional)', maxlength: 500 });
  const amounts = h('input', { type: 'text', value: d.amounts.join(', '), placeholder: '20, 50, 100, 200', inputmode: 'numeric' });
  const message = h('textarea', { maxlength: 400, value: d.message, placeholder: 'Apex Training is free. If it helps you, chip in so I can keep adding workouts.' });
  const phones = h('input', { type: 'text', inputmode: 'tel', value: (d.phones || []).join(', '), placeholder: '062 531 1081, 084 875 5467', maxlength: 80 });
  show(
    h('h1', {}, 'Donations'),
    h('p', {}, 'Apex Training is free for everyone. Donations are optional and never unlock anything. Create a payment link with your payment provider (money goes straight to your bank account) and paste it here. Members pay on the provider’s own page.'),
    h('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      const list = amounts.value.split(/[\s,]+/).filter(Boolean).map(Number);
      const nums = phones.value.split(/[,;\/]|\bor\b/).map((p) => p.trim()).filter(Boolean);
      let clean;
      try { clean = cleanDonate({ url: url.value, amount_url: amountUrl.value, message: message.value, amounts: list, phones: nums }); }
      catch (err) { say(status, err.message, true); return; }
      await trySave(status, 'donation settings', (x) => { x.settings.donate = { url: url.value, amount_url: amountUrl.value, message: message.value, amounts: list, phones: clean.phones }; },
        url.value || clean.phones.length ? 'Saved. The “Support Coach Breeze” link shows once GitHub Pages has updated.' : 'Saved. With no link or phone number, donations are switched off.');
    } },
    field('Donation link (the donor chooses the amount on that page)', url),
    field('Link with an amount (optional): write {amount} where the rand amount goes', amountUrl),
    field('Suggested amounts in rand (only used with the link above)', amounts),
    field('Message to members (optional)', message),
    field('Phone numbers members can call for donation details (optional, separate with commas)', phones),
    h('div', { class: 'toolrow' }, h('button', { class: 'btn', type: 'submit' }, 'Save'),
      d.url ? h('a', { class: 'btn ghost', href: d.url, target: '_blank', rel: 'noopener noreferrer' }, 'Test my link') : null),
    status),
    h('p', { class: 'muted' }, 'With a phone number and no link, members see: “If you would like to support Coach Breeze with a donation, contact him directly at … for details.” Leave both empty to switch donations off.'));
}

// ---------- routing ----------
function route() {
  stopEditor();
  if (!state.gh) return;
  tabs.hidden = false;
  const path = (location.hash || '#/workouts').slice(1);
  const tab = ['library', 'classes', 'music', 'comments', 'social', 'donations', 'members', 'voice', 'more'].find((t) => path.startsWith(`/${t}`)) || 'workouts';
  const navTab = ['comments', 'social', 'donations', 'members', 'voice'].includes(tab) ? 'more' : tab; // these live under More
  tabs.querySelectorAll('[data-tab]').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === navTab);
    if (a.dataset.tab === navTab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  let m;
  if (path === '/workouts/new') editView(0);
  else if ((m = path.match(/^\/workouts\/(\d+)$/))) editView(Number(m[1]));
  else if (path === '/library/new') libraryEditView(0);
  else if ((m = path.match(/^\/library\/(\d+)$/))) libraryEditView(Number(m[1]));
  else if (tab === 'library') libraryView();
  else if (tab === 'classes') classesView();
  else if (tab === 'music') musicView();
  else if (tab === 'more') moreView();
  else if (tab === 'social') socialView();
  else if (tab === 'comments') commentsView();
  else if (tab === 'donations') donationsView();
  else if (tab === 'members') membersView();
  else if (tab === 'voice') voiceView();
  else workoutsView();
}

async function start() {
  const key = keyGet();
  if (!key) return connectView();
  show(h('p', { class: 'muted pad' }, 'Loading your workouts from GitHub…'));
  try {
    state.gh = createGitHub({ token: key, repo: SITE.repo, branch: SITE.branch });
    const [c] = await Promise.all([state.gh.check(), loadAll()]);
    // find out now, not after a workout has been typed in, if this key can only read
    if (!c.canSave) throw new GitHubError(keyFix(SITE.repo), 403);
    loadInbox().catch(() => {}); // new problem reports are flagged on the More tab
  } catch (e) {
    state.gh = null;
    if (e instanceof GitHubError && e.status === 401) keyClear();
    return connectView(e.message, e instanceof GitHubError && e.status === 403);
  }
  route();
}

function signOut() {
  keyClear();
  state.gh = null;
  location.hash = '#/workouts';
  connectView('Signed out. The key is removed from this device.');
}

// ---------- members: problem reports and visit counts, from the Apex Training inbox (worker/inbox.js) ----------
// The inbox checks the coach's GitHub key with GitHub to make sure only the coach can read them.
const inboxState = { summary: null };
async function inboxCall(method, path, body) {
  let res;
  try {
    res = await fetch(`${SITE.inbox}${path}`, { method, headers: { authorization: `Bearer ${keyGet()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Cannot reach the reports inbox. Check your internet connection.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? 'The inbox did not accept your key. Only the coach’s own GitHub key can open the reports.' : data.error || `The inbox said ${res.status}.`);
  return data;
}
async function loadInbox() {
  if (!SITE.inbox) return null;
  inboxState.summary = await inboxCall('GET', '/coach/summary');
  flagMore();
  return inboxState.summary;
}
const newReports = () => (inboxState.summary?.reports || []).filter((r) => r.status === 'new').length;
function flagMore() {
  const more = tabs.querySelector('[data-tab=more]');
  more.querySelector('.badge')?.remove();
  if (newReports()) more.append(h('span', { class: 'badge', 'aria-label': `${newReports()} new problem reports` }, String(newReports())));
  const b = document.getElementById('reports-banner');
  if (b) b.replaceWith(reportsBanner());
}
function reportsBanner() {
  const n = newReports();
  return n ? h('a', { id: 'reports-banner', class: 'flag-banner', href: '#/members' }, `⚑ ${n} new problem report${n === 1 ? '' : 's'} from members. See ${n === 1 ? 'it' : 'them'} →`) : h('span', { id: 'reports-banner' });
}

const KIND_LABEL = { demo: 'Demo or picture wrong', workout: 'Mistake in a workout', app: 'App not working', other: 'Something else' };
const PAGE_LABEL = { home: 'Home', week: 'Weekly classes', workouts: 'All workouts', music: 'Playlists', exercises: 'Exercise library', comments: 'Comments', support: 'Support', progress: 'My progress', report: 'Report a problem', privacy: 'Privacy' };
function pageName(page) {
  const m = /^([wet]):(\d+)$/.exec(page || '');
  if (!m) return PAGE_LABEL[page] || page || '';
  const id = Number(m[2]);
  if (m[1] === 'e') return state.library.exercises.find((x) => x.id === id)?.name || `Exercise ${id} (deleted)`;
  const title = state.workouts.workouts.find((x) => x.id === id)?.title || `Workout ${id} (deleted)`;
  return m[1] === 't' ? `${title}: timer` : title;
}
const memberLink = (page) => { const m = /^([wet]):(\d+)$/.exec(page || ''); return m ? `./#/${m[1]}/${m[2]}` : ''; };
const when = (iso) => new Intl.DateTimeFormat('en-ZA', { timeZone: SITE.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

async function membersView(saved = '') {
  const back = h('a', { class: 'back', href: '#/more' }, '← More');
  if (!SITE.inbox) { show(back, h('h1', {}, 'Members'), h('p', { class: 'panel muted' }, 'Problem reports and visitor counts are not switched on yet.')); return; }
  show(back, h('h1', {}, 'Members'), h('p', { class: 'muted pad' }, 'Loading reports and visitors…'));
  let s;
  try { s = await loadInbox(); } catch (e) {
    if (!location.hash.startsWith('#/members')) return;
    show(back, h('h1', {}, 'Members'), h('p', { class: 'err' }, e.message), h('button', { class: 'btn', type: 'button', onclick: () => membersView() }, 'Try again'));
    return;
  }
  if (!location.hash.startsWith('#/members')) return; // the coach moved on while it loaded
  const status = h('p', { role: 'status', class: 'muted' }, saved);
  const act = async (fn, done) => {
    say(status, 'Saving…');
    try { await fn(); await membersView(done); } catch (e) { say(status, e.message, true); }
  };
  const reportCard = (r) => h('div', { class: `report-card${r.status === 'new' ? ' new' : ''}` },
    h('div', { class: 'report-top' }, h('span', { class: `tag${r.status === 'new' ? '' : ' draft'}` }, r.status === 'new' ? 'New' : 'Fixed'), ' ', h('strong', {}, KIND_LABEL[r.kind] || 'Report'), h('span', { class: 'muted' }, ` · ${when(r.created_at)}`)),
    r.page ? h('p', { class: 'muted' }, 'About: ', memberLink(r.page) ? h('a', { href: memberLink(r.page), target: '_blank', rel: 'noopener' }, pageName(r.page)) : pageName(r.page)) : null,
    h('p', { class: 'report-msg' }, r.message),
    r.device ? h('p', { class: 'muted note' }, `Phone: ${r.device}`) : null,
    h('div', { class: 'toolrow' },
      r.status === 'new'
        ? h('button', { class: 'btn small', type: 'button', onclick: () => act(() => inboxCall('POST', `/coach/reports/${r.id}`, { status: 'done' }), 'Marked as fixed.') }, '✓ Mark as fixed')
        : h('button', { class: 'btn ghost small', type: 'button', onclick: () => act(() => inboxCall('POST', `/coach/reports/${r.id}`, { status: 'new' }), 'Marked as not fixed.') }, 'Not fixed after all'),
      confirmButton('Delete', 'Delete this report?', () => act(() => inboxCall('DELETE', `/coach/reports/${r.id}`), 'Deleted.'))));
  const open = s.reports.filter((r) => r.status === 'new');
  const fixed = s.reports.filter((r) => r.status !== 'new');

  // visitors: today, last 7 days, last 30 days
  const since = (n) => addDays(s.today, -(n - 1));
  const sum = (n, k) => s.days.filter((d) => d.day >= since(n)).reduce((a, d) => a + (d[k] || 0), 0);
  const row = (label, n) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, String(sum(n, 'visitors'))), h('td', {}, String(sum(n, 'new_visitors'))), h('td', {}, String(sum(n, 'views'))));
  const top = (k) => s.pages.filter((p) => p.page.startsWith(`${k}:`)).slice(0, 10);
  const topList = (title, list) => (list.length ? h('div', {}, h('h3', {}, title), h('ol', { class: 'top-list' }, list.map((p) => h('li', {}, pageName(p.page), h('span', { class: 'muted' }, ` · ${p.views} view${p.views === 1 ? '' : 's'}`))))) : null);
  show(
    back,
    h('h1', {}, 'Members'),
    status,
    h('div', { class: 'panel' },
      h('h2', {}, `⚑ Problem reports${open.length ? ` (${open.length} new)` : ''}`),
      open.length ? open.map(reportCard) : h('p', { class: 'muted' }, 'No new reports. Members can send one from “Report a problem” at the bottom of every page.'),
      fixed.length ? h('details', {}, h('summary', {}, `Fixed (${fixed.length})`), fixed.map(reportCard)) : null,
      h('p', { class: 'muted note' }, 'Reports are anonymous and are deleted after 12 months.')),
    h('div', { class: 'panel' },
      h('h2', {}, '👀 Visitors'),
      h('table', { class: 'stats' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { scope: 'col' }, 'Visitors'), h('th', { scope: 'col' }, 'New'), h('th', { scope: 'col' }, 'Pages opened'))),
        h('tbody', {}, row('Today', 1), row('Last 7 days', 7), row('Last 30 days', 30))),
      s.days.length ? h('details', {}, h('summary', {}, 'Day by day'), h('table', { class: 'stats' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Visitors'), h('th', { scope: 'col' }, 'New'), h('th', { scope: 'col' }, 'Pages opened'))),
        h('tbody', {}, s.days.slice(0, 30).map((d) => h('tr', {}, h('th', { scope: 'row' }, niceDay(d.day)), h('td', {}, String(d.visitors)), h('td', {}, String(d.new_visitors)), h('td', {}, String(d.views || 0))))))) : null,
      topList('Most opened workouts (30 days)', top('w')),
      topList('Most opened exercises (30 days)', top('e')),
      h('p', { class: 'muted note' }, 'Counted without cookies or personal details (POPIA): only which page was opened, and whether it was a phone’s first visit that day. A visitor is one phone on one day, so someone who trains three days counts three times. “New” is a phone’s first visit ever. Members can switch counting off on the Privacy page.')));
}

// ---------- More: everything that is not used every day ----------
function moreView() {
  const item = (href, icon, title, sub, attrs = {}) => h('a', { class: 'more-item', href, ...attrs },
    h('span', { class: 'more-icon', 'aria-hidden': 'true' }, icon), h('span', {}, h('strong', {}, title), h('span', { class: 'sub muted' }, sub)));
  show(
    h('h1', {}, 'More'),
    h('div', { class: 'more-list' },
      item('#/members', '📣', 'Members: problem reports & visitors', newReports() ? `${newReports()} new problem report${newReports() === 1 ? '' : 's'}` : 'What members report, and how many visit', newReports() ? { class: 'more-item flagged' } : {}),
      item('#/voice', '🎙', 'My voice', 'Record the timer’s voice prompts in your own voice'),
      item('#/social', '💬', 'Comments: Facebook & Instagram', 'Where members tap to comment'),
      item('#/donations', '♥', 'Donations', 'Your payment link for optional donations'),
      item('./', '📱', 'Open the members’ app', 'See Apex Training as your members do'),
      h('button', { class: 'more-item', type: 'button', onclick: signOut },
        h('span', { class: 'more-icon', 'aria-hidden': 'true' }, '🚪'), h('span', {}, h('strong', {}, 'Sign out'), h('span', { class: 'sub muted' }, 'Removes your key from this phone')))));
}

// ---------- my voice: the coach records each phrase the timer says; members hear it instead of the phone ----------
// The page lists every phrase the timer needs for the saved workouts (voice.js), and walks through them one at a
// time: "Say: Round 2 of 4" → record → listen → keep. Kept recordings are tidied (silence cut, volume levelled),
// turned into small WAV files every phone can play, and saved to GitHub together.
const voiceNew = new Map();   // key -> { text, b64, buf } recorded on this page, not saved yet
const voiceGone = new Set();  // keys to remove on the next save
const voiceUnsaved = () => voiceNew.size + voiceGone.size > 0;
window.addEventListener('beforeunload', (e) => { if (voiceUnsaved()) { e.preventDefault(); e.returnValue = ''; } });

function voiceView() {
  const status = h('p', { role: 'status', class: 'muted' });
  const index = libraryIndex(state.library);
  const phrases = neededPhrases(state.workouts.workouts.filter((w) => w.timer?.type).map((w) => resolveWorkout(w, index)));
  const saved = () => state.voice.clips;
  const has = (k) => voiceNew.has(k) || (saved()[k] && !voiceGone.has(k));
  let ctx = null;
  let stream = null;
  let rec = null;
  let current = null; // the phrase being recorded
  let take = null;    // { b64, buf } just recorded, not kept yet
  stopEditor = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; ctx?.close?.().catch(() => {}); ctx = null; };

  const audio = () => { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); return ctx; };
  // plays a phrase's recording; '__take' is the one just recorded and not kept yet
  const play = async (k) => {
    const c = audio();
    let buf = k === '__take' ? take?.buf : voiceNew.get(k)?.buf;
    if (!buf && saved()[k]) { const r = await fetch(saved()[k]); if (r.ok) buf = await c.decodeAudioData(await r.arrayBuffer()); }
    if (!buf) return;
    const src = c.createBufferSource(); src.buffer = buf; src.connect(c.destination); src.start();
  };

  // ---- the guided card ----
  const card = h('section', { class: 'voice-card', 'aria-live': 'polite' });
  const missing = () => phrases.filter((p) => !has(p.key));
  const pick = (p) => { current = p; take = null; drawCard(); };
  const nextMissing = () => { const m = missing(); current = m.find((p) => p.key !== current?.key) || m[0] || null; take = null; drawCard(); };

  async function startRecording(btn) {
    try {
      audio();
      stream = stream || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      say(status, 'The microphone is blocked. Allow it for this site in your browser settings, then try again.', true);
      return;
    }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
    try { rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch { say(status, 'This browser cannot record. Use Chrome on Android or Safari on iPhone.', true); return; }
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      clearTimeout(limit);
      say(status, 'Tidying the recording…');
      try {
        const raw = await audio().decodeAudioData(await new Blob(chunks, { type: rec.mimeType || type }).arrayBuffer());
        // one channel at 22 kHz: plenty for a voice, and small
        const off = new OfflineAudioContext(1, Math.ceil(raw.duration * VOICE_RATE), VOICE_RATE);
        const src = off.createBufferSource(); src.buffer = raw; src.connect(off.destination); src.start();
        const mono = (await off.startRendering()).getChannelData(0);
        const clip = tidyClip(mono, VOICE_RATE);
        if (!clip) { say(status, 'I didn’t catch that. Hold the phone closer and try again.', true); drawCard(); return; }
        const buf = audio().createBuffer(1, clip.length, VOICE_RATE); buf.copyToChannel(clip, 0);
        take = { b64: bytesToBase64(encodeWav(clip, VOICE_RATE)), buf };
        say(status, `Recorded (${(clip.length / VOICE_RATE).toFixed(1)} sec). Listen, then keep it or try again.`);
        drawCard();
        play('__take');
      } catch { say(status, 'Could not use that recording. Try again.', true); drawCard(); }
    };
    rec.start();
    const limit = setTimeout(() => { if (rec?.state === 'recording') rec.stop(); }, 8000);
    btn.textContent = '⏹ Stop'; btn.classList.add('live');
    say(status, `Recording… say “${current.text}”, then tap Stop.`);
  }

  function drawCard() {
    const total = phrases.length;
    const done = phrases.filter((p) => has(p.key)).length;
    progressLine.textContent = `${done} of ${total} phrases recorded${voiceNew.size ? ` · ${voiceNew.size} not saved yet` : ''}`;
    saveBtn.textContent = `💾 Save my voice${voiceUnsaved() ? ` (${voiceNew.size + voiceGone.size} change${voiceNew.size + voiceGone.size === 1 ? '' : 's'})` : ''}`;
    saveBtn.disabled = !voiceUnsaved();
    drawList();
    if (!current) {
      fill(card, h('p', { class: 'voice-say' }, done === total ? '✓ Every phrase is recorded.' : 'Pick a phrase below to record it.'),
        voiceUnsaved() ? h('p', {}, 'Tap “Save my voice” so members hear it.') : null);
      return;
    }
    const recBtn = h('button', { class: 'btn voice-rec', type: 'button', onclick: (e) => {
      if (rec?.state === 'recording') { rec.stop(); e.target.textContent = 'Working…'; e.target.disabled = true; } else startRecording(e.target);
    } }, take ? '🎙 Record again' : has(current.key) ? '🎙 Record it again' : '🎙 Record');
    fill(card,
      h('p', { class: 'voice-label' }, 'Say:'),
      h('p', { class: 'voice-say' }, `“${current.text}”`),
      current.workouts.length ? h('p', { class: 'muted note' }, `Used in: ${current.workouts.slice(0, 3).join(' · ')}${current.workouts.length > 3 ? ` and ${current.workouts.length - 3} more` : ''}`) : null,
      h('div', { class: 'toolrow' }, recBtn,
        take ? h('button', { class: 'btn ghost', type: 'button', onclick: () => play('__take') }, '▶ Listen') : null,
        take ? h('button', { class: 'btn', type: 'button', onclick: () => {
          voiceNew.set(current.key, { text: current.text, ...take });
          voiceGone.delete(current.key);
          say(status, `Kept “${current.text}”.`);
          nextMissing();
        } }, '✓ Keep, next') : null,
        !take ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { const m = phrases; const k = m.findIndex((p) => p.key === current.key); current = m[(k + 1) % m.length]; take = null; drawCard(); } }, 'Skip') : null));
  }
  const listBox = h('div', { class: 'voice-list' });
  function drawList() {
    fill(listBox, phrases.map((p) => h('div', { class: `voice-row${has(p.key) ? ' done' : ''}${current?.key === p.key ? ' on' : ''}` },
      h('span', { class: 'voice-tick', 'aria-hidden': 'true' }, has(p.key) ? '✓' : '○'),
      h('span', { class: 'voice-text' }, p.text, voiceNew.has(p.key) ? h('span', { class: 'tag' }, 'new') : null),
      has(p.key) ? h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Play “${p.text}”`, onclick: () => play(p.key) }, '▶') : null,
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Record “${p.text}”`, onclick: () => { pick(p); card.scrollIntoView({ block: 'center' }); } }, '🎙'),
      has(p.key) ? h('button', { class: 'btn danger small', type: 'button', 'aria-label': `Delete “${p.text}”`, onclick: () => {
        if (voiceNew.has(p.key)) voiceNew.delete(p.key); else voiceGone.add(p.key);
        drawCard();
      } }, '🗑') : null)));
  }
  const progressLine = h('p', { class: 'voice-progress' });
  const saveBtn = h('button', { class: 'btn', type: 'button', onclick: () => saveVoice() }, '💾 Save my voice');
  async function saveVoice() {
    saveBtn.disabled = true;
    say(status, 'Saving your voice to GitHub…');
    for (let tries = 1; ; tries++) {
      try {
        const clips = { ...state.voice.clips };
        const files = [];
        for (const [k, v] of voiceNew) {
          const p = `voice/${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}.wav`;
          clips[k] = p;
          files.push({ path: `${SITE.root}/${p}`, base64: v.b64 });
        }
        for (const k of voiceGone) delete clips[k];
        const voice = cleanVoice({ version: 1, clips });
        const keep = new Set(Object.values(voice.clips));
        const stored = (await state.gh.listFiles(`${SITE.root}/voice`, state.head)).map((p) => p.slice(SITE.root.length + 1));
        const deletes = stored.filter((p) => VOICE_PATH.test(p) && !keep.has(p)).map((p) => `${SITE.root}/${p}`);
        files.push({ path: DATA('voice.json'), text: `${JSON.stringify(voice, null, 2)}\n` });
        const n = voiceNew.size;
        const sha = await state.gh.commit({ message: `Coach: my voice (${n} new recording${n === 1 ? '' : 's'}${voiceGone.size ? `, ${voiceGone.size} removed` : ''})`, files, deletes, expectedHead: state.head, progress: (m) => say(status, m) });
        state.head = sha; state.voice = voice;
        voiceNew.clear(); voiceGone.clear();
        say(status, 'Saved. Members hear your voice on the timer in about a minute, once GitHub Pages has updated.');
        drawCard();
        return;
      } catch (e) {
        if (e instanceof GitHubError && e.status === 409 && tries < 3) {
          say(status, 'Getting the latest from GitHub, then saving again…');
          state.head = await state.gh.headSha();
          const t = await state.gh.readText(DATA('voice.json'), state.head);
          state.voice = cleanVoice(t ? JSON.parse(t) : null);
          continue;
        }
        say(status, e.message || 'Could not save.', true);
        saveBtn.disabled = false;
        return;
      }
    }
  }

  current = missing()[0] || null;
  show(
    h('a', { class: 'back', href: '#/more' }, '← More'),
    h('h1', {}, 'My voice'),
    h('p', { class: 'muted' }, 'Record what the class timer says, in your own voice. Members hear your recordings instead of the phone’s voice; anything you haven’t recorded yet is still said by the phone.'),
    h('details', { class: 'tips' }, h('summary', {}, 'Tips for good recordings'),
      h('ul', {},
        h('li', {}, 'A quiet room. Hold the phone about a hand’s length from your mouth.'),
        h('li', {}, 'Say it the way you would in class: clear and with energy.'),
        h('li', {}, 'Tap Record, say the phrase, tap Stop. The silence before and after is cut for you, and the volume is levelled.'),
        h('li', {}, 'The list grows when you add a workout with new exercises or rounds; come back to record the new ones.'))),
    progressLine,
    card,
    h('div', { class: 'toolrow voice-save' }, saveBtn),
    status,
    h('h2', {}, 'Every phrase'),
    listBox);
  drawCard();
}

// ---------- refresh (the installed app has no browser refresh button) ----------
const foot = document.getElementById('foot');
function refreshButton() {
  const btn = h('button', { id: 'refresh', class: 'btn ghost small', type: 'button' }, '↻ Refresh');
  btn.addEventListener('click', () => {
    if (/^#\/(workouts|library)\/(new|\d+)$/.test(location.hash) || location.hash === '#/classes' || (location.hash === '#/voice' && voiceUnsaved())) {
      fill(foot, h('span', { class: 'err' }, 'Anything not saved on this page will be lost. '),
        h('button', { class: 'btn danger small', type: 'button', onclick: hardRefresh }, 'Refresh anyway'), ' ',
        h('button', { class: 'btn ghost small', type: 'button', onclick: () => fill(foot, refreshButton()) }, 'Cancel'));
    } else hardRefresh();
  });
  return btn;
}
async function hardRefresh() {
  try { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); } catch { /* ignore */ }
  location.reload();
}
fill(foot, refreshButton());
addEventListener('hashchange', route);
start();

// ---------- Apex Training Admin as a phone app ----------
const installBtn = document.getElementById('install');
let deferredInstall;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; installBtn.hidden = false; });
addEventListener('appinstalled', () => { installBtn.hidden = true; });
const iosDevice = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (iosDevice && !(matchMedia('(display-mode: standalone)').matches || navigator.standalone)) installBtn.hidden = false;
installBtn.addEventListener('click', async () => {
  if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; installBtn.hidden = true; }
  else if (!document.getElementById('ios-hint')) {
    const hint = h('p', { id: 'ios-hint', class: 'banner' }, 'To install on iPhone or iPad: tap the Share button, then “Add to Home Screen”.');
    document.querySelector('header').after(hint);
  }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
