// The rules every data file must follow. Used by the coach page before saving, and by the automatic
// check that runs on every change in the repository (tools/check-data.mjs), so a broken file never goes live.
export const IMAGE_PATH = /^images\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/;
export const DEFAULT_AMOUNTS = [20, 50, 100, 200];

export class DataError extends Error {}
const fail = (msg) => { throw new DataError(msg); };

function text(v, max, label, required = false) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string' && typeof v !== 'number') fail(`${label} must be text.`);
  const s = String(v).trim();
  if (required && !s) fail(`${label} is required.`);
  if (s.length > max) fail(`${label} is too long (max ${max} characters).`);
  return s;
}

function intOrNull(v, min, max, label) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

export function validDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Links pasted on a phone: "youtube.com/…" without https, http://, or YouTube's share text with the
// link inside ("Check out this playlist https://…"). Returns a clean https:// link, or '' if empty.
export function normalizeLink(v) {
  let s = String(v ?? '').trim();
  if (!s) return '';
  const withScheme = s.match(/https?:\/\/[^\s<>"]+/i);
  const bare = s.match(/(?:^|\s)((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"]*)/i);
  if (withScheme) s = withScheme[0];
  else if (bare) s = bare[1];
  s = s.replace(/[),.;!?'"]+$/, '');
  if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
  if (!/^https:\/\//i.test(s)) s = `https://${s}`;
  return s;
}

// YouTube playlist links for the music played in the class
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];
export function cleanPlaylist(list) {
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list) || list.length > 10) fail('A workout can have up to 10 playlist links.');
  return list.map((p, i) => {
    const item = typeof p === 'string' ? { url: p } : p || {};
    const url = normalizeLink(text(item.url, 500, `Playlist link ${i + 1}`, true));
    let u;
    try { u = new URL(url); } catch { fail(`Playlist link ${i + 1} is not a valid web address. In YouTube, tap Share → Copy link, then paste it here.`); }
    if (!YOUTUBE_HOSTS.includes(u.hostname.toLowerCase())) fail(`Playlist link ${i + 1} must be a YouTube link (youtube.com or youtu.be). In YouTube, tap Share → Copy link, then paste it here.`);
    return { url, title: text(item.title, 150, `Playlist link ${i + 1} name`) };
  });
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIMER_TYPES = ['', 'blocks', 'intervals', 'tabata', 'emom', 'amrap', 'fortime'];
// The class timer (see timer.js). Empty type = no timer.
export function cleanTimer(t) {
  if (t === undefined || t === null || t === '') return { type: '' };
  if (typeof t !== 'object' || Array.isArray(t)) fail('The timer is not valid.');
  const type = String(t.type || '');
  if (!TIMER_TYPES.includes(type)) fail('Choose a timer type from the list.');
  const image = text(t.image, 80, 'Timer picture');
  if (image && !IMAGE_PATH.test(image)) fail('The timer picture is not a valid picture file.');
  const notes = text(t.notes, 300, 'Timer notes');
  if (!type) return { type: '', ...(notes ? { notes } : {}), ...(image ? { image } : {}) };
  const out = {
    type,
    work_sec: intOrNull(t.work_sec, 0, 3600, 'Timer work time (seconds)'),
    rest_sec: intOrNull(t.rest_sec, 0, 3600, 'Timer rest time (seconds)'),
    rounds: intOrNull(t.rounds, 0, 100, 'Timer rounds'),
    round_rest_sec: intOrNull(t.round_rest_sec, 0, 3600, 'Timer rest between rounds (seconds)'),
    minutes: intOrNull(t.minutes, 0, 300, 'Timer minutes'),
    order: t.order === 'station' ? 'station' : 'circuit',
    ...(type === 'blocks' ? { blocks: cleanBlocks(t.blocks), block_rest_sec: intOrNull(t.block_rest_sec, 0, 3600, 'Timer recovery between blocks (seconds)') ?? 120 } : {}),
    // blocks: when each timer block is one round of a bigger block (a ladder), how many rounds make a block
    ...(type === 'blocks' && t.rounds_per_block ? { rounds_per_block: intOrNull(t.rounds_per_block, 2, 20, 'Timer rounds per block') } : {}),
    notes,
    image,
  };
  if ((type === 'intervals') && !out.work_sec) fail('Timer: how many seconds of work per interval?');
  if (type === 'amrap' && !out.minutes) fail('Timer: how many minutes is the AMRAP?');
  if (type === 'emom' && !out.minutes && !out.rounds) fail('Timer: how many minutes is the EMOM?');
  return out;
}

// Timer blocks (see timer.js): as many work and rest blocks as the class needs, each with its own timing.
function cleanBlocks(list) {
  if (!Array.isArray(list) || !list.length) fail('Timer: add at least one work block.');
  if (list.length > 40) fail('Timer: a class can have up to 40 blocks.');
  const out = list.map((b, i) => {
    const label = `Timer block ${i + 1}`;
    if (!b || typeof b !== 'object') fail(`${label} is not valid.`);
    const kind = b.kind === 'rest' || b.kind === 'work' ? b.kind : fail(`${label}: choose work or rest.`);
    const name = text(b.name, 40, `${label} name`);
    let ladder = null;
    if (b.ladder !== undefined && b.ladder !== null && b.ladder !== '') {
      const raw = Array.isArray(b.ladder) ? b.ladder : String(b.ladder).split(/[\s,;/-]+/).filter(Boolean);
      ladder = raw.map((x) => Number(x));
      if (ladder.length < 2 || ladder.length > 50 || ladder.some((x) => !Number.isInteger(x) || x < 1 || x > 3600)) fail(`${label}: the work times each round must be 2 to 50 whole numbers of seconds (1 to 3600).`);
    }
    const sec = intOrNull(b.sec, 1, 3600, `${label} time (seconds)`) ?? ladder?.[0] ?? fail(`${label}: how long is it?`);
    if (kind === 'rest') return { kind, name, sec };
    let restLadder = null;
    if (b.rest_ladder !== undefined && b.rest_ladder !== null && b.rest_ladder !== '') {
      const raw = Array.isArray(b.rest_ladder) ? b.rest_ladder : String(b.rest_ladder).split(/[\s,;/-]+/).filter(Boolean);
      restLadder = raw.map((x) => Number(x));
      if (!restLadder.length || restLadder.length > 50 || restLadder.some((x) => !Number.isInteger(x) || x < 0 || x > 3600)) fail(`${label}: the rest after each round must be whole numbers of seconds (0 to 3600).`);
      if (restLadder.length === 1) { b = { ...b, rest_sec: restLadder[0] }; restLadder = null; }
    }
    const format = typeof b.format === 'string' && /^[a-z0-9_]{1,20}$/.test(b.format) ? b.format : '';
    const exercises = [...new Set((Array.isArray(b.exercises) ? b.exercises : []).map(Number).filter((k) => Number.isInteger(k) && k >= 1 && k <= 100))].sort((x, y) => x - y);
    return { kind, name, sec: ladder ? ladder[0] : sec, rounds: ladder ? ladder.length : intOrNull(b.rounds, 1, 100, `${label} rounds`) ?? 1, rest_sec: intOrNull(b.rest_sec, 0, 3600, `${label} rest`) ?? 0, exercises, mode: b.mode === 'turns' ? 'turns' : 'together',
      ...(ladder ? { ladder } : {}), ...(restLadder ? { rest_ladder: restLadder } : {}), ...(format ? { format } : {}) };
  });
  if (!out.some((b) => b.kind === 'work')) fail('Timer: add at least one work block.');
  return out;
}

// Pictures and screenshots for the whole class (whiteboard, timer, notes…), shown in order with a caption.
export function cleanPhotos(list) {
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list) || list.length > 20) fail('A workout can have up to 20 pictures.');
  return list.map((p, i) => {
    const image = text(p?.image, 80, `Picture ${i + 1}`, true);
    if (!IMAGE_PATH.test(image)) fail(`Picture ${i + 1} is not a valid picture file.`);
    return { image, caption: text(p?.caption, 200, `Picture ${i + 1} caption`) };
  });
}

// What members need for the workout and what to use instead. Empty: worked out from the exercises (kit.js).
export function cleanKit(list) {
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list) || list.length > 15) fail('“What you need” can have up to 15 items.');
  return list.map((k, i) => ({ item: text(k?.item, 60, `What you need, item ${i + 1}`, true), instead: text(k?.instead, 200, `What you need, item ${i + 1}: instead`) }));
}

function cleanIds(list, label) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 12) fail(`${label} can have up to 12 stretches.`);
  return [...new Set(list.map((id, i) => intOrNull(id, 1, 1e9, `${label} stretch ${i + 1}`) ?? fail(`${label} stretch ${i + 1} is not valid.`)))];
}

