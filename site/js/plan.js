// A workout laid out to scan, not read: what kind of workout it is, how many blocks, each block's timing,
// and for every exercise its sets, reps, time and rest as separate labelled facts.
// Pure data (no page code): the members' app and the downloaded workout both use it.
import { effective, blockTitles, blockSeconds, blockExercises, buildSegments, totalSeconds, secLabel, recoveryAfter, ladderLabel, restLadderLabel, TIMER_TYPES, aboutTime } from './timer.js';
import { formatOf } from './formats.js';
import { buildFormat } from './builder.js';

const SHORT_TYPE = { blocks: 'Blocks', intervals: 'Intervals', tabata: 'Tabata', emom: 'EMOM', amrap: 'AMRAP', fortime: 'For time' };

// "40 sec" is a time, "500 m" a distance, "15 cal" calories; anything else ("12", "8 each side") is reps
export function exerciseFacts(e) {
  const out = [];
  if (e.sets) out.push(['Sets', String(e.sets)]);
  const r = String(e.reps || '').trim();
  if (r) {
    const T = '\\d+(\\.\\d+)?\\s*(sec|secs|seconds?|s|min|mins|minutes?)';
    if (new RegExp(`^${T}(\\s*(,|and|then)\\s*${T})*$`, 'i').test(r)) out.push(['Time', r]); // "40 sec", or one per round: "2 min, 90 sec, 60 sec"
    else if (/^\d+(\.\d+)?\s*(m|km|metres?|meters?)$/i.test(r)) out.push(['Distance', r]);
    else if (/^\d+\s*(cal|cals|calories)$/i.test(r)) out.push(['Calories', r]);
    else out.push(['Reps', r]);
  }
  if (e.rest_sec !== null && e.rest_sec !== undefined && e.rest_sec !== '') out.push(['Rest', Number(e.rest_sec) ? secLabel(Number(e.rest_sec)) : 'None']);
  return out;
}

// A block's heading: "Block A" for a letter or number, its own name otherwise ("Warm up"), else "Work 2"
const headingOf = (b, title) => { const name = b.name || formatOf(b.format)?.short; return !name ? title : /^[a-z0-9]{1,2}$/i.test(name) ? `Block ${name.toUpperCase()}` : name; };

