/*
 * Race callouts: a voice calls the moments that matter, so the driver hears
 * how the race is going without looking away from the track.
 *
 *   rank  line       when
 *   5     finish     a lane crosses the line on its last lap: who wins, and by how much
 *   4     jump       a car crosses its line before GO
 *   3     lead       race, two lanes: the other lane is now in front (from lap 2 on)
 *   3     lastLap    race: the leader starts its last lap. Once per race.
 *   3     off        a car hasn't crossed for twice its usual lap (at least 4 s). Once per stop.
 *                      Both at once: "Both cars are off!"
 *   2     record     a lap faster than the layout's track record (board.record), with the time
 *   2     best       a new best lap of the session, with the time
 *   2     closing    chatty, race, two lanes: the chaser gets within 0.5 s at the line
 *   1     charge     chatty: three laps in a row each quicker than the one before
 *   1     toGo       chatty, race of 10 laps or more: the leader has five laps to go
 *   1     back       chatty: a car that was called off crosses the line again
 *   0     lap        the plain lap time ("Call out each lap time"), spoken by the app
 *
 * Who leads: the lane that has crossed its line more times; on equal
 * crossings, the one that got there first. That's all a lap timer can know.
 *
 * One crossing gives at most one line, the highest ranked. CalloutVoice then
 * decides whether it's spoken: one line at a time, a higher rank cuts in on a
 * lower one, a line never cuts in on an equal or higher one, and rank 1 lines
 * keep 3 s clear of the last callout. Finish and jump-start lines are about
 * one lane each and come close together, so they queue behind each other
 * instead: "Lane 2 wins!" then "Lane 1 second, 0.3 seconds back."
 *
 * The app only turns callouts on in camera mode (and on a screen showing a
 * camera-mode timer). In mic mode the phone could time its own voice as a lap.
 *
 * A board, as RaceCaller reads it:
 *   { n: 1 | 2, race: laps (0 = practice), now: seconds, fromGo: totals share GO as zero,
 *     from: when timing last (re)started (check only),
 *     record: the layout's track record before this lap, s | null,
 *     lanes: [{ passes: [s, …], laps: [s, …], finished: bool, total: s | null }] }
 */
const CALLOUT_RANK = { finish: 5, jump: 4, lead: 3, lastLap: 3, off: 3, record: 2, best: 2, closing: 2, charge: 1, toGo: 1, back: 1 };
const CALLOUT_LEVELS = {
  off: [],
  key: ['finish', 'jump', 'lead', 'lastLap', 'off', 'record', 'best'],
  all: ['finish', 'jump', 'lead', 'lastLap', 'off', 'record', 'best', 'closing', 'charge', 'toGo', 'back'],
};
const CLOSE_GAP = 0.5;      // closing in: within this many seconds at the line…
const OFF_MIN = 4;          // a car is off after max(2 × its median lap, this) without crossing
const OFF_FIRST = 8;        // …or this long, if it hasn't done a lap yet

// Each line has a few wordings, taken in turn so the same moment doesn't
// always sound the same. {L} is "Lane 2" (or "The car"), {l} the same mid-sentence.
const CALLOUT_WORDS = {
  win: { two: ['{L} wins!', '{L} takes the win!', 'And {L} wins it!'] },
  winBy: { two: ['{L} wins, by {m}!', '{L} takes it, by {m}!'] },
  second: { two: ['{L} second, {m} back.', '{L} home in second, {m} back.'] },
  secondClose: { two: ['{L} second, by a whisker!', '{L} second, a hair behind!'] },
  home: { two: ['{L} is home, {total}.', '{L} finishes in {total}.'] },
  solo: { one: ['Finished! {laps} laps in {total}.', 'That\'s the flag. {laps} laps, {total}.'] },
  jump: { two: ['Jump start, {l}!', '{L}, jump start!'], one: ['Jump start!', 'Jump start! Wait for GO.'] },
  lead: { two: ['{L} takes the lead!', '{L} goes ahead!', '{L} into the lead!'] },
  lastLap: { two: ['Last lap! {L} leads.', 'Last lap, {l} in front.'], one: ['Last lap!', 'Last lap, bring it home.'] },
  lastLapLead: { two: ['Last lap, and {l} takes the lead!', 'Last lap! {L} goes ahead!'] },
  off: { two: ['{L} is off!', '{L} has stopped!', 'Car off in {l}!'], one: ['The car is off!', 'The car has stopped!'] },
  offBoth: { two: ['Both cars are off!', 'Both cars have stopped!'] },
  record: { two: ['New track record! {L}, {time}.', 'Track record for {l}! {time}.'], one: ['New track record! {time}.', 'Track record! {time}.'] },
  best: { two: ['Best lap, {l}, {time}.', '{L}, session best, {time}.', 'Fastest yet, {l}, {time}.'], one: ['Best lap, {time}.', 'Session best, {time}.', 'Fastest yet, {time}.'] },
  closing: { two: ['{L} is closing in!', '{L} is right behind!'] },
  charge: { two: ['{L} is on a charge.', '{L} keeps getting quicker.'], one: ['On a charge.', 'Quicker every lap.'] },
  toGo: { two: ['Five laps to go.', 'Five to go.'], one: ['Five laps to go.', 'Five to go.'] },
  back: { two: ['{L} is going again.', '{L} is back on.'], one: ['Back on track.', 'Going again.'] },
};