export function cleanWorkout(w, label = 'Workout') {
  if (!w || typeof w !== 'object') fail(`${label} is not valid.`);
  const date = text(w.date, 10, 'Date');
  if (date && !validDay(date)) fail('The class date is not a real date.');
  const time = text(w.time, 5, 'Start time');
  if (time && !TIME.test(time)) fail('The start time must look like 06:00.');
  const exercises = w.exercises ?? [];
  if (!Array.isArray(exercises) || exercises.length > 100) fail(`${label}: a workout can have up to 100 exercises.`);
  return {
    id: intOrNull(w.id, 1, 1e9, `${label} id`) ?? fail(`${label} has no id.`),
    title: text(w.title, 120, 'Title', true),
    description: text(w.description, 2000, 'Description'),
    category: text(w.category, 40, 'Class type'),
    // goals it suits (ids from the exercise library's goals: weight-loss, toning, muscle-gain, conditioning, cardio)
    goals: (Array.isArray(w.goals) ? [...new Set(w.goals.map((x) => text(x, 40, 'Goal')).filter(Boolean))] : []).slice(0, 5),
    level: text(w.level, 40, 'Level'),
    date,
    time,
    club: text(w.club, 80, 'Club'),
    // 'own': the coach's own workout, for anyone, anywhere; 'class': from a class the coach ran (date, time and club)
    kind: w.kind === 'own' || w.kind === 'class' ? w.kind : w.club || w.time ? 'class' : 'own',
    kit: cleanKit(w.kit),
    // stretches from the library to do before and after: their ids, in order
    warmup: cleanIds(w.warmup, 'Warm-up'),
    cooldown: cleanIds(w.cooldown, 'Cool-down'),
    playlist: cleanPlaylist(w.playlist),
    timer: ((t) => { // a block can only name exercises the workout has
      for (const b of t.blocks || []) if (b.exercises) b.exercises = b.exercises.filter((k) => k <= exercises.length);
      return t;
    })(cleanTimer(w.timer)),
    photos: cleanPhotos(w.photos),
    duration_min: intOrNull(w.duration_min, 1, 600, 'Minutes'),
    published: !!w.published,
    updated_at: text(w.updated_at, 40, 'Updated date'),
    exercises: exercises.map((e, i) => {
      const n = `Exercise ${i + 1}`;
      if (!e || typeof e !== 'object') fail(`${n} is not valid.`);
      const libraryId = intOrNull(e.library_id, 1, 1e9, `${n} library link`);
      const image = text(e.image, 80, `${n} picture`);
      if (image && !IMAGE_PATH.test(image)) fail(`${n} picture is not a valid picture file.`);
      return {
        ...(libraryId ? { library_id: libraryId } : {}),
        name: text(e.name, 120, `${n} name`, !libraryId), // a library exercise takes its name from the library
        muscles: text(e.muscles, 120, `${n} muscles`),
        equipment: text(e.equipment, 120, `${n} equipment`),
        sets: text(e.sets, 20, `${n} sets`),
        reps: text(e.reps, 40, `${n} reps`),
        rest_sec: intOrNull(e.rest_sec, 0, 3600, `${n} rest`),
        cues: text(e.cues, 1500, `${n} form cues`),
        image,
      };
    }),
  };
}

