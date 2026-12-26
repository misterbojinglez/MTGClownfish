import data from './cards.json';

/**
 * The touch prototype's sample table: made-up boards and just enough of a turn to try the controls on. There is no
 * rules engine here, so mana is only counted (any colour will do) and cards do next to nothing.
 */

export interface CardInfo { art: string; img: string; type: string; pt: number[] | null; mv: number; colors: string }
export type Zone = 'field' | 'hand' | 'grave' | 'exile' | 'command' | 'stack';
export interface Card { id: number; name: string; owner: number; zone: Zone; tapped: boolean; plus: number }
export type Phase = 'main1' | 'attack' | 'main2' | 'theirs' | 'block';

const INFO = data as Record<string, CardInfo>;
export const info = (c: Card): CardInfo => INFO[c.name];
export const isCreature = (c: Card): boolean => info(c).type.includes('Creature');
export const isLand = (c: Card): boolean => info(c).type.includes('Land');
export const isInstant = (c: Card): boolean => /Instant|Sorcery/.test(info(c).type);
export const isToken = (c: Card): boolean => c.name.endsWith(' Token');
export const label = (c: Card): string => c.name.replace(/ Token$/, '').replace(/,.*/, '');
export const power = (c: Card): number => (info(c).pt?.[0] ?? 0) + c.plus;
export const toughness = (c: Card): number => (info(c).pt?.[1] ?? 0) + c.plus;

/** The spells here that ask for a target, and what they may take. */
export const TARGETS: Record<string, (c: Card) => boolean> = {
  'Swords to Plowshares': isCreature,
  'Beast Within': () => true,
  'Generous Gift': () => true,
};

export const PLAYERS = [
  { name: 'You', commander: 'Kudo, King Among Bears', hue: '#7fb56b' },
  { name: 'Geoff', commander: 'Talrand, Sky Summoner', hue: '#5f9fe0' },
  { name: 'Biff', commander: 'Massacre Girl', hue: '#b07ad6' },
  { name: 'Alex', commander: 'Krenko, Mob Boss', hue: '#e2784f' },
];

type List = [string, number, number?][]; // name, how many, how many of those are tapped

const NORMAL: List[] = [
  [['Grizzly Bears', 1], ['Ayula, Queen Among Bears', 1], ['Bear Token', 2], ['Sylvan Library', 1], ['Sol Ring', 1], ['Forest', 4, 1], ['Plains', 2], ['Command Tower', 1]],
  [['Snapcaster Mage', 1], ['Drake Token', 2], ['Rhystic Study', 1], ['Island', 5, 2], ['Reliquary Tower', 1]],
  [['Massacre Girl', 1], ['Blood Artist', 1], ['Zombie Token', 1], ['Skullclamp', 1], ['Swamp', 5, 1], ['Cabal Coffers', 1]],
  [['Goblin Matron', 1], ['Goblin Token', 3], ['Impact Tremors', 1], ['Mountain', 5, 3], ['Ancient Tomb', 1]],
];
const CROWDED: List[] = [
  [['Kudo, King Among Bears', 1], ['Grizzly Bears', 1], ['Runeclaw Bear', 1], ['Bear Cub', 1], ['Ayula, Queen Among Bears', 1], ['Werebear', 1], ['Striped Bears', 1], ['Spectral Bears', 1], ['Mother Bear', 1], ['Eternal Witness', 1], ['Llanowar Elves', 1, 1], ['Goreclaw, Terror of Qal Sisma', 1], ['Bear Token', 6, 2],
    ['Sylvan Library', 1], ['Sol Ring', 1, 1], ['Arcane Signet', 1], ['Lightning Greaves', 1], ['Smothering Tithe', 1], ['Forest', 6, 3], ['Plains', 4, 1], ['Command Tower', 1], ['Sunpetal Grove', 1], ['Temple Garden', 1]],
  [['Talrand, Sky Summoner', 1], ['Mulldrifter', 1], ['Snapcaster Mage', 1], ['Archaeomancer', 1], ["Thassa's Oracle", 1], ['Drake Token', 9, 3], ['Rhystic Study', 1], ['Thought Vessel', 1], ['Sol Ring', 1], ['Island', 9, 4], ['Reliquary Tower', 1]],
  [['Massacre Girl', 1], ['Blood Artist', 1], ['Zulaport Cutthroat', 1], ['Gravecrawler', 1], ['Gray Merchant of Asphodel', 1], ['Pitiless Plunderer', 1], ['Grave Titan', 1], ['Zombie Token', 7], ['Phyrexian Arena', 1], ['Skullclamp', 1], ['Sol Ring', 1, 1], ['Swamp', 8, 3], ['Cabal Coffers', 1], ['Bojuka Bog', 1]],
  [['Krenko, Mob Boss', 1, 1], ['Goblin Chieftain', 1], ['Goblin Warchief', 1], ['Siege-Gang Commander', 1], ['Purphoros, God of the Forge', 1], ['Goblin Matron', 1], ['Skirk Prospector', 1], ['Goblin Token', 16, 4], ['Impact Tremors', 1], ['Thought Vessel', 1], ['Mountain', 8, 5], ['Ancient Tomb', 1]],
];
const HAND = ['Swords to Plowshares', 'Craterhoof Behemoth', 'Beast Within', 'Forest', 'Cultivate', 'Mother Bear', 'Generous Gift'];
const GRAVES = [['Cultivate', 'Bear Cub', 'Llanowar Elves'], ['Counterspell', 'Mulldrifter'], ['Dark Ritual', 'Gravecrawler', 'Pitiless Plunderer', 'Swamp'], ['Skirk Prospector']];

