// Unit tests for the pure logic in js/core.js. Run with: npm run test:unit
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/core.js');

/* ---------- helpers to build data ---------- */
const sets = (...pairs) => pairs.map(([w, r]) => ({ w, r }));
let seq = 0;
function session(wid, date, exercises, extra = {}) {
  seq++;
  return { id: 's' + seq, wid, wn: wid, date, start: seq * 1000, end: seq * 1000 + 500, feel: '', ex: exercises, prs: [], ...extra };
}
const ex = (n, setList, extra = {}) => ({ n, sets: setList, ...extra });
const newestFirst = list => C.sortSessions(list.slice());

describe('number parsing and formatting', () => {
  it('parses decimals with a dot or a comma', () => {
    assert.equal(C.num('62.5'), 62.5);
    assert.equal(C.num('62,5'), 62.5);
    assert.equal(C.num(80), 80);
  });
  it('returns null for empty or invalid input', () => {
    assert.equal(C.num(''), null);
    assert.equal(C.num(null), null);
    assert.equal(C.num('abc'), null);
  });
  it('formats weights without float noise', () => {
    assert.equal(C.fw(62.5), '62.5');
    assert.equal(C.fw(0.1 + 0.2), '0.3');
    assert.equal(C.fw(100), '100');
    assert.equal(C.fw(null), '');
  });
  it('reads rep ranges', () => {
    assert.equal(C.topRep('5-8'), 8);
    assert.equal(C.topRep('10'), 10);
    assert.equal(C.topRep('8–12'), 12);
    assert.equal(C.topRep(''), 0);
    assert.equal(C.lowRep('5-8'), '5');
  });
  it('formats sets and records', () => {
    assert.equal(C.setStr({ w: 80, r: 6 }), '80×6');
    assert.equal(C.setStr({ w: 0, r: 10 }), '10 reps');
    assert.equal(C.setsStr(sets([80, 6], [82.5, 5])), '80×6 · 82.5×5');
    assert.equal(C.prStr({ w: 100, r: 3 }, 'kg'), '100 kg × 3');
  });
});

describe('estimated one-rep max (Epley)', () => {
  it('is the weight itself for a single', () => assert.equal(C.e1rm(100, 1), 100));
  it('grows with reps', () => assert.equal(C.e1rm(100, 5), 100 * (1 + 5 / 30)));
});

describe('sets and personal records', () => {
  it('only counts sets that have reps', () => {
    const e = ex('Squat', [{ w: '80', r: '6' }, { w: '80', r: '' }, { w: '', r: '10' }]);
    assert.deepEqual(C.doneSets(e), [{ w: 80, r: 6 }, { w: 0, r: 10 }]);
  });
  it('picks the heaviest set, breaking ties on reps', () => {
    assert.deepEqual(C.bestOf(sets([80, 8], [90, 3], [90, 5])), { w: 90, r: 5 });
  });
  it('finds the PR across sessions and ignores other lifts', () => {
    const list = newestFirst([
      session('legsA', '2026-12-01', [ex('Squat', sets([90, 5])), ex('Leg press', sets([200, 10]))]),
      session('legsA', '2026-12-08', [ex('Squat', sets([95, 3], [92.5, 6]))])
    ]);
    const p = C.personalRecord(list, 'Squat');
    assert.equal(p.w, 95);
    assert.equal(p.r, 3);
    assert.equal(p.date, '2026-12-08');
    assert.ok(Math.abs(p.e - C.e1rm(92.5, 6)) < 1e-9, 'e1RM comes from the best set, not the heaviest');
  });
  it('returns null when a lift was never done', () => {
    assert.equal(C.personalRecord([], 'Squat'), null);
  });
  it('gets the most recent sets and note, skipping a given session', () => {
    const a = session('legsA', '2026-12-01', [ex('Squat', sets([90, 5]), { note: 'belt' })]);
    const b = session('legsA', '2026-12-08', [ex('Squat', sets([95, 5]))]);
    const list = newestFirst([a, b]);
    assert.deepEqual(C.lastSets(list, 'Squat').sets, sets([95, 5]));
    const skipped = C.lastSets(list, 'Squat', b.id);
    assert.deepEqual(skipped.sets, sets([90, 5]));
    assert.equal(skipped.note, 'belt');
  });
  it('lists every known exercise name once', () => {
    const cfg = { split: [{ ex: [{ n: 'Squat ', alts: ['Leg press'] }] }] };
    const list = [session('x', '2026-12-01', [ex('Squat', []), ex('Curl', [])])];
    assert.deepEqual(C.allNames(cfg, list).sort(), ['Curl', 'Leg press', 'Squat']);
  });
  it('builds a per-session lift history, newest first', () => {
    const list = newestFirst([
      session('legsA', '2026-12-01', [ex('Squat', sets([90, 5]))]),
      session('legsA', '2026-12-08', [ex('Squat', sets([95, 5]))])
    ]);
    const h = C.liftHistory(list, 'Squat');
    assert.equal(h.length, 2);
    assert.equal(h[0].date, '2026-12-08');
    assert.deepEqual(h[0].top, { w: 95, r: 5 });
  });
});