export function cleanWorkouts(data) {
  if (!data || !Array.isArray(data.workouts)) fail('workouts.json must contain a "workouts" list.');
  const out = data.workouts.map((w, i) => cleanWorkout(w, `Workout ${i + 1}`));
  const ids = new Set();
  for (const w of out) { if (ids.has(w.id)) fail(`Two workouts share id ${w.id}.`); ids.add(w.id); }
  return { version: 1, workouts: out };
}

// ---- exercise library (site/data/exercises.json) ----
function sources(list, label) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 5) fail(`${label}: up to 5 sources.`);
  return list.map((s, i) => ({
    title: text(s?.title, 160, `${label} source ${i + 1} title`, true),
    url: httpsUrl(s?.url, `${label} source ${i + 1} link`) || fail(`${label} source ${i + 1} needs a link.`),
  }));
}

// Up to 5 short "key points" for doing the exercise correctly, e.g. "Hinge: push the hips back"
function keyPoints(list, label) {
  if (list === undefined || list === null || list === '') return [];
  if (typeof list === 'string') list = list.split('\n');
  if (!Array.isArray(list)) fail(`${label}: key points must be a list.`);
  const out = list.map((k, i) => text(k, 150, `${label} key point ${i + 1}`)).filter(Boolean);
  if (out.length > 5) fail(`${label}: up to 5 key points.`);
  return out;
}

