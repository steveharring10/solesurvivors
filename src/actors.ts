// Actors (survivors, civilians, the Killer) and weapon data.
import * as THREE from 'three';
import { Rig, KillerRig, type Action, type WeaponId, type GarmentKind } from './rig';
import type { Locker } from './world';

export interface WeaponDef { name: string; dmg: number; cd: number; range: number; stun: number; dur: number; ammo: number; ranged: boolean; role: string }
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  bat: { name: 'Baseball Bat', dmg: 22, cd: 0.85, range: 2.1, stun: 2.0, dur: 7, ammo: 0, ranged: false, role: 'Reliable stun' },
  knife: { name: 'Knife', dmg: 13, cd: 0.4, range: 1.7, stun: 0.35, dur: 14, ammo: 0, ranged: false, role: 'Fast attacks' },
  axe: { name: 'Fire Axe', dmg: 42, cd: 1.35, range: 2.2, stun: 1.1, dur: 5, ammo: 0, ranged: false, role: 'Heavy damage' },
  pipe: { name: 'Metal Pipe', dmg: 19, cd: 0.7, range: 2.0, stun: 1.0, dur: 10, ammo: 0, ranged: false, role: 'Balanced combat' },
  flaregun: { name: 'Flare Gun', dmg: 8, cd: 1.2, range: 22, stun: 0.6, dur: 0, ammo: 2, ranged: true, role: 'Blinds and disorients' },
  shotgun: { name: 'Shotgun', dmg: 60, cd: 1.6, range: 13, stun: 2.6, dur: 0, ammo: 2, ranged: true, role: 'Emergency defense' },
};

export interface HeldWeapon { id: WeaponId; dur: number; ammo: number }

export type Team = 'survivor' | 'killer';

let nextId = 1;

export class Actor {
  id = nextId++;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  radius = 0.38;
  hp = 100; maxHp = 100;
  alive = true;
  escaped = false;
  isPlayer = false;
  hiding: Locker | null = null;
  stunT = 0; stunImmune = 0; rootT = 0; blindT = 0; hasteT = 0; burnT = 0;
  weapon: HeldWeapon | null = null;
  medkits = 0; parts = 0;
  action: Action = 'none'; actionT = 0; actionDur = 0; actionHitAt = -1; actionHitDone = false;
  actionCb: (() => void) | null = null; actionEnd: (() => void) | null = null;
  crouch = false; sprint = false; stamina = 1;
  speed = 0;
  fear = 0;
  attackCd = 0;
  walkSpeed = 3.0; runSpeed = 5.3; crouchSpeed = 1.5;
  footT = 0;
  flashlight = false;
  lastHitT = -99;
  deathT = -1;
  workT = 0;
  pullT = 0; pullTo = new THREE.Vector3();

  constructor(public name: string, public team: Team, public rig: Rig) {}

  get busy() { return this.action !== 'none'; }
  get canAct() { return this.alive && !this.escaped && this.stunT <= 0 && !this.hiding; }

  startAction(kind: Action, dur: number, hitAt = -1, onHit: (() => void) | null = null, onEnd: (() => void) | null = null) {
    this.action = kind; this.actionT = 0; this.actionDur = dur; this.actionHitAt = hitAt; this.actionHitDone = false;
    this.actionCb = onHit; this.actionEnd = onEnd;
  }
  cancelAction() { this.action = 'none'; this.actionCb = null; this.actionEnd = null; }

  tickTimers(dt: number) {
    this.stunT = Math.max(0, this.stunT - dt); this.stunImmune = Math.max(0, this.stunImmune - dt);
    this.rootT = Math.max(0, this.rootT - dt); this.blindT = Math.max(0, this.blindT - dt);
    this.hasteT = Math.max(0, this.hasteT - dt); this.workT = Math.max(0, this.workT - dt); this.attackCd = Math.max(0, this.attackCd - dt);
    if (this.action !== 'none') {
      this.actionT += dt;
      const p = this.actionT / this.actionDur;
      if (this.actionHitAt >= 0 && !this.actionHitDone && p >= this.actionHitAt) { this.actionHitDone = true; const cb = this.actionCb; cb?.(); }
      if (p >= 1) { const end = this.actionEnd; this.action = 'none'; this.actionCb = null; this.actionEnd = null; end?.(); }
    }
    if (this.stunT > 0 && this.action !== 'none' && this.action !== 'redress') this.cancelAction();
  }

  /** Max movement speed right now. */
  maxSpeed(): number {
    if (this.team === 'survivor') {
      let s = this.crouch ? this.crouchSpeed : this.sprint && this.stamina > 0.02 ? this.runSpeed : this.walkSpeed;
      if (this.hp < 45) s *= 0.85;
      if (this.hasteT > 0) s *= 1.35;
      if (this.action === 'heal' || this.action === 'interact' || this.workT > 0) s = 0;
      if (this.action === 'attack') s *= 0.6;
      if (this.action === 'aim') s *= 0.4;
      return s;
    }
    return this.walkSpeed;
  }