/** A time the voice reads well: "2.31", "25.3 seconds", "1 minute 4.2 seconds". */
function spokenTime(s, unit) {
  if (s >= 60) { const m = Math.floor(s / 60); return m + (m === 1 ? ' minute ' : ' minutes ') + (s - m * 60).toFixed(1) + ' seconds'; }
  if (!unit) return s.toFixed(2);
  const v = +s.toFixed(s < 1 ? 2 : 1);
  return v + (v === 1 ? ' second' : ' seconds');
}
function median(a) {
  const b = a.slice().sort((x, y) => x - y), k = b.length >> 1;
  return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2;
}
/** Which lane leads, or null before anyone has crossed. counts: crossings to look at per lane. */
function raceLeader(board, counts) {
  const c = counts || board.lanes.map((l) => l.passes.length);
  if (board.n !== 2) return c[0] ? 0 : null;
  if (c[0] !== c[1]) return c[0] > c[1] ? 0 : 1;
  if (!c[0]) return null;
  return board.lanes[0].passes[c[0] - 1] <= board.lanes[1].passes[c[1] - 1] ? 0 : 1;
}

class RaceCaller {
  constructor(level) { this.level = level || 'key'; this.reset(); }
  /** A new race: forget what has been said. */
  reset() { this.turns = {}; this.lastLapSaid = false; this.toGoSaid = false; this.off = [false, false]; this.winner = null; }
  wants(type) { return (CALLOUT_LEVELS[this.level] || []).indexOf(type) >= 0; }

  _line(board, type, words, i, vars) {
    if (!this.wants(type)) return null;
    const set = CALLOUT_WORDS[words || type], list = set[board.n === 2 ? 'two' : 'one'] || set.one || set.two;
    const k = (this.turns[words || type] = (this.turns[words || type] || 0) + 1) - 1;
    const name = board.n === 2 ? 'Lane ' + (i + 1) : 'The car';
    const v = Object.assign({ L: name, l: board.n === 2 ? name : 'the car' }, vars);
    return { type, rank: CALLOUT_RANK[type], lane: i, queue: type === 'finish' || type === 'jump', text: list[k % list.length].replace(/\{(\w+)\}/g, (_, x) => v[x]) };
  }
  _top(lines) {
    return lines.filter(Boolean).sort((a, b) => b.rank - a.rank)[0] || null;
  }

