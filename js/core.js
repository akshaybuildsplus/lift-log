/*
 * Lift log core: pure logic with no DOM, storage or clock access.
 * Everything the app computes (PRs, progression, weekly checklist, backups)
 * lives here so it can be unit tested in Node and reused by the page.
 *
 * Loaded in the browser as a classic script (exposes window.LiftCore) and
 * in Node via require('./js/core.js').
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LiftCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- default plan ---------- */
  const X = (n, s, r, alts) => ({ n, s, r, alts });
  const DEFAULT_CONFIG = {
    unit: 'kg', rest: 90, next: 0,
    split: [
      { id: 'legsA', name: 'Legs A', ex: [X('Back squat', 4, '5-8', ['Front squat', 'Hack squat', 'Leg press']), X('Romanian deadlift', 3, '8-10', ['Stiff-leg deadlift', 'Good morning']), X('Walking lunge', 3, '10-12', ['Bulgarian split squat', 'Reverse lunge']), X('Leg extension', 3, '12-15', ['Sissy squat']), X('Standing calf raise', 4, '10-15', ['Seated calf raise'])] },
      { id: 'push', name: 'Push', ex: [X('Bench press', 4, '5-8', ['Dumbbell bench press', 'Machine chest press']), X('Overhead press', 3, '6-8', ['Seated dumbbell press', 'Landmine press']), X('Incline dumbbell press', 3, '8-12', ['Incline bench press', 'Cable fly']), X('Lateral raise', 3, '12-15', ['Cable lateral raise']), X('Triceps pushdown', 3, '10-12', ['Overhead triceps extension', 'Dips'])] },
      { id: 'legsB', name: 'Legs B', ex: [X('Deadlift', 3, '3-5', ['Trap bar deadlift', 'Rack pull']), X('Leg press', 3, '8-12', ['Hack squat', 'Goblet squat']), X('Hip thrust', 3, '8-10', ['Glute bridge']), X('Lying leg curl', 3, '10-12', ['Seated leg curl', 'Nordic curl']), X('Seated calf raise', 4, '12-15', ['Standing calf raise'])] },
      { id: 'pull', name: 'Pull', ex: [X('Pull-up', 4, '6-10', ['Lat pulldown', 'Assisted pull-up']), X('Barbell row', 3, '6-8', ['Chest-supported row', 'Pendlay row']), X('Seated cable row', 3, '10-12', ['Single-arm dumbbell row']), X('Face pull', 3, '12-15', ['Rear delt fly']), X('Barbell curl', 3, '8-12', ['Hammer curl', 'Incline dumbbell curl'])] }
    ]
  };
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ---------- numbers & formatting ---------- */
  /** Parse user input like "62.5" or "62,5" to a number; empty/invalid -> null. */
  function num(v) {
    if (v === '' || v == null) return null;
    const n = parseFloat(String(v).replace(',', '.'));
    return isFinite(n) ? n : null;
  }
  /** Format a weight without float noise: 62.5 -> "62.5", 60 -> "60". */
  const fw = w => (w == null ? '' : String(Math.round(w * 100) / 100));
  /** Epley estimated one-rep max. */
  const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30));
  /** Top of a rep range: "5-8" -> 8, "10" -> 10, "" -> 0. */
  function topRep(r) { const m = String(r || '').match(/\d+/g); return m ? +m[m.length - 1] : 0; }
  /** Bottom of a rep range: "5-8" -> "5". */
  const lowRep = r => String(r || '').split(/[-–]/)[0].trim();
  /** One set as text: 80×6, or "10 reps" for bodyweight. */
  const setStr = t => (t.w > 0 ? fw(t.w) + '×' + t.r : t.r + ' reps');
  const setsStr = a => a.map(setStr).join(' · ');
  const prStr = (p, unit) => (p.w > 0 ? fw(p.w) + ' ' + unit + ' × ' + p.r : p.r + ' reps');

  /* ---------- sets & records ---------- */
  /** Sets with reps > 0, normalised to numbers. */
  const doneSets = ex => (ex.sets || []).filter(s => num(s.r) > 0).map(s => ({ w: num(s.w) || 0, r: num(s.r) }));
  /** Heaviest set, ties broken by more reps. */
  const bestOf = a => a.reduce((b, t) => (!b || t.w > b.w || (t.w === b.w && t.r > b.r) ? t : b), null);
  const beats = (t, p) => t.w > p.w || (t.w === p.w && t.r > p.r);

  /** Most recent logged sets for an exercise (sessions newest first). */
  function lastSets(sessions, name, skipId) {
    for (const s of sessions) {
      if (s.id === skipId) continue;
      const e = s.ex.find(x => x.n === name);
      if (e) { const d = doneSets(e); if (d.length) return { date: s.date, sets: d, note: e.note || '' }; }
    }
    return null;
  }
  /** Personal record for an exercise: heaviest set (+ best e1RM), or null. */
  function personalRecord(sessions, name) {
    let b = null, e = 0;
    for (const s of sessions) for (const x of s.ex) {
      if (x.n !== name) continue;
      for (const t of doneSets(x)) {
        if (!b || beats(t, b)) b = { w: t.w, r: t.r, date: s.date };
        e = Math.max(e, e1rm(t.w, t.r));
      }
    }
    if (b) b.e = e;
    return b;
  }
  /** Per-session history of one lift, newest first. */
  function liftHistory(sessions, name) {
    const h = [];
    for (const s of sessions) {
      const x = s.ex.find(e => e.n === name);
      if (!x) continue;
      const d = doneSets(x);
      if (!d.length) continue;
      h.push({ date: s.date, top: bestOf(d), e: Math.max(...d.map(t => e1rm(t.w, t.r))) });
    }
    return h;
  }
  /** Every exercise name known from the plan, swap options and history. */
  function allNames(cfg, sessions) {
    const s = new Set();
    cfg.split.forEach(w => w.ex.forEach(e => { s.add(e.n.trim()); e.alts.forEach(a => s.add(a)); }));
    sessions.forEach(x => x.ex.forEach(e => s.add(e.n)));
    s.delete('');
    return [...s];
  }
  const sortSessions = sessions => sessions.sort((a, b) => (b.end || 0) - (a.end || 0));

  /* ---------- dates (all take an explicit "today" as YYYY-MM-DD) ---------- */
  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  /** Parse YYYY-MM-DD as a LOCAL date (not UTC). */
  function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
  const daysBetween = (from, to) => Math.round((parseDate(to) - parseDate(from)) / 864e5);
  /** Monday of the week containing `today`. */
  function weekStart(today) { const d = parseDate(today); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); }
  /** The session of this workout done this week (Mon-Sun), if any. */
  function doneThisWeek(sessions, wid, today) {
    const ws = weekStart(today);
    return sessions.find(s => s.wid === wid && s.date >= ws && s.date <= addDays(ws, 6)) || null;
  }
  function addDays(iso, n) { const d = parseDate(iso); d.setDate(d.getDate() + n); return isoDate(d); }
  /** Index of the workout to suggest: first not done this week, else the one done longest ago. */
  function suggestWorkout(cfg, sessions, today) {
    const i = cfg.split.findIndex(w => !doneThisWeek(sessions, w.id, today));
    if (i >= 0) return i;
    let best = 0, bestEnd = Infinity;
    cfg.split.forEach((w, k) => {
      const s = sessions.find(x => x.wid === w.id);
      const t = s ? s.end || 0 : 0;
      if (t < bestEnd) { bestEnd = t; best = k; }
    });
    return best;
  }

  /* ---------- config ---------- */
  /** Repair/upgrade a stored config so the UI can trust its shape. */
  function fixConfig(c, idSeed) {
    c = c && Array.isArray(c.split) ? c : clone(DEFAULT_CONFIG);
    c.unit = c.unit === 'lb' ? 'lb' : 'kg';
    c.rest = +c.rest > 0 ? +c.rest : 90;
    c.split.forEach((w, i) => {
      w.id = w.id || 'w' + i + '-' + (idSeed || 0);
      w.name = w.name || 'Workout ' + (i + 1);
      w.ex = (w.ex || []).map(e => ({ n: e.n || 'Exercise', s: +e.s > 0 ? +e.s : 3, r: e.r || '', alts: Array.isArray(e.alts) ? e.alts : [] }));
    });
    if (!(c.next >= 0 && c.next < c.split.length)) c.next = 0;
    return c;
  }
  const weightJump = cfg => (+cfg.inc > 0 ? +cfg.inc : cfg.unit === 'lb' ? 5 : 2.5);

  /* ---------- progression ---------- */
  /**
   * Should the next session go heavier? Yes when every working set at the
   * heaviest weight last time reached the top of the rep range.
   * Returns the jump to add (e.g. 2.5) or 0.
   */
  function progressionJump(last, repRange, plannedSets, jump) {
    const top = topRep(repRange);
    if (!last || !top) return 0;
    const mx = Math.max(...last.sets.map(t => t.w));
    if (!(mx > 0)) return 0;
    const heavy = last.sets.filter(t => t.w === mx);
    const need = Math.min(plannedSets || 3, last.sets.length);
    return heavy.length >= need && heavy.every(t => t.r >= top) ? jump : 0;
  }

  /** Build the in-workout exercise: sets pre-filled from last time, progression applied, note carried over. */
  function makeExercise(sessions, name, setCount, repRange, orig, jump) {
    name = String(name).trim();
    const l = lastSets(sessions, name);
    const sc = Math.max(+setCount || 3, 1);
    const up = progressionJump(l, repRange, sc, jump || 0);
    const mx = l ? Math.max(...l.sets.map(t => t.w)) : 0;
    const lo = lowRep(repRange);
    return {
      n: name, orig: orig || name, tr: repRange || '', up, note: l ? l.note : '',
      sets: Array.from({ length: sc }, (_, j) => {
        const p = l && l.sets[Math.min(j, l.sets.length - 1)];
        const w = p && p.w > 0 ? (up && p.w === mx ? p.w + up : p.w) : 0;
        return { w: w ? fw(w) : '', r: '', ph: up ? lo : p ? String(p.r) : lo, d: false };
      })
    };
  }

  /** Start a workout from the plan. */
  function startWorkout(cfg, sessions, index, now, today) {
    const w = cfg.split[index];
    if (!w) return null;
    return {
      id: 's' + now, wid: w.id, wn: w.name, date: today, start: now, u: now, feel: '',
      ex: w.ex.filter(e => e.n.trim()).map(e => makeExercise(sessions, e.n, e.s, e.r, null, weightJump(cfg)))
    };
  }

  /**
   * Turn an in-progress workout into a saved session.
   * Returns { session, prs } where session is null if nothing was logged.
   * PRs only count when they beat an earlier record (first-ever sets are not PRs).
   */
  function finishWorkout(active, sessions, now) {
    const ex = active.ex.map(e => {
      const o = { n: e.n, orig: e.orig, sets: doneSets(e) };
      if ((e.note || '').trim()) o.note = e.note.trim();
      return o;
    }).filter(e => e.sets.length);
    const prs = [];
    ex.forEach(e => {
      const p = personalRecord(sessions, e.n), t = bestOf(e.sets);
      if (p && beats(t, p)) prs.push({ n: e.n, t, old: p });
    });
    if (!ex.length) return { session: null, prs: [] };
    return {
      session: { id: active.id, wid: active.wid, wn: active.wn, date: active.date, start: active.start, end: now, feel: active.feel || '', ex, prs: prs.map(x => x.n) },
      prs
    };
  }

  /** Swap an exercise mid-workout; optionally make the swap permanent in the plan. */
  function swapExercise(active, cfg, sessions, index, newName, makeDefault) {
    const old = active.ex[index];
    const ne = makeExercise(sessions, newName, old.sets.length, old.tr, old.orig, weightJump(cfg));
    if (makeDefault) {
      const w = cfg.split.find(w => w.id === active.wid);
      const pe = w && w.ex.find(x => x.n.trim() === old.orig);
      if (pe) { pe.alts = [...new Set([old.orig, ...pe.alts])].filter(a => a !== ne.n); pe.n = ne.n; ne.orig = ne.n; }
    }
    active.ex[index] = ne;
    return ne;
  }

  /** Workout progress for the header bar. */
  function progress(active) {
    let t = 0, d = 0;
    active.ex.forEach(e => e.sets.forEach(s => { t++; if (s.d) d++; }));
    return { total: t, done: d };
  }

  /* ---------- export / backup ---------- */
  /** A finished session as a Markdown table for a notes app. */
  function noteText(s, unit, dateLabel) {
    const head = `## ${s.wn} · ${dateLabel || s.date}\n${s.feel ? 'Feeling: ' + s.feel + '\n' : ''}\n| Exercise | Sets (${unit} × reps) |\n|---|---|\n`;
    return head + s.ex.map(e => {
      const sets = doneSets(e).map(t => (t.w > 0 ? fw(t.w) + '×' + t.r : 'BW×' + t.r)).join(', ');
      const note = e.note ? ' — ' + e.note.replace(/\|/g, '/').replace(/\n/g, ' ') : '';
      return `| ${e.n}${(s.prs || []).includes(e.n) ? ' (PR)' : ''} | ${sets}${note} |`;
    }).join('\n');
  }
  const makeBackup = (cfg, sessions) => ({ app: 'lift-log', v: 1, cfg, sessions });
  /** Merge a backup into existing data. Never duplicates a session; ignores malformed ones. */
  function mergeBackup(sessions, backup) {
    if (!backup || typeof backup !== 'object') throw new Error('Not a backup');
    const ids = new Set(sessions.map(s => s.id));
    const merged = sessions.slice();
    let added = 0;
    (Array.isArray(backup.sessions) ? backup.sessions : []).forEach(s => {
      if (s && s.id && Array.isArray(s.ex) && !ids.has(s.id)) { merged.push(s); ids.add(s.id); added++; }
    });
    sortSessions(merged);
    return { sessions: merged, cfg: backup.cfg ? fixConfig(clone(backup.cfg)) : null, added };
  }

  return {
    DEFAULT_CONFIG, clone,
    num, fw, e1rm, topRep, lowRep, setStr, setsStr, prStr,
    doneSets, bestOf, lastSets, personalRecord, liftHistory, allNames, sortSessions,
    isoDate, parseDate, daysBetween, weekStart, addDays, doneThisWeek, suggestWorkout,
    fixConfig, weightJump, progressionJump, makeExercise, startWorkout, finishWorkout, swapExercise, progress,
    noteText, makeBackup, mergeBackup
  };
});
