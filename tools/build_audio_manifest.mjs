// Scans public/audio and writes public/audio/manifest.json, the list of sound
// files the game may play. Run after adding or removing audio files.
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio');
const list = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.mp3')).sort() : []);

function grouped(dir) {
  const out = {};
  for (const f of list(dir)) {
    const m = f.match(/^(.*)_(\d+)\.mp3$/);
    if (!m) continue;
    (out[m[1]] ||= [])[Number(m[2])] = `${dir}/${f}`;
  }
  // Position in the list must equal the line number in audio/script.json (the game
  // asks for lines by number), so order by number and keep a blank for a missing one.
  for (const k of Object.keys(out)) out[k] = Array.from(out[k], (v) => v || '');
  return out;
}

const manifest = {
  vo: grouped('vo'),
  sfx: grouped('sfx'),
  music: Object.fromEntries(list('music').map((f) => [f.replace('.mp3', ''), `music/${f}`])),
};
writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest, null, 1));
const n = (o) => Object.values(o).flat().filter(Boolean).length;
console.log(`manifest: ${n(manifest.vo)} voice lines, ${n(manifest.sfx)} effects, ${n(manifest.music)} music tracks`);
