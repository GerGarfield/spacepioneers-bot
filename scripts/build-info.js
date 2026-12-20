/* build-info.js (Skript) — schreibt lib/build-info.js mit dem aktuellen Git-Commit.
   Wird vor jedem Build ausgelegt (npm run exe / GitHub-Action); derUpdater vergleicht
   diesen SHA mit dem neuesten GitHub-Release, um Updates zu erkennen. */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const WURZEL = path.join(__dirname, '..');
const GIT = fs.existsSync('C:\\Program Files\\Git\\cmd\\git.exe') ? '"C:\\Program Files\\Git\\cmd\\git.exe"' : 'git';

let sha = 'unbekannt';
try {
  sha = execSync(GIT + ' rev-parse --short HEAD', { cwd: WURZEL, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString().trim();
} catch (e) { /* kein Git → 'unbekannt' */ }

const ziel = path.join(WURZEL, 'lib', 'build-info.js');
fs.writeFileSync(ziel,
  '/* Automatisch bei jedem Build geschrieben (scripts/build-info.js) — nicht manuell editieren. */\n' +
  'module.exports = ' + JSON.stringify({ sha, datum: new Date().toISOString() }) + ';\n', 'utf8');
console.log('build-info geschrieben: ' + sha);