describe('dates and the weekly checklist', () => {
  // 2026-12-15 is a Tuesday; that week runs Mon 14 to Sun 20 December.
  it('starts the week on Monday', () => {
    assert.equal(C.weekStart('2026-12-15'), '2026-12-14');
    assert.equal(C.weekStart('2026-12-14'), '2026-12-14');
    assert.equal(C.weekStart('2026-12-20'), '2026-12-14'); // Sunday
    assert.equal(C.weekStart('2027-01-01'), '2026-12-28'); // across a year
  });
  it('parses dates as local days, not UTC', () => {
    const d = C.parseDate('2026-12-15');
    assert.equal(d.getDate(), 15);
    assert.equal(C.isoDate(d), '2026-12-15');
    assert.equal(C.daysBetween('2026-12-01', '2026-12-15'), 14);
  });
  it('knows which sessions are done this week', () => {
    const list = [session('pull', '2026-12-14', []), session('push', '2026-12-12', [])];
    assert.ok(C.doneThisWeek(list, 'pull', '2026-12-15'));
    assert.equal(C.doneThisWeek(list, 'push', '2026-12-15'), null, 'last Saturday is last week');
  });
  it('suggests the first session not done this week', () => {
    const cfg = C.fixConfig(null);
    const list = [session('legsA', '2026-12-14', [])];
    assert.equal(C.suggestWorkout(cfg, list, '2026-12-15'), 1); // Push
  });
  it('suggests the session done longest ago once the week is complete', () => {
    const cfg = C.fixConfig(null);
    const list = newestFirst([
      session('push', '2026-12-14', []), session('legsA', '2026-12-15', []),
      session('pull', '2026-12-16', []), session('legsB', '2026-12-17', [])
    ]);
    assert.equal(C.suggestWorkout(cfg, list, '2026-12-17'), 1); // Push was first
  });
});

describe('config repair', () => {
  it('falls back to the default plan', () => {
    const c = C.fixConfig(undefined);
    assert.equal(c.split.length, 4);
    assert.notEqual(c, C.DEFAULT_CONFIG, 'returns a copy');
  });
  it('fills in missing fields', () => {
    const c = C.fixConfig({ split: [{ ex: [{ n: 'Squat', s: '4' }, {}] }], rest: -1, unit: 'stone' }, 7);
    assert.equal(c.unit, 'kg');
    assert.equal(c.rest, 90);
    assert.equal(c.split[0].id, 'w0-7');
    assert.equal(c.split[0].name, 'Workout 1');
    assert.deepEqual(c.split[0].ex[0], { n: 'Squat', s: 4, r: '', alts: [] });
    assert.equal(c.split[0].ex[1].n, 'Exercise');
  });
  it('uses 2.5 kg or 5 lb jumps unless set', () => {
    assert.equal(C.weightJump({ unit: 'kg' }), 2.5);
    assert.equal(C.weightJump({ unit: 'lb' }), 5);
    assert.equal(C.weightJump({ unit: 'kg', inc: 1.25 }), 1.25);
  });
});

