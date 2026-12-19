/*
 * Share session: the race as plain text, for the share sheet or the
 * clipboard. Written to make sense pasted into a chat with Claude (or a
 * friend) with no other context: what was timed, how, and every lap.
 *
 * A board, as sessionText reads it:
 *   { when: 'Sat 6 Dec 2026, 15:42', n: 1 | 2, race: laps (0 = practice),
 *     how: 'camera' | 'microphone' | 'recording' | null, fromGo: totals run from GO,
 *     layout: { name: null while there's only the one unnamed layout,
 *               record: { t, who, when } | null, fresh: set in this session } | null,
 *     lanes: [{ laps: [s, …], finished: bool, total: s | null, jump: bool }] }
 */
function shareTime(s) {
  if (s == null || !isFinite(s)) return '–';
  return s >= 60 ? Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0') : s.toFixed(2);
}

/** With its unit: "2.50 s", but "1:18.00" (the colon says it). */
const shareSecs = (s) => shareTime(s) + (s >= 60 ? '' : ' s');

function sessionText(board) {
  const two = board.n === 2, lanes = board.lanes.slice(0, board.n);
  const name = (i) => (two ? 'Lane ' + (i + 1) : 'Car');
  const finishers = lanes.map((l, i) => i).filter((i) => lanes[i].finished).sort((a, b) => lanes[a].total - lanes[b].total);
  const lay = board.layout;
  const out = ['Lap times from my Carrera GO!!! slot car ' + (board.race ? 'race' : 'practice session') + (lay && lay.name ? ' on the "' + lay.name + '" layout' : '') + ', timed with Pit Wall.'];
  const about = [board.when, board.race ? board.race + '-lap race' : 'practice', two ? 'two lanes' : 'one car'];
  if (board.how) about.push(board.how === 'recording' ? 'timed from a recording' : 'timed by ' + board.how);
  out.push(about.filter(Boolean).join(' · '));

  let best = null;
  lanes.forEach((l, i) => l.laps.forEach((t, k) => { if (!best || t < best.t) best = { t, i, k }; }));
  if (two && best) out.push('Session best: ' + shareSecs(best.t) + ', ' + name(best.i) + ', lap ' + (best.k + 1) + '.');
  if (lay && lay.record) {
    const r = lay.record;
    out.push((lay.name ? 'Track record on this layout: ' : 'Track record: ') + shareSecs(r.t) + [r.who, r.when].filter(Boolean).map((x) => ', ' + x).join('') + (lay.fresh ? ', set in this session.' : '.'));
  }

  lanes.forEach((l, i) => {
    out.push('');
    const laps = l.laps, n = laps.length;
    let head = name(i);
    if (board.race && l.finished) {
      const pos = finishers.indexOf(i);
      const first = lanes[finishers[0]];
      head += two ? (pos === 0 ? ': 1st' : ': 2nd, ' + shareSecs(l.total - first.total) + ' behind') : ': finished';
      head += ', ' + n + ' laps in ' + shareSecs(l.total) + (board.fromGo ? ' from GO' : '');
    } else if (board.race) head += ': did not finish, ' + n + ' of ' + board.race + ' laps';
    else head += ': ' + n + (n === 1 ? ' lap' : ' laps') + (n ? ', ' + shareSecs(laps.reduce((a, b) => a + b, 0)) + ' on track' : '');
    out.push(head);
    if (n) {
      const b = Math.min.apply(null, laps), avg = laps.reduce((a, c) => a + c, 0) / n;
      out.push('Best ' + shareSecs(b) + ' (lap ' + (laps.indexOf(b) + 1) + ') · average ' + shareSecs(avg) + ' · slowest ' + shareSecs(Math.max.apply(null, laps)));
      out.push('Laps: ' + laps.map(shareTime).join(', '));
    }
    if (l.jump) out.push('Jump start: crossed the line before GO.');
  });
  return out.join('\n');
}

if (typeof module !== 'undefined' && module.exports) module.exports = { sessionText, shareTime };