export function cleanLibrary(data) {
  if (!data || !Array.isArray(data.exercises)) fail('exercises.json must contain an "exercises" list.');
  if (data.exercises.length > 1000) fail('The library can hold up to 1000 exercises.');
  const g = data.guide || {};
  const exercises = data.exercises.map((e, i) => {
    const label = `Library exercise ${i + 1}`;
    if (!e || typeof e !== 'object') fail(`${label} is not valid.`);
    const image = text(e.image, 80, `${label} picture`);
    if (image && !IMAGE_PATH.test(image)) fail(`${label} picture is not a valid picture file.`);
    return {
      id: intOrNull(e.id, 1, 1e9, `${label} id`) ?? fail(`${label} has no id.`),
      name: text(e.name, 120, `${label} name`, true),
      equipment: text(e.equipment, 40, `${label} equipment`),
      summary: text(e.summary, 200, `${label} short description`),
      ...(e.muscles ? { muscles: text(e.muscles, 120, `${label} muscles`) } : {}),   // stretches: which muscles it stretches
      ...(e.benefit ? { benefit: text(e.benefit, 300, `${label} benefit`) } : {}),   // stretches: why it helps
      key_points: keyPoints(e.key_points, label),
      movement: text(e.movement, 2000, `${label} movement description`),
      image_cue: text(e.image_cue, 1000, `${label} image cue`),
      image,
      sources: sources(e.sources, label),
      // another version of a library exercise (its id): each one's page links to the others
      ...(intOrNull(e.variation_of, 1, 1e9, `${label} variation of`) ? { variation_of: Number(e.variation_of) } : {}),
      ...(Array.isArray(e.goals) && e.goals.length ? { goals: [...new Set(e.goals.map((x) => text(x, 40, `${label} goal`)))] } : {}),
    };
  });
  // goals (weight loss, muscle gain…): another way to group the exercises; an exercise can suit more than one
  const goals = (Array.isArray(data.goals) ? data.goals : []).map((q, i) => ({
    id: text(q?.id, 40, `Goal ${i + 1} id`, true),
    name: text(q?.name, 40, `Goal ${i + 1} name`, true),
    icon: text(q?.icon, 8, `Goal ${i + 1} icon`),
    note: text(q?.note, 300, `Goal ${i + 1} note`),
  }));
  const goalIds = new Set(goals.map((q) => q.id));
  for (const e of exercises) for (const x of e.goals || []) if (!goalIds.has(x)) fail(`${e.name}: unknown goal "${x}".`);
  const ids = new Set();
  for (const e of exercises) { if (ids.has(e.id)) fail(`Two library exercises share id ${e.id}.`); ids.add(e.id); }
  for (const e of exercises) if (e.variation_of && (!ids.has(e.variation_of) || e.variation_of === e.id)) fail(`${e.name}: is a variation of exercise ${e.variation_of}, which is not in the library.`);
  return {
    version: 1,
    guide: { intro: text(g.intro, 1500, 'Library introduction'), intro_sources: sources(g.intro_sources, 'Library introduction'), image_rules: text(g.image_rules, 1000, 'Picture rules') },
    equipment: (data.equipment || []).map((q, i) => ({
      name: text(q?.name, 40, `Equipment ${i + 1} name`, true),
      note: text(q?.note, 600, `Equipment ${i + 1} note`),
      sources: sources(q?.sources, `Equipment ${i + 1}`),
    })),
    goals,
    exercises,
  };
}

