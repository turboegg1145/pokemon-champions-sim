import fs from 'node:fs';
import path from 'node:path';

const CLIENT_DIR = '/tmp/pokemon-showdown-client/play.pokemonshowdown.com';
const SRC_DIR = path.join(CLIENT_DIR, 'src');
const FX_SRC_DIR = path.join(CLIENT_DIR, 'fx');

const OUT_VENDOR = path.resolve('src/vendor/ps-anim');
const OUT_FX = path.resolve('public/fx');

fs.mkdirSync(OUT_VENDOR, { recursive: true });
fs.mkdirSync(OUT_FX, { recursive: true });

const animsSrc = fs.readFileSync(path.join(SRC_DIR, 'battle-animations.ts'), 'utf8');
const movesSrc = fs.readFileSync(path.join(SRC_DIR, 'battle-animations-moves.ts'), 'utf8');

// 1. Extract BattleEffects + BattleOtherAnims + BattleStatusAnims from battle-animations.ts
const effectsStart = animsSrc.indexOf('const BattleEffects:');
if (effectsStart < 0) throw new Error('Could not find BattleEffects in battle-animations.ts');

let effectsAndOther = animsSrc.slice(effectsStart);
// Export BattleEffects and prefix all effect URLs with './fx/'
effectsAndOther = effectsAndOther.replace(
  'const BattleEffects: { [k: string]: SpriteData } = {',
  'export const BattleEffects: { [k: string]: SpriteData } = {'
);
effectsAndOther = effectsAndOther.replace(
  /\(\(\)\s*=>\s*\{\s*if\s*\(!window\.Dex[\s\S]*?\}\)\(\);/,
  ''
);
effectsAndOther = effectsAndOther.replace(/url:\s*'([^']+\.(?:png|jpg|gif|webp))'/g, "url: './fx/$1'");

const headerEffects = `/* eslint-disable */
// @ts-nocheck
// Extracted from smogon/pokemon-showdown-client/play.pokemonshowdown.com/src/battle-animations.ts (MIT / CC0)
import type { AnimTable, SpriteData } from '../../engine/vfxTypes';

`;

fs.writeFileSync(path.join(OUT_VENDOR, 'battle-effects-data.ts'), headerEffects + effectsAndOther);

// 2. Clean battle-animations-moves.ts so it uses relative './fx/' and './sprites/' paths with zero external URLs
let cleanMoves = movesSrc;
cleanMoves = cleanMoves.replace(
  /import\s*\{[^}]*\}\s*from\s*'\.\/battle-animations';/,
  "import { BattleOtherAnims } from './battle-effects-data';\nimport type { AnimTable } from '../../engine/vfxTypes';"
);
cleanMoves = cleanMoves.replace(/import\s*\{[^}]*\}\s*from\s*'\.\/client-main';/, '');
cleanMoves = cleanMoves.replace(/https:\/\/\$\{Config\.routes\.client\}\/fx\//g, './fx/');
cleanMoves = cleanMoves.replace(
  /https:\/\/\$\{Config\.routes\.client\}\/sprites\/gen5\/tatsugiri[^`]*/g,
  './sprites/tatsugiri.webp'
);
cleanMoves = cleanMoves.replace(
  /https:\/\/\$\{Config\.routes\.client\}\/sprites\/gen6bgs\/[^']*/g,
  './bg/bg-mountain.webp'
);
// Catch any remaining Config.routes.client references
cleanMoves = cleanMoves.replace(/https:\/\/\$\{Config\.routes\.client\}/g, '.');

const headerMoves = `/* eslint-disable */
// @ts-nocheck
// Extracted from smogon/pokemon-showdown-client/play.pokemonshowdown.com/src/battle-animations-moves.ts (MIT / CC0-1.0)
`;

fs.writeFileSync(path.join(OUT_VENDOR, 'battle-move-anims.ts'), headerMoves + cleanMoves);

// 3. Collect every ./fx/<file> referenced across both files + ambient weather overlays
const fxFiles = new Set([
  ...[...effectsAndOther.matchAll(/\.\/fx\/([a-zA-Z0-9_.-]+)/g)].map(m => m[1]),
  ...[...cleanMoves.matchAll(/\.\/fx\/([a-zA-Z0-9_.-]+)/g)].map(m => m[1]),
  'weather-raindance.jpg',
  'weather-sunnyday.jpg',
  'weather-sandstorm.png',
  'weather-hail.png',
  'weather-electricterrain.png',
  'weather-grassyterrain.png',
  'weather-mistyterrain.png',
  'weather-psychicterrain.png',
  'weather-trickroom.png',
  'bg-space.jpg',
  'pokeball.png',
]);

let copied = 0;
let totalBytes = 0;
const missing = [];

for (const file of fxFiles) {
  const src = path.join(FX_SRC_DIR, file);
  const dst = path.join(OUT_FX, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
    totalBytes += fs.statSync(dst).size;
    copied++;
  } else {
    missing.push(file);
  }
}

console.log(`Prepared Showdown VFX: ${copied} fx files (${(totalBytes / 1024).toFixed(1)} KB), missing=${missing.length}`);
if (missing.length) console.log('Missing:', missing);
