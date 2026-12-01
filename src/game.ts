// Match orchestration: actors, rules, combat, objectives, conversations, camera and HUD.
import * as THREE from 'three';
import { World, type Locker } from './world';
import { Nav } from './space';
import { Actor, Killer, WEAPONS, STAGES } from './actors';
import { Rig, KillerRig, makeWeaponMesh, makeDroppedGarment, type WeaponId, type GarmentKind, type Look } from './rig';
import { KillerAI, SurvivorAI } from './ai';
import { ModelRig, loadCharacterModel, ROWAN_MODEL } from './modelrig';
import { Mind, PERSONAS, ambientExchange, shedWarning, BREAK_THRESHOLD, type DialogueCtx } from './dialogue';
import { Sfx, Voice } from './audio';
import { UI, $, esc } from './ui';

type TesanaSDK = { gameplay: { levelStart(o: object): void; levelComplete(o: object): void; levelFail(id: string, r: string): void; death(o: object): void; score(o: object): void }; track(n: string, o: object): void };
const T = () => (window as unknown as { Tesana?: TesanaSDK }).Tesana;

export interface Pickup { id: number; kind: 'weapon' | 'medkit' | 'part'; weapon?: WeaponId; held?: { dur: number; ammo: number }; pos: THREE.Vector3; mesh: THREE.Object3D; taken: boolean; place: string }
export interface Garment { id: number; kind: GarmentKind; label: string; mesh: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Vector3; landed: boolean; expires: number; trapped: boolean; prep: number; glyph: THREE.Mesh; gone: boolean }
export interface Noise { x: number; z: number; r: number; t: number; kind: string; src: Actor | null }
interface Fire { pos: THREE.Vector3; r: number; t: number; mesh: THREE.Group }
interface Projectile { kind: 'fire' | 'chain' | 'flare'; pos: THREE.Vector3; vel: THREE.Vector3; owner: Actor; life: number; mesh: THREE.Object3D; start: THREE.Vector3; target?: THREE.Vector3 }
export interface NPC { key: string; actor: Actor; mind: Mind; ai: SurvivorAI }

export const MATCH_TIME = 720;
export const GARMENT_LIFETIME = 150; // seconds a shed garment stays in the world
const PARTS_TOTAL = 3;

const LOOKS: Record<string, Look> = {
  rowan: { skin: 0xc89a7a, shirt: 0x34404e, jacket: 0x5a3a22, pants: 0x262833, hair: 0x2a1a10, hairStyle: 'short', height: 1.78, build: 1 },
  carimaya: { skin: 0xb07a58, shirt: 0x2a2228, pants: 0x3a3040, hair: 0x1a0e0a, hairStyle: 'curly', height: 1.68, build: 0.9, jacket: 0x6a2a30 },
  marcus: { skin: 0x5a3a28, shirt: 0x6a2a2a, pants: 0x2a2a2a, hair: 0x111111, hairStyle: 'short', height: 1.93, build: 1.28, beard: 0x151010 },
  eli: { skin: 0xd8b090, shirt: 0xc8c0a8, pants: 0x3a3a46, hair: 0x5a3a20, hairStyle: 'short', height: 1.74, build: 0.9, glasses: true, jacket: 0x4a5a3a },
  nora: { skin: 0xe8c8b0, shirt: 0x3a4a3a, pants: 0x2a2a30, hair: 0xd8d0e0, hairStyle: 'ponytail', height: 1.7, build: 0.9, jacket: 0x2a3a4a },
  hank: { skin: 0xc89a80, shirt: 0x5a4a30, pants: 0x3a3020, hair: 0x9a9a9a, hairStyle: 'short', height: 1.76, build: 1.1, beard: 0xbbbbbb, cap: 0x6a2a1a, jacket: 0x3a4a2a },
};
const NPC_START: Record<string, [number, number]> = { carimaya: [-2.5, 12], eli: [2.5, 12.5], marcus: [13, 2], nora: [30, -21], hank: [-27, -16] };

const GARMENT_LABEL: Record<GarmentKind, string> = { poncho: 'Poncho', upper: 'Vest & Shirt', lower: 'Trousers' };

