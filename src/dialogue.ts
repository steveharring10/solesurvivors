// NPC minds: personality, emotions, memory, relationships and natural-language understanding.
// Works fully offline: meaning is read from concepts in the sentence (not exact phrases),
// then a structured gameplay order is proposed which the NPC's body may or may not carry out.

export interface Traits {
  courage: number; intelligence: number; loyalty: number; aggression: number;
  curiosity: number; empathy: number; selfPreservation: number;
}
export interface Persona {
  key: string; name: string; short: string; kind: 'survivor' | 'civilian';
  traits: Traits; trust: number; // trust toward the player 0..100
  bio: string; placeLine: string; voice: { pitch: number; rate: number; female: boolean };
  style: 'brave' | 'loyal' | 'nervous' | 'suspicious' | 'old';
  relations: Record<string, { kind: 'friend' | 'sibling' | 'rival' | 'protective' | 'distrust'; affinity: number }>;
}

export const PERSONAS: Persona[] = [
  {
    key: 'carimaya', name: 'Carimaya Reyes', short: 'Carimaya', kind: 'survivor', style: 'brave',
    traits: { courage: 0.82, intelligence: 0.65, loyalty: 0.7, aggression: 0.5, curiosity: 0.55, empathy: 0.75, selfPreservation: 0.35 },
    trust: 58, voice: { pitch: 1.05, rate: 1.02, female: true },
    bio: "Carimaya. I was a counselor here the summer it closed. I came back with Eli to find out why nobody talks about this place.",
    placeLine: "Camp Blackwater Pines. They shut it down after a kid went missing near the tower. The locals say a man with a lantern walks the trails on red-moon nights.",
    relations: { eli: { kind: 'friend', affinity: 0.7 }, marcus: { kind: 'friend', affinity: 0.4 }, nora: { kind: 'distrust', affinity: -0.2 }, hank: { kind: 'friend', affinity: 0.3 } },
  },
  {
    key: 'marcus', name: 'Marcus Brooks', short: 'Marcus', kind: 'survivor', style: 'loyal',
    traits: { courage: 0.72, intelligence: 0.5, loyalty: 0.9, aggression: 0.8, curiosity: 0.3, empathy: 0.55, selfPreservation: 0.3 },
    trust: 45, voice: { pitch: 0.78, rate: 0.95, female: false },
    bio: "Marcus Brooks. Eli's big brother. I drove him out here, so I'm the one who's getting him home.",
    placeLine: "Some old camp in the middle of nowhere. Eli and Carimaya wanted to look around. Now that thing's out here with us.",
    relations: { eli: { kind: 'sibling', affinity: 0.95 }, carimaya: { kind: 'friend', affinity: 0.4 }, nora: { kind: 'rival', affinity: -0.5 }, hank: { kind: 'friend', affinity: 0.1 } },
  },
  {
    key: 'eli', name: 'Eli Brooks', short: 'Eli', kind: 'survivor', style: 'nervous',
    traits: { courage: 0.25, intelligence: 0.92, loyalty: 0.6, aggression: 0.15, curiosity: 0.75, empathy: 0.7, selfPreservation: 0.8 },
    trust: 52, voice: { pitch: 1.18, rate: 1.12, female: false },
    bio: "Eli. I... I research old places. Radio stuff, mostly. This was supposed to be a fun weekend.",
    placeLine: "The tower up north was an emergency relay. If we put the radio parts back in its panel, it can still reach the ranger station. I'm almost sure.",
    relations: { marcus: { kind: 'sibling', affinity: 0.9 }, carimaya: { kind: 'friend', affinity: 0.75 }, nora: { kind: 'friend', affinity: 0.1 }, hank: { kind: 'friend', affinity: 0.2 } },
  },
  {
    key: 'nora', name: 'Nora Vance', short: 'Nora', kind: 'civilian', style: 'suspicious',
    traits: { courage: 0.45, intelligence: 0.7, loyalty: 0.3, aggression: 0.55, curiosity: 0.4, empathy: 0.3, selfPreservation: 0.9 },
    trust: 22, voice: { pitch: 0.98, rate: 0.98, female: true },
    bio: "Nora. I was hiking the ridge trail and got turned around. That's all you need to know.",
    placeLine: "A dead camp full of strangers. And one very tall stranger with a lantern. I'm not staying longer than I have to.",
    relations: { marcus: { kind: 'rival', affinity: -0.5 }, carimaya: { kind: 'distrust', affinity: -0.2 }, eli: { kind: 'friend', affinity: 0.15 }, hank: { kind: 'distrust', affinity: -0.1 } },
  },
  {
    key: 'hank', name: 'Hank Dobbs', short: 'Hank', kind: 'civilian', style: 'old',
    traits: { courage: 0.55, intelligence: 0.6, loyalty: 0.65, aggression: 0.3, curiosity: 0.8, empathy: 0.8, selfPreservation: 0.5 },
    trust: 48, voice: { pitch: 0.7, rate: 0.86, female: false },
    bio: "Hank Dobbs. Caretaker. Been keeping the lights off in this camp for nineteen years. Bad knee, good memory.",
    placeLine: "Blackwater Pines. Folks say an executioner was buried out by the tower, still wearing every layer they bound him in. Every coat he sheds, he gets meaner.",
    relations: { carimaya: { kind: 'protective', affinity: 0.5 }, eli: { kind: 'protective', affinity: 0.4 }, marcus: { kind: 'friend', affinity: 0.1 }, nora: { kind: 'distrust', affinity: -0.1 } },
  },
];

export type OrderKind = 'follow' | 'stay' | 'hide' | 'help' | 'distract' | 'supplies' | 'heal' | 'give' | 'trap' | 'lure' | 'parts' | 'fight' | 'flee' | 'release';
export interface Order { kind: OrderKind; target?: string; at: number }

export interface Memory { text: string; kind: string; t: number; priority: number; subject?: string }

export interface Emotions { fear: number; anger: number; sadness: number; relief: number; confidence: number; suspicion: number; grief: number }

/** What the NPC currently knows and feels about the world, provided by the game. */
export const BREAK_THRESHOLD = 60;

export interface DialogueCtx {
  now: number;
  playerName: string; playerRole: 'survivor' | 'killer';
  killerVisible: boolean; killerDist: number;
  killerLastPlace: string | null; killerLastAgo: number | null;
  hp: number; following: boolean; currentOrder: OrderKind | null;
  weaponName: string | null; hasMedkit: boolean; parts: number;
  knownWeapon: { name: string; place: string } | null;
  knownMedkit: string | null; knownPart: string | null;
  partsInstalled: number; partsTotal: number; transmitting: boolean; transmitDone: boolean; gateOpen: boolean;
  garment: { label: string; place: string; trapped: boolean } | null;
  killerStage: number;
  playerHurt: boolean; injuredOther: string | null;
  others: { key: string; short: string; alive: boolean; place: string }[];
  timeLeft: number;
  mainName: string; mainPlace: string | null; breaking: number;
}

export interface Reply { text: string; order: Order | null; intent: string; accepted: boolean | null; ratOut?: boolean }

