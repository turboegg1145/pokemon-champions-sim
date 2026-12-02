import type { FormatList } from '../sim/dex-formats';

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