// Every workout exercise that links to the library must point at an exercise that exists.
export function checkLinks(workouts, library) {
  const ids = new Set(library.exercises.map((e) => e.id));
  for (const w of workouts.workouts) {
    w.exercises.forEach((e, i) => {
      if (e.library_id && !ids.has(e.library_id)) fail(`Workout "${w.title}": exercise ${i + 1} links to a library exercise that no longer exists.`);
    });
  }
}

// The class schedule (site/data/classes.json, see classes.js)
export function cleanClasses(data) {
  if (data === undefined || data === null) data = {};
  if (typeof data !== 'object' || Array.isArray(data)) fail('classes.json is not valid.');
  const list = (v, max, label) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > max) fail(`${label}: up to ${max}.`);
    return v;
  };
  const types = list(data.types, 50, 'Class types').map((t, i) => {
    const minutes = intOrNull(t?.minutes, 1, 300, `Class type ${i + 1} length (minutes)`);
    const link = httpsUrl(t?.link, `Class type ${i + 1} link`);
    const image = text(t?.image, 80, `Class type ${i + 1} picture`);
    if (image && !IMAGE_PATH.test(image)) fail(`Class type ${i + 1} picture is not a valid picture file.`);
    return {
      name: text(t?.name, 40, `Class type ${i + 1} name`, true),
      description: text(t?.description, 500, `Class type ${i + 1} description`),
      ...(minutes ? { minutes } : {}),
      ...(link ? { link } : {}),
      ...(image ? { image } : {}),
    };
  });
  const names = new Set();
  for (const t of types) { const k = t.name.toLowerCase(); if (names.has(k)) fail(`The class type "${t.name}" is listed twice.`); names.add(k); }
  const slot = (c, label) => {
    const time = text(c?.time, 5, `${label} time`, true);
    if (!TIME.test(time)) fail(`${label}: the time must look like 06:00.`);
    const place = text(c?.place, 40, `${label} studio or room`);
    return { time, type: text(c?.type, 40, `${label} class type`, true), club: text(c?.club, 80, `${label} club`, true), ...(place ? { place } : {}) };
  };
  const weekly = list(data.weekly, 100, 'Weekly timetable').map((c, i) => {
    const day = Number(c?.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) fail(`Weekly class ${i + 1}: choose a day of the week.`);
    return { day, ...slot(c, `Weekly class ${i + 1}`) };
  }).sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7) || a.time.localeCompare(b.time));
  const extra = list(data.extra, 1000, 'Ad hoc classes').map((c, i) => {
    const date = text(c?.date, 10, `Ad hoc class ${i + 1} date`, true);
    if (!validDay(date)) fail(`Ad hoc class ${i + 1}: the date is not a real date.`);
    return { date, ...slot(c, `Ad hoc class ${i + 1}`) };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const cancelled = list(data.cancelled, 1000, 'Cancelled classes').map((c, i) => {
    const date = text(c?.date, 10, `Cancelled class ${i + 1} date`, true);
    if (!validDay(date)) fail(`Cancelled class ${i + 1}: the date is not a real date.`);
    const time = text(c?.time, 5, `Cancelled class ${i + 1} time`, true);
    if (!TIME.test(time)) fail(`Cancelled class ${i + 1}: the time must look like 06:00.`);
    return { date, time };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  // the coach on leave: no classes from..to (both days included)
  const away = list(data.away, 50, 'Leave').map((a, i) => {
    const from = text(a?.from, 10, `Leave ${i + 1} first day`, true);
    const to = text(a?.to, 10, `Leave ${i + 1} last day`, true);
    if (!validDay(from) || !validDay(to)) fail(`Leave ${i + 1}: the dates are not real dates.`);
    if (to < from) fail(`Leave ${i + 1}: the last day is before the first day.`);
    const note = text(a?.note, 300, `Leave ${i + 1} note`);
    return { from, to, ...(note ? { note } : {}) };
  }).sort((a, b) => a.from.localeCompare(b.from));
  return { version: 1, types, weekly, extra, cancelled, away };
}

function httpsUrl(v, label, placeholder) {
  const raw = text(v, 500, label);
  if (!raw) return '';
  let u;
  try { u = new URL(placeholder ? raw.split('{amount}').join('50') : raw); } catch { fail(`${label} is not a valid web address.`); }
  if (u.protocol !== 'https:') fail(`${label} must start with https://`);
  if (u.username || u.password) fail(`${label} must not contain a username or password.`);
  return raw;
}

// South African phone numbers for donation details, kept as "062 531 1081"
export function cleanPhones(list) {
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list) || list.length > 3) fail('Give up to 3 phone numbers.');
  return [...new Set(list.map((p) => String(p ?? '').trim()).filter(Boolean).map((p) => {
    const d = p.replace(/[\s()-]/g, '').replace(/^\+27|^0027/, '0');
    if (!/^0\d{9}$/.test(d)) fail(`“${p}” is not a South African phone number (10 digits, like 062 531 1081).`);
    return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  }))];
}

export function cleanDonate(d = {}) {
  const url = httpsUrl(d.url, 'Donation link');
  const amount_url = httpsUrl(d.amount_url, 'Amount link', true);
  if (amount_url && !amount_url.includes('{amount}')) fail('The amount link must contain {amount} where the rand amount goes.');
  let amounts = DEFAULT_AMOUNTS;
  if (d.amounts !== undefined) {
    if (!Array.isArray(d.amounts) || d.amounts.length > 6) fail('Give up to 6 suggested amounts.');
    amounts = [...new Set(d.amounts.map((n) => {
      const v = Number(n);
      if (!Number.isInteger(v) || v < 1 || v > 100000) fail('Suggested amounts must be whole rand from 1 to 100000.');
      return v;
    }))].sort((a, b) => a - b);
  }
  return { url, amount_url, message: text(d.message, 400, 'Message'), amounts, phones: cleanPhones(d.phones) };
}

export function cleanComments(c = {}) {
  const id = (v, label) => { const s = text(v, 100, label); if (s && !/^[A-Za-z0-9_=-]+$/.test(s)) fail(`${label} looks wrong. Copy it again.`); return s; };
  const out = { enabled: !!c.enabled, repo_id: id(c.repo_id, 'Repository ID'), category: text(c.category, 100, 'Category name'), category_id: id(c.category_id, 'Category ID') };
  if (out.enabled && (!out.repo_id || !out.category || !out.category_id)) fail('To switch comments on, fill in the repository ID, category name and category ID.');
  return out;
}

// The day's music: one YouTube playlist link the coach sets; members tap it from any page.
export function cleanMusic(m = {}) {
  if (!m.url) return { url: '', title: '' };
  const [item] = cleanPlaylist([{ url: m.url, title: m.title }]);
  return item;
}

// Where members comment: Breeze Kobola's Facebook and Instagram pages (added when they are up and running)
const SOCIAL_HOSTS = { facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'web.facebook.com'], instagram: ['instagram.com', 'www.instagram.com'] };
export function cleanSocial(s = {}) {
  const out = {};
  for (const [k, hosts] of Object.entries(SOCIAL_HOSTS)) {
    const label = k === 'facebook' ? 'Facebook link' : 'Instagram link';
    const url = httpsUrl(normalizeLink(s[k]), label);
    if (url && !hosts.includes(new URL(url).hostname.toLowerCase())) fail(`${label} must be a ${k === 'facebook' ? 'facebook.com' : 'instagram.com'} address.`);
    out[k] = url;
  }
  return out;
}

// The link to the coach's classes on Virgin Active's site or app (members see "My classes at Virgin Active")
export function cleanVaLink(v) {
  const url = httpsUrl(normalizeLink(v), 'Virgin Active link');
  if (url && !/(^|\.)virginactive\.co\.za$/i.test(new URL(url).hostname)) fail('The Virgin Active link must be a virginactive.co.za address.');
  return url;
}

export function cleanSettings(s) {
  if (!s || typeof s !== 'object') fail('settings.json is not valid.');
  return { version: 1, donate: cleanDonate(s.donate || {}), comments: cleanComments(s.comments || {}), music: cleanMusic(s.music || {}), social: cleanSocial(s.social || {}), va_link: cleanVaLink(s.va_link) };
}

// Every picture the data uses (exercise pictures, timer pictures, library pictures). Anything else in
// site/images is unused (the data check reports it).
export const usedImages = (workouts, library) => new Set([
  ...workouts.workouts.flatMap((w) => [...w.exercises.map((e) => e.image), w.timer?.image, ...(w.photos || []).map((p) => p.image)]),
  ...library.exercises.map((x) => x.image),
].filter(Boolean));