  /** Lane i has just finished a lap (the board already has it). Returns the line to speak, or null. */
  lap(board, i) {
    const L = board.lanes, lane = L[i], two = board.n === 2;
    if (!lane || !lane.laps.length) return null;
    const laps = lane.laps, n = laps.length, last = laps[n - 1], lines = [];
    if (this.off[i]) { this.off[i] = false; lines.push(this._line(board, 'back', null, i)); }

    if (lane.finished) {
      const m = (d) => (d < 0.1 ? null : spokenTime(d, true));
      if (!two) lines.push(this._line(board, 'finish', 'solo', i, { laps: n, total: spokenTime(lane.total, true) }));
      else {
        const j = 1 - i, o = L[j];
        if (!o.finished) {
          // First home. With no GO, each lane's time runs from its own first crossing,
          // so the other can still win unless it has already been out longer.
          const decided = board.fromGo || !o.passes.length || board.now - o.passes[0] >= lane.total;
          if (decided) { this.winner = i; lines.push(this._line(board, 'finish', 'win', i)); }
          else lines.push(this._line(board, 'finish', 'home', i, { total: spokenTime(lane.total, true) }));
        } else if (this.winner === j) {
          const d = m(lane.total - o.total);
          lines.push(this._line(board, 'finish', d ? 'second' : 'secondClose', i, { m: d }));
        } else {
          const w = lane.total <= o.total ? i : j, d = m(Math.abs(lane.total - o.total));
          this.winner = w;
          lines.push(this._line(board, 'finish', d ? 'winBy' : 'win', w, { m: d }));
        }
      }
      return this._top(lines);
    }

    let prevBest = Infinity;
    L.slice(0, board.n).forEach((x, k) => x.laps.forEach((t, q) => { if (!(k === i && q === n - 1)) prevBest = Math.min(prevBest, t); }));
    // A track record is a session best too; it's said instead.
    if (board.record != null && last < board.record) lines.push(this._line(board, 'record', null, i, { time: spokenTime(last) }));
    else if (isFinite(prevBest) && last < prevBest) lines.push(this._line(board, 'best', null, i, { time: spokenTime(last) }));

    if (board.race > 0) {
      const now = raceLeader(board);
      let changed = false;
      if (two && L[0].passes.length >= 2 && L[1].passes.length >= 2) {
        const before = raceLeader(board, L.map((x, k) => x.passes.length - (k === i ? 1 : 0)));
        changed = before != null && before !== now && now === i;
      }
      if (now === i && n === board.race - 1 && !this.lastLapSaid) {
        this.lastLapSaid = true;
        lines.push(this._line(board, 'lastLap', changed ? 'lastLapLead' : null, i));
        changed = false;
      }
      if (changed) lines.push(this._line(board, 'lead', null, i));
      if (now === i && board.race >= 10 && n === board.race - 5 && !this.toGoSaid) { this.toGoSaid = true; lines.push(this._line(board, 'toGo', null, i)); }
      if (two && now !== i) {
        const o = L[1 - i], p = lane.passes.length;
        if (o.passes.length === p && p >= 2) {
          const gap = lane.passes[p - 1] - o.passes[p - 1], was = lane.passes[p - 2] - o.passes[p - 2];
          if (gap <= CLOSE_GAP && was > CLOSE_GAP) lines.push(this._line(board, 'closing', null, i));
        }
      }
    }

    let k = 0;
    while (n - 2 - k >= 0 && laps[n - 1 - k] < laps[n - 2 - k]) k++;
    if (k === 3) lines.push(this._line(board, 'charge', null, i));
    return this._top(lines);
  }

  /**
   * Every so often while racing: a car that has stopped. Returns a line, or
   * null. The app asks only while the voice is free, so a second car that
   * stops a moment later is called once the first line has been said.
   */
  check(board) {
    const off = [];
    board.lanes.slice(0, board.n).forEach((lane, i) => {
      if (lane.finished || !lane.passes.length || this.off[i]) return;
      const limit = lane.laps.length ? Math.max(2 * median(lane.laps), OFF_MIN) : OFF_FIRST;
      const last = Math.max(lane.passes[lane.passes.length - 1], board.from == null ? -Infinity : board.from);
      if (board.now - last > limit) off.push(i);
    });
    if (!off.length || !this.wants('off')) return null;
    off.forEach((i) => { this.off[i] = true; });
    return this._line(board, 'off', off.length === 2 ? 'offBoth' : null, off[0]);
  }

  /** Lane i crossed before GO. */
  jump(board, i) { return this._line(board, 'jump', null, i); }
}

/**
 * One line at a time. out: { speak(text, done), cancel() }; t: seconds, any clock.
 * Lines are timed out by length as well as by done(), as Safari doesn't
 * always report the end of an utterance.
 */
class CalloutVoice {
  constructor(out, gap) { this.out = out; this.gap = gap == null ? 3 : gap; this.until = -Infinity; this.rank = 0; this.lastCallout = -Infinity; this.turn = 0; }
  busy(t) { return t < this.until; }
  /**
   * Speaks text unless something as important is still being said; with
   * queue, a line of the same rank waits its turn instead. Returns whether it
   * was spoken (or queued).
   */
  say(text, rank, t, queue) {
    const busy = this.busy(t), after = busy && queue && rank === this.rank;
    if (busy && this.rank > 0 && rank <= this.rank && !after) return false;
    if (rank === 1 && t - this.lastCallout < this.gap) return false;
    const turn = ++this.turn;
    this.rank = rank;
    this.until = (after ? this.until : t) + 0.4 + text.split(/\s+/).length * 0.32;
    if (rank > 0) this.lastCallout = t;
    try {
      if (!after) this.out.cancel();
      this.out.speak(text, () => { if (turn === this.turn) this.until = -Infinity; });
    } catch (e) { this.until = -Infinity; return false; }
    return true;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { RaceCaller, CalloutVoice, CALLOUT_RANK, CALLOUT_LEVELS, CALLOUT_WORDS, raceLeader, spokenTime };
