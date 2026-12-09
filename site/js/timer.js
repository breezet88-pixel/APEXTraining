// The class timer: the coach sets it on a workout, members run it when they redo the class.
// buildSegments() turns the settings plus the exercise names into the sequence the timer plays.
//
//   timer = { type, work_sec, rest_sec, rounds, round_rest_sec, minutes, order, notes, image }
//   type:  '' (no timer) | blocks | intervals | tabata | emom | amrap | fortime
//   order: 'circuit' (every exercise, then the next round) | 'station' (all rounds of one exercise, then the next)
//
// Blocks: the coach builds the class from work and rest blocks, as many as needed, each with its own timing:
//   blocks = [{ kind: 'work', name, sec, rounds, rest_sec, exercises: [1, 2], mode: 'together' | 'turns' },
//             { kind: 'rest', name, sec }, ...]
//   sec: work time per round (a work block) or the rest time (a rest block); rest_sec: rest after each round;
//   exercises: the workout's exercise numbers done in the block; mode 'together': all of them each round,
//   'turns': one exercise per interval, taking turns.
//   ladder (optional): the work time of each round, e.g. [20, 30, 40, 30, 20] (a pyramid); rounds = its length.
//   rest_ladder (optional): the rest after each round, e.g. [10, 15, 20] (instead of one rest_sec for every round).
//   format (optional): the quick-add format it came from (formats.js), e.g. 'emom', for members' explanation.
//   block_rest_sec: recovery between blocks (default 2 min; 0 for none). Not added next to a rest block.

import { formatOf } from './formats.js';

export const TIMER_TYPES = {
  '': 'No timer',
  blocks: 'Blocks (your own work and rest blocks, each with its own timing)',
  intervals: 'Intervals (work / rest)',
  tabata: 'Tabata (20 sec on / 10 off, 8 rounds)',
  emom: 'EMOM (every minute on the minute)',
  amrap: 'AMRAP (as many rounds as possible)',
  fortime: 'For time (stopwatch)',
};

export const PREP_SEC = 10;
export const BLOCK_REST_SEC = 120; // recovery between blocks unless the coach changes it
const n = (v) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : 0);

export function secLabel(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s} sec`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} sec` : `${s / 60} min`;
}

// The timer with defaults filled in (Tabata is 20/10 x 8 unless the coach changed it).
export function effective(t) {
  if (!t || !t.type) return null;
  const tabata = t.type === 'tabata';
  return {
    type: t.type,
    work: n(t.work_sec) || (tabata ? 20 : t.type === 'emom' ? 60 : 0),
    rest: t.rest_sec === '' || t.rest_sec === null || t.rest_sec === undefined ? (tabata ? 10 : 0) : n(t.rest_sec),
    rounds: n(t.rounds) || (tabata ? 8 : 1),
    roundRest: n(t.round_rest_sec),
    minutes: n(t.minutes),
    order: t.order === 'station' ? 'station' : 'circuit',
    blocks: Array.isArray(t.blocks) ? t.blocks : [],
    blockRest: t.block_rest_sec === '' || t.block_rest_sec === null || t.block_rest_sec === undefined ? BLOCK_REST_SEC : n(t.block_rest_sec),
  };
}

// ---------------------------------------------------------------- blocks
// Blocks are numbered by kind, in order: Work 1, Rest 1, Work 2... plus the coach's own name ("Work 2 · B").
export function blockTitles(blocks = []) {
  let w = 0; let r = 0;
  return blocks.map((b) => { const num = b.kind === 'rest' ? `Rest ${++r}` : `Work ${++w}`; const name = b.name || formatOf(b.format)?.short; return name ? `${num} · ${name}` : num; });
}
// The names of the exercises in a work block (numbers that no longer exist are skipped).
export const blockExercises = (b, names = []) => (b.exercises || []).map(Number).filter((k) => k >= 1 && k <= names.length).map((k) => names[k - 1]);
const takesTurns = (b, ex) => b.mode === 'turns' && ex.length > 1;
// "Dumbbell in your left hand" → "Single-arm farmer hold, left hand", so the timer tells the two sides apart
const sideOf = (e) => (`${e.reps || ''} ${e.cues || ''}`.match(/\b(left|right)\s+(hand|side|arm|leg|foot)\b/i)?.[0] || '').toLowerCase();
export const timerName = (e) => [e.name, sideOf(e)].filter(Boolean).join(', ');

