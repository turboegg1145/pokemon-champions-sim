import fs from 'fs';
import path from 'path';

const PS_SRC = '/tmp/pokemon-showdown';
const OUT_DIR = path.resolve('src/vendor/ps');
const DATA_OUT = path.resolve('src/data');

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(DATA_OUT, { recursive: true });

function copyFile(srcRel, destRel = srcRel) {
  const src = path.join(PS_SRC, srcRel);
  const dest = path.join(OUT_DIR, destRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

// 1. Copy sim/ (excluding tools/ and examples/)
for (const entry of fs.readdirSync(path.join(PS_SRC, 'sim'))) {
  const full = path.join(PS_SRC, 'sim', entry);
  if (fs.statSync(full).isFile() && entry.endsWith('.ts')) {
    copyFile(`sim/${entry}`);
  }
}

// 2. Copy minimal lib/
copyFile('lib/utils.ts');
copyFile('lib/streams.ts');
fs.writeFileSync(
  path.join(OUT_DIR, 'lib/index.ts'),
  `export * as Streams from './streams';\nexport { Utils } from './utils';\n`
);

// 3. Copy base data/ (excluding huge 3.7MB base learnsets.ts — Champions has its own 378KB learnsets.ts!)
const BASE_DATA_FILES = [
  'abilities.ts',
  'aliases.ts',
  'conditions.ts',
  'formats-data.ts',
  'items.ts',
  'moves.ts',
  'natures.ts',
  'pokedex.ts',
  'pokemongo.ts',
  'rulesets.ts',
  'scripts.ts',
  'tags.ts',
  'typechart.ts',
];
for (const f of BASE_DATA_FILES) {
  copyFile(`data/${f}`);
}
// Sanitize aliases.ts: drop unused Japanese romaji, CAP, chat slang, and CompoundWordNames
{
  const aliasesPath = path.join(OUT_DIR, 'data/aliases.ts');
  const lines = fs.readFileSync(aliasesPath, 'utf8').split(/\r?\n/);
  const dropSections = [
    '// Pokéstar Studios',
    '// Cosmetic Pokestar Studios formes',
    '// items',
    '// pokemon',
    '// ultra beast codenames',
    '// moves',
    '// z-moves',
    '// Max moves',
    '// G-Max Moves',
    '// tags',
    '// Japanese names',
    '// CAP',
  ];
  const keepSections = [
    '// formats',
    '// mega evos',
    '// formes',
    '// base formes',
    '// totem formes',
    '// Past Paradox Pokemon',
    '// Future Paradox Pokemon',
    '// cosmetic formes',
    '// abilities',
  ];
  const badSubs = ['futa', 'assvest', 'cofag', 'shit', 'butt', 'screw', 'sucker', 'r18', '18+', 'strip'];
  const out = [];
  let keep = true;
  for (const line of lines) {
    if (line.startsWith('export const CompoundWordNames')) break;
    if (line.startsWith('export const Aliases') || line.trim() === '};') {
      out.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('//')) {
      if (dropSections.some(s => trimmed.startsWith(s))) keep = false;
      else if (keepSections.some(s => trimmed.startsWith(s))) {
        keep = true;
        out.push(line);
      }
      continue;
    }
    if (!keep) continue;
    const low = line.toLowerCase();
    if (badSubs.some(b => low.includes(b))) continue;
    out.push(line);
  }
  out.push('', 'export const CompoundWordNames: string[] = [];', '');
  fs.writeFileSync(aliasesPath, out.join('\n'));
}
// Empty base learnsets (Champions overrides all legal species learnsets)
fs.writeFileSync(
  path.join(OUT_DIR, 'data/learnsets.ts'),
  `export const Learnsets: import('../sim/dex-species').LearnsetDataTable = {};\n`
);

// 4. Copy data/mods/champions/
for (const entry of fs.readdirSync(path.join(PS_SRC, 'data/mods/champions'))) {
  if (entry.endsWith('.ts')) {
    copyFile(`data/mods/champions/${entry}`);
  }
}

// 5. Copy data/random-battles/champions/ & gen9/teams.ts (patched)
for (const entry of fs.readdirSync(path.join(PS_SRC, 'data/random-battles/champions'))) {
  copyFile(`data/random-battles/champions/${entry}`);
}
copyFile('data/random-battles/gen9/teams.ts');

// Patch gen9/teams.ts: remove unused Node require('./*.json') calls that Champions overrides
{
  const p = path.join(OUT_DIR, 'data/random-battles/gen9/teams.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code.replace(/require\(['"]\.\/[^'"]+\.json['"]\)(\.matchups)?/g, '{} as any');
  fs.writeFileSync(p, code);
}

// Patch champions/teams.ts: convert require('./*.json') to static ESM imports
{
  const p = path.join(OUT_DIR, 'data/random-battles/champions/teams.ts');
  let code = fs.readFileSync(p, 'utf8');
  code =
    `import championsSets from './sets.json';\n` +
    `import championsDoublesSets from './doubles-sets.json';\n` +
    `import championsRrrSets from './rrr-sets.json';\n` +
    code
      .replace(`require('./sets.json')`, 'championsSets as any')
      .replace(`require('./doubles-sets.json')`, 'championsDoublesSets as any')
      .replace(`require('./rrr-sets.json')`, 'championsRrrSets as any');
  fs.writeFileSync(p, code);
}

// 6. Copy text/ (English base + zh-cn)
const TEXT_FILES = ['abilities.ts', 'default.ts', 'items.ts', 'moves.ts', 'names.ts', 'pokedex.ts', 'tags.ts'];
for (const f of TEXT_FILES) {
  copyFile(`data/text/${f}`);
  copyFile(`data/text/zh-cn/${f}`);
}

// 7. Create curated Champions formats config (including Reg M-D!)
fs.mkdirSync(path.join(OUT_DIR, 'config'), { recursive: true });
fs.writeFileSync(
  path.join(OUT_DIR, 'config/formats.ts'),
  `import type { FormatList } from '../sim/dex-formats';

export const Formats: FormatList = [
  { section: 'Pokémon Champions' },
  {
    name: '[Gen 9 Champions] Random Battle',
    desc: 'Randomized teams of Pokémon with competitively viable Champions sets.',
    mod: 'champions',
    team: 'random',
    bestOfDefault: true,
    ruleset: ['Obtainable', 'Species Clause', 'Cancel Mod', 'Sleep Clause Mod', 'Illusion Level Mod', 'Level Clause Mod'],
  },
  {
    name: '[Gen 9 Champions] Random Doubles Battle',
    desc: 'Randomized Doubles teams using Pokémon Champions mechanics.',
    mod: 'champions',
    gameType: 'doubles',
    team: 'random',
    bestOfDefault: true,
    ruleset: ['Obtainable', 'Species Clause', 'Cancel Mod', 'Sleep Clause Mod', 'Illusion Level Mod', 'Level Clause Mod'],
  },
  {
    name: '[Gen 9 Champions] Roster Ranch Rumble',
    desc: 'Randomized teams of ten Pokémon using rental sets from Pokémon Champions. Choose four at Team Preview.',
    mod: 'champions',
    gameType: 'doubles',
    team: 'randomRRR',
    bestOfDefault: true,
    ruleset: ['Team Preview', 'Cancel Mod', 'Max Team Size = 10', 'Picked Team Size = 4'],
  },
  {
    name: '[Gen 9 Champions] BSS Reg M-D',
    desc: '3v3 Singles Battle Stadium rules for Pokémon Champions Regulation M-D.',
    mod: 'champions',
    bestOfDefault: true,
    ruleset: ['Flat Rules'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-D',
    desc: '4v4 Doubles VGC 2026 Regulation M-D with Open Team Sheets.',
    mod: 'champions',
    gameType: 'doubles',
    bestOfDefault: true,
    ruleset: ['Flat Rules', 'Open Team Sheets'],
  },
  {
    name: '[Gen 9 Champions] OU',
    mod: 'champions',
    ruleset: ['Standard'],
    banlist: ['AG', 'Uber', 'Moody', 'Damp Rock', "King's Rock", 'Light Clay', 'Quick Claw', 'Baton Pass', 'Last Respects', 'Shed Tail'],
  },
  {
    name: '[Gen 9 Champions] Doubles',
    mod: 'champions',
    gameType: 'doubles',
    ruleset: ['Standard Doubles', 'Evasion Abilities Clause'],
    banlist: ['DUber'],
  },
];
`
);

// 8. Create static browser module registry for sim/
fs.writeFileSync(
  path.join(OUT_DIR, 'registry.ts'),
  `import * as baseAbilities from './data/abilities';
import * as baseAliases from './data/aliases';
import * as baseConditions from './data/conditions';
import * as baseFormatsData from './data/formats-data';
import * as baseItems from './data/items';
import * as baseLearnsets from './data/learnsets';
import * as baseMoves from './data/moves';
import * as baseNatures from './data/natures';
import * as basePokedex from './data/pokedex';
import * as basePokemonGo from './data/pokemongo';
import * as baseRulesets from './data/rulesets';
import * as baseScripts from './data/scripts';
import * as baseTypechart from './data/typechart';

import * as champAbilities from './data/mods/champions/abilities';
import * as champConditions from './data/mods/champions/conditions';
import * as champFormatsData from './data/mods/champions/formats-data';
import * as champItems from './data/mods/champions/items';
import * as champLearnsets from './data/mods/champions/learnsets';
import * as champMoves from './data/mods/champions/moves';
import * as champRulesets from './data/mods/champions/rulesets';
import * as champScripts from './data/mods/champions/scripts';

import * as textAbilities from './data/text/abilities';
import * as textDefault from './data/text/default';
import * as textItems from './data/text/items';
import * as textMoves from './data/text/moves';
import * as textNames from './data/text/names';
import * as textPokedex from './data/text/pokedex';
import * as textTags from './data/text/tags';

import * as zhAbilities from './data/text/zh-cn/abilities';
import * as zhDefault from './data/text/zh-cn/default';
import * as zhItems from './data/text/zh-cn/items';
import * as zhMoves from './data/text/zh-cn/moves';
import * as zhNames from './data/text/zh-cn/names';
import * as zhPokedex from './data/text/zh-cn/pokedex';
import * as zhTags from './data/text/zh-cn/tags';

import { Formats } from './config/formats';
import ChampionsRandomTeams from './data/random-battles/champions/teams';

export const MOD_LIST = ['champions'];

export const BASE_DATA: Record<string, any> = {
  abilities: baseAbilities,
  aliases: baseAliases,
  conditions: baseConditions,
  'formats-data': baseFormatsData,
  items: baseItems,
  learnsets: baseLearnsets,
  moves: baseMoves,
  natures: baseNatures,
  pokedex: basePokedex,
  pokemongo: basePokemonGo,
  rulesets: baseRulesets,
  scripts: baseScripts,
  typechart: baseTypechart,
};

export const MOD_DATA: Record<string, Record<string, any>> = {
  champions: {
    abilities: champAbilities,
    conditions: champConditions,
    'formats-data': champFormatsData,
    items: champItems,
    learnsets: champLearnsets,
    moves: champMoves,
    rulesets: champRulesets,
    scripts: champScripts,
  },
};

export const TEXT_DATA: Record<string, any> = {
  abilities: textAbilities,
  default: textDefault,
  items: textItems,
  moves: textMoves,
  names: textNames,
  pokedex: textPokedex,
  tags: textTags,
  'zh-cn/abilities': zhAbilities,
  'zh-cn/default': zhDefault,
  'zh-cn/items': zhItems,
  'zh-cn/moves': zhMoves,
  'zh-cn/names': zhNames,
  'zh-cn/pokedex': zhPokedex,
  'zh-cn/tags': zhTags,
};

export const CHAMPIONS_FORMATS = Formats;
export const CHAMPIONS_TEAM_GENERATOR = ChampionsRandomTeams;
`
);

// 9. Patch sim/dex.ts to use static registry instead of fs/path/require
{
  const p = path.join(OUT_DIR, 'sim/dex.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code
    .replace(`import * as fs from 'fs';`, `import { BASE_DATA, MOD_DATA, MOD_LIST } from '../registry';`)
    .replace(`import * as path from 'path';`, ``)
    .replace(`const DATA_DIR = path.resolve(__dirname, '../data');`, `const DATA_DIR = 'data';`)
    .replace(`const MODS_DIR = path.resolve(DATA_DIR, './mods');`, `const MODS_DIR = 'mods';`)
    .replace(
      `this.dataDir = (this.isBase ? DATA_DIR : MODS_DIR + '/' + this.currentMod);`,
      `this.dataDir = (this.isBase ? 'base' : 'mod:' + this.currentMod);`
    );

  // Replace loadDataFile
  code = code.replace(
    /loadDataFile\(basePath: string, dataType: DataType\): AnyObject \| void \{[\s\S]*?\n\t\}/,
    `loadDataFile(basePath: string, dataType: DataType): AnyObject | void {
\t\tconst key = DATA_FILES[dataType];
\t\tlet dataObject: any;
\t\tif (basePath.startsWith('mod:')) {
\t\t\tconst mod = basePath.slice(4).replace(/\\/+$/, '');
\t\t\tdataObject = MOD_DATA[mod]?.[key];
\t\t} else {
\t\t\tdataObject = BASE_DATA[key];
\t\t}
\t\tif (!dataObject) return;
\t\treturn dataObject[dataType];
\t}`
  );

  // Replace includeMods
  code = code.replace(
    /for \(const mod of fs\.readdirSync\(MODS_DIR\)\) \{/,
    `for (const mod of MOD_LIST) {`
  );

  // Replace loadAliases require
  code = code.replace(
    `const exported = require(path.resolve(DATA_DIR, 'aliases'));`,
    `const exported = BASE_DATA['aliases'];`
  );

  fs.writeFileSync(p, code);
}

// 10. Patch sim/dex-text.ts to use TEXT_DATA
{
  const p = path.join(OUT_DIR, 'sim/dex-text.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code
    .replace(`import * as path from 'path';`, `import { TEXT_DATA } from '../registry';`)
    .replace(`const TEXT_DIR = path.resolve(__dirname, '../data/text');`, `const TEXT_DIR = 'text';`);

  code = code.replace(
    /static loadTextFile\([\s\S]*?\n\t\}/,
    `static loadTextFile(
\t\tname: string, exportName: string, optional = false
\t): DexTable<MoveText | ItemText | AbilityText | TranslationString> {
\t\tconst mod = TEXT_DATA[name];
\t\tif (!mod) {
\t\t\tif (optional) return {};
\t\t\tthrow new Error(\`Missing text module: \${name}\`);
\t\t}
\t\treturn mod[exportName] || {};
\t}`
  );
  fs.writeFileSync(p, code);
}

// 11. Patch sim/dex-formats.ts to use CHAMPIONS_FORMATS
{
  const p = path.join(OUT_DIR, 'sim/dex-formats.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = `import { CHAMPIONS_FORMATS } from '../registry';\n` + code;
  code = code.replace(
    /\/\/ Load formats[\s\S]*?if \(customFormats\) Formats = mergeFormatLists\(Formats as any, customFormats\);/,
    `// Load curated Champions formats\n\t\tconst Formats: AnyObject[] = CHAMPIONS_FORMATS.map(f => ({ ...f })) as AnyObject[];`
  );
  fs.writeFileSync(p, code);
}

// 12. Patch sim/teams.ts to use CHAMPIONS_TEAM_GENERATOR
{
  const p = path.join(OUT_DIR, 'sim/teams.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = `import { CHAMPIONS_TEAM_GENERATOR } from '../registry';\n` + code;
  code = code.replace(
    /getGenerator\(format: Format \| string, seed: PRNG \| PRNGSeed \| null = null\) \{[\s\S]*?\n\t\}/,
    `getGenerator(format: Format | string, seed: PRNG | PRNGSeed | null = null) {
\t\tformat = Dex.formats.get(format);
\t\treturn new CHAMPIONS_TEAM_GENERATOR(format, seed);
\t}`
  );
  fs.writeFileSync(p, code);
}

// 13. Patch sim/prng.ts, dex-species.ts, battle-stream.ts for pure browser compatibility (no node:*, no eval)
{
  const p = path.join(OUT_DIR, 'sim/prng.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code.replace(
    `if (typeof crypto === 'undefined') globalThis.crypto = require('node:crypto');`,
    `// Browser-native Web Crypto API is used directly`
  );
  fs.writeFileSync(p, code);
}
{
  const p = path.join(OUT_DIR, 'sim/dex-species.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code.replace(
    `import { isDeepStrictEqual } from 'node:util';`,
    `function isDeepStrictEqual(a: unknown, b: unknown): boolean {
\tif (Object.is(a, b)) return true;
\tif (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
\tif (Array.isArray(a) !== Array.isArray(b)) return false;
\tif (Array.isArray(a) && Array.isArray(b)) {
\t\tif (a.length !== b.length) return false;
\t\tfor (let i = 0; i < a.length; i++) if (!isDeepStrictEqual(a[i], b[i])) return false;
\t\treturn true;
\t}
\tconst ka = Object.keys(a as Record<string, unknown>);
\tconst kb = Object.keys(b as Record<string, unknown>);
\tif (ka.length !== kb.length) return false;
\tfor (const k of ka) {
\t\tif (!Object.prototype.hasOwnProperty.call(b, k)) return false;
\t\tif (!isDeepStrictEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
\t}
\treturn true;
}`
  );
  fs.writeFileSync(p, code);
}
{
  const p = path.join(OUT_DIR, 'sim/battle-stream.ts');
  let code = fs.readFileSync(p, 'utf8');
  code = code.replace(`let result = eval(message);`, `let result: any = 'eval disabled';`);
  fs.writeFileSync(p, code);
}

// 14. Extract Champions sprite ID manifest for fetch-sprites.py
const sets = JSON.parse(fs.readFileSync(path.join(PS_SRC, 'data/random-battles/champions/sets.json'), 'utf8'));
const dsets = JSON.parse(fs.readFileSync(path.join(PS_SRC, 'data/random-battles/champions/doubles-sets.json'), 'utf8'));
const rrr = JSON.parse(fs.readFileSync(path.join(PS_SRC, 'data/random-battles/champions/rrr-sets.json'), 'utf8'));
const fd = fs.readFileSync(path.join(PS_SRC, 'data/mods/champions/formats-data.ts'), 'utf8');
const pokedexSrc = fs.readFileSync(path.join(PS_SRC, 'data/pokedex.ts'), 'utf8');

const champIds = new Set([...Object.keys(sets), ...Object.keys(dsets), ...Object.keys(rrr)]);
for (const m of fd.matchAll(/^\t([a-z0-9]+):\s*\{[^}]*tier:\s*"([^"]+)"/gm)) {
  if (m[2] !== 'Illegal' && m[2] !== 'Unreleased') champIds.add(m[1]);
}

// Map species id -> Showdown sprite filename (e.g. charizardmegay -> charizard-megay, raichualola -> raichu-alola)
const spriteMap = {};
const dexEntryRe = /^\t([a-z0-9]+):\s*\{([\s\S]*?)^\t\},/gm;
for (const m of pokedexSrc.matchAll(dexEntryRe)) {
  const id = m[1];
  if (!champIds.has(id)) continue;
  const body = m[2];
  const nameMatch = body.match(/name:\s*"([^"]+)"/);
  const baseMatch = body.match(/baseSpecies:\s*"([^"]+)"/);
  const formeMatch = body.match(/forme:\s*"([^"]+)"/);
  const name = nameMatch ? nameMatch[1] : id;
  let spriteId = name.toLowerCase().replace(/[^a-z0-9-]+/g, '');
  if (baseMatch && formeMatch) {
    const base = baseMatch[1].toLowerCase().replace(/[^a-z0-9]+/g, '');
    const forme = formeMatch[1].toLowerCase().replace(/[^a-z0-9]+/g, '');
    spriteId = `${base}-${forme}`;
  }
  spriteMap[id] = { name, spriteId };
}

fs.writeFileSync(path.join(DATA_OUT, 'champions-sprites.json'), JSON.stringify(spriteMap, null, 2));
console.log(`Prepared PS Champions engine in ${OUT_DIR}`);
console.log(`Champions species count: ${Object.keys(spriteMap).length}`);
