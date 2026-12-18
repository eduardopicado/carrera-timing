# Pit Wall

A lap timer for a Carrera GO!!! slot car track that runs in Safari on an iPhone or iPad. It needs no app install and no extra hardware.

- **Mic · 1 car.** Put the phone beside the lap counter. Each time the car passes, the app hears it and records the lap.
- **Camera · 2 cars.** Prop the phone above the start line looking down. Draw a box over each lane, and each car is timed in its own lane.

It shows the running lap, last, best and average lap, and a lap list. The fastest lap is purple, a lane's own best is green, and a lap slower than the one before is yellow. Race mode (5–30 laps) shows the finishing order and total time. In camera mode a voice calls the race: a new lead, the last lap, who wins. It can also call out lap times, share the session as text, and keep the screen awake.

## Using it

1. Open **https://eduardopicado.github.io/carrera-timing/** in Safari. Safari only allows the mic and camera on https pages. Use Share › Add to Home Screen to get an app icon.
2. **Mic:** place the phone within about 20 cm of the lap counter and press **Start**. The first time the car passes starts lap 1.
3. **Camera:** turn on the camera and tap **Draw lane 1 box**. Drag a narrow box across lane 1 just past the line, then do the same for lane 2. Press **Start**. The number on each box shows how much the picture is changing, and it should jump when a car goes through. It says "parked" while a car sits stopped in its box.

If laps are missed or extra laps appear, use **Settings**:

| Setting | Missed laps | Extra laps |
|---|---|---|
| Mic trigger (dB) | lower it | raise it |
| Camera trigger | lower it | raise it |
| Shortest possible lap | lower it (keep it below your fastest lap) | raise it |

**Check a recording** runs the mic detector over a Voice Memos recording, so you can test settings without the track running.

## Race start

Settings › Race start: **3, 2, 1, GO** (default), **start lights** (five red lights, then a random wait before they go out), or straight away. Each step beeps. A car that crosses its line before GO gets a "jump start" mark and that crossing doesn't count. With a start signal, race totals run from GO.

## Finding the lanes automatically

In camera mode, **Find lanes automatically** looks for the steel rails in the picture: four long bright parallel lines, two either side of each lane's slot. It places a box across each lane on the START/FINISH checks, instantly (`TrackFinder` in `lanes.js`, tested by `test/trackfinder.test.js`). Lane 1 is the top (or left) one; **Swap lanes** swaps them.

If it can't see the rails clearly, or you press **Find by driving past**, it learns the empty track and asks you to drive each car past once. It follows the moving car, fits a line through its path and puts a box across it (`LaneFinder`, tested by `test/finder.test.js`).

Boxes can always be drawn by hand. The preview grows to most of the screen while you set boxes up.

## Second screen

Time on one device and show the laps big on another: the iPhone over the track, say, and the iPad beside it. Each device still works fully on its own.

- On the timing device: **Second screen › Send laps to another screen** shows a code like `K7P-X2Q`.
- On the other device: **Second screen**, enter the code, **Show laps from another device**. It hides its own timing controls and shows the board, with its own lap sounds, flash and countdown. **Stop** makes it a timer again.

The timing device sends the whole board (lap times, running clocks, race state) whenever it changes, through a free public MQTT relay (HiveMQ's, with EMQX's as a fallback), retained so a screen that connects late catches up at once. Only lap data and the code are sent. Both devices need internet.

Each device opens one connection at a time. The panel, and the pill at the top, say where the link is:

| State | Means |
|---|---|
| Connecting | reaching the relay. **Cancel** stops it. |
| Waiting | connected, the other device isn't there yet |
| Live | laps are flowing (the pill turns green) |
| Ended | on the screen: the timing device pressed Stop. Its last laps stay on the board, and it goes live again if the timer sends again. |
| Reconnecting | the network dropped. It reconnects on its own. |

**Stop** tells the other device at once: the screen shows Ended, and the timer goes back to waiting for a screen. If the other device simply disappears, it shows as gone after 12 s. The states and their allowed changes are in `link.js` (tested by `test/link.test.js`).

## Lap alerts

So you can tell how a lap went without looking away from the track, each lap gets a sound and a full-screen flash:

| Lap | Sound | Flash |
|---|---|---|
| Session best | three rising notes | purple |
| Faster than the lap before | two rising notes | green |
| Slower than the lap before | two falling notes | yellow |
| First lap | one note | white |

Settings › Lap alerts sets each one to every lap, session best only, or off; **Try them** plays all three. The sounds are pure tones between 587 Hz and 1175 Hz, below the 2 kHz the mic detector listens to, so the phone doesn't time its own beeps (`test/cues.test.js` mixes them into the sample recording at full volume and checks the laps are unchanged). Not yet tried on a real iPhone: in mic mode iOS may play them more quietly while the microphone is in use. The flash doesn't depend on that.

## Race callouts

In camera mode a voice calls the moments that matter, so you hear the race without looking away from the track. Settings › Race callouts: **Key moments** (default), **Chatty** or **Off**.

| Line | When | Level |
|---|---|---|
| "Lane 2 wins!", "Lane 1 second, 0.8 seconds back." | each lane finishes a race; "by a whisker" under 0.1 s | key |
| "Jump start, Lane 1!" | a car crosses before GO | key |
| "Lane 2 takes the lead!" | race: the other lane is now in front, from lap 2 on | key |
| "Last lap! Lane 1 leads." | race: the leader starts its last lap | key |
| "Lane 1 is off!" | no crossing for twice its usual lap (4 s at least) | key |
| "New track record! Lane 1, 2.28." | a lap under the layout's track record | key |
| "Best lap, Lane 2, 2.31." | a new best lap of the session | key |
| "Lane 2 is closing in!" | race: the chaser gets within 0.5 s at the line | chatty |
| "Lane 1 is on a charge." | three laps in a row, each quicker | chatty |
| "Five laps to go." | race of 10 laps or more | chatty |
| "Lane 1 is going again." | a car that was off crosses the line | chatty |

Who leads is who has crossed the line more times, or on equal crossings, who got there first: all a lap timer can know. With the start set to straight away, each lane's race time runs from its own first crossing, so the first lane home is only called the winner once the other can't beat its time.

One line at a time: a more important line cuts in on a less important one, never the other way round. A callout takes the place of that lap's time when **Call out each lap time** is on. With a second screen showing the laps, the screen does the talking and the timing phone keeps quiet. Callouts are off in mic mode for now, because the phone could time its own voice as a lap. Which moments get a line, and the voice's turn-taking, are in `callouts.js` (tested by `test/callouts.test.js`).

## Track layouts

A Carrera GO!!! set builds more than one track. Give each one a layout, and the app keeps the right setup for it:

- **Add a layout** (Settings, at the top) starts from the setup you have, since the phone often stays where it was, and picks it. Give it a name there, like Oval or Figure 8.
- **Layout**, above the board, switches between them. Each layout has its own camera boxes, mic and camera triggers and shortest lap, so set those up once per layout. Switching clears the board (it asks first when there are laps), because laps from one layout don't compare with another.
- **Track record:** each layout keeps its fastest lap ever, with the lane and day, shown next to the picker. Only live timing sets it, by mic or camera, never a checked recording. A layout's first session sets it without fuss; after that, a lap under it gets "New track record!" and a **Track record** flash. **Clear record** starts it again (and clears the board, so its laps don't set it straight back).
- A second screen shows the timing phone's layout and record, and Share names the layout and its record.

Up to 6 layouts. The layout rules (switching, adding, deleting, records) are in `layouts.js` (tested by `test/layouts.test.js`).

## Share session

**Share** (next to Reset, and **Share session** on a second screen) sends the session as text through the share sheet, or copies it where there is no share sheet. The text says what it is (a Carrera GO!!! race timed with Pit Wall), when, the race length, how it was timed, the session best, and for each lane its place, total, best, average, slowest, every lap and any jump start. Paste it into the Claude app for race commentary or a look at your consistency, or send it to whoever you raced. The text is built by `share.js` (tested by `test/share.test.js`).

## How the mic detection works

Measured on `samples/13-laps.m4a` (13 laps, about 2.5 s each), a pass sounds the same every lap. The motor swells for about 250 ms as the car approaches, and a cluster of clicks comes as it trips the counter. Then the level falls away sharply within about 100 ms. The clicks inside the cluster vary from lap to lap, so timing from the loudest click makes lap times jump by up to 0.2 s. The drop-off after the clicks lands at the same point every lap, so `detector.js` uses it as the timing mark:

