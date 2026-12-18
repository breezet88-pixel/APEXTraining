// Builds a downloadable workout: one self-contained web page with the pictures embedded, so it opens
// offline on any device and can be printed to PDF. Any workout in the library can be downloaded.
import { timerSummary } from './timer.js';
import { workoutPlan, exerciseFacts, noteLines } from './plan.js';
import { HEALTH_NOTE, STRETCH_HOW } from './common.js';
import { kitOf } from './kit.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rest = (sec) => (sec === null || sec === undefined ? '' : sec >= 60 && sec % 60 === 0 ? `${sec / 60} min rest` : `${sec}s rest`);

const SITE_SLUG = 'Apex Training';
const slug = (s) => String(s || '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
export const fileName = (w) => `${[slug(w.title) || 'workout', w.date, w.time && w.time.replace(':', '')].filter(Boolean).join('-')}.html`;
const dataPic = (pic) => pic && /^data:image\/(png|jpeg|webp|gif);base64,/.test(pic);

// One workout as HTML: details, timer, pictures from the class and every exercise.
const kv = (pairs) => (pairs.length ? `<dl class="kv">${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '');
const lines = (list) => (list.length ? `<ul class="notes">${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '');

async function workoutSection(w, pictureAsDataUrl) {
  const plan = workoutPlan(w);
  const when = [w.date, w.time, w.club].filter(Boolean).join(' · ');
  const kit = kitOf(w).map((k) => `<li><b>${esc(k.item)}</b>${k.instead ? `<br>${esc(k.instead)}` : ''}</li>`).join('');
  const music = (w.playlist || []).filter((p) => /^https:\/\//.test(p.url)).map((p, i) => `<li><a href="${esc(p.url)}">${esc(p.title || `Playlist ${i + 1}`)}</a></li>`).join('');
  const timer = timerSummary(w.timer);
  const timerPic = w.timer?.image ? await pictureAsDataUrl(w.timer.image).catch(() => null) : null;
  const timerHtml = timer || w.timer?.notes || dataPic(timerPic)
    ? `<p class="meta"><b>Timer:</b> ${esc([timer, w.timer?.notes].filter(Boolean).join(' · '))}</p>${dataPic(timerPic) ? `<img src="${timerPic}" alt="Timer settings">` : ''}` : '';
  const photos = [];
  for (const p of w.photos || []) {
    const pic = await pictureAsDataUrl(p.image).catch(() => null);
    if (dataPic(pic)) photos.push(`<figure><img src="${pic}" alt="${esc(p.caption || 'Picture from the class')}">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}</figure>`);
  }
  const card = async (i) => {
    const e = w.exercises[i];
    const pic = e.image ? await pictureAsDataUrl(e.image).catch(() => null) : null;
    return `<section><h3>${i + 1}. ${esc(e.name)}</h3>${kv(exerciseFacts(e))}` +
      (dataPic(pic) ? `<img src="${pic}" alt="How to do ${esc(e.name)}">` : '') +
      (e.summary ? `<p class="lead"><b>How:</b> ${esc(e.summary)}</p>` : '') +
      (e.muscles ? `<p><b>Muscles:</b> ${esc(e.muscles)}</p>` : '') +
      (e.benefit ? `<p><b>Why it helps:</b> ${esc(e.benefit)}</p>` : '') +
      (e.equipment ? `<p><b>Equipment:</b> ${esc(e.equipment)}</p>` : '') +
      (e.key_points?.length ? `<ul class="kp">${e.key_points.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>` : '') +
      (e.movement ? `<p>${esc(e.movement)}</p>` : '') +
      (e.cues ? `<p><b>Coach’s notes:</b></p>${lines(noteLines(e.cues))}` : '') + '</section>';
  };
  const parts = [];
  for (const b of plan.blocks) {
    let html = `<div class="block${b.kind === 'rest' ? ' rest' : ''}"><h2>${b.kind === 'rest' ? '⏸ ' : ''}${esc(b.heading)}</h2>${kv(b.facts)}${b.how ? `<p><i>${esc(b.how)}</i></p>` : ''}`;
    if (b.again?.length) html += `<p><b>${b.exercises.length ? 'Also' : 'Again'}:</b> ${esc(b.again.join(', '))} (shown above)</p>`;
    if (b.kind === 'work') { if (b.exercises.length) for (const i of b.exercises) html += await card(i); else html += lines(b.notes || []); }
    parts.push(`${html}</div>`);
  }
  if (plan.others.length) {
    let html = `<div class="block"><h2>${plan.blocks.length ? 'Other exercises' : 'Exercises'}</h2>`;
    for (const i of plan.others) html += await card(i);
    parts.push(`${html}</div>`);
  }
  const stretches = async (list, title, how) => {
    if (!list?.length) return '';
    let html = `<div class="block"><h2>${esc(title)}</h2><p><i>${esc(how)}</i></p>`;
    for (const x of list) {
      const pic = x.image ? await pictureAsDataUrl(x.image).catch(() => null) : null;
      html += `<section><h3>${esc(x.name)}</h3>${dataPic(pic) ? `<img class="small" src="${pic}" alt="How to do ${esc(x.name)}">` : ''}` +
        `${x.summary ? `<p class="lead"><b>How:</b> ${esc(x.summary)}</p>` : ''}${x.muscles ? `<p><b>Muscles:</b> ${esc(x.muscles)}</p>` : ''}</section>`;
    }
    return `${html}</div>`;
  };
  const warm = await stretches(w.warmupMoves, 'Warm-up', STRETCH_HOW.warm[1]);
  const cool = await stretches(w.cooldownMoves, 'Cool-down', STRETCH_HOW.cool[1]);
  const notes = noteLines(w.description);
  return `<h1>${esc(w.title)}</h1>` +
    `${when ? `<p class="meta"><b>${w.kind === 'own' || w.kind === 'mine' || (!w.kind && !w.club && !w.time) ? 'Date' : 'Class'}:</b> ${esc(when)}</p>` : ''}` +
    `<h2>At a glance</h2>${kv(plan.glance)}${timerHtml}` +
    `<h2>What you need</h2><ul class="notes">${kit}</ul>` +
    `${w.about ? `<p><b>About ${esc(w.category)}:</b> ${esc(w.about)}</p>` : ''}` +
    `${notes.length ? `<p><b>Coach’s notes:</b></p>${lines(notes)}` : ''}` +
    `${music ? `<p><b>Playlist:</b></p><ul>${music}</ul>` : ''}${photos.join('')}<p class="meta">${esc(HEALTH_NOTE)}</p>${warm}${parts.join('')}${cool}`;
}

const STYLE = '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;color:#111}h1{margin:0 0 4px}.meta{color:#555;margin:0 0 12px}' +
  'section{border-top:1px solid #ddd;padding:14px 0;break-inside:avoid}h2{margin:0 0 4px;font-size:1.15rem}.facts{font-weight:600;color:#c40500;margin:0 0 8px}' +
  'img{max-width:100%;height:auto;border-radius:8px;border:1px solid #eee}p{margin:6px 0}figure{margin:10px 0}figcaption{color:#555;font-size:.9rem}.kp{margin:6px 0;padding-left:20px;font-weight:600}' +
  'article.workout{border-top:4px solid #c40500;margin-top:28px;padding-top:12px;break-before:page}.toc li{margin:4px 0}' +
  '.kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;margin:8px 0 12px}.kv div{border:1px solid #ddd;border-radius:8px;padding:4px 8px}' +
  '.kv dt{font-size:.7rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#666}.kv dd{margin:0;font-weight:700}' +
  '.block{border-top:3px solid #c40500;margin-top:20px;padding-top:6px}.block.rest{border-top-color:#bbb}.block>h2{font-size:1.25rem}h3{margin:0 0 4px;font-size:1.1rem}.notes{margin:4px 0;padding-left:20px}img.small{max-width:220px}</style>';
const wrap = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${STYLE}</head><body>${body}</body></html>`;
// the same picture is fetched once, even when several workouts use it
const once = (pictureAsDataUrl) => { const seen = new Map(); return (p) => { if (!seen.has(p)) seen.set(p, pictureAsDataUrl(p)); return seen.get(p); }; };

// pictureAsDataUrl(path) -> 'data:image/...' or null. Supplied by the caller (browser fetch, or a test).
// w.about (optional) is the description of the class type.
export async function buildWorkoutPage(w, siteName, pictureAsDataUrl) {
  return wrap(`${w.title} · ${siteName}`, `<p class="meta">${esc(siteName)} · Workout Library</p>${await workoutSection(w, pictureAsDataUrl)}`);
}

// Several workouts in one file (phones block a burst of separate downloads): a list at the top, then each workout.
export async function buildWorkoutsPage(list, siteName, pictureAsDataUrl) {
  const pic = once(pictureAsDataUrl);
  const parts = [];
  for (const w of list) parts.push(`<article class="workout" id="w-${Number(w.id) || parts.length + 1}">${await workoutSection(w, pic)}</article>`);
  const toc = list.map((w, i) => `<li><a href="#w-${Number(w.id) || i + 1}">${esc(w.title)}</a>${w.date ? ` · ${esc(w.date)}` : ''}</li>`).join('');
  return wrap(`${list.length} workouts · ${siteName}`, `<p class="meta">${esc(siteName)} · Workout Library</p><h1>${list.length} workout${list.length === 1 ? '' : 's'}</h1><ol class="toc">${toc}</ol>${parts.join('')}`);
}
export const manyFileName = (n, today) => `${slug(SITE_SLUG)}-${n}-workouts${today ? `-${today}` : ''}.html`;