describe('progression (top of the rep range)', () => {
  const last = list => ({ date: '2026-12-08', sets: sets(...list) });
  it('goes up when every set hit the top of the range', () => {
    assert.equal(C.progressionJump(last([[90, 8], [90, 8], [90, 8]]), '5-8', 3, 2.5), 2.5);
  });
  it('stays when any heavy set fell short', () => {
    assert.equal(C.progressionJump(last([[90, 8], [90, 7], [90, 8]]), '5-8', 3, 2.5), 0);
  });
  it('stays when fewer sets than planned were done at that weight', () => {
    assert.equal(C.progressionJump(last([[90, 8], [85, 8], [85, 8]]), '5-8', 3, 2.5), 0);
  });
  it('ignores bodyweight lifts and missing ranges', () => {
    assert.equal(C.progressionJump(last([[0, 12], [0, 12]]), '8-10', 2, 2.5), 0);
    assert.equal(C.progressionJump(last([[90, 8]]), '', 1, 2.5), 0);
    assert.equal(C.progressionJump(null, '5-8', 3, 2.5), 0);
  });
});

describe('building a workout', () => {
  const history = () => newestFirst([
    session('legsA', '2026-12-08', [ex('Back squat', sets([90, 8], [90, 8], [90, 8], [90, 8]), { note: 'Belt on last two' })]),
    session('push', '2026-12-09', [ex('Bench press', sets([70, 6], [70, 5]))])
  ]);
  it('pre-fills weights and raises them after a full rep range', () => {
    const e = C.makeExercise(history(), 'Back squat', 4, '5-8', null, 2.5);
    assert.equal(e.up, 2.5);
    assert.deepEqual(e.sets.map(s => s.w), ['92.5', '92.5', '92.5', '92.5']);
    assert.equal(e.sets[0].ph, '5', 'reps hint resets to the bottom of the range');
    assert.equal(e.note, 'Belt on last two', 'note carries over');
  });
  it('repeats last weights and reps when not progressing', () => {
    const e = C.makeExercise(history(), 'Bench press', 3, '5-8', null, 2.5);
    assert.equal(e.up, 0);
    assert.deepEqual(e.sets.map(s => [s.w, s.ph]), [['70', '6'], ['70', '5'], ['70', '5']]);
  });
  it('leaves a new exercise blank with the target as hint', () => {
    const e = C.makeExercise([], 'Pec deck', 3, '10-12', null, 2.5);
    assert.deepEqual(e.sets[0], { w: '', r: '', ph: '10', d: false });
    assert.equal(e.orig, 'Pec deck');
  });
  it('starts a workout from the plan', () => {
    const cfg = C.fixConfig(null);
    const a = C.startWorkout(cfg, history(), 0, 1000, '2026-12-15');
    assert.equal(a.wn, 'Legs A');
    assert.equal(a.date, '2026-12-15');
    assert.equal(a.ex.length, 5);
    assert.equal(a.ex[0].sets[0].w, '92.5');
    assert.equal(C.startWorkout(cfg, [], 99, 1, '2026-12-15'), null);
  });
  it('tracks progress', () => {
    const a = { ex: [{ sets: [{ d: true }, { d: false }] }, { sets: [{ d: true }] }] };
    assert.deepEqual(C.progress(a), { total: 3, done: 2 });
  });
});