// "Work 2 · A" is "Block A"; a named block ("Warm up") goes by its name; an unnamed one "Work 2"
export const blockName = (title) => { const [num, name] = String(title || '').split(' · '); return !num ? '' : !name ? num : /^[a-z0-9]{1,2}$/i.test(name) ? `Block ${name.toUpperCase()}` : name; };
// Where the timer puts a recovery: between two blocks that both run (time set), unless one of them is a rest block
export function recoveryAfter(blocks = [], rest = BLOCK_REST_SEC) {
  const on = blocks.map((b, i) => i).filter((i) => n(blocks[i].sec));
  return rest > 0 ? new Set(on.filter((i, k) => k < on.length - 1 && blocks[i].kind !== 'rest' && blocks[on[k + 1]].kind !== 'rest')) : new Set();
}
// How long a block lasts, in seconds.
// The work time of each round: the ladder when there is one, else the same time every round.
export const roundTimes = (b) => (Array.isArray(b.ladder) && b.ladder.length ? b.ladder.map(n) : Array(Math.max(1, n(b.rounds))).fill(n(b.sec)));
// The rest after round r (0-based): from the rest ladder when there is one (its last time repeats), else rest_sec.
export const restAfter = (b, r) => (Array.isArray(b.rest_ladder) && b.rest_ladder.length ? n(b.rest_ladder[Math.min(r, b.rest_ladder.length - 1)]) : n(b.rest_sec));
export function blockSeconds(b, names = []) {
  const sec = n(b.sec);
  if (b.kind === 'rest') return sec;
  const ex = blockExercises(b, names);
  const each = takesTurns(b, ex) ? ex.length : 1;
  const times = roundTimes(b);
  const count = times.length * each;
  let rest = 0;
  for (let k = 0; k < count - 1; k++) rest += restAfter(b, Math.floor(k / each));
  return times.reduce((a, t) => a + t * each, 0) + rest;
}
export const restLadderLabel = (b) => `${b.rest_ladder.join(' → ')} sec`;
// "20 → 30 → 40 → 30 → 20 sec"
export const ladderLabel = (b) => `${roundTimes(b).join(' → ')} sec`;
// One line per block for members, e.g. "Work 3 · C: 6 rounds of 40 sec on / 20 sec off, taking turns: Farmer hold (L), Farmer hold (R)".
export function blockLines(t, names = []) {
  const blocks = (t?.type === 'blocks' && t.blocks) || [];
  const titles = blockTitles(blocks);
  return blocks.map((b, i) => {
    const sec = n(b.sec);
    if (!sec) return `${titles[i]}: time not set`;
    if (b.kind === 'rest') return `${titles[i]}: rest ${secLabel(sec)}`;
    const rounds = Math.max(1, n(b.rounds));
    const ex = blockExercises(b, names);
    const off = b.rest_ladder?.length ? restLadderLabel(b) : n(b.rest_sec) ? secLabel(n(b.rest_sec)) : '';
    const time = `${b.ladder?.length ? ladderLabel(b) : secLabel(sec)}${off ? ` on / ${off} off` : ''}`;
    const what = !ex.length ? '' : takesTurns(b, ex) ? `, taking turns: ${ex.join(', ')}` : ` · ${ex.join(' + ')}`;
    return `${titles[i]}: ${rounds > 1 ? `${rounds} rounds of ${time}` : time}${what}`;
  });
}

// One line for members, e.g. "4 rounds · 40 sec on / 20 sec off · 1 min rest between rounds".
export function timerSummary(t) {
  const e = effective(t);
  if (!e) return '';
  switch (e.type) {
    case 'intervals':
    case 'tabata':
      if (!e.work) return '';
      return [e.type === 'tabata' ? 'Tabata' : '', `${e.rounds} round${e.rounds === 1 ? '' : 's'}`, `${secLabel(e.work)} on / ${secLabel(e.rest)} off`,
        e.roundRest ? `${secLabel(e.roundRest)} rest between ${e.order === 'station' ? 'exercises' : 'rounds'}` : '',
        e.order === 'station' ? 'all rounds of one exercise before the next' : ''].filter(Boolean).join(' · ');
    case 'emom': {
      const count = emomCount(e);
      return count ? `EMOM · ${count} × ${secLabel(e.work)}${e.work === 60 ? '' : ' intervals'} (${secLabel(count * e.work)})` : '';
    }
    case 'amrap': return e.minutes ? `AMRAP · ${e.minutes} min` : '';
    case 'fortime': return `For time${e.minutes ? ` · ${e.minutes} min time cap` : ''}`;
    case 'blocks': {
      const w = e.blocks.filter((b) => b.kind !== 'rest').length; const r = e.blocks.length - w;
      return w ? [`${w} work block${w === 1 ? '' : 's'}`, r ? `${r} rest block${r === 1 ? '' : 's'}` : '',
        w > 1 && e.blockRest ? `${secLabel(e.blockRest)} recovery between blocks` : ''].filter(Boolean).join(' · ') : '';
    }
    default: return '';
  }
}