interface Save { saveVersion: number; survivorXp: number; killerXp: number; matches: number }
function loadSave(): Save {
  const d: Save = { saveVersion: 1, survivorXp: 0, killerXp: 0, matches: 0 };
  try {
    const raw = localStorage.getItem('soleSurvivor.save');
    if (!raw) return d;
    const o = JSON.parse(raw) as Record<string, unknown>;
    for (const k of ['survivorXp', 'killerXp', 'matches'] as const) if (typeof o[k] === 'number' && isFinite(o[k] as number)) d[k] = o[k] as number;
  } catch { /* keep defaults */ }
  return d;
}
export const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 120)) + 1;
const xpFor = (lvl: number) => (lvl - 1) * (lvl - 1) * 120;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.08, 400);
  world: World;
  get space() { return this.world.space; }
  nav: Nav;
  sfx = new Sfx();
  voice = new Voice();
  ui = new UI();
  resolveFn: (p: THREE.Vector3, r: number) => void;

  state: 'title' | 'charsel' | 'playing' | 'ended' = 'title';
  role: 'survivor' | 'killer' = 'survivor';
  difficulty = 1;
  time = 0; timeLeft = MATCH_TIME;
  actors: Actor[] = [];
  killer!: Killer;
  player!: Actor;
  opponent: Actor | null = null;
  killerAI: KillerAI | null = null;
  opponentAI: SurvivorAI | null = null;
  npcs: NPC[] = [];
  pickups: Pickup[] = [];
  garments: Garment[] = [];
  noises: Noise[] = [];
  fires: Fire[] = [];
  projectiles: Projectile[] = [];
  partsInstalled = 0; partsTotal = PARTS_TOTAL;
  installProg = 0; transmitProg = 0; transmitDone = false; gateOpen = false; gateTimer = -1;
  assistT = 0;
  private nextPickupId = 1; private nextGarmentId = 1;
  fireLight: THREE.PointLight;
  flashlight: THREE.SpotLight;
  showcase: KillerRig | null = null;

  // input
  keys = new Set<string>(); pressed = new Set<string>(); mouseDown = [false, false, false]; clicked = [false, false, false];
  camYaw = Math.PI; camPitch = 0.18; sens = 1;
  locked = false;
  chatNpc: NPC | null = null;
  paused = false;
  holdProg = 0;
  ambientQueue: { a: Actor; text: string; at: number }[] = [];
  ambientT = 15; pairT = new Map<string, number>();
  shedWitnessed = false;
  deadNames: string[] = [];
  stats = { hits: 0, stuns: 0, traps: 0, sheds: 0, hidden: 0, talks: 0, orders: 0, kills: 0 };
  save = loadSave();
  quality = 2; slowFrames = 0; frameWin = 0;
  hurtFlash = 0; blindFlash = 0;
  lastHudT = 0; lastChaseToastT = -99;
  endInfo: { win: boolean; title: string; sub: string } | null = null;
  raycaster = new THREE.Raycaster();
  ttsOn = true;
  revealUntil = 0;
  ratCount = 0;

  constructor(public container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.world = new World(this.scene);
    this.nav = new Nav(this.world.space);
    this.resolveFn = (p, r) => this.world.space.resolve(p, r);
    this.fireLight = new THREE.PointLight(0xff6a20, 0, 10, 1.6); this.scene.add(this.fireLight);
    this.flashlight = new THREE.SpotLight(0xfff0d8, 0, 26, 0.42, 0.5, 1.2);
    this.scene.add(this.flashlight); this.scene.add(this.flashlight.target);
    this.scene.add(this.camera);
    const fill = new THREE.PointLight(0xc8b0d8, 6, 9, 1.4); fill.position.set(0, 0.6, 0.5); this.camera.add(fill);
    this.resize();
    this.bindInput();
    this.bindMenus();
    this.enterTitle();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setQuality(q: number) {
    this.quality = q;
    const dpr = window.devicePixelRatio;
    this.renderer.setPixelRatio(q === 0 ? Math.min(dpr, 0.75) : q === 1 ? Math.min(dpr, 1) : Math.min(dpr, 1.6));
    this.renderer.shadowMap.enabled = q > 0;
    this.world.moon.castShadow = q > 0;
    const size = q === 2 ? 2048 : 1024;
    if (this.world.moon.shadow.mapSize.x !== size) { this.world.moon.shadow.mapSize.set(size, size); this.world.moon.shadow.map?.dispose(); this.world.moon.shadow.map = null; }
    this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
    document.querySelectorAll('#qual button').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.q === String(q)));
    this.resize();
  }

  // ================================================================ menus
  bindMenus() {
    let role: 'survivor' | 'killer' = 'survivor';
    document.querySelectorAll('.role').forEach(el => el.addEventListener('click', () => {
      document.querySelectorAll('.role').forEach(x => x.classList.remove('sel')); el.classList.add('sel');
      role = (el as HTMLElement).dataset.role as 'survivor' | 'killer'; this.sfx.start(); this.sfx.ui();
    }));
    document.querySelectorAll('#diff button').forEach(el => el.addEventListener('click', () => {
      document.querySelectorAll('#diff button').forEach(x => x.classList.remove('on')); el.classList.add('on');
      this.difficulty = Number((el as HTMLElement).dataset.d); this.sfx.start(); this.sfx.ui();
    }));
    const tts1 = $('ttsopt') as HTMLInputElement, tts2 = $('ttsopt2') as HTMLInputElement;
    const setTts = (v: boolean) => { this.ttsOn = v; this.voice.ttsOn = v; tts1.checked = v; tts2.checked = v; if (!v) this.voice.hush(); };
    tts1.addEventListener('change', () => setTts(tts1.checked)); tts2.addEventListener('change', () => setTts(tts2.checked));
    $('startbtn').addEventListener('click', () => { this.sfx.start(); if (role === 'survivor') this.openCharSelect(); else this.startMatch(role); });
    this.buildCharSelect();
    loadCharacterModel(ROWAN_MODEL);
    $('resume').addEventListener('click', () => this.setPaused(false));
    $('quit').addEventListener('click', () => { this.setPaused(false); this.enterTitle(); });
    $('again').addEventListener('click', () => this.startMatch(this.role));
    $('swap').addEventListener('click', () => this.startMatch(this.role === 'survivor' ? 'killer' : 'survivor'));
    $('totitle').addEventListener('click', () => this.enterTitle());
    ($('sens') as HTMLInputElement).addEventListener('input', e => { this.sens = Number((e.target as HTMLInputElement).value); });
    document.querySelectorAll('#qual button').forEach(el => el.addEventListener('click', () => this.setQuality(Number((el as HTMLElement).dataset.q))));
    $('micinfo').textContent = this.voice.micSupported ? 'Push-to-talk (hold V or 🎙 in a conversation). Uses your browser\'s speech service, which may need internet. Never listens in the background.' : 'Not supported in this browser. Typing always works.';
    // chat
    const send = () => { const v = this.ui.chatinput.value.trim(); if (v) { this.ui.chatinput.value = ''; this.playerSays(v); } };
    $('chatsend').addEventListener('click', send);
    this.ui.chatinput.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') send();
      if (e.key === 'Escape') this.closeChat();
    });
    this.ui.chatinput.addEventListener('keyup', e => e.stopPropagation());
    const mic = $('mic') as HTMLButtonElement;
    if (!this.voice.micSupported) { mic.disabled = true; mic.title = 'Speech recognition is not available in this browser. Type instead.'; }
    mic.addEventListener('pointerdown', e => { e.preventDefault(); this.voice.startListening(); });
    mic.addEventListener('pointerup', () => this.voice.stopListening());
    mic.addEventListener('pointerleave', () => this.voice.stopListening());
    this.voice.onState = s => {
      mic.classList.toggle('on', s === 'listening');
      const ms = $('micstate');
      ms.textContent = s === 'listening' ? 'Listening… release to send' :
        s === 'blocked' ? 'Microphone blocked. Allow mic access in your browser, or just type.' :
        s === 'nospeech' ? "Didn't catch that. Try again or type." :
        s === 'network' ? 'Speech service unreachable (needs internet). Typing still works.' :
        s === 'error' ? 'Voice input failed. Typing still works.' : 'Hold 🎙 or V to speak · Enter to send · Esc to leave';
    };
    this.voice.onText = (t, final) => {
      this.ui.chatinput.value = t;
      if (final && t && this.chatNpc) { this.ui.chatinput.value = ''; this.playerSays(t); }
    };
    this.updateLevelLine();
  }

  updateLevelLine() {
    const s = this.save;
    $('levelline').textContent = `Survivor level ${levelOf(s.survivorXp)} · Killer level ${levelOf(s.killerXp)} · ${s.matches} match${s.matches === 1 ? '' : 'es'} played`;
  }

  // ================================================================ character select
  charPreview: ModelRig | null = null;
  buildCharSelect() {
    const grid = $('csgrid');
    let html = `<button class="cslot sel" data-c="rowan"><div class="por rowan"></div><span>ROWAN</span></button>`;
    for (let i = 0; i < 12; i++) html += `<div class="cslot locked"><div class="por">?</div><span>COMING SOON</span></div>`;
    grid.innerHTML = html;
    grid.querySelector('.cslot.sel')!.addEventListener('click', () => this.sfx.ui());
    $('csplay').addEventListener('click', () => { this.sfx.start(); this.closeCharSelect(); this.startMatch('survivor'); });
    $('csback').addEventListener('click', () => { this.sfx.ui(); this.closeCharSelect(); this.ui.show('title', true); });
  }
  openCharSelect() {
    this.state = 'charsel';
    this.ui.show('title', false); this.ui.show('charsel', true);
    if (this.showcase) this.showcase.root.visible = false;
    if (!this.charPreview) { this.charPreview = new ModelRig(LOOKS.rowan); this.scene.add(this.charPreview.root); }
    this.charPreview.root.position.set(3.2, 0, 13.6); this.charPreview.root.rotation.y = 0.4;
    this.charPreview.root.visible = true;
  }
  closeCharSelect() {
    this.ui.show('charsel', false);
    if (this.charPreview) this.charPreview.root.visible = false;
    if (this.showcase) this.showcase.root.visible = true;
    if (this.state === 'charsel') this.state = 'title';
  }

  enterTitle() {
    this.clearMatch();
    this.state = 'title';
    this.ui.show('charsel', false); this.ui.show('title', true); this.ui.show('hud', false); this.ui.show('endscr', false); this.ui.show('pause', false); this.ui.show('chat', false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.showcase = new KillerRig();
    this.showcase.root.position.set(1.5, 0, 15.5); this.showcase.root.rotation.y = Math.PI * 0.85;
    this.scene.add(this.showcase.root);
    this.updateLevelLine();
  }

  setPaused(p: boolean) {
    if (this.state !== 'playing') return;
    this.paused = p;
    this.ui.show('pause', p);
    if (p) { this.voice.hush(); $('pausectrl').innerHTML = this.controlsHtml(); }
    if (!p && !this.chatNpc) this.requestLock();
  }

  controlsHtml() {
    return this.role === 'survivor'
      ? '<b>WASD</b> move<br><b>Mouse</b> look<br><b>Shift</b> sprint<br><b>C</b> crouch (quiet)<br><b>Left click</b> attack / shoot<br><b>E</b> pick up, hide, hold for tower & traps<br><b>T</b> talk to someone nearby<br><b>Q</b> use medkit<br><b>F</b> flashlight<br><b>V</b> push-to-talk in a conversation'
      : '<b>WASD</b> move<br><b>Mouse</b> look<br><b>Left click</b> Chain swing<br><b>Right click</b> Kindling (lantern fire)<br><b>Q</b> Chain Snare<br><b>Shift</b> Blazing Pursuit<br><b>R</b> Shed the Burden<br><b>E</b> search lockers, break traps<br><b>T</b> speak to someone nearby<br>Red rings show sounds you hear';
  }

  // ================================================================ match setup
  clearMatch() {
    for (const a of this.actors) this.scene.remove(a.rig.root);
    for (const p of this.pickups) this.scene.remove(p.mesh);
    for (const g of this.garments) { this.scene.remove(g.mesh); this.scene.remove(g.glyph); }
    for (const f of this.fires) this.scene.remove(f.mesh);
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    if (this.showcase) { this.scene.remove(this.showcase.root); this.showcase = null; }
    if (this.charPreview) this.charPreview.root.visible = false;
    for (const l of this.world.lockers) l.occupant = null;
    this.actors = []; this.npcs = []; this.pickups = []; this.garments = []; this.fires = []; this.projectiles = []; this.noises = [];
    this.ambientQueue = []; this.deadNames = []; this.shedWitnessed = false;
    this.killerAI = null; this.opponentAI = null; this.opponent = null; this.chatNpc = null;
    this.partsInstalled = 0; this.installProg = 0; this.transmitProg = 0; this.transmitDone = false; this.gateOpen = false; this.gateTimer = -1;
    this.world.space.gateOpen = false; this.world.gateOpenT = 0; this.world.gateDoors[0].rotation.y = 0; this.world.gateDoors[1].rotation.y = 0;
    (this.world.towerStatus.material as THREE.MeshBasicMaterial).color.set(0x661010);
    this.flashlight.intensity = 0; this.fireLight.intensity = 0;
    this.ui.clearOverlays(); this.voice.hush();
  }

  startMatch(role: 'survivor' | 'killer') {
    this.clearMatch();
    this.role = role; this.state = 'playing'; this.paused = false;
    this.time = 0; this.timeLeft = MATCH_TIME;
    this.stats = { hits: 0, stuns: 0, traps: 0, sheds: 0, hidden: 0, talks: 0, orders: 0, kills: 0 };
    this.endInfo = null; this.ambientT = 12; this.pairT.clear();
    this.ui.show('title', false); this.ui.show('endscr', false); this.ui.show('hud', true); this.ui.show('pause', false);
    // killer
    const k = new Killer(); this.killer = k; this.addActor(k);
    k.pos.set(-4, 0, -36); k.yaw = 0;
    // survivor (player or AI opponent)
    const rowan = new Actor('Rowan', 'survivor', new ModelRig(LOOKS.rowan)); this.addActor(rowan);
    rowan.pos.set(0, 0, 40); rowan.yaw = Math.PI;
    if (role === 'survivor') {
      this.player = rowan; rowan.isPlayer = true;
      this.killerAI = new KillerAI(k, this);
      this.camYaw = Math.PI; this.camPitch = 0.15;
    } else {
      this.player = k; k.isPlayer = true;
      this.opponent = rowan; this.opponentAI = new SurvivorAI(rowan, this, 'opponent', null);
      this.camYaw = 0; this.camPitch = 0.15;
    }
    // NPCs
    for (const p of PERSONAS) {
      const a = new Actor(p.name, 'survivor', new Rig(LOOKS[p.key]));
      const [x, z] = NPC_START[p.key]; a.pos.set(x, 0, z); a.yaw = Math.random() * 6;
      if (p.key === 'hank') a.hp = 42;
      this.addActor(a);
      const mind = new Mind(p);
      const ai = new SurvivorAI(a, this, p.kind === 'civilian' ? 'civilian' : 'npc', mind);
      this.npcs.push({ key: p.key, actor: a, mind, ai });
    }
    this.spawnPickups();
    // every NPC already knows a couple of things about the camp
    for (const n of this.npcs) {
      const pool = this.pickups.filter(p => p.kind !== 'part' || n.key === 'hank' || n.key === 'eli');
      for (let i = 0; i < 2; i++) { const p = pool[Math.floor(Math.random() * pool.length)]; if (p) n.ai.known.add(p.id); }
      if (n.key === 'hank') { const part = this.pickups.find(p => p.kind === 'part'); if (part) n.ai.known.add(part.id); }
    }
    $('whoami').textContent = role === 'survivor' ? 'ROWAN · SURVIVOR' : 'KILLER 001 · THE UNBURDENED';
    this.ui.show('abilities', role === 'killer');
    this.ui.show('stbar', role === 'survivor');
    $('helpline').innerHTML = role === 'survivor' ? '<span class="kbd">T</span>Talk · <span class="kbd">E</span>Interact · <span class="kbd">Esc</span>Pause' : '<span class="kbd">R</span>Shed · <span class="kbd">Q</span>Snare · <span class="kbd">Esc</span>Pause';
    if (role === 'killer') this.buildAbilityHud();
    this.requestLock();
    if (role === 'survivor') {
      this.ui.toast('Find 3 radio parts. Restore the tower. Escape.', '', 5);
      setTimeout(() => this.state === 'playing' && this.ui.toast('Press <span class="kbd">T</span> near people to talk. Type or speak anything.', 'good', 5), 2500);
    } else {
      this.ui.toast('Hunt Rowan. Stop the distress call. Kill or hold until dawn.', 'fire', 5);
      setTimeout(() => this.state === 'playing' && this.ui.toast('Press <span class="kbd">R</span> to Shed the Burden. Stronger, but every layer can trap you.', 'fire', 5), 2500);
    }
    T()?.gameplay.levelStart({ levelId: `summer_camp_${role}`, levelIndex: role === 'survivor' ? 0 : 1 });
  }

  addActor(a: Actor) { this.actors.push(a); this.scene.add(a.rig.root); a.syncRig(0); }

  spawnPickups() {
    const shuffle = <X,>(arr: X[]) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    for (const sp of shuffle(this.world.partSpawns).slice(0, PARTS_TOTAL)) this.addPickup('part', sp.pos, sp.place);
    const weps: WeaponId[] = ['bat', 'bat', 'pipe', 'pipe', 'knife', 'knife', 'axe', 'flaregun', 'shotgun', 'bat'];
    const spots = shuffle(this.world.weaponSpawns);
    weps.forEach((w, i) => { const sp = spots[i % spots.length]; this.addPickup('weapon', sp.pos, sp.place, w); });
    for (const sp of shuffle(this.world.medSpawns).slice(0, 4)) this.addPickup('medkit', sp.pos, sp.place);
  }

  addPickup(kind: Pickup['kind'], pos: THREE.Vector3, place: string, weapon?: WeaponId, held?: { dur: number; ammo: number }): Pickup {
    const g = new THREE.Group();
    if (kind === 'weapon' && weapon) {
      const w = makeWeaponMesh(weapon); w.rotation.z = Math.PI / 2; w.rotation.y = Math.random() * 3; w.position.y = 0.08; g.add(w);
    } else if (kind === 'medkit') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.3), new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 0.5 })); b.position.y = 0.09; b.castShadow = true; g.add(b);
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.01, 0.06), new THREE.MeshBasicMaterial({ color: 0xc01818 })); c1.position.y = 0.185; g.add(c1);
      const c2 = c1.clone(); c2.rotation.y = Math.PI / 2; g.add(c2);
    } else {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.26), new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.4, metalness: 0.6 })); b.position.y = 0.11; b.castShadow = true; g.add(b);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); led.position.set(0.1, 0.23, 0.08); led.name = 'led'; g.add(led);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), new THREE.MeshStandardMaterial({ color: 0x222222 })); ant.position.set(-0.1, 0.36, 0); g.add(ant);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 24), new THREE.MeshBasicMaterial({ color: kind === 'part' ? 0xff4a3a : kind === 'medkit' ? 0xffffff : 0xd8b77a, transparent: true, opacity: 0.35, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.name = 'ring'; g.add(ring);
    g.position.copy(pos);
    this.scene.add(g);
    const p: Pickup = { id: this.nextPickupId++, kind, weapon, held, pos: pos.clone(), mesh: g, taken: false, place };
    this.pickups.push(p);
    return p;
  }

  // ================================================================ input
  bindInput() {
    const cv = this.renderer.domElement;
    window.addEventListener('keydown', e => {
      if (this.state === 'title' || this.state === 'charsel') { this.sfx.start(); return; }
      if (this.chatNpc && e.code === 'Escape') { this.closeChat(); return; }
      if (e.code === 'Escape' && this.state === 'playing' && !this.chatNpc) { this.setPaused(!this.paused); return; }
      if (e.code === 'Tab') e.preventDefault();
      if (this.chatNpc) {
        if (e.code === 'KeyV' && !e.repeat) this.voice.startListening();
        return;
      }
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.code);
      if (e.code === 'KeyV') this.voice.stopListening();
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseDown = [false, false, false]; });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      this.sfx.start();
      if (this.state !== 'playing' || this.paused || this.chatNpc) return;
      if (!this.locked && e.pointerType === 'mouse') { this.requestLock(); return; }
      this.mouseDown[e.button] = true; this.clicked[e.button] = true;
    });
    window.addEventListener('pointerup', e => { this.mouseDown[e.button] = false; });
    window.addEventListener('mousemove', e => {
      if (!this.locked || this.paused || this.chatNpc || this.state !== 'playing') return;
      this.camYaw -= e.movementX * 0.0024 * this.sens;
      this.camPitch = Math.max(-0.55, Math.min(1.05, this.camPitch + e.movementY * 0.0024 * this.sens));
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === cv;
      if (!this.locked && this.state === 'playing' && !this.chatNpc && !this.paused) this.setPaused(true);
    });
  }

  requestLock() {
    const cv = this.renderer.domElement;
    try { const r = cv.requestPointerLock() as unknown; if (r instanceof Promise) r.catch(() => { /* needs a click */ }); } catch { /* needs a click */ }
  }

  // ================================================================ queries
  survivorsAlive(): Actor[] { return this.actors.filter(a => a.team === 'survivor' && a.alive && !a.escaped); }
  mainSurvivor(): Actor | null { return this.role === 'survivor' ? this.player : this.opponent; }

  /** Where this NPC believes the main survivor is, if they know. */
  mainKnowledge(n: NPC): { place: string; pos: THREE.Vector3; locker: Locker | null } | null {
    const main = this.mainSurvivor(); const ai = n.ai;
    if (!main || !main.alive || main.escaped) return null;
    if (ai.mainLocker && ai.mainLocker.occupant === main) return { place: `hiding in the locker ${this.world.describe(ai.mainLocker.pos)}`, pos: ai.mainLocker.pos.clone(), locker: ai.mainLocker };
    if (this.time - ai.mainSeenT < 45) return { place: this.world.describe(ai.mainSeenPos), pos: ai.mainSeenPos.clone(), locker: null };
    return null;
  }

  /** A cornered NPC past their breaking point may sell out the main survivor. */
  considerRatOut(ai: SurvivorAI) {
    const n = this.npcOf(ai.a); if (!n || this.state !== 'playing' || this.time < ai.ratNext || n.mind.hasMemory('sold_out')) return;
    ai.ratNext = this.time + 20;
    const score = n.mind.breakScore(this.killer.stage);
    if (score < BREAK_THRESHOLD) return;
    const info = this.mainKnowledge(n); if (!info) return;
    const chance = 0.3 + (score - BREAK_THRESHOLD) / 80 + (this.killerAI?.target === n.actor ? 0.15 : 0);
    if (Math.random() > chance) return;
    this.ratOut(n, false);
  }

  ratOut(n: NPC, alreadySpoken: boolean) {
    const info = this.mainKnowledge(n); const main = this.mainSurvivor();
    if (!info || !main) return;
    const short = n.mind.p.short;
    if (!alreadySpoken) {
      const who = main === this.player ? 'Rowan' : 'Rowan';
      this.say(n.actor, [`Don't hurt me! ${who}'s ${info.place}! Take them, not me!`, `Wait! WAIT! ${who} is ${info.place}! Please let me go!`, `I'll tell you! ${who}'s ${info.place}!`][Math.floor(Math.random() * 3)], 3);
    }
    n.mind.remember('I told the Killer where Rowan was', 'sold_out', this.time, 5, 'player');
    n.mind.emo.fear = Math.max(0, n.mind.emo.fear - 0.2); n.mind.emo.sadness = Math.min(1, n.mind.emo.sadness + 0.4);
    n.ai.setOrder({ kind: 'flee', at: this.time });
    this.ratCount++;
    this.sfx.stinger();
    if (this.role === 'survivor') {
      this.killerAI?.spared.set(n.actor, this.time + 20);
      this.killerAI?.tipOff(info.pos, info.locker);
      this.ui.toast(`<b>${short} sold you out!</b> The Killer knows you're ${info.place}`, '', 4.5);
      // anyone who heard it turns on them
      for (const o of this.npcs) {
        if (o === n || !o.actor.alive || o.actor.pos.distanceTo(n.actor.pos) > 20) continue;
        const r = o.mind.relations[n.key]; if (r) r.affinity = Math.max(-1, r.affinity - 0.5);
        o.mind.remember(`${short} sold Rowan out to the Killer`, 'witness_betrayal', this.time, 4, n.key);
      }
      const w = this.npcs.find(o => o !== n && o.actor.alive && o.actor.pos.distanceTo(n.actor.pos) < 20);
      if (w) setTimeout(() => this.say(w.actor, `${short}! How could you?!`, 2), 1800);
    } else {
      this.revealUntil = this.time + 12;
      this.ui.toast(`<b>${short}</b> gave up Rowan: ${info.place}`, 'fire', 4);
      this.pingAt(info.pos.clone().setY(1), '#ffcf40');
    }
    T()?.track('npc_betrayal', { npc: n.key, role: this.role, stage: this.killer.stage });
  }

  npcByKey(key: string) { return this.npcs.find(n => n.key === key); }
  npcOf(a: Actor) { return this.npcs.find(n => n.actor === a); }
  partsCarried() { return this.actors.reduce((s, a) => s + (a.alive ? a.parts : 0), 0); }
  towerWorkAvailable() { return this.partsInstalled < this.partsTotal || !this.transmitDone; }

  canSee(v: Actor, t: Actor, range: number, fovDeg: number): boolean {
    if (!t.alive || t.escaped || t.hiding) return false;
    const dx = t.pos.x - v.pos.x, dz = t.pos.z - v.pos.z; const d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d > 2.5) {
      const ang = Math.atan2(dx, dz); let diff = Math.abs(ang - v.yaw) % (Math.PI * 2); if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff > (fovDeg * Math.PI / 180) / 2) return false;
    }
    return !this.space.segmentBlocked(v.pos.x, v.pos.z, t.pos.x, t.pos.z);
  }

  nearestFreeLocker(p: THREE.Vector3, maxD: number): Locker | null {
    let best: Locker | null = null, bd = maxD;
    for (const l of this.world.lockers) { if (l.occupant) continue; const d = l.out.distanceTo(p); if (d < bd) { bd = d; best = l; } }
    return best;
  }

  makeNoise(x: number, z: number, r: number, kind: string, src: Actor | null) {
    this.noises.push({ x, z, r, t: this.time, kind, src });
    if (this.role === 'killer' && src !== this.player && this.state === 'playing') {
      const d = Math.hypot(x - this.player.pos.x, z - this.player.pos.z);
      if (d < r * 1.1 && d > 3) this.pingAt(new THREE.Vector3(x, 1, z), kind === 'tower' || kind === 'gun' ? '#ff8a2a' : '#ff3a2a');
    }
  }

  private pingAt(p: THREE.Vector3, color: string) {
    const v = p.clone().project(this.camera);
    const w = this.container.clientWidth, h = this.container.clientHeight;
    let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
    if (v.z > 1) { x = w - x; y = h - y; }
    x = Math.max(30, Math.min(w - 30, x)); y = Math.max(30, Math.min(h - 30, y));
    this.ui.ping(x, y, color);
  }

  // ================================================================ speech
  say(a: Actor, text: string, prio: number) {
    if (!a.alive && prio < 5) return;
    this.ui.bubble(a.id, a.name.split(' ')[0], text, this.time);
    const d = a.pos.distanceTo(this.player.pos);
    const n = this.npcOf(a);
    if (d < 24 || this.chatNpc?.actor === a) this.ui.sub(a.name.split(' ')[0], text);
    if (n && (d < 16 || this.chatNpc === n) && prio >= 1) this.voice.speak(text, n.mind.p.voice, n.mind.emo.fear, Math.max(0.25, 1 - d / 18));
  }

  onKillerSpots(t: Actor) {
    if (t === this.player && this.time - this.lastChaseToastT > 20) {
      this.lastChaseToastT = this.time; this.sfx.stinger();
    }
  }

  onNpcSpotsKiller(ai: SurvivorAI) {
    const a = ai.a; const place = this.world.describe(this.killer.pos);
    // share what they saw with people nearby
    for (const n of this.npcs) {
      if (n.ai === ai || !n.actor.alive) continue;
      if (n.actor.pos.distanceTo(a.pos) < 14) { n.ai.killerSeenT = Math.max(n.ai.killerSeenT, this.time - 3); n.ai.killerSeenPos.copy(this.killer.pos); n.mind.remember(`${a.name.split(' ')[0]} warned me the Killer was ${place}`, 'killerSeen', this.time, 2, place); }
    }
    if (ai.mind && a.pos.distanceTo(this.player.pos) < 30 && ai.shoutT <= 0 && this.role === 'survivor') {
      ai.shoutT = 10;
      const k = this.killer;
      const line = k.stage >= 2 && Math.random() < 0.5 ? `He's ${place}... and he's stripped down. Faster.` : ai.mind.p.traits.courage > 0.6 ? `Heads up! He's ${place}!` : `Oh God... he's ${place}!`;
      this.say(a, line, 2);
    }
  }

  // ================================================================ items
  pickup(a: Actor, p: Pickup) {
    if (p.taken || a.pos.distanceTo(p.pos) > 2.2) return;
    if (p.kind === 'weapon' && p.weapon) {
      if (a.weapon) this.dropWeapon(a);
      const def = WEAPONS[p.weapon];
      a.weapon = { id: p.weapon, dur: p.held?.dur ?? def.dur, ammo: p.held?.ammo ?? def.ammo };
      a.rig.setWeapon(p.weapon);
    } else if (p.kind === 'medkit') { if (a.medkits >= 2) return; a.medkits++; }
    else if (p.kind === 'part') a.parts++;
    p.taken = true; this.scene.remove(p.mesh);
    if (a === this.player) {
      this.sfx.pickup();
      this.ui.toast(p.kind === 'weapon' ? `Picked up <b>${WEAPONS[p.weapon!].name}</b> · ${WEAPONS[p.weapon!].role}` : p.kind === 'medkit' ? 'Picked up a <b>Medkit</b> · press <span class="kbd">Q</span> to heal' : `Found a <b>Radio Part</b> · take it to the tower`, 'good', 2.6);
    }
    if (p.kind === 'part' && a !== this.player && this.role === 'survivor' && a.pos.distanceTo(this.player.pos) < 25) this.say(a, 'Got a radio part! Taking it to the tower.', 1);
  }

  dropWeapon(a: Actor) {
    if (!a.weapon) return;
    const def = WEAPONS[a.weapon.id];
    const usable = def.ranged ? a.weapon.ammo > 0 : a.weapon.dur > 0;
    if (usable) this.addPickup('weapon', a.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8)), this.world.describe(a.pos), a.weapon.id, { dur: a.weapon.dur, ammo: a.weapon.ammo });
    a.weapon = null; a.rig.setWeapon(null);
  }

  giveItem(from: Actor, to: Actor) {
    const n = this.npcOf(from);
    if (from.weapon && !to.weapon) {
      const w = from.weapon; from.weapon = null; from.rig.setWeapon(null);
      to.weapon = w; to.rig.setWeapon(w.id);
      this.say(from, `Here. Take the ${WEAPONS[w.id].name}.`, 1);
      if (to === this.player) this.ui.toast(`${from.name.split(' ')[0]} gave you the <b>${WEAPONS[w.id].name}</b>`, 'good');
    } else if (from.medkits > 0 && to.medkits < 2) {
      from.medkits--; to.medkits++;
      this.say(from, 'Here, a medkit. Use it when you need it.', 1);
      if (to === this.player) this.ui.toast(`${from.name.split(' ')[0]} gave you a <b>Medkit</b>`, 'good');
    } else if (from.parts > 0) {
      to.parts += from.parts; from.parts = 0;
      this.say(from, 'Take the radio part. Get it to the tower.', 1);
      if (to === this.player) this.ui.toast(`${from.name.split(' ')[0]} gave you a <b>Radio Part</b>`, 'good');
    } else if (from.weapon && to.weapon) {
      this.say(from, `You've already got a weapon. I'm keeping this one.`, 1);
    } else this.say(from, "I don't have anything to give you.", 1);
    if (n) n.mind.addTrust(2);
  }

  heal(healer: Actor, target: Actor) {
    if (healer.busy) return;
    if (healer === target && healer.medkits <= 0) return;
    healer.startAction('heal', healer === target ? 3.2 : 4, 1, () => {
      if (!target.alive) return;
      const kit = healer.medkits > 0;
      if (kit) healer.medkits--;
      target.hp = Math.min(target.maxHp, target.hp + (kit ? 60 : 30));
      if (target === this.player) { this.sfx.pickup(); this.ui.toast(healer === target ? 'Patched yourself up' : `${healer.name.split(' ')[0]} patched you up`, 'good', 2.4); }
      const tn = this.npcOf(target);
      if (tn && healer === this.player) { tn.mind.addTrust(12); tn.mind.emo.relief = 0.8; tn.mind.remember(`${this.player.name} healed me`, 'rescued', this.time, 4, 'player'); this.say(target, 'Thank you. I won\'t forget that.', 1); }
    });
  }

  // ================================================================ lockers
  enterLocker(a: Actor, l: Locker) {
    if (l.occupant || a.hiding) return;
    l.occupant = a; a.hiding = l; a.pos.copy(l.pos); a.vel.set(0, 0, 0); a.yaw = l.yaw; a.cancelAction();
    this.sfx.locker(this.vol(a.pos)); l.shake = 0.3;
    this.makeNoise(a.pos.x, a.pos.z, 7, 'locker', a);
    if (a === this.player) { this.stats.hidden++; this.camYaw = l.yaw; this.camPitch = 0.05; }
  }
  exitLocker(a: Actor) {
    const l = a.hiding; if (!l) return;
    l.occupant = null; a.hiding = null; a.pos.copy(l.out); a.yaw = l.yaw;
    this.sfx.locker(this.vol(a.pos)); l.shake = 0.3;
    this.makeNoise(a.pos.x, a.pos.z, 7, 'locker', a);
  }

  killerSearchLocker(k: Killer, l: Locker) {
    if (k.busy) return;
    k.startAction('interact', 1.1, 0.7, () => {
      l.shake = 0.6; this.sfx.locker(this.vol(l.pos) * 1.3);
      const occ = l.occupant as Actor | null;
      if (occ) {
        this.exitLocker(occ);
        occ.stunT = 0.8;
        this.damageSurvivor(occ, k.stageDef.dmg, k);
        if (occ === this.player) this.ui.toast('He found you!', '', 2);
        if (k === this.player) this.ui.toast(`Found <b>${occ.name.split(' ')[0]}</b> hiding!`, 'fire', 2);
      }
    });
  }

  // ================================================================ combat
  vol(p: THREE.Vector3) { return Math.max(0, 1 - this.camera.position.distanceTo(p) / 40); }

  survivorAttack(a: Actor, aimDir: THREE.Vector3 | null) {
    if (a.attackCd > 0 || a.busy || !a.canAct) return;
    const w = a.weapon; const def = w ? WEAPONS[w.id] : null;
    if (def?.ranged && w) {
      if (w.ammo <= 0) { this.dropWeapon(a); return; }
      const dir = aimDir ?? a.forward();
      a.attackCd = def.cd;
      a.startAction('aim', 0.35, 0.5, () => {
        w.ammo--;
        const origin = a.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
        if (w.id === 'shotgun') {
          this.sfx.gun(this.vol(a.pos)); this.makeNoise(a.pos.x, a.pos.z, 50, 'gun', a);
          this.muzzle(origin.clone().add(dir.clone().multiplyScalar(0.8)));
          const k = this.killer; const to = new THREE.Vector3(k.pos.x - a.pos.x, 0, k.pos.z - a.pos.z); const d = to.length();
          const ang = to.normalize().angleTo(new THREE.Vector3(dir.x, 0, dir.z).normalize());
          if (d < def.range && ang < 0.28 && !this.space.segmentBlocked(a.pos.x, a.pos.z, k.pos.x, k.pos.z)) this.damageKiller(def.dmg * (1 - d / def.range * 0.5), def.stun, a);
        } else {
          this.sfx.flare(this.vol(a.pos)); this.makeNoise(a.pos.x, a.pos.z, 30, 'gun', a);
          const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
          m.position.copy(origin); this.scene.add(m);
          this.projectiles.push({ kind: 'flare', pos: origin.clone(), vel: dir.clone().setY(0).normalize().multiplyScalar(32), owner: a, life: 0.9, mesh: m, start: origin.clone() });
        }
        if (w.ammo <= 0 && a === this.player) this.ui.toast(`${def.name} is empty`, '', 1.8);
        if (w.ammo <= 0) setTimeout(() => { if (a.weapon === w) { a.weapon = null; a.rig.setWeapon(null); } }, 600);
      });
      return;
    }
    const range = def ? def.range : 1.5, dmg = def ? def.dmg : 4, stun = def ? def.stun : 0.25, cd = def ? def.cd : 0.7;
    a.attackCd = cd;
    this.sfx.swing(this.vol(a.pos));
    a.startAction('attack', Math.min(0.6, cd * 0.8), 0.55, () => {
      const k = this.killer;
      const to = new THREE.Vector3(k.pos.x - a.pos.x, 0, k.pos.z - a.pos.z); const d = to.length() - k.radius;
      const ang = to.normalize().angleTo(a.forward());
      if (d < range && ang < 1.0 && k.alive) {
        this.damageKiller(dmg, stun, a);
        if (w) { w.dur--; if (w.dur <= 0) { if (a === this.player) this.ui.toast(`Your ${def!.name} broke!`, '', 2); a.weapon = null; a.rig.setWeapon(null); } }
      }
      this.makeNoise(a.pos.x, a.pos.z, 9, 'fight', a);
    });
  }

  damageKiller(amount: number, stun: number, by: Actor) {
    const k = this.killer;
    if (k.incapT > 0) return;
    k.hp -= amount * k.stageDef.takeMul;
    this.sfx.hit(this.vol(k.pos)); this.sfx.roar(this.vol(k.pos) * 0.6);
    if (by === this.player) this.stats.hits++;
    if (k === this.player) { this.hurtFlash = 0.6; }
    let stunned = false;
    if (stun > 0 && k.stunImmune <= 0 && k.action !== 'redress') {
      k.stunT = stun; k.stunImmune = stun + 3; k.cancelAction(); stunned = true; k.stunsSinceShed++;
      if (by === this.player) { this.stats.stuns++; this.ui.toast('Stunned the Killer!', 'good', 1.6); }
    }
    if (k.hp <= 0) {
      k.hp = k.maxHp * 0.6; k.incapT = 7; k.stunT = 0; k.cancelAction();
      this.ui.toast(k === this.player ? 'You are down! Recovering…' : 'The Killer is down! RUN!', k === this.player ? 'fire' : 'good', 3);
      T()?.track('killer_disabled', { by: by.name, stage: k.stage });
    }
    // anyone he was about to hurt remembers who saved them
    if (stunned || k.incapT > 0) {
      for (const n of this.npcs) {
        if (!n.actor.alive || n.actor === by) continue;
        const near = n.actor.pos.distanceTo(k.pos) < 8 && (this.killerAI?.target === n.actor || n.actor.pos.distanceTo(k.pos) < 4.5);
        if (near) {
          if (by === this.player) { n.mind.remember(`${this.player.name} saved me from the Killer`, 'rescued', this.time, 4, 'player'); n.mind.addTrust(15); n.mind.emo.relief = 0.9; this.say(n.actor, 'You saved me! Thank you!', 2); }
          else { const bn = this.npcOf(by); if (bn) { const r = n.mind.relations[bn.key]; if (r) r.affinity = Math.min(1, r.affinity + 0.2); } }
        }
      }
      for (const n of this.npcs) if (n.actor.alive && n.actor.pos.distanceTo(k.pos) < 20) n.mind.emo.confidence = Math.min(1, n.mind.emo.confidence + 0.2);
    }
  }

  damageSurvivor(s: Actor, dmg: number, src: Actor | null) {
    if (!s.alive || s.escaped) return;
    s.hp -= dmg; s.lastHitT = this.time;
    s.hasteT = 1.8; s.cancelAction();
    this.sfx.hurt(this.vol(s.pos));
    if (s === this.player) { this.hurtFlash = 1; if (this.chatNpc) this.closeChat(); }
    const n = this.npcOf(s);
    if (n) { n.mind.emo.fear = Math.min(1, n.mind.emo.fear + 0.35); n.mind.remember('The Killer hurt me', 'hurt', this.time, 3); if (s.hp > 0) this.say(s, ['Aagh!', 'Help me!', 'Get off me!'][Math.floor(Math.random() * 3)], 1); }
    if (src === this.player && this.role === 'killer') this.stats.hits++;
    if (s.hp <= 0) this.killSurvivor(s);
  }

  killSurvivor(s: Actor) {
    s.alive = false; s.hp = 0; s.deathT = this.time; s.cancelAction();
    if (s.hiding) this.exitLocker(s);
    if (s.weapon) this.dropWeapon(s);
    for (let i = 0; i < s.parts; i++) this.addPickup('part', s.pos.clone().add(new THREE.Vector3(i * 0.5 - 0.25, 0, 0.4)), this.world.describe(s.pos));
    s.parts = 0;
    if (this.chatNpc?.actor === s) this.closeChat();
    if (this.role === 'killer') this.stats.kills++;
    const n = this.npcOf(s);
    const short = s.name.split(' ')[0];
    if (n) {
      this.deadNames.push(short);
      if (this.role === 'survivor') this.ui.toast(`${short} was killed`, '', 3);
      // witnesses and loved ones grieve
      for (const o of this.npcs) {
        if (o === n || !o.actor.alive) continue;
        const rel = o.mind.relations[n.key];
        const saw = o.actor.pos.distanceTo(s.pos) < 25;
        if (rel || saw) {
          const close = rel && rel.affinity > 0.3;
          o.mind.emo.grief = Math.min(1, o.mind.emo.grief + (close ? 0.9 : 0.3));
          o.mind.emo.fear = Math.min(1, o.mind.emo.fear + (saw ? 0.3 : 0.1));
          if (rel?.kind === 'sibling') o.mind.emo.anger = 1;
          o.mind.remember(`${short} was killed`, 'death', this.time, 5, short);
          if (saw && o.actor.pos.distanceTo(this.player.pos) < 30) setTimeout(() => this.say(o.actor, close ? `No! ${short}! NO!` : `He killed ${short}...`, 3), 600);
        }
      }
    }
    if (s === this.player) {
      T()?.gameplay.death({ levelId: `summer_camp_${this.role}`, x: s.pos.x, y: s.pos.z, name: 'killer' });
      this.endMatch(false, 'You did not survive', 'The Unburdened claims another soul at Blackwater Pines.', 'killed');
    } else if (s === this.opponent) {
      this.endMatch(true, 'The Survivor is dead', 'Rowan never made it to the gate. Dawn finds only quiet.', 'killed_survivor');
    }
  }

  killerMelee(k: Killer) {
    if (k.attackCd > 0 || k.busy || !k.canAct) return;
    const def = k.stageDef;
    k.attackCd = def.cd + 0.55;
    this.sfx.chain(this.vol(k.pos));
    k.startAction('attack', 0.72, 0.52, () => {
      this.sfx.swing(this.vol(k.pos));
      for (const s of this.survivorsAlive()) {
        if (s.hiding) continue;
        const to = new THREE.Vector3(s.pos.x - k.pos.x, 0, s.pos.z - k.pos.z); const d = to.length();
        if (d < 2.75 && to.normalize().angleTo(k.forward()) < 0.95) { this.damageSurvivor(s, def.dmg, k); this.sfx.hit(this.vol(s.pos)); }
      }
      this.makeNoise(k.pos.x, k.pos.z, 10, 'fight', k);
    });
  }

  killerKindling(k: Killer, target: THREE.Vector3) {
    if (k.cd.kindling > 0 || k.busy || !k.canAct) return;
    k.cd.kindling = 8;
    k.startAction('throw', 0.6, 0.45, () => {
      const start = new THREE.Vector3(); k.krig.lantern.getWorldPosition(start);
      const to = target.clone(); const flat = Math.hypot(to.x - start.x, to.z - start.z);
      const maxR = 18; if (flat > maxR) { const s = maxR / flat; to.x = start.x + (to.x - start.x) * s; to.z = start.z + (to.z - start.z) * s; }
      const dist = Math.hypot(to.x - start.x, to.z - start.z);
      const tFlight = Math.max(0.35, dist / 16);
      const vel = new THREE.Vector3((to.x - start.x) / tFlight, 0, (to.z - start.z) / tFlight);
      vel.y = (0 - start.y + 0.5 * 12 * tFlight * tFlight) / tFlight;
      const m = new THREE.Group();
      m.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffb040 })));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })); m.add(halo);
      m.position.copy(start); this.scene.add(m);
      this.projectiles.push({ kind: 'fire', pos: start.clone(), vel, owner: k, life: 3, mesh: m, start });
      this.sfx.fire(this.vol(k.pos));
      this.makeNoise(k.pos.x, k.pos.z, 14, 'fire', k);
    });
  }

  killerSnare(k: Killer, target: THREE.Vector3) {
    if (k.cd.snare > 0 || k.busy || !k.canAct) return;
    k.cd.snare = 14;
    k.startAction('throw', 0.5, 0.4, () => {
      const start = k.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
      const dir = new THREE.Vector3(target.x - k.pos.x, 0, target.z - k.pos.z).normalize();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), new THREE.MeshStandardMaterial({ color: 0x8a8a90, metalness: 0.9, roughness: 0.3 }));
      this.scene.add(m);
      this.projectiles.push({ kind: 'chain', pos: start.clone(), vel: dir.multiplyScalar(34), owner: k, life: 13.5 / 34, mesh: m, start });
      this.sfx.chain(this.vol(k.pos));
    });
  }

  killerPursuit(k: Killer) {
    if (k.cd.pursuit > 0 || !k.canAct) return;
    k.cd.pursuit = 26; k.pursuitT = 5.5;
    this.sfx.roar(this.vol(k.pos)); this.makeNoise(k.pos.x, k.pos.z, 18, 'roar', k);
    if (k === this.player) this.ui.toast('Blazing Pursuit', 'fire', 1.6);
  }

  killerShed(k: Killer) {
    const kind = k.nextShed();
    if (!kind || k.cd.shed > 0 || k.busy || !k.canAct) return;
    k.cd.shed = 40;
    k.startAction('shed', 2.2, 0.6, () => {
      // detach the garment and let it fall
      k.worn[kind] = false; k.krig.setGarmentVisible(kind, false);
      k.stunsSinceShed = 0; this.stats.sheds += k === this.player ? 1 : 0;
      const g = makeDroppedGarment(kind);
      const p = new THREE.Vector3(); k.krig.torso.getWorldPosition(p); p.y += 0.6;
      g.position.copy(p); g.rotation.y = k.yaw;
      const glyph = this.makeGlyph(); glyph.position.set(p.x, 0.04, p.z); glyph.visible = false;
      this.scene.add(g); this.scene.add(glyph);
      const side = Math.random() < 0.5 ? -1 : 1;
      const vel = new THREE.Vector3(Math.cos(k.yaw) * side * 1.6 - Math.sin(k.yaw) * 0.8, 2.8, -Math.sin(k.yaw) * side * 1.6 - Math.cos(k.yaw) * 0.8);
      this.garments.push({ id: this.nextGarmentId++, kind, label: GARMENT_LABEL[kind], mesh: g, pos: p.clone(), vel, spin: new THREE.Vector3(Math.random() * 4 - 2, Math.random() * 3, Math.random() * 4 - 2), landed: false, expires: this.time + GARMENT_LIFETIME, trapped: false, prep: 0, glyph, gone: false });
      this.sfx.rip(this.vol(k.pos) + 0.3);
      this.makeNoise(k.pos.x, k.pos.z, 35, 'shed', k);
      const st = k.stageDef;
      this.ui.toast(`${k === this.player ? 'You shed your' : 'The Killer shed his'} <b>${GARMENT_LABEL[kind]}</b> · Stage ${k.stage}: <b>${st.title}</b>`, 'fire', 4);
      T()?.track('killer_shed', { stage: k.stage, by_player: k === this.player });
      // witnesses react
      let warned = false;
      for (const n of this.npcs) {
        if (!n.actor.alive || n.actor.escaped) continue;
        const sees = this.canSee(n.actor, k, 35, 200);
        if (!sees) continue;
        n.mind.emo.fear = Math.min(1, n.mind.emo.fear + 0.3);
        n.mind.remember(`Saw the Killer shed his ${GARMENT_LABEL[kind]} ${this.world.describe(k.pos)}`, 'shed', this.time, 3);
        this.shedWitnessed = true;
        if (!warned) { warned = true; setTimeout(() => this.say(n.actor, shedWarning(n.mind, Math.floor(this.time * 13), kind), 3), 700); }
      }
    }, () => { k.cd.shed = Math.max(k.cd.shed, 40); });
  }

  makeGlyph(): THREE.Mesh {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
    g.translate(128, 128); g.strokeStyle = '#ffcf80'; g.lineWidth = 6;
    g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.beginPath(); g.moveTo(0, -96); g.lineTo(10, -112); g.lineTo(-8, -114); g.closePath(); g.stroke(); g.restore(); }
    g.lineWidth = 4; g.beginPath(); for (let i = 0; i <= 5; i++) { const a = i * (Math.PI * 4 / 5) - Math.PI / 2; const x = Math.cos(a) * 80, y = Math.sin(a) * 80; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xff7a30, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  prepTrap(a: Actor, gm: Garment, dt: number): boolean {
    if (gm.trapped || gm.gone || !gm.landed) return false;
    gm.prep += dt / 3.5; a.workT = 0.2;
    if (Math.random() < dt * 0.8) this.makeNoise(gm.pos.x, gm.pos.z, 6, 'work', a);
    if (gm.prep >= 1) {
      gm.trapped = true; gm.glyph.visible = true;
      if (a === this.player) this.stats.traps++;
      this.sfx.installed();
      if (this.role === 'survivor') this.ui.toast(`The <b>${gm.label}</b> is rigged into a trap. Lure him over it!`, 'good', 3.5);
      return true;
    }
    return false;
  }

  killerDisarm(k: Killer, gm: Garment) {
    if (k.busy) return;
    k.startAction('interact', 1.5, 0.9, () => {
      if (!gm.trapped) return;
      gm.trapped = false; gm.prep = 0; gm.glyph.visible = false;
      this.sfx.rip(this.vol(gm.pos) * 0.6);
      if (k === this.player) this.ui.toast(`Broke the trap on your ${gm.label}`, 'fire', 2);
      else if (this.role === 'survivor' && this.player.pos.distanceTo(gm.pos) < 30) this.ui.toast(`He spotted the trap and tore it apart`, '', 2.5);
    });
  }

  triggerTrap(k: Killer, gm: Garment) {
    gm.trapped = false; gm.glyph.visible = false;
    k.cancelAction(); k.stunT = 0; k.pursuitT = 0;
    this.sfx.trap(); this.makeNoise(gm.pos.x, gm.pos.z, 25, 'trap', null);
    this.stats.traps += this.role === 'killer' ? 0 : 0;
    this.ui.toast(`REBIND! ${k === this.player ? 'You are' : 'The Killer is'} forced to put the <b>${gm.label}</b> back on`, k === this.player ? 'fire' : 'good', 4);
    T()?.track('rebind_trap', { garment: gm.kind, stage_before: k.stage });
    // move the garment back onto him while he struggles
    k.startAction('redress', 5, 0.8, () => {
      gm.gone = true; this.scene.remove(gm.mesh); this.scene.remove(gm.glyph);
      k.worn[gm.kind] = true; k.krig.setGarmentVisible(gm.kind, true);
    }, () => { k.stunImmune = 2; k.cd.shed = Math.max(k.cd.shed, 35); });
    gm.vel.set(0, 0, 0);
    for (const n of this.npcs) if (n.actor.alive && n.actor.pos.distanceTo(gm.pos) < 25) { n.mind.emo.confidence = 1; n.mind.emo.fear *= 0.6; }
    const witness = this.npcs.find(n => n.actor.alive && n.actor.pos.distanceTo(gm.pos) < 25);
    if (witness) setTimeout(() => this.say(witness.actor, ['It worked! He has to put it back on!', 'Got him! Hit him while he struggles!', 'Look at him, he\'s stuck dressing!'][Math.floor(Math.random() * 3)], 2), 500);
  }

  muzzle(p: THREE.Vector3) {
    this.fireLight.position.copy(p); this.fireLight.intensity = 60; this.fireLight.color.set(0xffe0a0);
    setTimeout(() => { this.fireLight.color.set(0xff6a20); }, 80);
  }

  spawnFire(p: THREE.Vector3) {
    const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
    const fm = new THREE.MeshBasicMaterial({ color: 0xff6a18, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 1.9;
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.25 + Math.random() * 0.2, 0.8 + Math.random() * 0.9, 5), fm);
      f.position.set(Math.cos(a) * r, 0.4, Math.sin(a) * r); g.add(f);
    }
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), new THREE.MeshBasicMaterial({ color: 0xff4a10, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
    scorch.rotation.x = -Math.PI / 2; scorch.position.y = 0.03; g.add(scorch);
    this.scene.add(g);
    this.fires.push({ pos: new THREE.Vector3(p.x, 0, p.z), r: 2.7, t: 6, mesh: g });
    this.fireLight.position.set(p.x, 1.2, p.z); this.fireLight.color.set(0xff6a20);
    this.sfx.fire(this.vol(p));
  }

  // ================================================================ tower
  workTower(a: Actor, dt: number) {
    if (a.busy) return;
    const assist = this.assistT > 0 ? 0.7 : 0;
    a.workT = 0.2;
    if (a.parts > 0 && this.partsInstalled < this.partsTotal) {
      this.installProg += dt / 3 * (1 + assist);
      if (Math.random() < dt * 1.2) { this.makeNoise(a.pos.x, a.pos.z, 16, 'tower', a); this.sfx.radio(this.vol(a.pos) * 0.6); }
      if (this.installProg >= 1) {
        this.installProg = 0; a.parts--; this.partsInstalled++;
        this.sfx.installed();
        const col = [0x661010, 0x8a5a10, 0xa08a10, 0x20a040][this.partsInstalled];
        (this.world.towerStatus.material as THREE.MeshBasicMaterial).color.set(col);
        const who = a === this.player ? 'You' : a.name.split(' ')[0];
        this.ui.toast(this.partsInstalled >= this.partsTotal ? `All radio parts installed! Send the distress call at the panel` : `${who} installed a radio part (${this.partsInstalled}/${this.partsTotal})`, this.role === 'survivor' ? 'good' : 'fire', 3.4);
      }
      return;
    }
    if (this.partsInstalled >= this.partsTotal && !this.transmitDone) {
      this.transmitProg += dt / 16 * (1 + assist);
      if (Math.random() < dt * 1.5) { this.makeNoise(a.pos.x, a.pos.z, 48, 'tower', a); this.sfx.radio(this.vol(a.pos)); }
      if (this.transmitProg >= 1) {
        this.transmitProg = 1; this.transmitDone = true; this.gateTimer = 6;
        this.sfx.installed();
        this.ui.toast(this.role === 'survivor' ? 'Distress call sent! Rangers are unlocking the <b>Front Gate</b>' : 'The distress call went out! The gate is opening. Stop the escape!', this.role === 'survivor' ? 'good' : 'fire', 4.5);
        for (const n of this.npcs) { n.mind.emo.relief = 0.8; n.mind.remember('The distress call went out', 'event', this.time, 4); }
        T()?.track('distress_call_sent', { t: Math.round(this.time), by_player: a === this.player });
      }
    }
  }
  assistTower(a: Actor, _dt: number) { this.assistT = 0.3; a.workT = 0.2; }

  escape(a: Actor) {
    if (a.escaped || !a.alive) return;
    a.escaped = true; a.vel.set(0, 0, 0);
    const n = this.npcOf(a);
    if (n) { if (this.role === 'survivor') this.ui.toast(`${a.name.split(' ')[0]} escaped!`, 'good', 2.5); if (this.chatNpc === n) this.closeChat(); }
    if (a === this.player) this.endMatch(true, 'You escaped', 'You made it out of Blackwater Pines alive.', 'escaped');
    else if (a === this.opponent) this.endMatch(false, 'The Survivor escaped', 'Rowan slipped through the gate before dawn.', 'survivor_escaped');
  }

  // ================================================================ conversations
  openChat(n: NPC) {
    this.chatNpc = n; n.ai.talking = true;
    this.ui.show('chat', true);
    this.ui.chatlog.innerHTML = '';
    if (document.pointerLockElement) document.exitPointerLock();
    const recent = n.mind.convo.slice(-6);
    if (recent.length) { this.ui.chatMsg('sys', '· earlier ·'); for (const c of recent) this.ui.chatMsg(c.who === 'player' ? 'me' : 'npc', c.text); }
    else this.ui.chatMsg('sys', this.role === 'survivor' ? `You approach ${n.mind.p.short}. Type anything, or hold V to speak.` : `${n.mind.p.short} freezes as you loom over them.`);
    const chips = this.role === 'survivor'
      ? ['Follow me', 'Stay here', 'Hide with me', 'Have you seen the Killer?', 'Where can I find a weapon?', 'Help me with the tower', 'Distract him', 'Find supplies', 'Set a trap with his clothes', 'Give me that', 'Help the injured', 'Who are you?']
      : ['Where is Rowan?', 'Tell me where Rowan is or die.', 'Give up Rowan and I will spare you.', 'Where is the survivor hiding?'];
    const ch = $('chips'); ch.innerHTML = '';
    for (const c of chips) { const b = document.createElement('button'); b.textContent = c; b.addEventListener('click', () => this.playerSays(c)); ch.appendChild(b); }
    this.refreshChatHeader();
    setTimeout(() => this.ui.chatinput.focus(), 30);
    this.stats.talks++;
  }

  closeChat() {
    if (!this.chatNpc) return;
    this.chatNpc.ai.talking = false;
    this.chatNpc = null; this.voice.stopListening();
    this.ui.show('chat', false); this.ui.chatinput.blur();
    this.keys.clear();
    if (this.state === 'playing' && !this.paused) this.requestLock();
  }

  refreshChatHeader() {
    const n = this.chatNpc; if (!n) return;
    const m = n.mind; const p = m.p;
    $('cname').textContent = p.name;
    $('cmeta').textContent = `${p.kind === 'survivor' ? 'AI Survivor' : 'Civilian'} · Feeling ${m.dominantEmotion().toLowerCase()} · ${n.actor.hp < 50 ? 'Injured' : 'Healthy'} · ${n.ai.label}`;
    $('ctrust').style.width = m.trust + '%'; $('ctrustv').textContent = String(Math.round(m.trust));
    const t = p.traits;
    const traits: string[] = [];
    if (t.courage > 0.65) traits.push('Brave'); else if (t.courage < 0.35) traits.push('Fearful');
    if (t.loyalty > 0.75) traits.push('Loyal'); if (t.aggression > 0.65) traits.push('Aggressive');
    if (t.intelligence > 0.75) traits.push('Clever'); if (t.empathy > 0.7) traits.push('Caring');
    if (t.curiosity > 0.7) traits.push('Curious'); if (t.selfPreservation > 0.75) traits.push('Self-preserving');
    if (m.trust < 30) traits.push('Distrustful');
    $('ctraits').innerHTML = traits.map(x => `<span>${x}</span>`).join('');
    const mem = [...m.memories].reverse().find(x => x.priority >= 3);
    $('cmem').textContent = mem ? `Remembers: ${mem.text}` : '';
    const br = m.breakScore(this.killer.stage);
    $('cbreak').style.width = `${br}%`;
    $('cbreakv').textContent = m.hasMemory('sold_out') ? 'BROKEN' : br >= BREAK_THRESHOLD ? 'BREAKING' : br >= BREAK_THRESHOLD - 15 ? 'Shaky' : 'Holding';
  }

  dialogueCtx(n: NPC): DialogueCtx {
    const a = n.actor, ai = n.ai, k = this.killer;
    const knownW = this.pickups.filter(p => !p.taken && p.kind === 'weapon' && ai.known.has(p.id)).sort((x, y) => x.pos.distanceTo(a.pos) - y.pos.distanceTo(a.pos))[0];
    const knownM = this.pickups.filter(p => !p.taken && p.kind === 'medkit' && ai.known.has(p.id))[0];
    const knownP = this.pickups.filter(p => !p.taken && p.kind === 'part' && ai.known.has(p.id))[0];
    const gm = this.garments.find(g => !g.gone && ai.knownGarments.has(g.id)) ?? this.garments.find(g => !g.gone && g.pos.distanceTo(a.pos) < 40);
    const injured = this.npcs.find(o => o !== n && o.actor.alive && o.actor.hp < 50);
    const seenAgo = ai.killerSeenT > -50 ? this.time - ai.killerSeenT : null;
    return {
      now: this.time, playerName: this.role === 'survivor' ? 'Rowan' : 'Killer', playerRole: this.role,
      killerVisible: ai.killerVisible, killerDist: a.pos.distanceTo(k.pos),
      killerLastPlace: seenAgo !== null ? this.world.describe(ai.killerSeenPos) : null, killerLastAgo: seenAgo,
      hp: a.hp, following: ai.order?.kind === 'follow', currentOrder: ai.order?.kind ?? null,
      weaponName: a.weapon ? WEAPONS[a.weapon.id].name : null, hasMedkit: a.medkits > 0, parts: a.parts,
      knownWeapon: knownW ? { name: WEAPONS[knownW.weapon!].name, place: this.world.describe(knownW.pos) } : null,
      knownMedkit: knownM ? this.world.describe(knownM.pos) : null, knownPart: knownP ? this.world.describe(knownP.pos) : null,
      partsInstalled: this.partsInstalled, partsTotal: this.partsTotal, transmitting: this.transmitProg > 0 && !this.transmitDone, transmitDone: this.transmitDone, gateOpen: this.gateOpen,
      garment: gm ? { label: gm.label, place: this.world.describe(gm.pos), trapped: gm.trapped } : null,
      killerStage: k.stage, playerHurt: this.player.hp < this.player.maxHp - 10, injuredOther: injured ? injured.mind.p.short : null,
      others: this.npcs.filter(o => o !== n).map(o => ({ key: o.key, short: o.mind.p.short, alive: o.actor.alive, place: this.world.describe(o.actor.pos) })),
      timeLeft: this.timeLeft,
      mainName: 'Rowan', mainPlace: this.mainKnowledge(n)?.place ?? null, breaking: n.mind.breakScore(k.stage),
    };
  }

  playerSays(text: string) {
    const n = this.chatNpc; if (!n) return;
    this.ui.chatMsg('me', text);
    const reply = n.mind.respond(text, this.dialogueCtx(n));
    const delay = 350 + Math.min(900, reply.text.length * 8);
    const typing = document.createElement('div'); typing.className = 'msg sys'; typing.textContent = `${n.mind.p.short} is thinking…`; this.ui.chatlog.appendChild(typing);
    setTimeout(() => {
      typing.remove();
      if (!n.actor.alive) return;
      if (this.chatNpc === n) this.ui.chatMsg('npc', reply.text);
      this.say(n.actor, reply.text, 2);
      if (reply.ratOut) this.ratOut(n, true);
      if (reply.order) {
        n.ai.setOrder(reply.order);
        if (reply.accepted) this.stats.orders++;
        if (reply.order.kind === 'distract' || reply.order.kind === 'lure' || reply.order.kind === 'supplies' || reply.order.kind === 'parts' || reply.order.kind === 'heal' || reply.order.kind === 'trap' || reply.order.kind === 'flee' || reply.order.kind === 'hide') {
          // they act right away: end the conversation so they can go
          setTimeout(() => { if (this.chatNpc === n) this.closeChat(); }, 900);
        }
        if (reply.accepted && this.chatNpc === n) this.ui.chatMsg('sys', `${n.mind.p.short} will ${orderVerb(reply.order.kind)}.`);
      } else if (reply.accepted === false && this.chatNpc === n) this.ui.chatMsg('sys', `${n.mind.p.short} refused.`);
      this.refreshChatHeader();
      T()?.track('npc_conversation', { npc: n.key, intent: reply.intent, accepted: reply.accepted });
    }, delay);
  }

  // ================================================================ main update
  update(dt: number) {
    if (this.state === 'title' || this.state === 'charsel') { this.updateTitle(dt); return; }
    if (this.paused) return;
    this.time += dt;
    const g = this;
    if (this.state === 'playing') {
      this.timeLeft = Math.max(0, MATCH_TIME - this.time);
      if (this.timeLeft <= 0) {
        if (this.role === 'survivor') { this.endMatch(false, 'Dawn never came', 'You ran out of time. The night swallowed Blackwater Pines.', 'out_of_time'); }
        else this.endMatch(true, 'Dawn breaks', 'No one escaped. The camp is yours.', 'held_until_dawn');
      }
    }
    // gate
    if (this.gateTimer > 0) { this.gateTimer -= dt; if (this.gateTimer <= 0) { this.gateOpen = true; this.world.space.gateOpen = true; this.sfx.gate(); this.ui.toast(this.role === 'survivor' ? 'The Front Gate is OPEN. Run!' : 'The gate is open!', this.role === 'survivor' ? 'good' : 'fire', 3.5); } }
    this.assistT = Math.max(0, this.assistT - dt);
    // noises older than 0.6s are forgotten
    this.noises = this.noises.filter(n => this.time - n.t < 0.6);

    for (const a of this.actors) a.tickTimers(dt);
    const k = this.killer;
    // player
    if (this.state === 'playing') this.updatePlayer(dt);
    // AIs
    this.killerAI?.update(dt);
    this.opponentAI?.update(dt);
    for (const n of this.npcs) { n.ai.update(dt); n.mind.decay(dt, 0.15 + (n.ai.killerVisible ? 0.3 : 0)); }
    // pull by chain
    for (const a of this.actors) {
      if (a.pullT > 0) { a.pullT -= dt; a.pos.lerp(a.pullTo, Math.min(1, dt * 12)); this.space.resolve(a.pos, a.radius); }
      if (!a.alive) { a.vel.set(0, 0, 0); a.speed = 0; }
      // footsteps
      if (a.speed > 0.5 && a.alive && !a.hiding) {
        a.footT -= dt * a.speed;
        if (a.footT <= 0) {
          a.footT = a.team === 'killer' ? 2.4 : 1.6;
          const loud = a.team === 'killer' ? 1 : a.crouch ? 0 : a.speed > 4 ? 1 : 0.35;
          if (loud > 0 && a.team === 'survivor') this.makeNoise(a.pos.x, a.pos.z, a.speed > 4 ? 14 : 5, 'step', a);
          const v = this.vol(a.pos) * (a === this.player ? 0.6 : 1) * (a.crouch ? 0.3 : 1);
          if (v > 0.02) this.sfx.step(v, a.team === 'killer');
          if (a.team === 'killer' && v > 0.05 && Math.random() < 0.35) this.sfx.chain(v * 0.4);
        }
      }
    }
    // garments + traps
    for (const gm of this.garments) {
      if (gm.gone) continue;
      if (!gm.landed) {
        gm.vel.y -= 12 * dt; gm.pos.addScaledVector(gm.vel, dt);
        gm.mesh.rotation.x += gm.spin.x * dt; gm.mesh.rotation.z += gm.spin.z * dt; gm.mesh.rotation.y += gm.spin.y * dt;
        if (gm.pos.y <= 0.12) {
          gm.pos.y = 0.08; gm.landed = true; this.space.resolve(gm.pos, 0.6);
          gm.mesh.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.3, Math.random() * 6, 0);
          gm.mesh.scale.set(1.1, 1.1, 0.35);
          gm.glyph.position.set(gm.pos.x, 0.04, gm.pos.z);
        }
        gm.mesh.position.copy(gm.pos);
      } else {
        gm.mesh.position.set(gm.pos.x, 0.08, gm.pos.z);
        if (gm.trapped) { gm.glyph.rotation.z += dt * 0.6; ((gm.glyph.material as THREE.MeshBasicMaterial)).opacity = 0.55 + Math.sin(this.time * 4) * 0.25; }
        if (gm.trapped && k.alive && k.action !== 'redress' && k.incapT <= 0 && Math.hypot(k.pos.x - gm.pos.x, k.pos.z - gm.pos.z) < 1.5 && !k.worn[gm.kind]) this.triggerTrap(k, gm);
        const left = gm.expires - this.time;
        if (left < 5 && k.action !== 'redress') { gm.mesh.scale.multiplyScalar(1 - dt * 0.5); gm.glyph.visible = false; }
        if (left <= 0 && !(k.action === 'redress')) { gm.gone = true; this.scene.remove(gm.mesh); this.scene.remove(gm.glyph); }
      }
    }
    this.garments = this.garments.filter(x => !x.gone || this.scene.children.includes(x.mesh));
    // projectiles
    for (const p of this.projectiles) {
      p.life -= dt;
      if (p.kind === 'fire') {
        p.vel.y -= 12 * dt; p.pos.addScaledVector(p.vel, dt); p.mesh.position.copy(p.pos);
        let hit = p.pos.y <= 0.1 || p.life <= 0;
        for (const s of this.survivorsAlive()) if (!s.hiding && s.pos.distanceTo(new THREE.Vector3(p.pos.x, 0, p.pos.z)) < 0.9 && p.pos.y < 2.2) { this.damageSurvivor(s, 18, p.owner); hit = true; }
        if (this.space.segmentBlocked(p.pos.x - p.vel.x * dt, p.pos.z - p.vel.z * dt, p.pos.x, p.pos.z) && p.pos.y < 2.8) hit = true;
        if (hit) { p.life = -1; this.spawnFire(p.pos); }
      } else if (p.kind === 'chain') {
        p.pos.addScaledVector(p.vel, dt);
        const kp = k.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
        const mid = kp.clone().add(p.pos).multiplyScalar(0.5); const len = kp.distanceTo(p.pos);
        p.mesh.position.copy(mid); p.mesh.scale.set(1, len, 1); p.mesh.lookAt(p.pos); p.mesh.rotateX(Math.PI / 2);
        if (this.space.segmentBlocked(p.pos.x - p.vel.x * dt, p.pos.z - p.vel.z * dt, p.pos.x, p.pos.z)) p.life = -1;
        for (const s of this.survivorsAlive()) {
          if (s.hiding || p.life < 0) continue;
          if (Math.hypot(s.pos.x - p.pos.x, s.pos.z - p.pos.z) < 0.85) {
            p.life = -1; s.rootT = 1.3; s.pullT = 0.35;
            const dir = new THREE.Vector3(s.pos.x - k.pos.x, 0, s.pos.z - k.pos.z).normalize();
            s.pullTo.copy(k.pos).addScaledVector(dir, 2.1);
            this.damageSurvivor(s, 8, k); this.sfx.chain(this.vol(s.pos) + 0.3);
            if (s === this.player) this.ui.toast('Snared by the chain!', '', 1.6);
            if (k === this.player) this.ui.toast(`Snared ${s.name.split(' ')[0]}!`, 'fire', 1.6);
          }
        }
      } else {
        p.pos.addScaledVector(p.vel, dt); p.mesh.position.copy(p.pos);
        if (Math.hypot(k.pos.x - p.pos.x, k.pos.z - p.pos.z) < 1.0 && k.alive) {
          p.life = -1; k.blindT = 3.5; this.damageKiller(WEAPONS.flaregun.dmg, WEAPONS.flaregun.stun, p.owner);
          this.fireLight.position.copy(p.pos); this.fireLight.color.set(0xff3020); this.fireLight.intensity = 50;
          if (k === this.player) this.blindFlash = 1;
          this.ui.toast(k === this.player ? 'Blinded by a flare!' : 'Flare hit! He\'s blinded!', k === this.player ? 'fire' : 'good', 2);
        }
        if (this.space.segmentBlocked(p.pos.x - p.vel.x * dt, p.pos.z - p.vel.z * dt, p.pos.x, p.pos.z)) p.life = -1;
      }
      if (p.life < 0) this.scene.remove(p.mesh);
    }
    this.projectiles = this.projectiles.filter(p => p.life >= 0);
    // fires
    let fireActive = false;
    for (const f of this.fires) {
      f.t -= dt;
      f.mesh.children.forEach((c, i) => { if (i < f.mesh.children.length - 1) c.scale.set(1, (0.6 + Math.abs(Math.sin(this.time * 9 + i)) * 0.6) * Math.min(1, f.t), 1); });
      if (f.t > 0) {
        fireActive = true;
        for (const s of this.survivorsAlive()) if (!s.hiding && s.pos.distanceTo(f.pos) < f.r) { s.burnT += dt; if (s.burnT > 0.5) { s.burnT = 0; this.damageSurvivor(s, 5, k); } }
      } else this.scene.remove(f.mesh);
    }
    this.fires = this.fires.filter(f => f.t > 0);
    this.fireLight.intensity = Math.max(fireActive ? 22 + Math.sin(this.time * 20) * 5 : 0, this.fireLight.intensity * (1 - dt * 6));
    // social systems
    this.updateSocial(dt);
    // sync visuals
    for (const a of this.actors) {
      if (a.hiding) a.pos.copy(a.hiding.pos);
      a.syncRig(dt);
    }
    // killer lantern pulse when pursuing
    k.krig.eyes.forEach(e => ((e.material as THREE.MeshBasicMaterial).color.set(k.pursuitT > 0 ? 0xff6a20 : 0xffe6c0)));
    // pickups shimmer
    for (const p of this.pickups) {
      if (p.taken) continue;
      const ring = p.mesh.getObjectByName('ring') as THREE.Mesh | undefined;
      if (ring) (ring.material as THREE.MeshBasicMaterial).opacity = 0.2 + Math.sin(this.time * 3 + p.id) * 0.15;
      const led = p.mesh.getObjectByName('led'); if (led) led.visible = Math.sin(this.time * 6 + p.id) > 0;
    }
    this.world.update(dt, this.time, this.gateOpen);
    (this.world.towerLight.material as THREE.MeshBasicMaterial).color.set(Math.sin(this.time * 3) > 0 ? (this.transmitDone ? 0x20ff60 : 0xff2020) : 0x220000);
    // audio mix
    if (this.role === 'survivor') {
      const d = this.player.pos.distanceTo(k.pos);
      const terror = this.player.alive ? Math.max(0, 1 - d / 32) : 0;
      const chase = this.killerAI?.state === 'chase' && this.killerAI.target === this.player ? 1 : 0;
      this.sfx.update(dt, terror, chase);
      $('vignette').style.boxShadow = `inset 0 0 ${180 + terror * 120}px ${60 + terror * 90}px rgba(${Math.round(terror * 60)},0,0,.88)`;
    } else this.sfx.update(dt, 0, 0);
    void g;
  }

  updateSocial(dt: number) {
    // abandonment: a follower left far behind remembers it
    for (const n of this.npcs) {
      if (!n.actor.alive || n.actor.escaped || this.role !== 'survivor') continue;
      if (n.ai.order?.kind === 'follow' && this.player.alive) {
        const d = n.actor.pos.distanceTo(this.player.pos);
        if (d > 30 && !this.player.hiding) n.ai.farT += dt; else n.ai.farT = Math.max(0, n.ai.farT - dt * 2);
        if (n.ai.farT > 14) {
          n.ai.farT = 0; n.ai.setOrder(null);
          n.mind.remember(`${this.player.name} abandoned me`, 'abandoned', this.time, 4, 'player');
          n.mind.addTrust(-18); n.mind.emo.anger = Math.min(1, n.mind.emo.anger + 0.4); n.mind.emo.sadness += 0.3;
          this.ui.toast(`${n.mind.p.short} feels abandoned`, '', 2.6);
          T()?.track('npc_abandoned', { npc: n.key });
        }
      }
    }
    // ambient conversations between NPCs
    this.ambientT -= dt;
    while (this.ambientQueue.length && this.ambientQueue[0].at <= this.time) { const q = this.ambientQueue.shift()!; if (q.a.alive && !q.a.escaped) this.say(q.a, q.text, 1); }
    if (this.ambientT <= 0 && !this.ambientQueue.length) {
      this.ambientT = 6;
      const avail = this.npcs.filter(n => n.actor.alive && !n.actor.escaped && !n.actor.hiding && !n.ai.talking && !n.ai.killerVisible && this.time - n.ai.killerSeenT > 6);
      outer: for (let i = 0; i < avail.length; i++) for (let j = i + 1; j < avail.length; j++) {
        const A = avail[i], B = avail[j];
        if (A.actor.pos.distanceTo(B.actor.pos) > 7) continue;
        const key = A.key + B.key;
        if ((this.pairT.get(key) ?? -999) > this.time - 50) continue;
        this.pairT.set(key, this.time);
        const gm = this.garments.find(x => !x.gone);
        const seen = this.time - A.ai.killerSeenT < 90 ? { place: this.world.describe(A.ai.killerSeenPos), ago: this.time - A.ai.killerSeenT } : null;
        const lines = ambientExchange(A.mind, B.mind, {
          aPlace: this.world.describe(A.actor.pos), killerSeenByA: seen,
          garment: gm ? { label: gm.label, place: this.world.describe(gm.pos) } : null,
          deadName: this.deadNames.length ? this.deadNames[this.deadNames.length - 1] : null,
          aHurt: A.actor.hp < 50, partsInstalled: this.partsInstalled, partsTotal: this.partsTotal, killerStage: this.killer.stage, shedWitnessed: this.shedWitnessed,
        }, Math.floor(this.time * 3));
        let at = this.time + 0.3;
        for (const [m, text] of lines) { const who = m === A.mind ? A.actor : B.actor; this.ambientQueue.push({ a: who, text, at }); at += 2.4 + text.length * 0.035; }
        this.ambientT = 18 + Math.random() * 12;
        break outer;
      }
    }
    for (const n of this.npcs) n.mind.forgetOld(this.time);
  }

  // ================================================================ player
  updatePlayer(dt: number) {
    const p = this.player, k = this.killer;
    const kd = (c: string) => this.keys.has(c);
    const pr = (c: string) => this.pressed.has(c);
    const fwd = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const right = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
    let mx = 0, mz = 0;
    if (!this.chatNpc && p.alive) {
      if (kd('KeyW') || kd('ArrowUp')) { mx += fwd.x; mz += fwd.z; }
      if (kd('KeyS') || kd('ArrowDown')) { mx -= fwd.x; mz -= fwd.z; }
      if (kd('KeyD') || kd('ArrowRight')) { mx += right.x; mz += right.z; }
      if (kd('KeyA') || kd('ArrowLeft')) { mx -= right.x; mz -= right.z; }
    }
    const moving = Math.hypot(mx, mz) > 0.01;
    const isK = p === k;
    let prompt: string | null = null; let hold: number | null = null;
    if (!isK) {
      p.sprint = kd('ShiftLeft') || kd('ShiftRight');
      if (pr('KeyC')) p.crouch = !p.crouch;
      if (p.sprint && moving) p.crouch = false;
      if (pr('KeyF')) { p.flashlight = !p.flashlight; this.sfx.ui(); }
      if (pr('KeyQ') && p.medkits > 0 && p.hp < p.maxHp && !p.busy) this.heal(p, p);
    }
    if (p.hiding) {
      prompt = '<kbd>E</kbd>Leave the locker';
      if (pr('KeyE')) this.exitLocker(p);
      p.move(0, 0, 0, dt, this.resolveFn);
    } else if (p.alive) {
      p.move(mx, mz, 1, dt, this.resolveFn);
      if (moving && !p.busy) p.faceTowards(Math.atan2(mx, mz), dt, 12);
      const aimDir = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      if (isK) {
        if (this.clicked[0] && k.canAct) { k.yaw = this.camYaw; this.killerMelee(k); }
        if (this.clicked[2] && k.canAct) {
          if (k.cd.kindling > 0) this.ui.toast(`Kindling ready in ${Math.ceil(k.cd.kindling)}s`, 'fire', 1);
          else { k.yaw = this.camYaw; this.killerKindling(k, this.aimPoint(16)); }
        }
        if (pr('KeyQ') && k.canAct) { if (k.cd.snare > 0) this.ui.toast(`Chain Snare ready in ${Math.ceil(k.cd.snare)}s`, 'fire', 1); else { k.yaw = this.camYaw; this.killerSnare(k, k.pos.clone().addScaledVector(aimDir, 12)); } }
        if ((pr('ShiftLeft') || pr('ShiftRight')) && k.canAct) { if (k.cd.pursuit > 0) this.ui.toast(`Blazing Pursuit ready in ${Math.ceil(k.cd.pursuit)}s`, 'fire', 1); else this.killerPursuit(k); }
        if (pr('KeyR')) {
          if (!k.nextShed()) this.ui.toast('Nothing left to shed. You are Unleashed.', 'fire', 1.6);
          else if (k.cd.shed > 0) this.ui.toast(`Shed the Burden ready in ${Math.ceil(k.cd.shed)}s`, 'fire', 1);
          else this.killerShed(k);
        }
      } else if (this.clicked[0]) {
        p.yaw = this.camYaw; this.survivorAttack(p, aimDir);
      }
      // interactions
      const r = this.findInteraction();
      if (r) {
        prompt = r.label;
        if (r.hold) {
          if (kd('KeyE')) { r.act(dt); hold = r.progress?.() ?? null; }
          else hold = r.progress?.() ?? null;
          if (hold !== null && hold <= 0 && !kd('KeyE')) hold = null;
        } else if (pr('KeyE')) r.act(dt);
      }
      // talk
      const near = this.nearestNpc(4);
      if (near && !this.chatNpc) {
        const tl = `<kbd>T</kbd>${isK ? 'Speak to' : 'Talk to'} ${near.mind.p.short}`;
        prompt = prompt ? `${prompt}&nbsp;&nbsp;&nbsp;${tl}` : tl;
        if (pr('KeyT')) this.openChat(near);
      }
    }
    if (this.chatNpc && (this.chatNpc.actor.pos.distanceTo(p.pos) > 7 || !p.alive)) this.closeChat();
    this.ui.setPrompt(this.chatNpc ? null : prompt);
    this.ui.setHold(hold);
    this.pressed.clear(); this.clicked = [false, false, false];
  }

  aimPoint(maxD: number): THREE.Vector3 {
    const origin = this.camera.position; const dir = new THREE.Vector3(); this.camera.getWorldDirection(dir);
    let t = maxD + 6;
    if (dir.y < -0.01) t = Math.min(t, -origin.y / dir.y);
    const pt = origin.clone().addScaledVector(dir, t); pt.y = 0;
    const k = this.killer; const d = Math.hypot(pt.x - k.pos.x, pt.z - k.pos.z);
    if (d > maxD) { pt.x = k.pos.x + (pt.x - k.pos.x) * maxD / d; pt.z = k.pos.z + (pt.z - k.pos.z) * maxD / d; }
    return pt;
  }

  nearestNpc(maxD: number): NPC | null {
    let best: NPC | null = null, bd = maxD;
    for (const n of this.npcs) { if (!n.actor.alive || n.actor.escaped || n.actor.hiding) continue; const d = n.actor.pos.distanceTo(this.player.pos); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  findInteraction(): { label: string; hold: boolean; act: (dt: number) => void; progress?: () => number } | null {
    const p = this.player, k = this.killer;
    if (p === k) {
      for (const gm of this.garments) if (!gm.gone && gm.trapped && p.pos.distanceTo(gm.pos) < 2.6) return { label: `<kbd>E</kbd>Tear apart the trap on your ${gm.label}`, hold: false, act: () => this.killerDisarm(k, gm) };
      let bl: Locker | null = null, bd = 2.0;
      for (const l of this.world.lockers) { const d = l.out.distanceTo(p.pos); if (d < bd) { bd = d; bl = l; } }
      if (bl) { const l = bl; return { label: '<kbd>E</kbd>Search the locker', hold: false, act: () => { k.yaw = Math.atan2(l.pos.x - k.pos.x, l.pos.z - k.pos.z); this.killerSearchLocker(k, l); } }; }
      return null;
    }
    // tower
    const panel = this.world.towerPanel;
    if (p.pos.distanceTo(panel) < 2.7) {
      if (p.parts > 0 && this.partsInstalled < this.partsTotal) return { label: `<kbd>E</kbd>Hold to install radio part (${this.partsInstalled}/${this.partsTotal})`, hold: true, act: dt => this.workTower(p, dt), progress: () => this.installProg };
      if (this.partsInstalled >= this.partsTotal && !this.transmitDone) return { label: '<kbd>E</kbd>Hold to send the distress call (loud!)', hold: true, act: dt => this.workTower(p, dt), progress: () => this.transmitProg };
      if (this.partsInstalled < this.partsTotal) return { label: `Radio tower panel: ${this.partsInstalled}/${this.partsTotal} parts. Find more radio parts.`, hold: false, act: () => { /* info */ } };
    }
    // pickups
    let bp: Pickup | null = null, bd = 1.9;
    for (const pk of this.pickups) { if (pk.taken) continue; const d = pk.pos.distanceTo(p.pos); if (d < bd) { bd = d; bp = pk; } }
    if (bp) {
      const pk = bp;
      const name = pk.kind === 'weapon' ? WEAPONS[pk.weapon!].name : pk.kind === 'medkit' ? 'Medkit' : 'Radio Part';
      if (pk.kind === 'medkit' && p.medkits >= 2) return { label: 'You can only carry 2 medkits', hold: false, act: () => { /* full */ } };
      return { label: `<kbd>E</kbd>${pk.kind === 'weapon' && p.weapon ? 'Swap for' : 'Pick up'} ${name}`, hold: false, act: () => this.pickup(p, pk) };
    }
    // garment traps
    for (const gm of this.garments) {
      if (gm.gone || !gm.landed || p.pos.distanceTo(gm.pos) > 2.0) continue;
      if (gm.trapped) return { label: `The ${gm.label} is rigged. Lure him over it.`, hold: false, act: () => { /* info */ } };
      return { label: `<kbd>E</kbd>Hold to rig the ${gm.label} into a trap`, hold: true, act: dt => this.prepTrap(p, gm, dt), progress: () => gm.prep };
    }
    // heal an injured NPC
    if (p.medkits > 0) for (const n of this.npcs) if (n.actor.alive && n.actor.hp < 60 && n.actor.pos.distanceTo(p.pos) < 2) return { label: `<kbd>E</kbd>Use a medkit on ${n.mind.p.short}`, hold: false, act: () => this.heal(p, n.actor) };
    // lockers
    let bl: Locker | null = null, bld = 1.5;
    for (const l of this.world.lockers) { if (l.occupant) continue; const d = l.out.distanceTo(p.pos); if (d < bld) { bld = d; bl = l; } }
    if (bl) { const l = bl; return { label: '<kbd>E</kbd>Hide in the locker', hold: false, act: () => this.enterLocker(p, l) }; }
    // escape
    if (this.gateOpen && p.pos.z > 55 && Math.abs(p.pos.x) < 3) return { label: 'Run through the gate!', hold: false, act: () => { /* walk */ } };
    return null;
  }

  // ================================================================ end
  endMatch(win: boolean, title: string, sub: string, reason: string) {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    this.closeChat();
    const levelId = `summer_camp_${this.role}`;
    if (win) T()?.gameplay.levelComplete({ levelId }); else T()?.gameplay.levelFail(levelId, reason);
    const saved = this.npcs.filter(n => n.actor.escaped).length, lost = this.npcs.filter(n => !n.actor.alive).length;
    const score = Math.round((win ? 500 : 100) + this.partsInstalled * 60 + (this.transmitDone ? 150 : 0) + saved * 80 + this.stats.stuns * 20 + this.stats.traps * 60 + this.stats.kills * 50 + this.stats.sheds * 15);
    T()?.gameplay.score({ value: score });
    const xp = Math.round(score * 0.6);
    const key = this.role === 'survivor' ? 'survivorXp' : 'killerXp';
    const before = this.save[key]; const lvlBefore = levelOf(before);
    this.save[key] = before + xp; this.save.matches++;
    try { localStorage.setItem('soleSurvivor.save', JSON.stringify(this.save)); } catch { /* storage blocked */ }
    const lvl = levelOf(this.save[key]);
    win ? this.sfx.win() : this.sfx.lose();
    setTimeout(() => {
      if (this.state !== 'ended') return;
      if (document.pointerLockElement) document.exitPointerLock();
      this.ui.show('endscr', true);
      $('endtitle').textContent = title; $('endsub').textContent = sub;
      ($('endtitle') as HTMLElement).style.color = win ? '#9fd08a' : '#e0646a';
      const mm = Math.floor(this.time / 60), ss = Math.floor(this.time % 60).toString().padStart(2, '0');
      $('endstats').innerHTML = this.role === 'survivor'
        ? `Time: <b>${mm}:${ss}</b><br>Radio parts installed: <b>${this.partsInstalled}/${this.partsTotal}</b> · Distress call: <b>${this.transmitDone ? 'sent' : 'not sent'}</b><br>Hits on the Killer: <b>${this.stats.hits}</b> · Stuns: <b>${this.stats.stuns}</b> · Traps rigged: <b>${this.stats.traps}</b><br>People who escaped with you: <b>${saved}</b> · Lost: <b>${lost}</b><br>Conversations: <b>${this.stats.talks}</b> · Requests they agreed to: <b>${this.stats.orders}</b><br>Score: <b>${score}</b>`
        : `Time: <b>${mm}:${ss}</b><br>Survivors and civilians killed: <b>${this.stats.kills}</b> · Escaped: <b>${saved + (this.opponent?.escaped ? 1 : 0)}</b><br>Burdens shed: <b>${this.stats.sheds}</b> · Rebound by traps: <b>${this.npcs.length ? this.garmentsRebound() : 0}</b><br>Radio parts they installed: <b>${this.partsInstalled}/${this.partsTotal}</b><br>Score: <b>${score}</b>`;
      $('xpline').textContent = `+${xp} ${this.role === 'survivor' ? 'Survivor' : 'Killer'} XP · Level ${lvl}${lvl > lvlBefore ? ' · LEVEL UP!' : ''}`;
      const lo = xpFor(lvl), hi = xpFor(lvl + 1);
      $('xpbar').style.width = `${Math.round(((this.save[key] - lo) / (hi - lo)) * 100)}%`;
    }, 2600);
  }
  garmentsRebound() { return this.stats.traps; }

  // ================================================================ camera + render helpers
  updateTitle(dt: number) {
    this.time += dt;
    if (this.state === 'charsel' && this.charPreview) {
      const c = this.charPreview; c.root.rotation.y += dt * 0.35;
      c.update(dt, { speed: 0, crouch: false, action: 'none', actionT: 0, stunned: false, dead: false, limp: false, fear: 0 });
      const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
      const side = w > h * 1.1 ? 1.15 : 0;
      this.camera.position.set(3.2 + side, 1.35, 13.6 + 3.6); this.camera.lookAt(3.2 + side, 1.0, 13.6);
      this.world.update(dt, this.time, false);
      return;
    }
    const t = this.time * 0.05;
    this.camera.position.set(1.5 + Math.sin(t) * 4.5, 2.4, 20.5 + Math.cos(t) * 1.5);
    this.camera.lookAt(0.5, 2.0, 15.5);
    if (this.showcase) this.showcase.update(dt, { speed: 0, crouch: false, action: 'none', actionT: 0, stunned: false, dead: false, limp: false, fear: 0 });
    this.world.update(dt, this.time, false);
    this.world.moon.position.set(-30 + 0, 50, -40 + 15); this.world.moon.target.position.set(0, 0, 15);
  }

  updateCamera(dt: number) {
    const p = this.player; if (!p) return;
    const isK = p === this.killer;
    if (p.hiding) {
      const l = p.hiding;
      const yaw = this.camYaw; const pitch = Math.max(-0.3, Math.min(0.3, this.camPitch));
      let dy = yaw - l.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      this.camYaw = l.yaw + Math.max(-0.7, Math.min(0.7, dy)); this.camPitch = pitch;
      const eye = l.pos.clone().add(new THREE.Vector3(Math.sin(l.yaw) * 0.15, 1.65, Math.cos(l.yaw) * 0.15));
      this.camera.position.copy(eye);
      const dir = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(this.camYaw) * Math.cos(pitch));
      this.camera.lookAt(eye.clone().add(dir));
    } else {
      const height = isK ? 2.3 : p.crouch ? 1.15 : 1.6;
      const dist = isK ? 4.3 : 3.1; const shoulder = isK ? 0.75 : 0.55;
      const pivot = new THREE.Vector3(p.pos.x, p.rig.root.position.y + height, p.pos.z);
      if (!p.alive) pivot.y = 1.2;
      const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
      const D = new THREE.Vector3(Math.sin(this.camYaw) * cp, -sp, Math.cos(this.camYaw) * cp);
      const R = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
      const base = pivot.clone().addScaledVector(R, shoulder);
      let want = base.clone().addScaledVector(D, -dist);
      // keep the camera out of walls
      const toCam = want.clone().sub(pivot); const len = toCam.length();
      this.raycaster.set(pivot, toCam.normalize()); this.raycaster.far = len + 0.25;
      const hits = this.raycaster.intersectObjects(this.world.occluders, false);
      if (hits.length) want = pivot.clone().addScaledVector(toCam, Math.max(0.3, hits[0].distance - 0.25));
      // and out of tree canopies
      for (let step = 0; step < 7; step++) {
        let inside = false;
        if (want.y > 1.7) for (const c of this.space.circles) {
          if (c.r < 0.3 || c.r > 0.62) continue;
          const cr = 4.3 * c.r * Math.max(0.2, 1 - (want.y - 2.1) / (6.5 * c.r / 0.4));
          if ((want.x - c.x) ** 2 + (want.z - c.z) ** 2 < cr * cr) { inside = true; break; }
        }
        if (!inside) break;
        want.lerp(pivot, 0.22);
      }
      want.y = Math.max(0.35, want.y);
      if (this.camera.position.distanceTo(want) > 6) this.camera.position.copy(want);
      else this.camera.position.lerp(want, Math.min(1, dt * 18));
      this.camera.lookAt(this.camera.position.clone().add(D));
    }
    // flashlight follows the view
    const fl = this.flashlight;
    if (p.flashlight && p.alive && !p.hiding && !isK) {
      fl.intensity = 55;
      fl.position.copy(p.pos).add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw)), 0.25);
      const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
      fl.target.position.copy(fl.position).addScaledVector(d, 10);
    } else fl.intensity = 0;
    // moonlight shadows follow the player
    const m = this.world.moon; m.position.set(p.pos.x - 30, 50, p.pos.z - 40); m.target.position.set(p.pos.x, 0, p.pos.z);
  }

  updateHud(dt: number) {
    const p = this.player, k = this.killer;
    // flashes
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.5); $('dmgflash').style.opacity = String(Math.min(0.9, this.hurtFlash + (p.team === 'survivor' && p.hp < 45 ? 0.25 + Math.sin(this.time * 4) * 0.1 : 0)));
    if (p === k) this.blindFlash = Math.max(this.blindFlash - dt * 0.35, k.blindT > 0 ? 0.55 : 0); else this.blindFlash = 0;
    $('blind').style.opacity = String(this.blindFlash);
    this.ui.show('lockerview', !!p.hiding);
    this.ui.show('lookhint', !this.locked && !this.chatNpc && !this.paused && this.state === 'playing');
    // bars
    ($('hpbar').firstElementChild as HTMLElement).style.width = `${Math.max(0, p.hp / p.maxHp * 100)}%`;
    ($('stbar').firstElementChild as HTMLElement).style.width = `${p.stamina * 100}%`;
    const mm = Math.floor(this.timeLeft / 60), ss = Math.floor(this.timeLeft % 60).toString().padStart(2, '0');
    $('timeval').textContent = `${mm}:${ss}`;
    // overlays
    const ids = this.npcs.map(n => ({ id: n.actor.id, name: n.mind.p.short, sub: !n.actor.alive ? 'Dead' : `${n.mind.dominantEmotion()} · ${n.ai.label}`, show: n.actor.alive && !n.actor.escaped && !n.actor.hiding && n.actor.pos.distanceTo(p.pos) < (this.role === 'survivor' ? 12 : 6) }));
    if (this.opponent) ids.push({ id: this.opponent.id, name: 'Rowan', sub: 'Survivor', show: false });
    const v = new THREE.Vector3();
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.ui.updateOverlays(this.time, ids, (id, high) => {
      const a = this.actors.find(x => x.id === id); if (!a || a.escaped) return null;
      if (a.hiding && a !== this.player) return null;
      if (a.pos.distanceTo(this.camera.position) > 32) return null;
      a.rig.bubbleAnchor.getWorldPosition(v); if (!high) v.y -= 0.15;
      v.project(this.camera); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return null;
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
    });
    // the Killer player sees where Rowan was given up
    const rv = $('reveal'); const main = this.mainSurvivor();
    if (this.role === 'killer' && this.time < this.revealUntil && main && main.alive) {
      const tp = (main.hiding ? main.hiding.pos : main.pos).clone().setY(1.6).project(this.camera);
      let x = (tp.x * 0.5 + 0.5) * w, y = (-tp.y * 0.5 + 0.5) * h;
      if (tp.z > 1) { x = w - x; y = h - 40; }
      rv.style.left = Math.max(40, Math.min(w - 40, x)) + 'px'; rv.style.top = Math.max(60, Math.min(h - 60, y)) + 'px';
      rv.textContent = `ROWAN · ${Math.round(main.pos.distanceTo(this.killer.pos))}m`; rv.classList.remove('hidden');
    } else rv.classList.add('hidden');
    if (this.time - this.lastHudT < 0.12) return;
    for (const n of this.npcs) {
      if (n.ai.warnedBreak || !n.actor.alive || n.mind.hasMemory('sold_out')) continue;
      if (n.mind.breakScore(k.stage) >= BREAK_THRESHOLD - 5) {
        n.ai.warnedBreak = true;
        this.ui.toast(this.role === 'survivor' ? `<b>${n.mind.p.short}</b> is close to breaking. Terrified people may sell you out.` : `<b>${n.mind.p.short}</b> is close to breaking. Make them talk.`, this.role === 'survivor' ? '' : 'fire', 4);
      }
    }
    this.lastHudT = this.time;
    // objective
    const lines: string[] = [];
    const L = (txt: string, done: boolean) => lines.push(`<div class="line ${done ? 'done' : ''}">${done ? '✓' : '•'} ${txt}</div>`);
    if (this.role === 'survivor') {
      const carried = p.parts;
      L(`Find radio parts${carried ? ` (carrying ${carried})` : ''}`, this.partsInstalled + carried >= this.partsTotal || this.partsInstalled >= this.partsTotal);
      L(`Install them at the Radio Tower (${this.partsInstalled}/${this.partsTotal})`, this.partsInstalled >= this.partsTotal);
      L(`Send the distress call${this.transmitProg > 0 && !this.transmitDone ? ` (${Math.round(this.transmitProg * 100)}%)` : ''}`, this.transmitDone);
      L(this.gateOpen ? 'ESCAPE through the Front Gate!' : this.transmitDone ? 'Gate unlocking…' : 'Escape through the Front Gate', false);
    } else {
      const o = this.opponent!;
      L(`Kill Rowan${o.alive ? '' : ' (done)'}`, !o.alive);
      L(`Stop the radio repairs (${this.partsInstalled}/${this.partsTotal} parts in)`, false);
      L(this.transmitDone ? 'The call went out: guard the gate!' : `Distress call: ${Math.round(this.transmitProg * 100)}%`, false);
      L('Hold them until dawn', false);
    }
    $('objlines').innerHTML = lines.join('');
    // killer stage
    const st = STAGES[k.stage - 1];
    $('kstitle').textContent = `${st.name}: ${st.title}`;
    $('kssub').textContent = k.action === 'redress' ? 'REBOUND: forced to re-dress!' : k.incapT > 0 ? 'DOWN: recovering' : k.blindT > 0 ? 'Blinded' : k.stunT > 0 ? 'Stunned' :
      k.stage === 1 ? 'Fully clothed · Defensive, controlled' : k.stage === 2 ? 'Poncho shed · Faster, hits harder' : k.stage === 3 ? 'Shirtless · Brutal, less protection' : 'Trousers shed · Unstoppable, nearly unprotected';
    document.querySelectorAll('#kstage .pip').forEach((el, i) => el.classList.toggle('on', i < k.stage));
    ($('khbar').firstElementChild as HTMLElement).style.width = `${Math.max(0, k.hp / k.maxHp * 100)}%`;
    // inventory
    if (p !== k) {
      const w2 = p.weapon; const def = w2 ? WEAPONS[w2.id] : null;
      $('inv').innerHTML = `<div class="slot"><b>WEAPON</b>${def ? `${def.name} ${def.ranged ? `(${w2!.ammo})` : `<span style="color:var(--dim)">${'▮'.repeat(Math.max(0, w2!.dur))}</span>`}` : 'Fists'}</div>` +
        `<div class="slot"><b>MEDKIT [Q]</b>${p.medkits}</div><div class="slot"><b>PARTS</b>${p.parts}</div><div class="slot"><b>LIGHT [F]</b>${p.flashlight ? 'On' : 'Off'}</div>`;
    } else {
      $('inv').innerHTML = `<div class="slot"><b>STAGE</b>${k.stage}/4</div><div class="slot"><b>SPEED</b>${st.speed.toFixed(1)}</div><div class="slot"><b>HIT</b>${st.dmg}</div>`;
      this.updateAbilityHud();
    }
    // crew
    if (this.role === 'survivor' || true) {
      $('crew').innerHTML = this.npcs.map(n => {
        const a = n.actor;
        const status = a.escaped ? 'Escaped' : !a.alive ? 'Dead' : a.hiding ? 'Hiding' : n.ai.label;
        const br = n.mind.breakScore(k.stage); const sold = !!n.mind.hasMemory('sold_out');
        const warn = !a.alive || a.escaped ? '' : sold ? `<div class="st" style="color:#e0646a">${this.role === 'survivor' ? 'Sold you out' : 'Gave up Rowan'}</div>` : br >= BREAK_THRESHOLD ? `<div class="st" style="color:#ff6a50">⚠ At breaking point${this.role === 'survivor' ? ': may sell you out' : ': ask about Rowan'}</div>` : br >= BREAK_THRESHOLD - 15 ? `<div class="st" style="color:#d89a5a">Shaky</div>` : '';
        return `<div class="crew ${!a.alive ? 'dead' : ''}"><div class="nm"><span>${esc(n.mind.p.short)}</span><span>${a.alive && !a.escaped ? esc(n.mind.dominantEmotion()) + (a.hp < 50 ? ' · Hurt' : '') : ''}</span></div><div class="st">${esc(status)}</div>${warn}${this.role === 'survivor' ? `<div class="tb"><i style="width:${n.mind.trust}%"></i></div>` : ''}</div>`;
      }).join('');
    }
    if (this.chatNpc) this.refreshChatHeader();
  }

  buildAbilityHud() {
    const ab = [['LMB', 'Chain Swing'], ['RMB', 'Kindling'], ['Q', 'Chain Snare'], ['Shift', 'Blazing Pursuit'], ['R', 'Shed the Burden']];
    $('abilities').innerHTML = ab.map(([k, n], i) => `<div class="ab" id="ab${i}"><span class="k">${k}</span><div class="n">${n}</div><div class="cd" style="height:0%"></div><div class="cdt"></div></div>`).join('');
  }
  updateAbilityHud() {
    const k = this.killer;
    const vals: [number, number][] = [[k.attackCd, k.stageDef.cd + 0.55], [k.cd.kindling, 8], [k.cd.snare, 14], [k.cd.pursuit, 26], [k.nextShed() ? k.cd.shed : 999, 40]];
    vals.forEach(([c, max], i) => {
      const el = document.getElementById('ab' + i); if (!el) return;
      const cd = el.querySelector('.cd') as HTMLElement, t = el.querySelector('.cdt') as HTMLElement;
      if (c >= 999) { cd.style.height = '100%'; t.textContent = 'MAX'; return; }
      cd.style.height = `${Math.min(100, (c / max) * 100)}%`; t.textContent = c > 0.05 ? String(Math.ceil(c)) : '';
    });
  }

  // ================================================================ frame
  frame(dt: number) {
    // automatic quality fallback: count slow frames, step down after a few seconds of them
    this.frameWin += dt;
    if (dt > 1 / 38) this.slowFrames++;
    if (this.frameWin > 4) {
      if (this.slowFrames > 4 * 25 * 0.6 && this.quality > 0) this.setQuality(this.quality - 1);
      this.frameWin = 0; this.slowFrames = 0;
    }
    const step = Math.min(dt, 1 / 30);
    this.update(step);
    if (this.state !== 'title' && this.state !== 'charsel') {
      if (!this.paused) this.updateCamera(step);
      this.updateHud(step);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

function orderVerb(k: string): string {
  return ({ follow: 'follow you', stay: 'stay here', hide: 'find a hiding spot', help: 'help you', distract: 'try to draw the Killer away', supplies: 'look for supplies', heal: 'help the injured', give: 'hand something over', trap: 'rig the garment into a trap', lure: 'lure the Killer into the trap', parts: 'hunt for radio parts', fight: 'fight beside you', flee: 'run', release: 'go their own way' } as Record<string, string>)[k] ?? k;
}
