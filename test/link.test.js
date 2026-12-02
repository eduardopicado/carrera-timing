// The second-screen link's transition table (link.js).
//   node test/link.test.js
const path = require('path');
const { LINK, LINK_TEXT, canLink } = require(path.join(__dirname, '..', 'link.js'));

let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };
const states = Object.keys(LINK);
const reach = (from, skip = []) => { const seen = new Set([from]), todo = [from]; while (todo.length) for (const t of LINK[todo.pop()]) if (!seen.has(t) && !skip.includes(t)) { seen.add(t); todo.push(t); } return seen; };

check(states.every((s) => LINK[s].every((t) => states.includes(t))), 'every transition leads to a known state');
check(states.every((s) => reach('idle').has(s)), 'every state can be reached from idle');
check(states.every((s) => s === 'idle' || canLink(s, 'idle')), 'Stop (or Cancel) works from every state');

// The bug this table exists to prevent: Send then Show opened two connections.
check(LINK.idle.length === 1 && LINK.idle[0] === 'connecting', 'a connection only opens from idle');
check(!canLink('connecting', 'connecting'), 'a second Send or Show while connecting does nothing');
check(states.every((s) => s === 'idle' || !canLink(s, 'connecting')), 'nothing opens a second connection without Stop first');

// Ended: the timing device said bye.
check(canLink('live', 'ended') && canLink('ended', 'live'), 'a screen shows Ended when the timer stops, and goes live again if it restarts');
check(!canLink('waiting', 'ended') && !canLink('connecting', 'ended'), 'only a screen that was showing laps can be Ended');

// Dropped network.
check(['waiting', 'live', 'ended'].every((s) => canLink(s, 'reconnecting')), 'a dropped network shows Reconnecting from any connected state');
check(canLink('reconnecting', 'live') && canLink('reconnecting', 'waiting'), 'after reconnecting it goes back to live or waiting');

// Every state each role can be in has words for the panel and the pill.
const sendStates = [...reach('idle', ['ended'])].filter((s) => s !== 'idle');
const showStates = [...reach('idle')].filter((s) => s !== 'idle');
check(sendStates.every((s) => LINK_TEXT.send[s] && LINK_TEXT.send[s].length === 2), `the timing device has text for ${sendStates.join(', ')}`);
check(showStates.every((s) => LINK_TEXT.show[s] && LINK_TEXT.show[s].length === 2), `the screen has text for ${showStates.join(', ')}`);

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
