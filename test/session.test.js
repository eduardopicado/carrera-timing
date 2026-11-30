// The race session's transition table (session.js).
//   node test/session.test.js
const path = require('path');
const { SESSION, TIMING, AT_REST, canGo } = require(path.join(__dirname, '..', 'session.js'));

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
const states = Object.keys(SESSION);

check(states.every((s) => SESSION[s].every((t) => states.includes(t))), 'every transition leads to a known state');

// Every state is reachable from idle, and idle is reachable from every state.
const reach = (from) => { const seen = new Set([from]), todo = [from]; while (todo.length) for (const t of SESSION[todo.pop()]) if (!seen.has(t)) { seen.add(t); todo.push(t); } return seen; };
check(states.every((s) => reach('idle').has(s)), 'every state can be reached from idle');
check(states.every((s) => reach(s).has('idle')), 'idle can be reached from every state (nothing gets stuck)');

// The bugs this table exists to prevent.
check(!canGo('arming', 'arming'), 'a second Start while the mic is opening does nothing');
check(TIMING.every((s) => !canGo(s, 'reviewing') && !canGo(s, 'mirroring')), 'no recording check or second screen while timing');
check(!canGo('racing', 'idle') && !canGo('countdown', 'idle'), 'a race is stopped before it is reset');
check(canGo('countdown', 'stopped') && canGo('racing', 'stopped'), 'Stop works in the countdown and the race');
check(!canGo('mirroring', 'arming'), 'a screen showing another device cannot start timing');
check(canGo('arming', 'idle') && canGo('arming', 'stopped'), 'a refused microphone or camera goes back to rest');
check(AT_REST.every((s) => canGo(s, 'arming')), 'Start works from every resting state');
check(TIMING.every((s) => !AT_REST.includes(s)), 'timing and resting states do not overlap');

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