  /** Move with desired direction (unit-ish), speed fraction 0..1. */
  move(dx: number, dz: number, frac: number, dt: number, resolve: (p: THREE.Vector3, r: number) => void) {
    let max = this.maxSpeed() * frac;
    if (!this.alive || this.escaped || this.hiding || this.stunT > 0 || this.rootT > 0) max = 0;
    const len = Math.hypot(dx, dz);
    const tx = len > 1e-4 ? (dx / len) * max : 0, tz = len > 1e-4 ? (dz / len) * max : 0;
    const k = Math.min(1, dt * 12);
    this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    resolve(this.pos, this.radius);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // stamina
    if (this.team === 'survivor') {
      const sprinting = this.sprint && this.speed > this.walkSpeed + 0.3;
      if (sprinting) this.stamina = Math.max(0, this.stamina - dt / 6);
      else this.stamina = Math.min(1, this.stamina + dt / (this.speed > 0.5 ? 9 : 5));
      if (this.stamina <= 0.01) this.sprint = false;
    }
  }

  faceTowards(yaw: number, dt: number, rate = 10) {
    let d = yaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * rate);
  }

  syncRig(dt: number) {
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    this.rig.root.visible = !this.hiding && !this.escaped;
    this.rig.update(dt, {
      speed: this.speed, crouch: this.crouch, action: this.action === 'none' && this.workT > 0 ? 'interact' : this.action, actionT: this.actionDur > 0 ? Math.min(1, this.actionT / this.actionDur) : 0,
      stunned: this.stunT > 0 && this.action !== 'redress', dead: !this.alive, limp: this.hp < 45 && this.team === 'survivor', fear: this.fear,
    });
  }

  forward(): THREE.Vector3 { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
}

export interface KillerStageDef { name: string; title: string; speed: number; dmg: number; cd: number; takeMul: number }
export const STAGES: KillerStageDef[] = [
  { name: 'Stage 1', title: 'The Wanderer', speed: 4.25, dmg: 34, cd: 1.15, takeMul: 1.0 },
  { name: 'Stage 2', title: 'The Unburdened', speed: 4.85, dmg: 42, cd: 0.95, takeMul: 1.2 },
  { name: 'Stage 3', title: 'The Unleashed', speed: 5.4, dmg: 52, cd: 0.8, takeMul: 1.45 },
  { name: 'Stage 4', title: 'The Unbound', speed: 5.85, dmg: 62, cd: 0.7, takeMul: 1.75 },
];

export class Killer extends Actor {
  worn: Record<GarmentKind, boolean> = { poncho: true, upper: true, lower: true };
  cd = { kindling: 0, snare: 0, pursuit: 0, shed: 0 };
  incapT = 0;
  pursuitT = 0;
  lanternLight: THREE.PointLight;
  krig: KillerRig;
  stunsSinceShed = 0;
  sheds = 0;

  constructor() {
    const rig = new KillerRig();
    super('The Unburdened', 'killer', rig);
    this.krig = rig;
    this.radius = 0.5; this.hp = 260; this.maxHp = 260;
    this.lanternLight = new THREE.PointLight(0xff8a30, 14, 16, 1.5);
    this.lanternLight.position.set(0, 0.1, 0);
    rig.lantern.add(this.lanternLight);
  }

  get stage(): number { return 1 + (this.worn.poncho ? 0 : 1) + (this.worn.upper ? 0 : 1) + (this.worn.lower ? 0 : 1); }
  get stageDef(): KillerStageDef { return STAGES[this.stage - 1]; }
  override get canAct() { return this.alive && this.stunT <= 0 && this.incapT <= 0 && this.action !== 'redress' && this.action !== 'shed'; }
  /** Garment that would be shed next, if any. */
  nextShed(): GarmentKind | null { return this.worn.poncho ? 'poncho' : this.worn.upper ? 'upper' : this.worn.lower ? 'lower' : null; }

  override maxSpeed(): number {
    if (this.incapT > 0 || this.action === 'redress' || this.action === 'shed') return 0;
    let s = this.stageDef.speed;
    if (this.pursuitT > 0) s *= 1.32;
    if (this.action === 'attack') s *= 0.55;
    if (this.action === 'throw' || this.action === 'aim') s *= 0.3;
    if (this.action === 'interact') s = 0;
    if (this.blindT > 0) s *= 0.6;
    return s;
  }

  override tickTimers(dt: number) {
    super.tickTimers(dt);
    this.incapT = Math.max(0, this.incapT - dt);
    this.pursuitT = Math.max(0, this.pursuitT - dt);
    for (const k of Object.keys(this.cd) as (keyof Killer['cd'])[]) this.cd[k] = Math.max(0, this.cd[k] - dt);
    const flick = 0.85 + Math.sin(performance.now() * 0.02) * 0.08 + Math.sin(performance.now() * 0.007) * 0.07;
    this.lanternLight.intensity = (this.pursuitT > 0 ? 22 : 14) * flick;
  }

  override syncRig(dt: number) {
    super.syncRig(dt);
    if (this.incapT > 0) {
      // down on one knee
      this.rig.body.position.y = -0.55; this.rig.torso.rotation.x = 0.7;
    }
  }
}