1. High-pass at 2 kHz, then measure loudness in 2 ms steps, smoothed over 20 ms.
2. Background = median loudness over the last 2 s.
3. A pass starts when the level is `rise` dB over the background (12 by default). The lap is stamped when the level falls `drop` dB (12) below the pass's peak.
4. Nothing counts for `minLap` seconds after a lap, except a much louder pass, which replaces it.
5. Passes only count while the car is running: the 2 s background must be 10 dB above the quietest the room has been (the car stopped). Blipping the throttle with the car standing still swells and drops just like a pass, but the background stays at the quiet-room level, so it is ignored. The meter shows "car running" or "car stopped". The car has to run for about a second before passes count, so the first crossing after pulling away from a standstill may not be counted.

On the sample this finds every pass after the first (12 laps) with no extras, for any trigger from 6 to 14 dB, at both 44.1 and 48 kHz. Lap times match the offline analysis to within 0.02 s. `test/blips.test.js` pastes blips and held throttle into the stopped-car silence from the same recording and checks that none count.

The detector runs in an AudioWorklet, with a main-thread fallback for older Safari. The mic is opened with echo cancellation, noise suppression and auto-gain turned off, so iOS doesn't filter out the clicks.

## How the camera detection works

`lanes.js` keeps a slowly updated picture of the empty track inside each box. Each frame is scored by how much its colours differ from that picture, with each colour channel's average subtracted so auto-exposure and shadows don't count as cars. Colour matters: a red car can be exactly as bright as grey track. A lap is the first frame over the trigger, and timing is accurate to one camera frame (about 17 ms at 60 fps).

Each box is a small state machine: empty, occupied (a car is going through), parked (something has stayed more than 3 s) and leaving. A car is counted once per visit: when it enters the box, or, if it was already sitting there when you pressed Start, when it drives off. So a car waiting on the grid with its nose in the box starts lap 1 as it goes at GO (or gets a jump start if it goes early), and a car that stops in its box mid-race isn't counted again when it drives off. If something that isn't a car changes the picture for good (a lamp comes on, the phone gets nudged), that change counts as one crossing and the next pass during the following 3 s is missed, then the box carries on with the new picture. `test/lanes.test.js` covers each of these.

## Files

- `index.html`: the app (UI, mic and camera handling)
- `wiring.html`: wiring drawing for the planned magnet sensors (draft)
- `detector.js`: mic pass detector
- `lanes.js`: camera lane watcher
- `cues.js`: lap sounds
- `session.js`: the race session's states and allowed transitions (idle, arming, countdown, racing, stopped, reviewing, mirroring)
- `link.js`: the second-screen link's states and allowed transitions (idle, connecting, waiting, live, ended, reconnecting)
- `callouts.js`: race callouts: which moments get a line, and the voice's turn-taking
- `share.js`: the session as text, for Share
- `layouts.js`: track layouts: each one's setup and track record
- `samples/13-laps.m4a`: the reference recording
- `test/`: detector tests

## Deploying

`.github/workflows/pages.yml` runs the tests on every pull request. On every push to `main` it runs them again and publishes the app to GitHub Pages: every `.html`, `.js` and `.png` file at the top level, the manifest and `samples/`. One-time setup: in Settings › Pages, set **Source** to **GitHub Actions**.

## Tests

```sh
ffmpeg -i samples/13-laps.m4a -ac 1 -ar 48000 -f f32le /tmp/laps.f32
node test/detector.test.js /tmp/laps.f32 48000
node test/blips.test.js /tmp/laps.f32 48000
node test/cues.test.js /tmp/laps.f32 48000
node test/lanes.test.js
node test/finder.test.js
node test/trackfinder.test.js
node test/session.test.js
node test/link.test.js
node test/callouts.test.js
node test/share.test.js
node test/layouts.test.js
node test/site.test.js   # every file the pages load is in the deploy
```

CI runs each one through `bash test/run.sh test/<name>.test.js [args]`, which prints the test's name first and stops it after 90 s (`LIMIT=…` to change), printing where it was and on what machine (`test/watchdog.js`). A hang then fails in about a minute and a half and says where, instead of silently using up the job's 10 minutes.