export interface Game {
  cards: Card[];
  life: number[];
  library: number[];
  phase: Phase;
  /** whose turn it is */
  turn: number;
  /** cards on the stack, the last to resolve first, each with its target */
  stack: { id: number; target: number | null; text: string }[];
  /** whether you've played a land this turn */
  landed: boolean;
  /** the hand card waiting for a target */
  aiming: number | null;
  /** creatures tapped to attack or block that have nobody to fight yet */
  picks: Set<number>;
  /** your attackers and who each attacks */
  attacks: Map<number, number>;
  /** the creatures attacking you */
  attackers: number[];
  /** your blockers and the attacker each blocks */
  blocks: Map<number, number>;
}

let nextId = 1;
export function make(name: string, owner: number, zone: Zone, tapped = false): Card {
  return { id: nextId++, name, owner, zone, tapped, plus: 0 };
}

export function newGame(crowded: boolean): Game {
  const cards: Card[] = [];
  (crowded ? CROWDED : NORMAL).forEach((list, p) => {
    for (const [name, n, tapped = 0] of list) for (let i = 0; i < n; i++) cards.push(make(name, p, 'field', i < tapped));
    if (!list.some(([n]) => n === PLAYERS[p].commander)) cards.push(make(PLAYERS[p].commander, p, 'command'));
    for (const g of GRAVES[p]) cards.push(make(g, p, 'grave'));
  });
  for (const n of crowded ? [...HAND, 'Plains', 'Grizzly Fate', 'Eternal Witness'] : HAND) cards.push(make(n, 0, 'hand'));
  const ayula = cards.find((c) => c.name.startsWith('Ayula'));
  if (ayula) ayula.plus = 2;
  return {
    cards, life: [38, 40, 31, 36], library: [81, 84, 79, 82], phase: 'main1', turn: 0, stack: [], landed: false, aiming: null,
    picks: new Set(), attacks: new Map(), attackers: [], blocks: new Map(),
  };
}

/** What each untapped permanent of yours can pay. */
export const manaFrom = (c: Card): number => (c.tapped ? 0 : isLand(c) ? 1 : c.name === 'Sol Ring' ? 2 : c.name === 'Arcane Signet' ? 1 : 0);

/** Why you can't play this card (from your hand or the command zone) right now, or null when you can: it glows then. */
export function cantPlay(g: Game, c: Card): string | null {
  if (g.phase === 'theirs') return 'Wait for your chance';
  const yours = g.turn === 0 && g.stack.length === 0 && (g.phase === 'main1' || g.phase === 'main2');
  if (!info(c).type.includes('Instant') && !yours) return 'Only in your main phase';
  if (isLand(c)) return g.landed ? 'One land a turn' : null;
  const mana = g.cards.filter((x) => x.owner === 0 && x.zone === 'field').reduce((n, x) => n + manaFrom(x), 0);
  return mana < info(c).mv ? 'Not enough mana' : null;
}