const emomCount = (e) => (e.minutes ? Math.floor((e.minutes * 60) / e.work) : e.rounds);

// The sequence the member's timer plays: [{ phase: 'prep'|'work'|'rest', sec, label, round, rounds, countUp?, next,
//   ex (work: 0-based exercise numbers being done), nextEx (those of the next work step) }]
export function buildSegments(t, names = []) {
  const e = effective(t);
  if (!e) return [];
  const ex = names.length ? names : ['Work'];
  const segs = [];
  const work = (sec, label, round, rounds, idx) => segs.push({ phase: 'work', sec, label, round, rounds, ex: names.length && idx !== undefined ? [idx] : [] });
  const rest = (sec, label = 'Rest') => { if (sec > 0) segs.push({ phase: 'rest', sec, label }); };
  if (e.type === 'intervals' || e.type === 'tabata') {
    if (!e.work) return [];
    const order = [];
    if (e.order === 'station') { for (let i = 0; i < ex.length; i++) for (let r = 0; r < e.rounds; r++) order.push([i, r]); }
    else { for (let r = 0; r < e.rounds; r++) for (let i = 0; i < ex.length; i++) order.push([i, r]); }
    order.forEach(([i, r], k) => {
      work(e.work, ex[i], r + 1, e.rounds, i);
      if (k === order.length - 1) return;
      const endOfBlock = e.order === 'station' ? r === e.rounds - 1 : i === ex.length - 1;
      if (endOfBlock && e.roundRest) rest(e.roundRest, e.order === 'station' ? 'Rest, then the next exercise' : 'Rest between rounds');
      else rest(e.rest);
    });
  } else if (e.type === 'emom') {
    const count = emomCount(e);
    for (let i = 0; i < count; i++) work(e.work, ex[i % ex.length], i + 1, count, i % ex.length);
  } else if (e.type === 'amrap') {
    if (!e.minutes) return [];
    segs.push({ phase: 'work', sec: e.minutes * 60, label: 'As many rounds as possible', round: 1, rounds: 1, ex: names.map((_, k) => k) });
  } else if (e.type === 'blocks') {
    const titles = blockTitles(e.blocks);
    const recover = recoveryAfter(e.blocks, e.blockRest);
    let before = -1; // the last block that ran
    e.blocks.forEach((b, bi) => {
      const sec = n(b.sec) || (b.kind !== 'rest' && Array.isArray(b.ladder) ? n(b.ladder[0]) : 0);
      if (!sec) return;
      if (recover.has(before)) segs.push({ phase: 'rest', sec: e.blockRest, label: 'Recovery', recovery: true });
      before = bi;
      if (b.kind === 'rest') { segs.push({ phase: 'rest', sec, label: b.name || 'Rest', block: titles[bi] }); return; }
      const idx = (b.exercises || []).map(Number).filter((k) => k >= 1 && k <= names.length).map((k) => k - 1);
      const times = roundTimes(b);
      const rounds = times.length;
      const each = takesTurns(b, idx) ? idx.map((x) => [x]) : [idx];
      const steps = [];
      for (let r = 0; r < rounds; r++) for (const x of each) steps.push({ label: x.length ? x.map((k) => names[k]).join(' + ') : b.name || 'Work', round: r + 1, ex: x, sec: times[r] || sec });
      steps.forEach((x, k) => {
        segs.push({ phase: 'work', sec: x.sec, label: x.label, round: x.round, rounds, block: titles[bi], ex: x.ex, ...(new Set(times).size > 1 ? { varies: true } : {}) });
        const rest = restAfter(b, x.round - 1);
        if (rest && k < steps.length - 1) segs.push({ phase: 'rest', sec: rest, label: 'Rest', block: titles[bi] });
      });
    });
  } else if (e.type === 'fortime') {
    segs.push({ phase: 'work', sec: e.minutes * 60, label: 'For time: go!', round: 1, rounds: 1, countUp: true, ex: names.map((_, k) => k) });
  }
  if (!segs.length) return [];
  segs.unshift({ phase: 'prep', sec: PREP_SEC, label: 'Get ready' });
  for (let i = 0; i < segs.length; i++) {
    const nx = segs.slice(i + 1).find((s) => s.phase === 'work');
    segs[i].next = nx?.label || '';
    segs[i].nextEx = nx?.ex || [];
  }
  return segs;
}

