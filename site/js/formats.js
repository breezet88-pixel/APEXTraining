// Workout formats the coach can quick-add as a timer block, each with a one-line explanation for members.
// Pure data (no page code): the coach app's "Quick add" and the members' workout page both use it.
//   make(): the block it adds (see timer.js); the coach can change any of it afterwards.
//   ladder: the work time changes each round (pyramids, descending intervals).

export const FORMATS = [
  { id: 'warmup', group: 'Start and finish', label: 'Warm up · 5 min', make: () => ({ name: 'Warm up', sec: 300, rounds: 1 }) },
  { id: 'emom', group: 'The clock sets the pace', label: 'EMOM · every minute × 10', short: 'EMOM',
    how: 'Every minute on the minute: do the reps at the start of each minute. Whatever is left of the minute is your rest.',
    make: () => ({ sec: 60, rounds: 10 }) },
  { id: 'e2mom', group: 'The clock sets the pace', label: 'E2MOM · every 2 min × 5', short: 'E2MOM',
    how: 'Every 2 minutes: do the set at the start of each 2-minute window, then rest. Good for heavier weights or two moves.',
    make: () => ({ sec: 120, rounds: 5 }) },
  { id: 'e3mom', group: 'The clock sets the pace', label: 'E3MOM · every 3 min × 4', short: 'E3MOM',
    how: 'Every 3 minutes: do the set at the start of each 3-minute window, then rest. Good for heavy lifts.',
    make: () => ({ sec: 180, rounds: 4 }) },
  { id: 'amrap', group: 'The clock sets the pace', label: 'AMRAP · 10 min', short: 'AMRAP',
    how: 'As many rounds as possible: go through the exercises again and again until the time runs out. Rest only when you need to.',
    make: () => ({ sec: 600, rounds: 1 }) },
  { id: 'deathby', group: 'The clock sets the pace', label: 'Death by… · every minute, add a rep', short: 'Death by',
    how: '1 rep in minute 1, 2 reps in minute 2, 3 in minute 3… Keep going until you cannot finish the reps inside the minute.',
    make: () => ({ sec: 60, rounds: 15 }) },
  { id: 'tabata', group: 'Set work and rest', label: 'Tabata · 20 sec on / 10 off × 8', short: 'Tabata',
    how: 'Tabata: 20 seconds all-out, 10 seconds rest, 8 rounds (4 minutes).',
    make: () => ({ sec: 20, rest_sec: 10, rounds: 8 }) },
  { id: 'r11_30', group: 'Set work and rest', label: '1:1 · 30 sec on / 30 off × 10', short: '1:1 work to rest',
    how: 'Equal work and rest: keep your power up across the whole block.', make: () => ({ sec: 30, rest_sec: 30, rounds: 10 }) },
  { id: 'r11_40', group: 'Set work and rest', label: '1:1 · 40 sec on / 40 off × 8', short: '1:1 work to rest',
    how: 'Equal work and rest: keep your power up across the whole block.', make: () => ({ sec: 40, rest_sec: 40, rounds: 8 }) },
  { id: 'r21_40', group: 'Set work and rest', label: '2:1 · 40 sec on / 20 off × 10', short: '2:1 work to rest',
    how: 'Twice as much work as rest: builds fitness and staying power.', make: () => ({ sec: 40, rest_sec: 20, rounds: 10 }) },
  { id: 'r21_45', group: 'Set work and rest', label: '2:1 · 45 sec on / 15 off × 10', short: '3:1 work to rest',
    how: 'Long work, short rest: builds fitness and staying power.', make: () => ({ sec: 45, rest_sec: 15, rounds: 10 }) },
  { id: 'r12', group: 'Set work and rest', label: '1:2 · 20 sec on / 40 off × 10', short: '1:2 work to rest',
    how: 'Short, near-flat-out bursts with long rest so you recover fully each time (sprints).', make: () => ({ sec: 20, rest_sec: 40, rounds: 10 }) },
  { id: 'r13', group: 'Set work and rest', label: '1:3 · 15 sec on / 45 off × 10', short: '1:3 work to rest',
    how: 'Very short, all-out bursts with long rest so you recover fully each time (sprints).', make: () => ({ sec: 15, rest_sec: 45, rounds: 10 }) },
  { id: 'pyramid', group: 'Ladders (the time changes each round)', label: 'Pyramid · 20-30-40-50-40-30-20 sec', short: 'Pyramid',
    how: 'The work time climbs each round, then comes back down. The rest stays the same.',
    make: () => ({ ladder: [20, 30, 40, 50, 40, 30, 20], rest_sec: 20 }) },
  { id: 'descending', group: 'Ladders (the time changes each round)', label: 'Descending · 60-50-40-30-20 sec', short: 'Descending',
    how: 'Start with the longest work while you are fresh; each round is 10 seconds shorter.',
    make: () => ({ ladder: [60, 50, 40, 30, 20], rest_sec: 30 }) },
  { id: 'fortime', group: 'Race the clock', label: 'For time · 8 min cap', short: 'For time',
    how: 'Finish the work as fast as you can. The clock is the time cap: stop when it runs out.',
    make: () => ({ sec: 480, rounds: 1 }) },
  { id: 'cooldown', group: 'Start and finish', label: 'Cool down / stretch · 5 min', make: () => ({ name: 'Cool down', sec: 300, rounds: 1 }) },
];

export const formatOf = (id) => FORMATS.find((f) => f.id === id) || null;

// The block a quick-add choice makes (a work block; the coach ticks its exercises)
export function quickBlock(id) {
  const f = formatOf(id);
  if (!f) return null;
  const b = { kind: 'work', name: '', sec: '', rounds: '', rest_sec: '', exercises: [], mode: 'together', ...f.make() };
  if (f.how) b.format = f.id;
  if (b.ladder) { b.sec = b.ladder[0]; b.rounds = b.ladder.length; }
  return b;
}
