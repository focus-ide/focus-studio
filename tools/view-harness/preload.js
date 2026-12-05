// Preload of the harness window: repo files for the fake studio (working copy, or a git revision when given).
const { contextBridge } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function inside(rel) {
  const p = path.resolve(ROOT, rel);
  if (!p.startsWith(ROOT + path.sep)) throw new Error(`outside the repo: ${rel}`);
  return p;
}

function bytes(rel, rev) {
  const p = inside(rel);
  // rev "" / undefined = working copy; ":" = index; else a commit. Falls back to the working copy.
  if (rev) {
    try { return execFileSync('git', ['show', `${rev === ':' ? '' : rev}:${rel.replace(/\\/g, '/')}`], { cwd: ROOT, timeout: 3000, maxBuffer: 32 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* try the file */ }
  }
  return fs.readFileSync(p);
}

contextBridge.exposeInMainWorld('harnessHost', {
  readFile: async (rel, rev) => bytes(rel, rev).toString('utf8'),
  readBytes: async (rel, rev) => new Uint8Array(bytes(rel, rev)),
});
