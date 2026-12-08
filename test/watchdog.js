// Loaded before a test by test/run.sh (node --require). If the test is still
// running after LIMIT seconds, a watchdog thread pauses it through Node's
// inspector, prints where it is (function, file, line) and the machine, and
// stops it. A busy loop never lets Node's own diagnostic report run, so this
// is the way to see a hang that is spinning in JavaScript.
const { Worker, isMainThread } = require('worker_threads');

if (isMainThread) {
  const limit = Number(process.env.LIMIT || 90) * 1000;
  new Worker(`
    const fs = require('fs'), os = require('os'), inspector = require('inspector');
    const say = (t) => fs.writeSync(2, t + '\\n');   // the main thread is stuck, so not through process.stderr
    const machine = () => 'node ' + process.version + ', ' + os.cpus().length + ' CPUs: ' + (os.cpus()[0] || {}).model + ', ' + os.release();
    setTimeout(() => {
      say('::error::' + ${JSON.stringify(require('path').relative(process.cwd(), process.argv[1] || ''))} + ' was still running after ${limit / 1000} s. ' + machine());
      const s = new inspector.Session();
      s.connectToMainThread();
      const files = {};
      s.on('Debugger.scriptParsed', ({ params }) => { files[params.scriptId] = params.url; });
      s.on('Debugger.paused', ({ params }) => {
        const frames = params.callFrames.map((f) => [f.functionName || '(top level)', (files[f.location.scriptId] || '').replace(/^file:\\/\\//, ''), f.location.lineNumber + 1])
          .filter((f) => f[1] && !f[1].startsWith('node:'));
        say('It was here:\\n' + frames.slice(0, 12).map((f) => '  ' + f[0] + '  ' + f[1] + ':' + f[2]).join('\\n'));
        process.kill(process.pid, 'SIGKILL');
      });
      s.post('Debugger.enable', () => s.post('Debugger.pause'));
      setTimeout(() => { say('It was not running JavaScript: stuck inside Node or V8.'); process.kill(process.pid, 'SIGKILL'); }, 5000);
    }, ${limit});
  `, { eval: true }).unref();
}
