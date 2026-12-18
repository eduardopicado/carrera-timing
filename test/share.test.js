// Share session (share.js): the race as text for the share sheet or the clipboard.
//   node test/share.test.js
const path = require('path');
const { sessionText, shareTime } = require(path.join(__dirname, '..', 'share.js'));

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
const lane = (laps, o = {}) => Object.assign({ laps, finished: false, total: null, jump: false }, o);

// A two-lane race, both home.
{
  const a = [2.61, 2.55, 2.48, 2.52, 2.5], b = [2.7, 2.44, 2.46, 2.45, 2.47];
  const text = sessionText({ when: 'Sun 6 Dec 2026, 15:42', n: 2, race: 5, how: 'camera', fromGo: true,
    lanes: [lane(a, { finished: true, total: 12.96 }), lane(b, { finished: true, total: 12.62, jump: true })] });
  console.log(text.split('\n').map((l) => '   | ' + l).join('\n'));
  const lines = text.split('\n');
  check(/Carrera GO!!!/.test(lines[0]) && /race/.test(lines[0]) && /Pit Wall/.test(lines[0]), 'says what it is: a Carrera GO!!! race timed with Pit Wall');
  check(lines[1] === 'Sun 6 Dec 2026, 15:42 · 5-lap race · two lanes · timed by camera', `when and how: "${lines[1]}"`);
  check(text.includes('Session best: 2.44 s, Lane 2, lap 2.'), 'the session best, with its lane and lap');
  check(text.includes('Lane 2: 1st, 5 laps in 12.62 s from GO') && text.includes('Lane 1: 2nd, 0.34 s behind, 5 laps in 12.96 s from GO'), 'places from the race times, with the gap');
  check(text.indexOf('Lane 1:') < text.indexOf('Lane 2:'), 'lanes in lane order');
  check(text.includes('Laps: 2.61, 2.55, 2.48, 2.52, 2.50') && text.includes('Laps: 2.70, 2.44, 2.46, 2.45, 2.47'), 'every lap of each lane');
  check(text.includes('Best 2.48 s (lap 3) · average 2.53 s · slowest 2.61 s'), 'best, average and slowest');
  check(/Lane 2[^]*Jump start/.test(text) && !/Lane 1[^]*Jump start[^]*Lane 2/.test(text), 'the jump start, under the lane that made it');
}

// A race one lane didn't finish.
{
  const text = sessionText({ when: 'x', n: 2, race: 10, how: 'camera', fromGo: true,
    lanes: [lane([2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5], { finished: true, total: 25.2 }), lane([2.6, 2.6, 2.6, 9.8])] });
  check(text.includes('Lane 1: 1st, 10 laps in 25.20 s') && text.includes('Lane 2: did not finish, 4 of 10 laps'), 'a lane that stopped: did not finish, and how far it got');
}

// Practice, one car, by microphone, a long session.
{
  const laps = Array.from({ length: 30 }, (_, k) => 2.4 + (k % 5) / 10);
  const text = sessionText({ when: 'Mon 7 Dec 2026, 09:05', n: 1, race: 0, how: 'microphone', fromGo: false, lanes: [lane(laps)] });
  check(/practice session/.test(text.split('\n')[0]) && text.includes('practice · one car · timed by microphone'), 'practice, one car');
  check(text.includes('Car: 30 laps, 1:18.00 on track'), `laps and time on track (${text.split('\n').find((l) => l.startsWith('Car'))})`);
  check(!/Session best:|Lane/.test(text), 'one car: no lane names and no session-best line (it is the car\'s best)');
}

// The layout and its track record.
{
  const base = { when: 'x', n: 2, race: 0, how: 'camera', lanes: [lane([2.5, 2.39]), lane([2.6])] };
  const t = sessionText(Object.assign({}, base, { layout: { name: 'Figure 8', record: { t: 2.39, who: 'Lane 1', when: '18 Dec 2026' }, fresh: true } }));
  console.log(t.split('\n').slice(0, 4).map((l) => '   | ' + l).join('\n'));
  check(t.split('\n')[0] === 'Lap times from my Carrera GO!!! slot car practice session on the "Figure 8" layout, timed with Pit Wall.', 'says which layout');
  check(t.includes('Track record on this layout: 2.39 s, Lane 1, 18 Dec 2026, set in this session.'), 'and its track record, set in this session');
  const old = sessionText(Object.assign({}, base, { layout: { name: 'Oval', record: { t: 2.31, who: 'Car', when: '2 Dec 2026' }, fresh: false } }));
  check(old.includes('Track record on this layout: 2.31 s, Car, 2 Dec 2026.'), 'an older record');
  const none = sessionText(Object.assign({}, base, { layout: { name: 'Oval', record: null } }));
  check(/"Oval" layout/.test(none) && !/Track record/.test(none), 'no record yet: no record line');
  check(!/layout/.test(sessionText(base)), 'no layout given: as before');
  const only = sessionText(Object.assign({}, base, { layout: { name: null, record: { t: 2.31, who: 'Car', when: '2 Dec 2026' }, fresh: false } }));
  check(only.split('\n')[0] === 'Lap times from my Carrera GO!!! slot car practice session, timed with Pit Wall.' && only.includes('\nTrack record: 2.31 s, Car, 2 Dec 2026.'),
    'only the one unnamed layout: no layout name, just "Track record"');
}

// Nothing to share yet; times.
{
  const text = sessionText({ when: 'x', n: 1, race: 0, how: null, lanes: [lane([])] });
  check(text.includes('Car: 0 laps') && !text.includes('Laps:'), 'no laps: says so, no empty list');
  check(shareTime(2.5) === '2.50' && shareTime(65.3) === '1:05.30' && shareTime(null) === '–', 'times as on the board');
}

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