// The timer says "Halfway" in the middle of a work step long enough for it not to crowd the 3-2-1 (20 sec or more).
// Returns the seconds left at which to say it, or null.
export const HALFWAY_MIN_SEC = 20;
export const halfwayAt = (s) => (s && s.phase === 'work' && !s.countUp && s.sec >= HALFWAY_MIN_SEC ? s.sec / 2 : null);

// Total length in seconds (a "for time" class with no cap counts as 0).
export const totalSeconds = (segs) => segs.reduce((a, s) => a + (s.phase === 'prep' ? 0 : s.sec), 0);

// What the timer says aloud at the start of a step (the phone's own voice): the exercise, the block when it
// changes, the round, and what comes next during a rest.
export function spokenFor(segs, i) {
  const s = segs[i];
  if (!s) return '';
  const same = (a, b) => !!a && !!b && a.block === b.block && a.label === b.label;
  const prevWork = segs.slice(0, i).reverse().find((x) => x.phase === 'work');
  const nextWork = segs.slice(i + 1).find((x) => x.phase === 'work');
  // "Next: round 2" when it is the same exercise again
  const nextSaid = !s.next ? '' : same(nextWork, prevWork) && s.phase !== 'work' && nextWork.rounds > 1 ? ` Next: round ${nextWork.round}.` : ` Next: ${s.next}.`;
  if (s.phase === 'prep') return `Get ready.${s.next ? ` First: ${s.next}.` : ''}`;
  if (s.recovery) return `Recovery, ${spokenTime(s.sec)}.${s.next ? ` Next: ${blockName(nextWork?.block) ? `${blockName(nextWork.block)}, ` : ''}${s.next}.` : ''}`;
  if (s.phase === 'rest') return `${s.label && s.label !== 'Rest' ? s.label : 'Rest'}.${nextSaid}`;
  const said = s.block && s.block !== prevWork?.block ? blockName(s.block) : '';
  const newBlock = said && said.toLowerCase() !== String(s.label).toLowerCase() ? `${said}. ` : '';
  const round = s.rounds > 1 ? ` Round ${s.round} of ${s.rounds}.` : '';
  const time = s.varies ? ` ${spokenTime(s.sec)}.` : ''; // a ladder: say how long this round is
  if (same(s, prevWork) && round) return `${round.trim()}${time}`; // the same exercise again: just the round
  return s.countUp ? `${newBlock}${s.label}` : `${newBlock}${s.label}.${round}${time}`;
}

// The same words as spokenFor, as separate phrases, so the coach's own recordings can be played one after the other
// ("Block A", "Bulgarian split squat", "Round 1 of 4"). A phrase with no recording is said by the phone.
export function spokenParts(segs, i) {
  const s = segs[i];
  if (!s) return [];
  const same = (a, b) => !!a && !!b && a.block === b.block && a.label === b.label;
  const prevWork = segs.slice(0, i).reverse().find((x) => x.phase === 'work');
  const nextWork = segs.slice(i + 1).find((x) => x.phase === 'work');
  const names = (label) => String(label || '').split(' + ').flatMap((x, k) => [...(k ? ['and'] : []), ...x.split(', ')]).filter(Boolean);
  const roundOf = (x) => (x && x.rounds > 1 ? `Round ${x.round} of ${x.rounds}` : '');
  if (s.phase === 'prep') return ['Get ready', ...(s.next ? ['First', ...names(s.next)] : [])];
  if (s.recovery) return ['Recovery', spokenTime(s.sec), ...(s.next ? ['Next', ...(blockName(nextWork?.block) ? [blockName(nextWork.block)] : []), ...names(s.next)] : [])];
  if (s.phase === 'rest') {
    const next = !s.next ? [] : same(nextWork, prevWork) && nextWork.rounds > 1 ? ['Next', roundOf(nextWork)] : ['Next', ...names(s.next)];
    return [s.label && s.label !== 'Rest' ? s.label : 'Rest', ...next];
  }
  const said = s.block && s.block !== prevWork?.block ? blockName(s.block) : '';
  const block = said && said.toLowerCase() !== String(s.label).toLowerCase() ? [said] : [];
  const time = s.varies ? [spokenTime(s.sec)] : [];
  if (same(s, prevWork) && roundOf(s)) return [roundOf(s), ...time];
  if (s.countUp) return [...block, ...names(s.label)];
  return [...block, ...names(s.label), ...(roundOf(s) ? [roundOf(s)] : []), ...time];
}

export const spokenTime = (sec) => secLabel(sec).replace(/\bmin\b/g, sec >= 120 ? 'minutes' : 'minute').replace(/\bsec\b/g, 'seconds');
