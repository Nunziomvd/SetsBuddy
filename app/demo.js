'use strict';
/* Demo data for screenshots and the website: open app/?demo (optionally &tab=history|progress|trackers).
 * Lives only in memory: nothing is saved and nothing syncs. */
const DEMO = new URLSearchParams(location.search).has('demo');

function demoState() {
  const s = defaultState();
  const [push, pull, legs] = s.routines;
  s.plan = [push.id, pull.id, legs.id, 'rest', push.id, pull.id, 'rest']; // Mon..Sun
  s.trackers = [
    { id: 'bw', name: 'Body weight', unit: 'lb', entries: [] },
    { id: 'water', name: 'Water', unit: 'cups', entries: [] },
    { id: 'sleep', name: 'Sleep', unit: 'hrs', entries: [] }
  ];

  // starting weights per exercise (lb), added to as the weeks go by
  const base = {
    'Bench Press': 155, 'Overhead Press': 95, 'Incline Dumbbell Press': 50, 'Lateral Raise': 20, 'Tricep Pushdown': 50,
    'Deadlift': 245, 'Pull Up': 0, 'Barbell Row': 135, 'Dumbbell Curl': 30,
    'Squat': 205, 'Romanian Deadlift': 155, 'Leg Press': 270, 'Lying Leg Curl': 80, 'Standing Calf Raise': 120
  };
  const step = { 'Bench Press': 5, 'Overhead Press': 2.5, 'Deadlift': 10, 'Squat': 10, 'Barbell Row': 5, 'Leg Press': 20, 'Romanian Deadlift': 5 };

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = 56;
  let session = 0;
  for (let i = days; i >= 1; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const plan = s.plan[(d.getDay() + 6) % 7];
    // body weight most mornings, slowly trending down
    if (i % 3 !== 1) s.trackers[0].entries.push({ id: `bw${i}`, t: +d + 7 * 3600e3, v: Math.round((186 - (days - i) * 0.09 + Math.sin(i) * 0.6) * 10) / 10 });
    s.trackers[1].entries.push({ id: `wa${i}`, t: +d + 20 * 3600e3, v: 6 + ((i * 7) % 5) });
    s.trackers[2].entries.push({ id: `sl${i}`, t: +d + 6 * 3600e3, v: Math.round((6.6 + ((i * 3) % 7) * 0.25) * 10) / 10 });
    if (!plan || plan === 'rest') continue;
    if (i === 12) continue; // one honest missed day
    const r = s.routines.find(x => x.id === plan);
    const week = Math.floor((days - i) / 7);
    const start = +d + (17 + (i % 3)) * 3600e3 + (i % 4) * 600e3;
    const w = {
      id: `demo${i}`, name: r.name, routineId: r.id, notes: '', start,
      end: start + (52 + (i % 5) * 6) * 60e3,
      exercises: r.exercises.map(e => {
        const top = base[e.name] + Math.floor(week / (step[e.name] ? 1 : 2)) * (step[e.name] || 2.5);
        const reps = parseInt(e.reps, 10);
        return {
          name: e.name, target: e.reps, rest: e.rest, notes: '',
          sets: Array.from({ length: e.sets }, (_, k) => ({ weight: top, reps: String(Math.max(1, reps + (k === e.sets - 1 ? -1 : 0) + (session % 3 === 0 ? 1 : 0))) }))
        };
      })
    };
    w.prs = session > 3 && week > 0 && (i % 7 === 1 || i % 7 === 2) ? [`${r.exercises[0].name} ${base[r.exercises[0].name] + week * (step[r.exercises[0].name] || 2.5)} lb`] : [];
    s.workouts.unshift(w);
    session++;
  }
  if (new URLSearchParams(location.search).has('live')) {
    const r = push, last = s.workouts.find(w => w.routineId === r.id);
    s.active = {
      id: 'live', name: r.name, routineId: r.id, notes: '', start: Date.now() - 23 * 60e3,
      exercises: r.exercises.map((e, x) => ({
        name: e.name, target: e.reps, rest: e.rest, notes: '',
        sets: Array.from({ length: e.sets }, (_, k) => {
          const prev = last.exercises[x].sets[k] || last.exercises[x].sets[0];
          const done = x === 0 || (x === 1 && k < 1);
          return { weight: done ? prev.weight + (x === 0 ? 5 : 0) : '', reps: done ? prev.reps : '', done };
        })
      }))
    };
  }
  return s;
}
