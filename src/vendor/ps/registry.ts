import * as baseAbilities from './data/abilities';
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
