// Every file the pages load is published. Reads the `cp … _site/` lines of the
// deploy workflow, works out which files they copy, and checks each script,
// icon, link and fetched sample the pages refer to is among them. (link.js was
// once missing from the copy list, so the live second screen didn't load.)
//   node test/site.test.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; return ok; };

// What the workflow publishes.
const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8');
const cps = yml.split('\n').map((l) => l.trim()).filter((l) => /^cp\b.*\s_site\/?$/.test(l));
check(cps.length > 0, `the workflow copies files into _site (${cps.length} cp lines)`);
const rootFiles = fs.readdirSync(ROOT).filter((f) => fs.statSync(path.join(ROOT, f)).isFile());
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir)).flatMap((f) => {
  const rel = dir + '/' + f;
  return fs.statSync(path.join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
});
const published = new Set();
for (const line of cps) {
  const args = line.split(/\s+/).slice(1, -1).filter((a) => !a.startsWith('-'));
  for (const a of args) {
    if (a.includes('*')) {
      const re = new RegExp('^' + a.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$');
      rootFiles.filter((f) => re.test(f)).forEach((f) => published.add(f));
    } else if (fs.existsSync(path.join(ROOT, a)) && fs.statSync(path.join(ROOT, a)).isDirectory()) {
      walk(a).forEach((f) => published.add(f));
    } else published.add(a);
  }
}

// What the pages refer to.
const local = (u) => u && !/^([a-z]+:|#|\/\/)/i.test(u) && u !== './';
const refs = [];
for (const page of rootFiles.filter((f) => f.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  for (const m of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) if (local(m[1])) refs.push([page, m[1]]);
  for (const m of html.matchAll(/fetch\('([^']+)'\)/g)) if (local(m[1])) refs.push([page, m[1]]);
}
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons || []) refs.push(['manifest.webmanifest', icon.src]);
refs.push(['manifest.webmanifest', 'manifest.webmanifest']);

for (const [from, file] of refs) {
  const f = file.replace(/^\.\//, '').split(/[?#]/)[0];
  check(fs.existsSync(path.join(ROOT, f)) && published.has(f), `${from} → ${f} exists and is published`);
}
check(![...published].some((f) => f.startsWith('test/') || f.startsWith('.github/')), 'tests and workflows are not published');

console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
