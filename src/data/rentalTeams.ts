export interface RentalTeam {
  id: string;
  name: string;
  archetype: string;
  summary: string;
  leadIcons: string[];
  paste: string;
}

/**
 * Curated Pokémon Champions Regulation M-D Rental Teams.
 * Note: Champions uses Stat Points (SP): max 32 per stat, max 66 total, fixed 31 IVs.
 */
export const RENTAL_TEAMS: RentalTeam[] = [
  {
    id: 'rain-archaludon',
    name: '雨天电桥铝钢桥龙',
    archetype: '雨天队',
    summary: '大嘴鸥降雨搭配铝钢桥龙电光束、悠游自如幽尾玄鱼与虫钢硬爪超级具甲武者。',
    leadIcons: ['pelipper', 'archaludon', 'basculegion', 'golisopodmega', 'clefablemega', 'kingambit'],
    paste: `Pelipper @ Focus Sash
Ability: Drizzle
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Weather Ball
- Hurricane
- Tailwind
- Protect

Archaludon @ Assault Vest
Ability: Stamina
Level: 50
EVs: 32 HP / 22 SpA / 12 SpD
Modest Nature
- Electro Shot
- Flash Cannon
- Draco Meteor
- Snarl

Basculegion @ Choice Band
Ability: Swift Swim
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Wave Crash
- Last Respects
- Aqua Jet
- Flip Turn

Golisopod @ Golisopite
Ability: Emergency Exit
Level: 50
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- First Impression
- Iron Head
- Liquidation
- Protect

Clefable @ Sitrus Berry
Ability: Magic Guard
Level: 50
EVs: 32 HP / 18 Def / 16 SpD
Bold Nature
- Moonblast
- Follow Me
- Icy Wind
- Protect

Kingambit @ Black Glasses
Ability: Defiant
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Kowtow Cleave
- Sucker Punch
- Iron Head
- Protect`,
  },
  {
    id: 'sun-charizard-y',
    name: '晴天 Y 喷核爆队',
    archetype: '晴天队',
    summary: '超级喷火龙 Y 开晴天热风压制，搭配妙蛙花叶绿素与炽焰咆哮虎双威吓轮转。',
    leadIcons: ['charizardmegay', 'venusaur', 'incineroar', 'garchomp', 'whimsicott', 'gholdengo'],
    paste: `Charizard @ Charizardite Y
Ability: Blaze
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Solar Beam
- Air Slash
- Protect

Venusaur @ Focus Sash
Ability: Chlorophyll
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Sludge Bomb
- Earth Power
- Sleep Powder
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 16 Def / 18 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Darkest Lariat
- Parting Shot

Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Protect

Whimsicott @ Mental Herb
Ability: Prankster
Level: 50
EVs: 32 HP / 2 Def / 32 Spe
Timid Nature
- Tailwind
- Moonblast
- Encore
- Taunt

Gholdengo @ Leftovers
Ability: Good as Gold
Level: 50
EVs: 18 HP / 32 SpA / 16 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Nasty Plot
- Protect`,
  },
  {
    id: 'sand-excadrill',
    name: '沙暴 Mega 龙头地鼠',
    archetype: '沙暴队',
    summary: '班基拉斯扬沙提速，Champions 新增超级龙头地鼠与快龙双核强攻。',
    leadIcons: ['tyranitar', 'excadrillmega', 'dragonite', 'salamencemega', 'gengar', 'snorlax'],
    paste: `Tyranitar @ Assault Vest
Ability: Sand Stream
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Rock Slide
- Knock Off
- Low Kick
- Crunch

Excadrill @ Excadrite
Ability: Sand Rush
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- High Horsepower
- Iron Head
- Rock Slide
- Protect

Dragonite @ Choice Band
Ability: Multiscale
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Extreme Speed
- Outrage
- Earthquake
- Aerial Ace

Gengar @ Focus Sash
Ability: Cursed Body
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Shadow Ball
- Sludge Bomb
- Icy Wind
- Protect

Gardevoir @ Choice Specs
Ability: Telepathy
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Dazzling Gleam
- Psychic
- Moonblast
- Mystical Fire

Snorlax @ Sitrus Berry
Ability: Thick Fat
Level: 50
EVs: 32 HP / 18 Atk / 16 Def
Brave Nature
- Body Slam
- High Horsepower
- Curse
- Protect`,
  },
  {
    id: 'balance-kangaskhan',
    name: 'Mega 袋兽经典平衡',
    archetype: '平衡队',
    summary: '亲子爱超级袋兽击掌奇袭控场，搭配暴飞龙、巨钳螳螂与电鬼多面联防。',
    leadIcons: ['kangaskhanmega', 'scizor', 'salamence', 'rotomwash', 'lucario', 'clefable'],
    paste: `Kangaskhan @ Kangaskhanite
Ability: Scrappy
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Fake Out
- Double-Edge
- Sucker Punch
- Low Kick

Scizor @ Life Orb
Ability: Technician
Level: 50
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Bullet Punch
- Bug Bite
- Close Combat
- Protect

Salamence @ Choice Scarf
Ability: Intimidate
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Draco Meteor
- Hurricane
- Heat Wave
- Hydro Pump

Rotom-Wash @ Sitrus Berry
Ability: Levitate
Level: 50
EVs: 32 HP / 16 Def / 18 SpA
Modest Nature
- Hydro Pump
- Thunderbolt
- Will-O-Wisp
- Protect

Lucario @ Focus Sash
Ability: Inner Focus
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Meteor Mash
- Extreme Speed
- Protect

Ninetales-Alola @ Light Clay
Ability: Snow Warning
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Moonblast
- Aurora Veil
- Protect`,
  },
];