describe('swapping an exercise', () => {
  it('replaces it for this workout only', () => {
    const cfg = C.fixConfig(null);
    const a = C.startWorkout(cfg, [], 0, 1, '2026-12-15');
    C.swapExercise(a, cfg, [], 0, 'Hack squat', false);
    assert.equal(a.ex[0].n, 'Hack squat');
    assert.equal(a.ex[0].orig, 'Back squat');
    assert.equal(cfg.split[0].ex[0].n, 'Back squat');
  });
  it('can make the swap the new default in the plan', () => {
    const cfg = C.fixConfig(null);
    const a = C.startWorkout(cfg, [], 0, 1, '2026-12-15');
    C.swapExercise(a, cfg, [], 0, 'Hack squat', true);
    assert.equal(cfg.split[0].ex[0].n, 'Hack squat');
    assert.ok(cfg.split[0].ex[0].alts.includes('Back squat'));
    assert.ok(!cfg.split[0].ex[0].alts.includes('Hack squat'));
  });
});

describe('finishing a workout', () => {
  const active = exercises => ({ id: 'sNew', wid: 'legsA', wn: 'Legs A', date: '2026-12-15', start: 0, feel: 'Strong', ex: exercises });
  it('saves only logged sets and notes', () => {
    const a = active([
      { n: 'Squat', orig: 'Squat', note: ' felt good ', sets: [{ w: '100', r: '5' }, { w: '100', r: '' }] },
      { n: 'Curl', orig: 'Curl', sets: [{ w: '', r: '' }] }
    ]);
    const { session: s } = C.finishWorkout(a, [], 60000);
    assert.equal(s.ex.length, 1);
    assert.deepEqual(s.ex[0].sets, [{ w: 100, r: 5 }]);
    assert.equal(s.ex[0].note, 'felt good');
    assert.equal(s.end, 60000);
    assert.equal(s.feel, 'Strong');
  });
  it('returns no session when nothing was logged', () => {
    const r = C.finishWorkout(active([{ n: 'Squat', sets: [{ w: '100', r: '' }] }]), [], 1);
    assert.equal(r.session, null);
  });
  it('flags PRs only when an earlier record is beaten', () => {
    const before = [session('legsA', '2026-12-08', [ex('Squat', sets([100, 5])), ex('Lunge', sets([20, 10]))])];
    const a = active([
      { n: 'Squat', sets: [{ w: '100', r: '6' }] },  // more reps at the same weight: PR
      { n: 'Lunge', sets: [{ w: '20', r: '10' }] },  // equal: not a PR
      { n: 'Pec deck', sets: [{ w: '40', r: '12' }] } // first time: not a PR
    ]);
    const r = C.finishWorkout(a, before, 1);
    assert.deepEqual(r.session.prs, ['Squat']);
    assert.deepEqual(r.prs[0].old, { w: 100, r: 5, date: '2026-12-08', e: C.e1rm(100, 5) });
  });
});

describe('notes and backups', () => {
  it('exports a Markdown table with PRs and notes', () => {
    const s = { wn: 'Push', date: '2026-12-15', feel: 'Tired', prs: ['Bench'], ex: [ex('Bench', sets([80, 5], [0, 12]), { note: 'wide | grip' })] };
    const md = C.noteText(s, 'kg', 'Tue 15 Dec');
    assert.match(md, /^## Push · Tue 15 Dec/);
    assert.match(md, /Feeling: Tired/);
    assert.match(md, /\| Bench \(PR\) \| 80×5, BW×12 — wide \/ grip \|/);
  });
  it('round-trips a backup without duplicating sessions', () => {
    const mine = [session('push', '2026-12-14', [])];
    const backup = JSON.parse(JSON.stringify(C.makeBackup(C.fixConfig(null), [mine[0], session('pull', '2026-12-15', [])])));
    const r = C.mergeBackup(mine, backup);
    assert.equal(r.added, 1);
    assert.equal(r.sessions.length, 2);
    assert.equal(r.cfg.split.length, 4);
  });
  it('skips malformed sessions and rejects non-backups', () => {
    const r = C.mergeBackup([], { sessions: [null, { id: 'x' }, { id: 'y', ex: [] }] });
    assert.equal(r.added, 1);
    assert.equal(r.cfg, null);
    assert.throws(() => C.mergeBackup([], null));
  });
});