// ------------------------------------------------------------------ language
const CONTRACTIONS: [RegExp, string][] = [
  [/\bcan'?t\b/g, 'can not'], [/\bwon'?t\b/g, 'will not'], [/\bdon'?t\b/g, 'do not'], [/\bdoesn'?t\b/g, 'does not'],
  [/\bdidn'?t\b/g, 'did not'], [/\bisn'?t\b/g, 'is not'], [/\baren'?t\b/g, 'are not'], [/\bi'?m\b/g, 'i am'],
  [/\byou'?re\b/g, 'you are'], [/\bwe'?re\b/g, 'we are'], [/\bthey'?re\b/g, 'they are'], [/\blet'?s\b/g, 'let us'],
  [/\b(\w+)'s\b/g, '$1 is'], [/\b(\w+)'ll\b/g, '$1 will'], [/\b(\w+)'ve\b/g, '$1 have'], [/\b(\w+)'d\b/g, '$1 would'],
  [/\bu\b/g, 'you'], [/\br\b/g, 'are'], [/\bur\b/g, 'your'], [/\bpls\b|\bplz\b/g, 'please'], [/\bwanna\b/g, 'want to'], [/\bgonna\b/g, 'going to'],
  [/\bgotta\b/g, 'got to'], [/\bya\b/g, 'you'], [/\bim\b/g, 'i am'], [/\bdont\b/g, 'do not'], [/\bcant\b/g, 'can not'], [/\bwheres\b/g, 'where is'],
];

const CONCEPTS: Record<string, string[]> = {
  FOLLOW: ['follow', 'come with', 'come along', 'with me', 'tag along', 'stick with', 'stick close', 'stay close', 'accompany', 'let us go', 'let us move', 'move out', 'keep up', 'behind me', 'this way', 'come on', 'come here', 'over here', 'join', 'come with us', 'go with me', 'lead the way', 'need you with me', 'escort', 'walk with'],
  STAY: ['stay', 'wait', 'remain', 'hold position', 'hold here', 'guard', 'keep watch', 'stand watch', 'do not move', 'stay put', 'sit tight', 'hang back', 'lookout', 'keep an eye'],
  HIDE: ['hide', 'hiding', 'take cover', 'locker', 'conceal', 'closet', 'duck down', 'out of sight', 'lay low', 'lie low', 'get inside', 'hide in'],
  HELP: ['help', 'assist', 'give me a hand', 'lend a hand', 'need you', 'need your help', 'work together', 'support', 'back me up', 'cover me'],
  TASK: ['repair', 'fix', 'install', 'restore', 'power', 'generator', 'radio', 'tower', 'transmit', 'signal', 'call for help', 'broadcast', 'panel', 'emergency', 'contact', 'work on', 'finish', 'objective'],
  PARTS: ['part', 'parts', 'component', 'fuse', 'piece', 'pieces', 'battery', 'coil', 'tuner', 'radio part'],
  DISTRACT: ['distract', 'lure', 'bait', 'draw him', 'draw his', 'decoy', 'attention', 'divert', 'keep him busy', 'pull him away', 'get him away', 'lead him', 'make noise', 'kite him', 'buy me time', 'buy us time'],
  SUPPLY: ['supplies', 'supply', 'scavenge', 'loot', 'medkit', 'med kit', 'first aid', 'bandage', 'resources', 'stuff', 'gear', 'items', 'equipment', 'provisions'],
  FIND: ['find', 'search', 'look for', 'look around for', 'get me', 'bring me', 'fetch', 'grab', 'collect', 'go get', 'gather', 'hunt for', 'scout'],
  WEAPON: ['weapon', 'bat', 'knife', 'axe', 'pipe', 'gun', 'shotgun', 'flare', 'something to fight', 'defend myself', 'armed', 'blade', 'club'],
  HEAL: ['heal', 'patch', 'bandage', 'injured', 'wounded', 'bleeding', 'medic', 'doctor', 'treat', 'fix me up', 'fix up', 'first aid', 'stitch'],
  GIVE: ['give', 'hand over', 'hand me', 'pass me', 'share', 'lend me', 'can i have', 'let me have', 'toss me', 'i need that', 'i need your', 'give me that'],
  KILLER: ['killer', 'him', ' he ', 'monster', 'that guy', 'the man', 'executioner', 'psycho', 'maniac', 'lantern', 'murderer', 'that thing', 'unburdened', 'freak', 'creep', 'big guy', 'tall guy', 'hat guy', 'slasher', ' it '],
  SEEN: ['seen', 'see', 'spot', 'saw', 'where is', 'notice', 'heard', 'hear', 'know where', 'any sign', 'last see', 'where did', 'where was', 'location', 'whereabouts'],
  TRAP: ['trap', 'snare', 'rebind', 'bind', 'set up', 'rig', 'prepare'],
  GARMENT: ['coat', 'poncho', 'clothes', 'clothing', 'shirt', 'vest', 'garment', 'cloak', 'jacket', 'cape', 'outfit', 'undress', 'took off', 'taking off', 'shed', 'layer', 'layers'],
  ESCAPE: ['escape', 'out of here', 'get out', 'leave this', 'exit', 'gate', 'way out', 'run away', 'survive', 'rescue', 'go home', 'get away from here', 'make it out', 'getting out'],
  PLAN: ['plan', 'what now', 'what do we do', 'what should we do', 'what should i do', 'idea', 'next step', 'strategy', 'what is next', 'where do we go', 'how do we'],
  STATUS: ['how are you', 'you ok', 'you okay', 'are you okay', 'are you alright', 'you alright', 'are you hurt', 'you hurt', 'how do you feel', 'feeling', 'how are you doing', 'are you good', 'you good', 'doing okay', 'holding up'],
  IDENTITY: ['who are you', 'your name', 'what is your name', 'introduce', 'tell me about yourself', 'who is this', 'why are you here', 'what are you doing here'],
  PLACE: ['this place', 'what happened', 'history', 'the camp', 'this camp', 'story', 'legend', 'where are we', 'what is going on', 'who is he', 'what is he', 'what is that thing'],
  GREET: ['hi', 'hello', 'hey', 'yo', 'greetings', 'good evening', 'sup', 'howdy', 'hiya'],
  BYE: ['bye', 'goodbye', 'see you', 'later', 'take care', 'farewell'],
  THANKS: ['thanks', 'thank you', 'appreciate', 'cheers', 'thx', 'ty'],
  SORRY: ['sorry', 'apologize', 'my bad', 'forgive me', 'my fault'],
  REASSURE: ['will be okay', 'will be ok', 'protect you', 'trust me', 'you are safe', 'calm down', 'relax', 'i got you', 'we will make it', 'do not worry', 'i promise', 'keep you safe', 'i will not leave', 'not leave you', 'you can trust', 'i am on your side', 'we are in this together', 'stay calm', 'breathe'],
  INSULT: ['stupid', 'idiot', 'coward', 'useless', 'shut up', 'hate you', 'dumb', 'pathetic', 'loser', 'moron', 'worthless', 'get lost'],
  THREAT: ['kill you', 'hurt you', 'i will end you', 'you are next', 'you will die'],
  FLEE: ['run', 'flee', 'get away', 'scatter', 'move it', 'go go', 'leave now', 'get out of here now', 'save yourself', 'run for it'],
  FIGHT: ['fight', 'attack', 'hit him', 'kill him', 'take him down', 'beat him', 'stab him', 'shoot him', 'stun him', 'jump him', 'gang up', 'fight back', 'ambush'],
  RELEASE: ['stop following', 'go away', 'leave me alone', 'you can go', 'on your own', 'do your own thing', 'dismissed', 'free to go', 'go on without', 'split up', 'stop that', 'cancel', 'never mind', 'nevermind', 'forget it', 'stand down', 'you are free'],
  TRUST: ['trust me', 'do you trust', 'trust', 'believe me', 'on my side'],
  YES: ['yes', 'yeah', 'yep', 'sure', 'ok', 'okay', 'alright', 'fine', 'deal', 'agreed', 'right'],
  NO: ['no', 'nope', 'nah', 'never'],
  WHY: ['why'],
  INJURED_SELF: ['i am hurt', 'i am injured', 'i am bleeding', 'heal me', 'help me heal', 'patch me', 'i need healing', 'i need a medkit', 'i am wounded', 'i am dying'],
  INJURED_OTHER: ['the injured', 'injured person', 'someone hurt', 'help them', 'help her', 'help him up', 'wounded friend', 'help the wounded', 'help the injured'],
};