export function workoutPlan(w) {
  const t = effective(w.timer);
  const names = (w.exercises || []).map((e) => e.name || 'Exercise');
  const segs = buildSegments(w.timer, names);
  const total = totalSeconds(segs);
  const glance = [];
  if (w.category) glance.push(['Workout type', w.category]);
  const own = w.kind === 'mine' ? buildFormat(w.build?.format) : null; // a member's own workout: its timing's name (E2MOM, 40:20…)
  if (t) glance.push(['Timer', own?.label || SHORT_TYPE[t.type] || TIMER_TYPES[t.type] || t.type]);
  const blocks = [];
  const inBlock = new Set();
  if (t?.type === 'blocks') {
    const titles = blockTitles(t.blocks);
    const recover = recoveryAfter(t.blocks, t.blockRest);
    const recovery = () => { if (recover.has(lastRan)) blocks.push({ kind: 'rest', heading: 'Recovery', facts: [['Rest', secLabel(t.blockRest)]], exercises: [], recovery: true }); };
    let lastRan = -1;
    t.blocks.forEach((b, i) => {
      const sec = Number(b.sec) || 0;
      if (sec) { recovery(); lastRan = i; }
      if (b.kind === 'rest') { blocks.push({ kind: 'rest', heading: b.name || titles[i], facts: [['Rest', sec ? secLabel(sec) : 'not set']], exercises: [] }); return; }
      const refs = (b.exercises || []).map(Number).filter((k) => k >= 1 && k <= names.length);
      const ex = refs.filter((k) => !inBlock.has(k));
      const again = [...new Set(refs.filter((k) => inBlock.has(k)))].map((k) => names[k - 1]); // shown in an earlier block (an accumulator)
      ex.forEach((k) => inBlock.add(k));
      const restLadder = Array.isArray(b.rest_ladder) && b.rest_ladder.length > 1;
      const rest = restLadder ? 1 : Number(b.rest_sec) || 0;
      const rounds = Array.isArray(b.ladder) && b.ladder.length ? b.ladder.length : Math.max(1, Number(b.rounds) || 1);
      const turns = b.mode === 'turns' && blockExercises(b, names).length > 1;
      const facts = [];
      const fmt = formatOf(b.format);
      const ladder = Array.isArray(b.ladder) && b.ladder.length > 1;
      const once = rounds === 1 && !rest && !turns && !ladder;
      if (fmt?.short) facts.push(['Format', fmt.short]);
      if (ladder) facts.push(['Work', ladderLabel(b)]);
      else if (sec) facts.push(rest ? ['Work', secLabel(sec)] : [once ? 'Time' : 'Every', secLabel(sec)]);
      if (restLadder) facts.push(['Rest', restLadderLabel(b)]);
      else if (rest) facts.push(['Rest', secLabel(rest)]);
      const eachOnce = turns && rounds === 1 && !ladder; // every exercise once, one after the other
      if (!once && !eachOnce) facts.push(['Rounds', String(rounds)]);
      if (ex.length > 1 || eachOnce) facts.push(['Order', eachOnce ? 'Each exercise once, in order' : turns && /^e2?mom$/.test(b.format || '') ? `A new exercise every ${secLabel(sec)}, in order` : turns ? 'One exercise per round, taking turns' : 'All exercises each round']);
      if (sec && !once) facts.push(['Block time', secLabel(blockSeconds(b, names))]);
      const heading = headingOf(b, titles[i]);
      blocks.push({ kind: 'work', heading, facts, how: fmt?.how || '', exercises: ex.map((k) => k - 1), again,
        notes: ex.length || again.length ? [] : notesByBlock(w.description)[keyOf(b.name || '')] || [] });
    });
    const work = blocks.filter((b) => b.kind === 'work').length;
    const acc = !!own; // a member's own workout: its blocks are its rounds
    const per = Number(w.timer?.rounds_per_block) || 0; // the coach's ladder: each timer block is one round of a bigger block
    const restBlock = e => e.kind === 'rest' && Number(e.sec);
    if (per > 1) {
      glance.push(['Blocks', String(Math.ceil(work / per))], ['Rounds per block', String(per)]);
      // a rest block after the last round of a block is "between blocks"; any other is "between rounds"
      const inside = new Set(recover.size ? [t.blockRest] : []); const between = new Set(); let done = 0;
      t.blocks.forEach((e) => { if (e.kind === 'work' && Number(e.sec)) done++; else if (restBlock(e)) (done % per ? inside : between).add(Number(e.sec)); });
      const list = (set) => [...set].sort((a, b) => a - b).map(secLabel).join(' or ');
      glance.push(['Rest between rounds', inside.size ? list(inside) : 'None']);
      if (between.size) glance.push(['Rest between blocks', list(between)]);
    } else {
      glance.push([acc ? 'Rounds' : 'Blocks', String(work)]);
      if (recover.size) glance.push([acc ? 'Rest between rounds' : 'Recovery between blocks', secLabel(t.blockRest)]);
    }
  } else if (t) {
    // one timer for the whole class: shown as a single block
    const facts = [];
    if (t.type === 'intervals' || t.type === 'tabata') {
      if (t.work) facts.push(['Work', secLabel(t.work)]);
      facts.push(['Rest', t.rest ? secLabel(t.rest) : 'None']);
      facts.push(['Rounds', String(t.rounds)]);
      if (t.roundRest) facts.push([t.order === 'station' ? 'Rest between exercises' : 'Rest between rounds', secLabel(t.roundRest)]);
      facts.push(['Order', t.order === 'station' ? 'All rounds of one exercise, then the next' : 'Every exercise, then the next round']);
    } else if (t.type === 'emom') {
      facts.push(['Every', secLabel(t.work)]);
      if (t.minutes) facts.push(['Minutes', String(t.minutes)]); else if (t.rounds) facts.push(['Rounds', String(t.rounds)]);
    } else if (t.type === 'amrap') {
      if (t.minutes) facts.push(['Time', `${t.minutes} min`]);
      facts.push(['Goal', 'As many rounds as possible']);
    } else if (t.type === 'fortime') {
      facts.push(['Goal', 'Finish as fast as you can']);
      if (t.minutes) facts.push(['Time cap', `${t.minutes} min`]);
    }
    if (facts.length) {
      blocks.push({ kind: 'work', heading: 'The whole workout', facts, exercises: names.map((_, i) => i) });
      names.forEach((_, i) => inBlock.add(i + 1));
      if (!own) glance.push(['Blocks', '1']);
    }
  }
  if (!t && names.length) { // no timer: done at your own pace; when every exercise has the same sets and reps, say them
    glance.push(['Timer', 'None: your own pace']);
    const same = (k) => { const v = (w.exercises || []).map((e) => String(e[k] || '').trim()); return v[0] && v.every((x) => x === v[0]) ? v[0] : ''; };
    if (same('sets')) glance.push(['Rounds', same('sets')]);
    if (same('reps')) glance.push(['Reps of each', same('reps').replace(/\s*reps?$/i, '')]);
  }
  glance.push(['Exercises', String(new Set(names.map((x) => x.toLowerCase())).size)]); // the same exercise twice counts once
  if (total) glance.push(['Total time', aboutTime(total)]);
  else if (w.duration_min) glance.push(['Total time', `${w.duration_min} min`]);
  const others = names.map((_, i) => i).filter((i) => !inBlock.has(i + 1));
  return { glance, blocks, others };
}

// The coach's description split by its block headings ("Warm up", "A) Every 2.30 x 4", "Block B"): a block with no
// exercises listed (a warm-up) shows its own lines instead
const keyOf = (name) => (/^warm[\s-]?up$/i.test(name.trim()) ? 'warm up' : name.trim().toLowerCase());
function notesByBlock(text) {
  const out = {}; let cur = '';
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/^[\s•*-]+/, '').trim();
    if (!line) continue;
    const m = line.match(/^(?:(?:block|part)\s+([a-z]|\d{1,2})\b|([a-h])\s*[).:]|(warm[\s-]?up)\b)\s*:?\s*(.*)$/i);
    if (m) {
      cur = m[3] ? 'warm up' : (m[1] || m[2]).toLowerCase();
      out[cur] = out[cur] || [];
      if (m[3] && m[4]) out[cur].push(...noteLines(m[4])); // "Warm up: Mobility x 5 mins"
      continue;
    }
    if (cur) out[cur].push(...noteLines(line));
  }
  return out;
}

// The coach's description as separate lines: one per line written, and long lines split into sentences
export function noteLines(text) {
  return String(text || '').split('\n').map((l) => l.replace(/^[\s•*-]+/, '').trim()).filter(Boolean)
    .flatMap((l) => (l.length > 90 ? l.split(/(?<=\.)\s+(?=[A-Z0-9])/) : [l])).map((l) => l.trim()).filter(Boolean);
}