function normalize(raw: string): string {
  let s = ' ' + raw.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"') + ' ';
  for (const [re, rep] of CONTRACTIONS) s = s.replace(re, rep);
  s = s.replace(/[^a-z0-9?' ]+/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ');
  return ' ' + s.trim() + ' ';
}

function has(s: string, key: string): boolean {
  for (const w of CONCEPTS[key]) {
    if (w.startsWith(' ') || w.endsWith(' ')) { if (s.includes(w)) return true; continue; }
    const re = new RegExp(`(^|\\s)${w.replace(/ /g, '\\s+')}(s|es|ed|ing)?(?=\\s|\\?|$)`);
    if (re.test(s)) return true;
  }
  return false;
}

export interface Parsed { intent: string; concepts: Set<string>; question: boolean; negated: boolean; named: string | null; text: string }

export function parse(raw: string, names: { key: string; short: string }[]): Parsed {
  const s = normalize(raw);
  const c = new Set<string>();
  for (const k of Object.keys(CONCEPTS)) if (has(s, k)) c.add(k);
  const first = s.trim().split(' ')[0] ?? '';
  const question = s.includes('?') || ['where', 'what', 'who', 'why', 'how', 'when', 'which', 'have', 'has', 'did', 'do', 'does', 'is', 'are', 'any', 'was', 'were'].includes(first);
  const request = /\b(can|could|would|will) you\b|\bplease\b|\bi need you\b|\bi want you\b|\bwe need\b|\blet us\b/.test(s);
  const negated = /\b(do not|dont|not|stop|never)\s+(\w+\s+)?(follow|come|move|stay|hide|wait)/.test(s);
  let named: string | null = null;
  for (const n of names) if (s.includes(' ' + n.short.toLowerCase())) { named = n.key; break; }
  const isQ = question && !request;
  const where = /\bwhere\b|\bknow\b|\bseen\b|\bany\b|\bfind\b|\bget\b/.test(s);
  let intent = 'unknown';
  const pick = (i: string) => { if (intent === 'unknown') intent = i; };

  if (c.has('RELEASE') || (negated && c.has('FOLLOW'))) pick('release');
  if (c.has('INJURED_SELF')) pick('heal_me');
  if (c.has('INJURED_OTHER') || (c.has('HEAL') && named && !isQ)) pick('heal_other');
  if (c.has('TRAP') || (c.has('GARMENT') && c.has('DISTRACT'))) pick(c.has('DISTRACT') ? 'lure' : (isQ && !/\b(can|could|will) you\b/.test(s) ? 'ask_garment' : 'trap'));
  if (c.has('GARMENT') && isQ) pick('ask_garment');
  if (c.has('FIGHT') && !isQ) pick('fight');
  if (c.has('DISTRACT') && !isQ) pick('distract');
  if (c.has('DISTRACT') && isQ) pick('distract');
  if (c.has('WEAPON') && isQ && where && !c.has('GIVE')) pick('ask_weapon');
  if (c.has('PARTS') && isQ && where && !request) pick('ask_parts');
  if (c.has('KILLER') && c.has('SEEN') && (isQ || /\?/.test(s))) pick('ask_killer');
  if (c.has('GIVE')) pick('give');
  if (c.has('HIDE') && !(isQ && /\bwhere\b/.test(s))) pick('hide');
  if (c.has('HIDE')) pick('ask_hide');
  if (c.has('PARTS') && c.has('FIND')) pick('parts');
  if (c.has('TASK') && (c.has('HELP') || request || !isQ)) pick(c.has('FIND') && c.has('PARTS') ? 'parts' : 'help');
  if ((c.has('SUPPLY') || c.has('WEAPON')) && c.has('FIND') && !isQ) pick('supplies');
  if ((c.has('SUPPLY') || c.has('WEAPON')) && c.has('FIND') && request) pick('supplies');
  if (c.has('HEAL') && c.has('HELP')) pick('heal_other');
  if (c.has('FOLLOW') && !(isQ && c.has('ESCAPE') && !c.has('FOLLOW'))) pick('follow');
  if (c.has('STAY')) pick('stay');
  if (c.has('FLEE') && !c.has('ESCAPE') && !isQ) pick('flee');
  if (c.has('KILLER') && isQ) pick('ask_killer');
  if (c.has('WEAPON') && isQ) pick('ask_weapon');
  if (c.has('TASK') || c.has('PARTS')) pick(isQ ? 'ask_parts' : 'help');
  if (c.has('ESCAPE')) pick('escape');
  if (c.has('PLAN')) pick('plan');
  if (c.has('HELP')) pick('help');
  if (c.has('STATUS') || (c.has('HEAL') && isQ)) pick('status');
  if (c.has('IDENTITY')) pick('identity');
  if (named && (isQ || /\bthink|about|feel|know\b/.test(s))) pick('ask_npc');
  if (c.has('PLACE')) pick('place');
  if (c.has('THREAT')) pick('threat');
  if (c.has('INSULT')) pick('insult');
  if (c.has('REASSURE')) pick('reassure');
  if (c.has('TRUST')) pick('ask_trust');
  if (c.has('SORRY')) pick('sorry');
  if (c.has('THANKS')) pick('thanks');
  if (c.has('BYE')) pick('bye');
  if (c.has('GREET')) pick('greet');
  if (c.has('YES')) pick('yes');
  if (c.has('NO')) pick('no');
  if (c.has('WHY')) pick('why');
  if (c.has('KILLER')) pick('ask_killer');
  return { intent, concepts: c, question: isQ, negated, named, text: s };
}

// ------------------------------------------------------------------ the mind
function pickOne<T>(arr: T[], seed: number): T { return arr[Math.abs(Math.floor(seed)) % arr.length]; }

const ORDER_RISK: Record<OrderKind, number> = {
  follow: 0.2, stay: 0.1, hide: 0.05, help: 0.3, distract: 0.85, supplies: 0.4, heal: 0.2, give: 0.25,
  trap: 0.5, lure: 0.9, parts: 0.4, fight: 0.95, flee: 0, release: 0,
};

export class Mind {
  p: Persona;
  trust: number;
  emo: Emotions = { fear: 0.15, anger: 0, sadness: 0, relief: 0, confidence: 0.3, suspicion: 0.2, grief: 0 };
  memories: Memory[] = [];
  convo: { who: 'player' | 'npc'; text: string; intent?: string; t: number }[] = [];
  relations: Persona['relations'];
  lastIntentT: Record<string, number> = {};
  lastRefusedAt = -99;
  persuaded = 0;
  followSince = -1;
  abandonedT = 0;
  seed = 0;
  lastProposal: OrderKind | null = null;
  pressure = 0; // intimidation from the Killer, fades over time

  constructor(p: Persona) {
    this.p = p; this.trust = p.trust;
    this.relations = JSON.parse(JSON.stringify(p.relations));
    if (p.kind === 'civilian') this.emo.suspicion = 0.4;
  }

  remember(text: string, kind: string, t: number, priority: number, subject?: string) {
    // replace same-kind short-term notes about the same subject
    if (priority < 3) this.memories = this.memories.filter(m => !(m.kind === kind && m.subject === subject && m.priority < 3));
    this.memories.push({ text, kind, t, priority, subject });
    // memory-priority system: keep short-term small, long-term capped
    const shortTerm = this.memories.filter(m => m.priority < 3);
    const longTerm = this.memories.filter(m => m.priority >= 3);
    this.memories = [...longTerm.slice(-14), ...shortTerm.slice(-10)];
  }
  forgetOld(now: number) {
    this.memories = this.memories.filter(m => m.priority >= 3 || now - m.t < 150);
  }
  hasMemory(kind: string): Memory | undefined { for (let i = this.memories.length - 1; i >= 0; i--) if (this.memories[i].kind === kind) return this.memories[i]; return undefined; }

  decay(dt: number, baselineFear: number) {
    const e = this.emo;
    e.fear += (baselineFear - e.fear) * Math.min(1, dt * 0.15);
    e.anger = Math.max(0, e.anger - dt * 0.02); e.relief = Math.max(0, e.relief - dt * 0.05);
    e.sadness = Math.max(0, e.sadness - dt * 0.004); e.grief = Math.max(0, e.grief - dt * 0.002);
    e.suspicion += ((1 - this.trust / 100) * 0.6 - e.suspicion) * Math.min(1, dt * 0.05);
    this.persuaded = Math.max(0, this.persuaded - dt);
    this.pressure = Math.max(0, this.pressure - dt * 0.4);
  }

  addTrust(d: number) { this.trust = Math.max(0, Math.min(100, this.trust + d)); }

  /** 0..100: how close this person is to selling out the main survivor. */
  breakScore(killerStage: number): number {
    const t = this.p.traits;
    let v = this.emo.fear * 45 + (1 - this.trust / 100) * 30 + (killerStage - 1) * 7 + t.selfPreservation * 15 - t.loyalty * 20 - t.courage * 10;
    if (this.hasMemory('abandoned')) v += 15;
    if (this.hasMemory('insult')) v += 8;
    if (this.hasMemory('betrayed')) v += 12;
    if (this.hasMemory('rescued')) v -= 20;
    v += this.pressure;
    return Math.max(0, Math.min(100, v));
  }

  dominantEmotion(): string {
    const e = this.emo;
    const list: [string, number][] = [['Afraid', e.fear], ['Angry', e.anger], ['Grieving', e.grief], ['Sad', e.sadness], ['Relieved', e.relief], ['Confident', e.confidence * 0.8], ['Suspicious', e.suspicion * 0.9]];
    list.sort((a, b) => b[1] - a[1]);
    return list[0][1] < 0.25 ? 'Calm' : list[0][0];
  }

  mood(ctx: DialogueCtx): 'danger' | 'injured' | 'frightened' | 'suspicious' | 'grieving' | 'brave' | 'neutral' {
    if (ctx.killerVisible && ctx.killerDist < 16) return 'danger';
    if (ctx.hp < 50) return 'injured';
    if (this.emo.grief > 0.5) return 'grieving';
    if (this.emo.fear > 0.6 || (this.p.traits.courage < 0.35 && this.emo.fear > 0.4)) return 'frightened';
    if (this.trust < 30 || this.hasMemory('abandoned')) return 'suspicious';
    if (this.p.traits.courage > 0.6) return 'brave';
    return 'neutral';
  }

  willingness(kind: OrderKind, ctx: DialogueCtx): number {
    const t = this.p.traits;
    let w = 0.2 + (this.trust / 100) * 0.55 + t.loyalty * 0.25 + t.courage * 0.35 - this.emo.fear * 0.45;
    w -= ORDER_RISK[kind] * (0.4 + t.selfPreservation * 0.7);
    if (this.hasMemory('rescued')) w += 0.18;
    if (this.hasMemory('abandoned')) w -= 0.3;
    if (this.hasMemory('betrayed')) w -= 0.25;
    if (this.persuaded > 0) w += 0.2;
    if (ctx.killerVisible && ctx.killerDist < 14 && kind !== 'hide' && kind !== 'flee' && kind !== 'release') w -= 0.15 * (1 - t.courage);
    if (kind === 'fight' || kind === 'distract' || kind === 'lure') w += t.aggression * 0.25;
    if (kind === 'heal' || kind === 'help') w += t.empathy * 0.15;
    if (kind === 'trap' || kind === 'parts') w += t.intelligence * 0.1;
    return w;
  }

  // -------------------------------------------------------------- respond
  respond(raw: string, ctx: DialogueCtx): Reply {
    this.seed = Math.floor(ctx.now * 7) + raw.length;
    const names = [{ key: 'player', short: ctx.playerName }, ...ctx.others.map(o => ({ key: o.key, short: o.short }))];
    const ps = parse(raw, names.filter(n => n.key !== this.p.key && n.key !== 'player'));
    this.convo.push({ who: 'player', text: raw, intent: ps.intent, t: ctx.now });
    if (this.convo.length > 30) this.convo.shift();
    const repeated = this.lastIntentT[ps.intent] !== undefined && ctx.now - this.lastIntentT[ps.intent] < 25 && ps.intent.startsWith('ask_');
    this.lastIntentT[ps.intent] = ctx.now;

    let r: Reply;
    if (ctx.playerRole === 'killer') r = this.respondToKiller(ps, ctx);
    else r = this.respondToSurvivor(ps, ctx, repeated);
    this.convo.push({ who: 'npc', text: r.text, t: ctx.now });
    if (r.order) this.lastProposal = null;
    return r;
  }

  private respondToKiller(ps: Parsed, ctx: DialogueCtx): Reply {
    const t = this.p.traits; const sd = this.seed;
    this.emo.fear = Math.min(1, this.emo.fear + 0.3);
    const s = ps.text; const M = ctx.mainName;
    const asksMain = s.includes(' ' + M.toLowerCase()) || /\b(survivor|where is|where are|where did|where they|hiding|tell me where)\b/.test(s);
    const deal = /\b(spare|let you go|let you live|you can live|walk away|go free|i will not hurt|wont hurt|will not kill)\b/.test(s);
    const threat = ps.intent === 'threat' || /\b(or die|or you die|kill you|tell me now|talk or)\b/.test(s);
    this.pressure = Math.min(60, this.pressure + 8 + (threat ? 14 : 0) + (deal ? 6 + t.selfPreservation * 14 : 0) + (ctx.killerStage - 1) * 2);
    if (asksMain || threat || deal) {
      const score = this.breakScore(ctx.killerStage);
      if (score >= BREAK_THRESHOLD) {
        if (ctx.mainPlace) {
          this.remember(`I told the Killer where ${M} was`, 'sold_out', ctx.now, 5, 'player');
          return { text: pickOne([`Okay! OKAY! ${M}'s ${ctx.mainPlace}! Please, just let me go!`, `${M} is ${ctx.mainPlace}! Take them, not me! Please!`, `I'm sorry, I'm sorry... ${ctx.mainPlace}. That's where ${M} is.`], sd), order: { kind: 'flee', at: ctx.now }, intent: 'rat_out', accepted: true, ratOut: true };
        }
        return { text: pickOne([`I don't know where ${M} is! I swear! I'd tell you!`, `I haven't seen ${M} in ages, please, I don't know!`], sd), order: { kind: 'flee', at: ctx.now }, intent: 'rat_out', accepted: false };
      }
      const left = BREAK_THRESHOLD - score;
      const shaky = left < 15;
      const line = shaky
        ? pickOne([`I... no. No. I won't tell you where ${M} is.`, `Don't make me... please... I can't do that to ${M}.`, `Stop asking me! I won't— I can't—`], sd)
        : t.courage > 0.6 ? pickOne([`I'll never tell you where ${M} is. Never.`, `${M}? Go to hell.`, `You'll get nothing from me.`], sd)
        : pickOne([`I don't know anything! Leave me alone!`, `Please, I don't— I won't say.`], sd);
      return { text: line, order: { kind: 'flee', at: ctx.now }, intent: ps.intent, accepted: false };
    }
    let text: string;
    if (t.courage > 0.6 && t.aggression > 0.45) text = pickOne(["Stay back! I swear I'll hit you!", "You want me? Come and get me, freak.", "I'm not afraid of you. Not anymore.", "Whatever you're saying, the answer is no."], sd);
    else if (this.p.style === 'old') text = pickOne(["I know what you are. I've read about you. Go back in the ground.", "Nineteen years I kept this place quiet... and you come back now.", "You won't get the kids. Not while I'm breathing."], sd);
    else if (this.p.style === 'suspicious') text = pickOne(["Don't. Don't come any closer.", "Talking now? You think I'm stupid?", "I'm not playing your game."], sd);
    else text = pickOne(["Please... please, no. I'll do anything.", "Oh God, oh God, he's talking to me—", "Get away from me! Somebody help!"], sd);
    if (ps.intent === 'greet') text = pickOne(["...Hello? No. No no no.", "Don't you DARE say hello to me."], sd);
    return { text, order: { kind: 'flee', at: ctx.now }, intent: ps.intent, accepted: null };
  }

  private respondToSurvivor(ps: Parsed, ctx: DialogueCtx, repeated: boolean): Reply {
    const sd = this.seed; const mood = this.mood(ctx); const st = this.p.style; const P = ctx.playerName;
    const t = this.p.traits;
    const dangerPrefix = mood === 'danger' ? pickOne(["Quiet. He's right there. ", "Shh— he's close. ", "Keep your voice down. ", "He's coming! "], sd) : '';
    const say = (text: string, order: Order | null = null, accepted: boolean | null = null): Reply => ({ text: dangerPrefix + text, order, intent: ps.intent, accepted });
    const abandoned = this.hasMemory('abandoned');
    const rescued = this.hasMemory('rescued');
    if (this.hasMemory('sold_out') && ['greet', 'status', 'ask_trust', 'why', 'insult', 'threat', 'unknown', 'sorry'].includes(ps.intent)) {
      return say(pickOne([`I... I'm sorry. He had me cornered. I told him where you were.`, `Don't look at me like that. He was going to kill me, ${P}.`, `I sold you out. I know. I'd do it again to live... I think.`], sd));
    }

    const command = (kind: OrderKind, lines: { yes: string[]; hesitant?: string[]; no: string[] }, target?: string): Reply => {
      if (ctx.hp < 30 && (kind === 'distract' || kind === 'lure' || kind === 'fight' || kind === 'supplies' || kind === 'parts')) {
        return say(pickOne(["I can barely stand. I'm not running anywhere.", "Look at me. I'm bleeding out here. Ask me again when I'm patched up.", "I can't. Not like this."], sd), null, false);
      }
      const w = this.willingness(kind, ctx);
      if (w >= 0.48) {
        this.addTrust(1);
        let line = pickOne(lines.yes, sd);
        if (rescued && sd % 3 === 0) line += pickOne([" You saved my life back there. I owe you.", " After what you did for me? Anything."], sd);
        return say(line, { kind, target, at: ctx.now }, true);
      }
      if (w >= 0.32 && lines.hesitant) return say(pickOne(lines.hesitant, sd), { kind, target, at: ctx.now }, true);
      this.lastRefusedAt = ctx.now; this.lastProposal = kind;
      if (abandoned) return say(pickOne([`Last time I followed you, you left me behind. Why would I do it again?`, `You walked off and left me alone out there. I remember, ${P}.`, `No. You abandoned me once already.`], sd), null, false);
      if (this.trust < 30) return say(pickOne([`Why should I trust you?`, `I don't even know you. Give me a reason.`, `And what do I get if you're wrong?`], sd), null, false);
      return say(pickOne(lines.no, sd), null, false);
    };

    switch (ps.intent) {
      case 'follow': {
        if (ctx.following) return say(pickOne(["I'm right behind you.", "Already with you. Lead on.", "I'm not going anywhere."], sd));
        if (ctx.hp < 50) {
          const w = this.willingness('follow', ctx);
          if (w > 0.3) return say(pickOne(["I can barely walk. You'll have to help me... but okay.", "Slow down for me, okay? My leg's bad.", "I'll try. Don't leave me behind."], sd), { kind: 'follow', at: ctx.now }, true);
        }
        const yes = st === 'brave' ? ["Sure. I'll watch your back.", "Lead the way. I've got your six.", "Alright, let's move. Stay sharp."] :
          st === 'loyal' ? ["Yeah, I'm with you. Let's go.", "Lead on. Anybody jumps you, they deal with me.", "Fine. But we stick together."] :
          st === 'nervous' ? ["I don't know... where are we going? Okay, okay, I'm coming.", "Please don't go too fast.", "Okay. Okay. Right behind you."] :
          st === 'suspicious' ? ["Fine. But if this goes bad, I'm gone.", "I'll follow. For now.", "Walk first. I'll be watching."] :
          ["Alright, kid. These old legs can still keep up.", "Lead the way. I know these trails if you get lost.", "Let's go. Slow and quiet."];
        const hes = ["I don't know... where are we going?", "Are you sure it's safe? ...Fine. Fine, I'll come.", "Okay, but if he shows up, I'm running."];
        const no = ["I'm not leaving this spot. It's the only place I feel safe.", "No. Out there is where people die.", "Not yet. I need a minute."];
        return command('follow', { yes, hesitant: hes, no });
      }
      case 'stay':
        return command('stay', {
          yes: ["Okay. I'll stay here. Come back for me.", "I'll hold this spot.", "Alright. I'll keep watch.", "Staying put. Don't take long."],
          hesitant: ["Alone? ...Okay. But hurry.", "Just... come back, okay?"],
          no: ["Stay here alone? With him out there? No way.", "I'm not sitting here waiting to die."],
        });
      case 'hide':
        return command('hide', {
          yes: ["Good idea. I'll find somewhere to hide.", "Hiding. Don't let him see where I go.", "Locker it is. Knock twice when it's clear."],
          hesitant: ["In there? It's so small... okay."],
          no: ["Hiding didn't save the last guy.", "I'd rather keep moving."],
        });
      case 'help': {
        const lines = ctx.partsInstalled < ctx.partsTotal || !ctx.transmitDone
          ? { yes: ["Yeah. Show me what needs doing.", "Let's get that tower working. I'll help.", "I'm on it. Two pairs of hands are faster."], hesitant: ["I'm not great with machines but... okay."], no: ["Every time someone works that tower, he hears it. Not me."] }
          : { yes: ["Tell me what you need.", "I'm here. Let's do this."], no: ["I can't right now."] };
        return command('help', lines);
      }
      case 'distract':
        return command('distract', {
          yes: ["I'll draw him off. Be quick about it.", "Hey, ugly! Over here! ...Go, I've got him.", "Leave him to me. I'll make some noise and lose him in the trees."],
          hesitant: ["Me? Be bait? ...Fine. You owe me forever."],
          no: ["Distract HIM? Are you insane? No.", "You want me to run at the guy with the chain? No.", "Absolutely not. Find another way."],
        });
      case 'lure':
        if (!ctx.garment) return say(pickOne(["Lure him where? We don't have anything to trap him with yet.", "If he drops one of those coats, we could trap it. Until then I've got nothing."], sd));
        if (!ctx.garment.trapped) return say(pickOne([`The ${ctx.garment.label} ${ctx.garment.place} isn't rigged yet. Set the trap first, then I'll bring him.`, `Rig the ${ctx.garment.label} first. Then I'll run him right into it.`], sd));
        return command('lure', {
          yes: [`I'll bring him to the ${ctx.garment.label}. Stay clear when he gets tangled.`, `Leading him to the trap. Don't miss your chance.`],
          no: ["Run him right past it? I'll get caught first.", "You do it. I'm not that fast."],
        });
      case 'trap':
        if (!ctx.garment) return say(pickOne(["Trap him with what? If he sheds that coat, then we'll have something to work with.", `Hank says the clothes he throws off can be turned against him. We just need him to drop one.`], sd));
        if (ctx.garment.trapped) return say(`The ${ctx.garment.label} ${ctx.garment.place} is already rigged. Now we just need him to walk into it.`);
        return command('trap', {
          yes: [`On it. I'll rig the ${ctx.garment.label} ${ctx.garment.place}.`, `Good thinking. I'll tie it up so it bites him when he comes close.`, `I'll set it. If he walks over it, he'll have to put it back on.`],
          hesitant: [`Touch his clothes? ...Ugh. Fine.`],
          no: ["Go near his things? He'll know. No.", "You set it. I'll keep watch."],
        });
      case 'supplies':
        return command('supplies', {
          yes: ["I'll look around. Back soon.", "I'll scrounge up whatever I can find.", "Supplies. Got it. Don't wander off."],
          hesitant: ["Alone? ...Okay. Quick look, nothing more."],
          no: ["Go wandering alone? Not a chance.", "I'm not leaving the group."],
        });
      case 'parts':
        if (ctx.partsInstalled >= ctx.partsTotal) return say("The parts are already in. We need to send the call now.");
        return command('parts', {
          yes: ["I'll hunt for radio parts. If I find one, I'll take it straight to the tower.", "I know what they look like. I'll find one.", "Parts for the tower. On it."],
          hesitant: ["I'll look nearby. Not far."],
          no: ["The tower's in the open. He'll see me coming.", "Find them yourself. I'm not going out there."],
        });
      case 'heal_me':
        if (!ctx.playerHurt) return say(pickOne(["You look okay to me. Save the bandages.", "You're not that bad. Keep moving."], sd));
        return command('heal', {
          yes: ctx.hasMedkit ? ["Hold still. I've got a kit.", "Let me see that. This'll sting."] : ["No kit, but I can wrap it. Hold still.", "Come here. I'll do what I can."],
          no: ["I'm not a doctor. And I'm not stopping here.", "Not now. Later."],
        }, 'player');
      case 'heal_other': {
        const who = ps.named ? ctx.others.find(o => o.key === ps.named) : null;
        const target = who?.key ?? (ctx.injuredOther ? ctx.others.find(o => o.short === ctx.injuredOther)?.key : undefined);
        if (!target) return say(pickOne(["Who's hurt? I don't see anyone.", "Nobody's hurt that I know of. Yet."], sd));
        const tn = ctx.others.find(o => o.key === target)!;
        if (!tn.alive) return say(pickOne([`${tn.short}'s gone. There's nothing left to help.`, `We're too late for ${tn.short}.`], sd));
        return command('heal', { yes: [`I'll go help ${tn.short}.`, `On my way to ${tn.short}.`], no: [`${tn.short} can take care of themselves.`] }, target);
      }
      case 'give': {
        const item = ctx.weaponName ?? (ctx.hasMedkit ? 'medkit' : ctx.parts > 0 ? 'radio part' : null);
        if (!item) return say(pickOne(["I've got nothing. Empty hands.", "Give you what? I don't have anything.", "I wish I had something. I don't."], sd));
        if (this.trust < 40 && ctx.weaponName && this.p.traits.selfPreservation > 0.6) return say(pickOne([`My ${item}? So you can run off with it? No.`, "This is all I've got to defend myself. No."], sd), null, false);
        return command('give', { yes: [`Here, take the ${item}.`, `Take it. You'll use the ${item} better than me.`], no: [`I need the ${item}. Sorry.`] });
      }
      case 'fight':
        return command('fight', {
          yes: ["Let's take him down together!", "Finally. Let's hit him!", "I'm with you. Swing hard!"],
          hesitant: ["Fight HIM? ...If you go first."],
          no: ["Fight that thing? I'm not suicidal.", "No. We run, we hide, we get out."],
        });
      case 'flee':
        return say(pickOne(["Go! Go!", "Running!", "Move!"], sd), { kind: 'flee', at: ctx.now }, true);
      case 'release':
        if (!ctx.currentOrder) return say(pickOne(["I wasn't doing anything for you anyway.", "Sure. I'll do my own thing."], sd));
        this.followSince = -1;
        return say(pickOne(["Okay. I'll look after myself.", "Fine. Good luck out there.", "Alright. Find me if you need me."], sd), { kind: 'release', at: ctx.now }, true);
      case 'ask_killer': {
        if (ctx.killerVisible) return say(pickOne([`He's right there! ${ctx.killerDist < 8 ? 'RUN!' : 'Don\'t let him see us.'}`, "Are you blind? He's RIGHT THERE.", "Look! Over there, with the lantern!"], sd));
        if (ctx.killerLastPlace && ctx.killerLastAgo !== null) {
          const ago = ctx.killerLastAgo < 20 ? 'just now' : ctx.killerLastAgo < 70 ? 'about a minute ago' : `a few minutes ago`;
          const stageNote = ctx.killerStage >= 2 ? pickOne([" And he's been shedding. He's faster now.", " He's stripped off some of those layers. That's bad."], sd) : '';
          let line = repeated ? `Like I said, ${ctx.killerLastPlace}, ${ago}.` : pickOne([`I saw him ${ctx.killerLastPlace}, ${ago}.`, `Last time I saw him he was ${ctx.killerLastPlace}. That was ${ago}.`, `Yes. ${ctx.killerLastPlace}, ${ago}. I could see the lantern through the trees.`], sd);
          return say(line + stageNote);
        }
        return say(pickOne(["No. But I heard the chain dragging somewhere. Haven't seen him since.", "Not yet. Every time a light moves in the trees I think it's him.", "No sign. I don't trust that either."], sd));
      }
      case 'ask_weapon': {
        if (ctx.weaponName && t.empathy > 0.6 && this.trust > 55) return say(`I've got this ${ctx.weaponName}. ${ctx.knownWeapon ? `There's also a ${ctx.knownWeapon.name} ${ctx.knownWeapon.place}.` : 'Ask and maybe I\'ll hand it over.'}`);
        if (ctx.knownWeapon) return say(pickOne([`I saw a ${ctx.knownWeapon.name} ${ctx.knownWeapon.place}.`, `Check ${ctx.knownWeapon.place}. There's a ${ctx.knownWeapon.name} there.`, `There was a ${ctx.knownWeapon.name} ${ctx.knownWeapon.place}. Hope it's still there.`], sd));
        return say(pickOne(["The cabins, maybe. People left all kinds of junk behind.", "No idea. Try the boathouse or the director's office.", "Haven't seen any. Check the cabins."], sd));
      }
      case 'ask_parts': {
        const prog = `We've got ${ctx.partsInstalled} of ${ctx.partsTotal} parts in the tower.`;
        if (ctx.partsInstalled >= ctx.partsTotal) return ctx.transmitDone ? say("The call went out! The gate should be open. GO!") : say("All the parts are in. Someone has to send the call from the panel. It'll be loud.");
        if (ctx.knownPart) return say(`${prog} I saw a radio part ${ctx.knownPart}.`);
        return say(pickOne([`${prog} Try the cabins and the sheds. They're small grey boxes with a red light.`, `${prog} I don't know where the rest are. Somewhere in the buildings.`], sd));
      }
      case 'ask_hide':
        return say(pickOne(["The lockers in the cabins. Get in, hold your breath, and pray he doesn't check.", "There's a locker in nearly every building. He searches them, though.", "Lockers. Don't hide where he saw you go."], sd));
      case 'ask_garment':
        if (ctx.garment) return say(pickOne([`His ${ctx.garment.label} is lying ${ctx.garment.place}. If we rig it, it'll bind him when he walks past. He'll have to put it back on.`, `I saw the ${ctx.garment.label} ${ctx.garment.place}. ${ctx.garment.trapped ? 'It\'s already rigged.' : 'We could turn it into a trap.'}`], sd));
        return say(pickOne(["Every layer he takes off makes him stronger. But Hank says the clothes can be used against him.", "If he throws off that poncho, watch where it lands. We can rig it into a trap."], sd));
      case 'escape':
      case 'plan': {
        if (ctx.gateOpen) return say(pickOne(["The gate's open! Get to the front gate, now!", "South! The front gate! Run!"], sd));
        if (ctx.partsInstalled >= ctx.partsTotal) return say("Everything's installed. Someone has to send the call from the tower panel. Then the gate opens and we run.");
        const n = ctx.partsTotal - ctx.partsInstalled;
        return say(pickOne([`Plan's simple: find ${n} more radio part${n > 1 ? 's' : ''}, put them in the tower panel up north, call for help, then run for the front gate.`, `We fix the radio tower. ${n} part${n > 1 ? 's' : ''} left. Call the rangers, they open the gate, we leave.`, `We need to get out of here, I know. The tower's our way out. ${n} more part${n > 1 ? 's' : ''}.`], sd));
      }
      case 'status': {
        const em = this.dominantEmotion();
        if (ctx.hp < 50) return say(pickOne(["I'm hurt. Bad. I could use a medkit.", "I can barely walk. Don't leave me.", "I'm bleeding. I'll live... I think."], sd));
        if (this.emo.grief > 0.4) { const m = this.hasMemory('death'); return say(m ? `${m.subject ?? 'They'}... they're gone. I can't stop thinking about it.` : "Not good. Not after what happened."); }
        if (em === 'Afraid') return say(pickOne(["Terrified. Honestly.", "My hands won't stop shaking.", "I keep hearing that chain."], sd));
        if (em === 'Angry') return say(pickOne(["Angry. I want to hurt him back.", "Pissed off. Let's make him pay."], sd));
        if (em === 'Suspicious') return say(pickOne(["I'm fine. Why do you care?", "Watching my back. Like you should be."], sd));
        if (em === 'Relieved') return say(pickOne(["Better, thanks to you.", "Breathing again. Barely."], sd));
        return say(pickOne(["I'm holding up. Let's keep moving.", "Still alive. That counts for something.", "Okay. Focused."], sd));
      }
      case 'identity':
        return say(this.p.bio);
      case 'place':
        return say(this.p.placeLine);
      case 'ask_npc': {
        const o = ctx.others.find(x => x.key === ps.named);
        if (!o) return say("Who?");
        const rel = this.relations[o.key];
        if (!o.alive) return say(pickOne([`${o.short} is dead. I saw it.`, `Don't. ${o.short}'s gone.`], sd));
        const where = ` Last I saw, ${o.short} was ${o.place}.`;
        if (!rel) return say(`${o.short}? I barely know them.` + where);
        const l = rel.kind === 'sibling' ? `${o.short}'s my brother. If anything happens to him, I don't know what I'd do.` :
          rel.kind === 'friend' ? (rel.affinity > 0.5 ? `${o.short}'s my friend. I'd trust them with my life.` : `${o.short}'s alright.`) :
          rel.kind === 'rival' ? `${o.short}? Don't get me started. Watch your back around them.` :
          rel.kind === 'protective' ? `${o.short} is a good kid. I'm keeping an eye on them.` :
          `${o.short}... I don't trust them.`;
        return say(l + where);
      }
      case 'ask_trust':
        if (this.trust > 70) return say(pickOne([`I trust you, ${P}. Don't make me regret it.`, "Yeah. You've earned it."], sd));
        if (this.trust > 45) return say(pickOne(["More or less. Keep it that way.", "Getting there."], sd));
        return say(pickOne(["Trust you? I just met you.", "Not yet. Show me."], sd));
      case 'reassure': {
        this.addTrust(5); this.emo.fear = Math.max(0, this.emo.fear - 0.15); this.persuaded = 25;
        if (this.lastProposal) return say(pickOne(["...Okay. Okay. Ask me again.", "You really mean that? Then ask me again. I'll try.", "Alright. I'll trust you on this one."], sd));
        return say(pickOne(["...Thanks. I needed that.", "I hope you're right.", "Okay. Breathing. I'm breathing."], sd));
      }
      case 'insult':
        this.addTrust(-8); this.emo.anger = Math.min(1, this.emo.anger + 0.3);
        this.remember(`${P} insulted me`, 'insult', ctx.now, 2, 'player');
        return say(pickOne(["Wow. Remind me why I'd help you.", "Say that again and you're on your own.", "Real nice. I'll remember that."], sd));
      case 'threat':
        this.addTrust(-20); this.emo.fear = Math.min(1, this.emo.fear + 0.2);
        this.remember(`${P} threatened me`, 'betrayed', ctx.now, 4, 'player');
        return say(pickOne(["What the hell is wrong with you?", "Stay away from me.", "You're as bad as he is."], sd), { kind: 'release', at: ctx.now }, false);
      case 'sorry':
        this.addTrust(4);
        if (abandoned) { this.memories = this.memories.filter(m => m.kind !== 'abandoned'); this.addTrust(6); return say("...Fine. I forgive you. Don't leave me like that again."); }
        return say(pickOne(["It's fine. Just get us out.", "Forget it."], sd));
      case 'thanks':
        this.addTrust(2);
        return say(pickOne(["Don't thank me yet.", "Thank me when we're out.", "Anytime."], sd));
      case 'greet':
        if (ctx.killerVisible) return say("No time for hellos!");
        if (abandoned) return say(pickOne([`Oh. You're back. Nice of you to remember me.`, `${P}. You left me out there.`], sd));
        if (rescued) return say(pickOne([`${P}! You're okay. Thank you for earlier.`, `Hey. I owe you one.`], sd));
        return say(pickOne([st === 'old' ? "Evening. Keep your voice low, the woods carry sound." : st === 'suspicious' ? "...What do you want?" : st === 'nervous' ? "H-hi. Please tell me you have a plan." : "Hey. You alright?", "Hey. Glad you're not dead.", `${P}. Talk fast, we shouldn't stand still.`], sd));
      case 'bye':
        return say(pickOne(["Be careful.", "Don't die out there.", "See you at the gate."], sd));
      case 'yes':
        if (this.lastProposal) return say("Then ask me properly and maybe I'll do it.");
        return say(pickOne(["Okay.", "Alright then.", "Good."], sd));
      case 'no':
        return say(pickOne(["Fine.", "Suit yourself.", "Okay..."], sd));
      case 'why':
        return say(pickOne(["Because I'd like to live through tonight.", "Because that's how we survive this.", "Don't ask me why. Ask him."], sd));
      default: {
        if (mood === 'danger') return say(pickOne(["Not now!", "Later! He's coming!"], sd));
        const hint = pickOne(["Tell me what you need. Follow, stay, hide, help with the tower... I can do that.", "Say it plain. Do you want me to come with you? Hide? Help?", "I'm not following. Ask me about the killer, weapons, the radio, or tell me what to do."], sd);
        return say(pickOne([`What? `, `Sorry, I don't get it. `, st === 'old' ? "Speak up, kid. " : "Huh? "], sd) + hint);
      }
    }
  }
}

// ------------------------------------------------------------------ ambient chatter
export interface AmbientCtx {
  aPlace: string; killerSeenByA: { place: string; ago: number } | null;
  garment: { label: string; place: string } | null; deadName: string | null;
  aHurt: boolean; partsInstalled: number; partsTotal: number; killerStage: number; shedWitnessed: boolean;
}

export function ambientExchange(a: Mind, b: Mind, ctx: AmbientCtx, seed: number): [Mind, string][] {
  const A = a.p.short, B = b.p.short;
  const rel = a.relations[b.p.key];
  const opts: [Mind, string][][] = [];
  if (ctx.killerSeenByA && ctx.killerSeenByA.ago < 90) opts.push([[a, `${B}, I saw him ${ctx.killerSeenByA.place}. Stay away from there.`], [b, pickOne([`God. Okay. Thanks, ${A}.`, `Was he coming this way?`, `Then we're going the other way.`], seed)]]);
  if (ctx.aHurt) opts.push([[a, pickOne([`${B}... do you have anything for this? I'm bleeding.`, `My leg's bad. If you find a medkit, I need it.`], seed)], [b, pickOne([`Hold on. I'll look for a kit.`, `Keep pressure on it. We'll find something.`, `Just stay off it. Please.`], seed)]]);
  if (ctx.garment) opts.push([[a, pickOne([`Did you see his ${ctx.garment.label} ${ctx.garment.place}? He just threw it off.`, `His ${ctx.garment.label} is lying ${ctx.garment.place}.`], seed)], [b, pickOne([`Hank says his clothes can bind him. If someone rigs it...`, `He's getting stronger. We need to do something!`, `Don't touch it. ...Or maybe we should. As a trap.`], seed)]]);
  if (ctx.shedWitnessed) opts.push([[a, `He's taking off layers. Every time he does, he moves faster.`], [b, `Then we make him put them back on.`]]);
  if (ctx.deadName) opts.push([[a, pickOne([`I keep seeing ${ctx.deadName}... we just left them there.`, `${ctx.deadName} didn't deserve that.`], seed)], [b, pickOne([`Don't. Not now. Later we can grieve.`, `I know. I know.`], seed)]]);
  opts.push([[a, `If we get all ${ctx.partsTotal} parts into the tower, someone has to send the call. Then the gate opens.`], [b, pickOne([`And then we run like hell for the front gate.`, `The tower's wide open. He'll hear the whole thing.`, `${ctx.partsInstalled} down. Not enough.`], seed)]]);
  if (rel && (rel.kind === 'rival' || rel.kind === 'distrust')) opts.push([[a, `We should split up. We'll cover more ground.`], [b, `Splitting up is how people die out here.`], [a, `Then stay with me if you're scared.`]]);
  if (rel && rel.kind === 'sibling') opts.push([[a, `When we get out, I'm never letting you plan a trip again.`], [b, `Deal. Just... stay close, okay?`]]);
  if (rel && rel.kind === 'friend') opts.push([[a, `Stay together this time. Promise me.`], [b, `I promise. Nobody gets left behind.`]]);
  if (rel && rel.kind === 'protective') opts.push([[a, `You stay near me, you hear? I know where to hide.`], [b, `Thanks, Hank. Really.`]]);
  if (ctx.killerStage >= 4) opts.push([[a, `He tore off his trousers too. Nothing's slowing him down now.`], [b, `Then rig them. Every layer we bind is one less step he has on us.`]]);
  if (ctx.killerStage >= 3) opts.push([[a, `Did you see him? No shirt, no coat... he's unleashed now.`], [b, `He's faster than ever. Find his clothes. Rig them.`]]);
  return opts[Math.abs(seed) % opts.length];
}

/** Lines an NPC calls out when witnessing the Killer shed a layer. */
export function shedWarning(m: Mind, seed: number, kind: string): string {
  const coat = kind === 'poncho' ? 'his coat' : kind === 'upper' ? 'his shirt' : 'his trousers';
  return pickOne([`Did you see that? He just took off ${coat}!`, `He's getting stronger. We need to do something!`, `He threw off ${coat}! Watch out, he's faster now!`, m.p.style === 'old' ? `He's shedding... just like the stories said.` : `Why is he taking his clothes off?! That can't be good.`], seed);
}
