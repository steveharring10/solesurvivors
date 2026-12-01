// Behaviour for the AI Killer and AI survivors / civilians.
import * as THREE from 'three';
import type { Actor, Killer } from './actors';
import { WEAPONS } from './actors';
import type { Game, Pickup, Garment } from './game';
import type { Locker } from './world';
import type { Mind, Order } from './dialogue';

const tmp = new THREE.Vector3();

export class Mover {
  path: THREE.Vector3[] = [];
  goal: THREE.Vector3 | null = null;
  replanT = 0; stuckT = 0;
  constructor(public a: Actor, public game: Game) {}
  setGoal(p: THREE.Vector3, force = false) {
    if (!force && this.goal && this.goal.distanceTo(p) < 1.2 && this.path.length && this.replanT < 1.5) return;
    this.goal = p.clone();
    const path = this.game.nav.findPath(this.a.pos.x, this.a.pos.z, p.x, p.z);
    this.path = path ?? [p.clone()];
    this.replanT = 0;
  }
  clear() { this.path = []; this.goal = null; }
  /** Moves toward the goal. Returns true when arrived (or no goal). */
  step(dt: number, frac = 1, arriveDist = 0.7): boolean {
    this.replanT += dt;
    const a = this.a;
    while (this.path.length && Math.hypot(this.path[0].x - a.pos.x, this.path[0].z - a.pos.z) < (this.path.length === 1 ? arriveDist : 0.6)) this.path.shift();
    if (!this.path.length) { a.move(0, 0, 0, dt, this.game.resolveFn); return true; }
    const wp = this.path[0];
    const dx = wp.x - a.pos.x, dz = wp.z - a.pos.z;
    a.move(dx, dz, frac, dt, this.game.resolveFn);
    if (a.speed > 0.2) a.faceTowards(Math.atan2(a.vel.x, a.vel.z), dt, 8);
    if (a.speed < 0.25 && a.maxSpeed() > 0.5 && a.canAct) { this.stuckT += dt; if (this.stuckT > 1.2 && this.goal) { this.stuckT = 0; this.setGoal(this.goal, true); } }
    else this.stuckT = 0;
    return false;
  }
  get remaining(): number { if (!this.goal) return 0; return Math.hypot(this.goal.x - this.a.pos.x, this.goal.z - this.a.pos.z); }
}

// ------------------------------------------------------------------ Killer AI
const KD = [
  { vision: 17, react: 0.9, ability: 0.35, hearing: 0.7, predict: 0.0, lockerCheck: 0.35, noticeTrap: 0, shedBias: 0.6 },
  { vision: 23, react: 0.45, ability: 0.7, hearing: 1.0, predict: 0.5, lockerCheck: 0.6, noticeTrap: 0.12, shedBias: 1 },
  { vision: 29, react: 0.2, ability: 1.0, hearing: 1.3, predict: 0.9, lockerCheck: 0.85, noticeTrap: 0.3, shedBias: 1.3 },
];

export class KillerAI {
  state: 'patrol' | 'investigate' | 'chase' | 'search' | 'disarm' = 'patrol';
  label = 'Patrolling';
  mover: Mover;
  target: Actor | null = null;
  lastSeen = new THREE.Vector3(); lastSeenT = -99;
  seenAccum = 0; chaseTime = 0;
  investigate = new THREE.Vector3(); investigateLoud = 0;
  lockerQueue: Locker[] = []; currentLocker: Locker | null = null;
  witnessedLocker: Locker | null = null;
  percT = 0; idleT = 0; patrolT = 0;
  noticedTraps = new Set<number>();
  disarmTarget: Garment | null = null;
  lastNoiseT = 0;
  spared = new Map<Actor, number>();

  constructor(public k: Killer, public game: Game) { this.mover = new Mover(k, game); }
  get D() { return KD[this.game.difficulty]; }

  update(dt: number) {
    const k = this.k, g = this.game;
    if (!k.canAct || k.busy) {
      if (k.action === 'attack' && this.target) k.faceTowards(Math.atan2(this.target.pos.x - k.pos.x, this.target.pos.z - k.pos.z), dt, 6);
      k.move(0, 0, 0, dt, g.resolveFn);
      return;
    }
    this.percT -= dt;
    if (this.percT <= 0) { this.percT = 0.12; this.perceive(); }
    this.considerShed();
    if (k.busy) return;

    switch (this.state) {
      case 'chase': this.doChase(dt); break;
      case 'investigate': {
        this.label = 'Investigating a sound';
        this.mover.setGoal(this.investigate);
        if (this.mover.step(dt, 0.85, 1.5)) { this.startSearch(this.investigate, 7); }
        break;
      }
      case 'search': this.doSearch(dt); break;
      case 'disarm': {
        const gm = this.disarmTarget;
        if (!gm || !gm.trapped || gm.gone) { this.state = 'patrol'; break; }
        this.label = 'Spotted a trap';
        this.mover.setGoal(gm.pos);
        if (Math.hypot(gm.pos.x - k.pos.x, gm.pos.z - k.pos.z) < 2.4) { k.move(0, 0, 0, dt, g.resolveFn); g.killerDisarm(k, gm); this.state = 'patrol'; }
        else this.mover.step(dt, 0.6, 2.2);
        break;
      }
      default: this.doPatrol(dt);
    }
  }

  private perceive() {
    const k = this.k, g = this.game, D = this.D;
    if (k.blindT > 0) { this.target = null; this.seenAccum = 0; if (this.state === 'chase') this.startSearch(this.lastSeen, 6); return; }
    let best: Actor | null = null; let bestScore = 1e9;
    for (const s of g.survivorsAlive()) {
      if ((this.spared.get(s) ?? -1) > g.time) continue;
      const range = D.vision * (s.crouch ? 0.6 : 1) * (s.flashlight ? 1.3 : 1) * (s === this.target ? 1.3 : 1);
      if (!g.canSee(k, s, range, this.state === 'chase' ? 200 : 120)) continue;
      const d = k.pos.distanceTo(s.pos) * (s.isPlayer || g.opponent === s ? 0.75 : 1);
      if (d < bestScore) { bestScore = d; best = s; }
    }
    if (best) {
      this.seenAccum += 0.12;
      const close = k.pos.distanceTo(best.pos) < 6;
      if (this.state === 'chase' || this.seenAccum >= D.react || close) {
        if (this.state !== 'chase') { this.chaseTime = 0; g.onKillerSpots(best); }
        this.state = 'chase'; this.target = best; this.lastSeen.copy(best.pos); this.lastSeenT = g.time;
      }
    } else {
      this.seenAccum = Math.max(0, this.seenAccum - 0.06);
      // target went into a locker in plain view?
      if (this.target && this.target.hiding && g.time - this.lastSeenT < 1.5) this.witnessedLocker = this.target.hiding;
    }
    // hearing
    if (this.state !== 'chase') {
      for (const n of g.noises) {
        if (n.t < this.lastNoiseT || n.src === k) continue;
        const d = Math.hypot(n.x - k.pos.x, n.z - k.pos.z);
        if (d < n.r * D.hearing) {
          const loud = n.r / Math.max(1, d);
          if (this.state !== 'investigate' || loud > this.investigateLoud * 0.8) {
            this.state = 'investigate'; this.investigate.set(n.x, 0, n.z); this.investigateLoud = loud;
            this.mover.setGoal(this.investigate, true);
          }
        }
      }
      this.lastNoiseT = g.time;
    }
    // trap awareness
    if (D.noticeTrap > 0 && this.state !== 'chase') {
      for (const gm of g.garments) {
        if (!gm.trapped || gm.gone || this.noticedTraps.has(gm.id)) continue;
        if (k.pos.distanceTo(gm.pos) < 7) {
          this.noticedTraps.add(gm.id);
          if (Math.random() < D.noticeTrap) { this.state = 'disarm'; this.disarmTarget = gm; }
        }
      }
    }
  }

  private considerShed() {
    const k = this.k, g = this.game;
    if (!k.nextShed() || k.cd.shed > 0 || k.busy) return;
    const near = this.target && k.pos.distanceTo(this.target.pos) < 3.2;
    if (near) return;
    const b = this.D.shedBias;
    const timeTrigger = g.time > (k.stage === 1 ? 170 : k.stage === 2 ? 360 : 520) / b;
    const pressure = k.stunsSinceShed >= 2 || (this.state === 'chase' && this.chaseTime > 22 / b) || (g.partsInstalled >= 2 && k.stage === 1) || (g.transmitDone && k.stage < 4);
    if (timeTrigger || pressure) g.killerShed(k);
  }

  private doChase(dt: number) {
    const k = this.k, g = this.game, t = this.target, D = this.D;
    this.label = 'Hunting';
    if (!t || !t.alive || t.escaped) { this.target = null; this.state = 'patrol'; return; }
    const visible = g.time - this.lastSeenT < 0.3;
    this.chaseTime += dt;
    const dist = k.pos.distanceTo(t.pos);
    if (t.hiding) {
      this.startSearch(this.lastSeen, 8); return;
    }
    if (!visible && g.time - this.lastSeenT > 1.6) { this.startSearch(this.lastSeen, 9); return; }
    // abilities
    if (visible && !k.busy) {
      if (dist < 2.5 && k.attackCd <= 0) { k.faceTowards(Math.atan2(t.pos.x - k.pos.x, t.pos.z - k.pos.z), 1, 1); g.killerMelee(k); return; }
      const lead = tmp.copy(t.vel).multiplyScalar(D.predict * Math.min(1, dist / 12) * 0.6).add(t.pos);
      if (k.cd.snare <= 0 && dist > 4.5 && dist < 12.5 && Math.random() < D.ability * dt * 1.2) {
        k.yaw = Math.atan2(lead.x - k.pos.x, lead.z - k.pos.z); g.killerSnare(k, lead.clone()); return;
      }
      if (k.cd.kindling <= 0 && dist > 6 && dist < 18 && Math.random() < D.ability * dt * 0.9) {
        k.yaw = Math.atan2(lead.x - k.pos.x, lead.z - k.pos.z); g.killerKindling(k, lead.clone()); return;
      }
      if (k.cd.pursuit <= 0 && this.chaseTime > 2.5 && dist > 5 && Math.random() < D.ability * dt * 2) g.killerPursuit(k);
    }
    const goal = visible ? tmp.copy(t.vel).multiplyScalar(0.4 * D.predict).add(t.pos) : this.lastSeen;
    if (this.mover.replanT > 0.35 || !this.mover.path.length) this.mover.setGoal(goal.clone(), true);
    this.mover.step(dt, 1, 0.3);
    if (visible && dist < 5) k.faceTowards(Math.atan2(t.pos.x - k.pos.x, t.pos.z - k.pos.z), dt, 10);
  }

  /** Someone told him where the main survivor is. */
  tipOff(pos: THREE.Vector3, locker: Locker | null) {
    const g = this.game;
    this.target = g.mainSurvivor(); this.lastSeen.copy(pos); this.lastSeenT = g.time - 2;
    if (locker) { this.witnessedLocker = locker; this.startSearch(pos, 4); }
    else { this.state = 'investigate'; this.investigate.copy(pos); this.investigateLoud = 99; this.mover.setGoal(pos, true); }
  }

  startSearch(center: THREE.Vector3, radius: number) {
    const g = this.game;
    this.state = 'search'; this.label = 'Searching';
    this.lockerQueue = g.world.lockers.filter(l => l.pos.distanceTo(center) < radius + 6)
      .sort((a, b) => a.pos.distanceTo(center) - b.pos.distanceTo(center))
      .filter((_, i) => i < 3 && Math.random() < this.D.lockerCheck + (i === 0 ? 0.2 : 0));
    if (this.witnessedLocker) { this.lockerQueue = [this.witnessedLocker, ...this.lockerQueue.filter(l => l !== this.witnessedLocker)]; this.witnessedLocker = null; }
    this.currentLocker = null;
    this.mover.setGoal(center, true);
    this.patrolT = 0;
  }

  private doSearch(dt: number) {
    const k = this.k, g = this.game;
    this.label = 'Searching';
    if (!this.currentLocker) {
      if (this.mover.goal && this.mover.remaining > 1.6 && this.patrolT === 0) { this.mover.step(dt, 0.8, 1.5); return; }
      this.patrolT += dt;
      this.currentLocker = this.lockerQueue.shift() ?? null;
      if (!this.currentLocker) {
        // look around the area a little, then patrol
        if (this.patrolT > 3) { this.state = 'patrol'; this.target = null; this.mover.clear(); }
        else k.yaw += dt * 1.5;
        k.move(0, 0, 0, dt, g.resolveFn);
        return;
      }
      this.mover.setGoal(this.currentLocker.out, true);
    }
    const l = this.currentLocker;
    if (Math.hypot(l.out.x - k.pos.x, l.out.z - k.pos.z) < 0.9 || this.mover.step(dt, 0.8, 0.6)) {
      k.yaw = Math.atan2(l.pos.x - k.pos.x, l.pos.z - k.pos.z);
      g.killerSearchLocker(k, l);
      this.currentLocker = null;
    }
  }

  private doPatrol(dt: number) {
    const k = this.k, g = this.game;
    this.label = 'Patrolling';
    if (!this.mover.goal || this.mover.step(dt, 0.7, 1.5)) {
      this.idleT += dt;
      k.move(0, 0, 0, dt, g.resolveFn);
      if (this.idleT > 1.2) {
        this.idleT = 0;
        let goal: THREE.Vector3;
        const r = Math.random();
        if (g.partsInstalled > 0 && r < 0.3) goal = g.world.towerPanel.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 0, 3 + Math.random() * 4));
        else if (r < 0.55) {
          // drift toward where survivors roughly are (he "feels" them)
          const alive = g.survivorsAlive();
          const s = alive[Math.floor(Math.random() * alive.length)];
          goal = s ? g.nav.randomFreePoint(Math.random, s.pos.x, s.pos.z, 16) : g.nav.randomFreePoint(Math.random);
        } else goal = g.world.poi[Math.floor(Math.random() * g.world.poi.length)].clone();
        this.mover.setGoal(goal, true);
      }
    }
  }
}

// ------------------------------------------------------------------ Survivor / civilian AI
export type SurvMode = 'npc' | 'civilian' | 'opponent';

export class SurvivorAI {
  mover: Mover;
  order: Order | null = null;
  phase = 0; orderT = 0; orderPos = new THREE.Vector3();
  label = 'Idle';
  percT = Math.random() * 0.2;
  killerVisible = false; killerSeenT = -99; killerSeenPos = new THREE.Vector3(); killerDist = 99;
  known = new Set<number>(); // pickup ids
  knownGarments = new Set<number>();
  explored = new Set<number>();
  fleeGoal: THREE.Vector3 | null = null; fleeT = 0;
  calmT = 0;
  idleT = 0; routineT = 0;
  work = false; workSwitchT = 0;
  fightT = 0;
  shoutT = 0;
  hideStay = 0;
  farT = 0;
  talking = false;
  mainSeenT = -99; mainSeenPos = new THREE.Vector3(); mainLocker: Locker | null = null;
  ratNext = 0; warnedBreak = false;

  constructor(public a: Actor, public game: Game, public mode: SurvMode, public mind: Mind | null) {
    this.mover = new Mover(a, game);
    this.work = mode === 'opponent' || (mind ? mind.p.traits.curiosity > 0.5 : false);
  }

  setOrder(o: Order | null) {
    this.order = o; this.phase = 0; this.orderT = 0; this.mover.clear();
    if (o?.kind === 'stay') this.orderPos.copy(this.a.pos);
    if (o?.kind === 'release') this.order = null;
    if (o?.kind === 'follow' && this.mind) this.mind.followSince = this.game.time;
  }

  get busyLabel() { return this.label; }

  update(dt: number) {
    const a = this.a, g = this.game;
    if (!a.alive || a.escaped) return;
    this.percT -= dt; this.orderT += dt; this.shoutT -= dt;
    if (this.percT <= 0) { this.percT = 0.2; this.perceive(); }
    if (a.busy || a.stunT > 0 || a.rootT > 0) { a.move(0, 0, 0, dt, g.resolveFn); return; }
    a.sprint = false; a.crouch = false;

    // in a locker
    if (a.hiding) { this.updateHiding(dt); return; }

    // gate open → everybody heads out (followers stick with the player)
    const danger = this.killerVisible && this.killerDist < this.dangerRadius();
    if (danger || (g.time - this.killerSeenT < 2.5 && this.killerDist < 7)) { if (this.reactToDanger(dt)) return; }
    else { this.fleeGoal = null; this.fightT = 0; }

    if (this.talking && !danger) {
      this.label = 'Talking with you';
      a.move(0, 0, 0, dt, g.resolveFn);
      a.faceTowards(Math.atan2(g.player.pos.x - a.pos.x, g.player.pos.z - a.pos.z), dt, 6);
      return;
    }
    if (a.hp < 55 && a.medkits > 0 && !danger) { g.heal(a, a); return; }

    if (this.order && this.mode !== 'opponent' && this.doOrder(dt)) return;
    if (g.gateOpen && !(this.order?.kind === 'follow' && g.player.alive)) { this.label = 'Escaping'; this.goEscape(dt); return; }
    this.autonomous(dt);
  }

  private dangerRadius() {
    const t = this.mind?.p.traits;
    const courage = t ? t.courage : 0.6;
    return 9 + (1 - courage) * 11;
  }

  private perceive() {
    const a = this.a, g = this.game, k = g.killer;
    const vis = k.alive && g.canSee(a, k, 30, 160) ;
    this.killerDist = a.pos.distanceTo(k.pos);
    this.killerVisible = vis || (this.killerDist < 4 && !a.hiding);
    // keep track of where the main survivor is
    const main = g.mainSurvivor();
    if (main && main !== a && main.alive && !main.escaped) {
      const near = !main.hiding && a.pos.distanceTo(main.pos) < 10 && !g.space.segmentBlocked(a.pos.x, a.pos.z, main.pos.x, main.pos.z);
      if (near || g.canSee(a, main, 28, 170)) { this.mainSeenT = g.time; this.mainSeenPos.copy(main.pos); this.mainLocker = null; }
      else if (main.hiding && g.time - this.mainSeenT < 2.5 && !this.mainLocker && a.pos.distanceTo(main.pos) < 20) this.mainLocker = main.hiding;
      if (this.order?.kind === 'follow' && main === g.player && a.pos.distanceTo(main.pos) < 30) { this.mainSeenT = g.time; this.mainSeenPos.copy(main.pos); }
    }
    if (this.mind && this.killerVisible && this.killerDist < 8 && !a.hiding) g.considerRatOut(this);
    if (this.killerVisible) {
      if (g.time - this.killerSeenT > 6 && this.mind) {
        const place = g.world.describe(k.pos);
        this.mind.remember(`Saw the Killer ${place}`, 'killerSeen', g.time, 2, place);
        g.onNpcSpotsKiller(this);
      }
      this.killerSeenT = g.time; this.killerSeenPos.copy(k.pos);
      if (this.mind) {
        const closeness = Math.max(0, 1 - this.killerDist / 30);
        this.mind.emo.fear = Math.min(1, this.mind.emo.fear + closeness * 0.08 * (1.3 - this.mind.p.traits.courage));
      }
    }
    // remember items in view
    for (const p of g.pickups) {
      if (p.taken || this.known.has(p.id)) continue;
      if (a.pos.distanceTo(p.pos) < 11 && !g.space.segmentBlocked(a.pos.x, a.pos.z, p.pos.x, p.pos.z)) this.known.add(p.id);
    }
    for (const gm of g.garments) {
      if (gm.gone || this.knownGarments.has(gm.id)) continue;
      if (a.pos.distanceTo(gm.pos) < 20 && !g.space.segmentBlocked(a.pos.x, a.pos.z, gm.pos.x, gm.pos.z)) this.knownGarments.add(gm.id);
    }
    if (this.mind) a.fear = this.mind.emo.fear;
  }

  private updateHiding(dt: number) {
    const a = this.a, g = this.game;
    this.label = 'Hiding';
    a.move(0, 0, 0, dt, g.resolveFn);
    const threat = g.time - this.killerSeenT < 8 || this.killerDist < 14;
    if (threat) { this.calmT = 0; return; }
    this.calmT += dt;
    const need = this.order?.kind === 'hide' ? 22 : 5 + (this.mind ? this.mind.p.traits.selfPreservation * 8 : 3);
    if (this.calmT > need) {
      g.exitLocker(a);
      if (this.order?.kind === 'hide') this.order = null;
    }
  }

  /** Returns true if it handled this frame. */
  private reactToDanger(dt: number): boolean {
    const a = this.a, g = this.game, k = g.killer;
    const t = this.mind?.p.traits;
    const courage = t?.courage ?? 0.65, aggr = t?.aggression ?? 0.6;
    const kd = this.killerDist;
    const orderFight = this.order?.kind === 'fight';
    const killerDown = k.stunT > 0 || k.incapT > 0 || k.action === 'redress';
    // ranged weapons: shoot when the killer is coming
    if (a.weapon && WEAPONS[a.weapon.id].ranged && a.weapon.ammo > 0 && kd < WEAPONS[a.weapon.id].range * 0.85 && this.killerVisible && a.attackCd <= 0 && !killerDown) {
      a.yaw = Math.atan2(k.pos.x - a.pos.x, k.pos.z - a.pos.z);
      g.survivorAttack(a, new THREE.Vector3(k.pos.x - a.pos.x, 0, k.pos.z - a.pos.z).normalize());
      this.label = 'Shooting';
      return true;
    }
    const armed = a.weapon && !WEAPONS[a.weapon.id].ranged;
    const wantsFight = (armed && (courage * 0.6 + aggr * 0.6 > 0.75 || orderFight) && a.hp > 40) || (orderFight && a.hp > 40) || (killerDown && armed && kd < 6);
    if (wantsFight && kd < 7) {
      this.label = 'Fighting';
      this.fightT += dt;
      if (this.fightT > 7 && !killerDown) { this.fightT = -6; }
      if (this.fightT >= 0) {
        const range = a.weapon ? WEAPONS[a.weapon.id].range : 1.5;
        if (kd < range * 0.9) {
          a.yaw = Math.atan2(k.pos.x - a.pos.x, k.pos.z - a.pos.z);
          if (a.attackCd <= 0) g.survivorAttack(a, null);
          a.move(0, 0, 0, dt, g.resolveFn);
        } else {
          this.mover.setGoal(k.pos); a.sprint = true; this.mover.step(dt, 1, 0.5);
        }
        return true;
      }
    }
    // flee (lure leads past the trap)
    this.label = this.order?.kind === 'distract' || this.order?.kind === 'lure' ? 'Luring the Killer' : 'Fleeing';
    this.fleeT -= dt;
    if (!this.fleeGoal || this.fleeT <= 0 || this.mover.remaining < 1.5) {
      this.fleeT = 1.6;
      this.fleeGoal = this.pickFleePoint();
      this.mover.setGoal(this.fleeGoal, true);
    }
    // duck into a locker when out of his sight
    const selfP = this.mind?.p.traits.selfPreservation ?? (this.mode === 'opponent' ? 0.5 : 0.6);
    if (!this.killerVisible && kd > 6 && (selfP > 0.55 || a.hp < 50) && this.order?.kind !== 'distract' && this.order?.kind !== 'lure') {
      const l = g.nearestFreeLocker(a.pos, 6);
      if (l) { this.mover.setGoal(l.out, true); if (a.pos.distanceTo(l.out) < 1.1) { g.enterLocker(a, l); return true; } }
    }
    a.sprint = a.stamina > 0.05;
    this.mover.step(dt, 1, 0.8);
    if (this.shoutT <= 0 && this.mind && kd < 14) {
      this.shoutT = 12 + Math.random() * 8;
      g.say(a, pickLine(['He\'s here! Run!', 'Killer! Killer!', 'Get away from me!', 'Oh God, he\'s coming!', 'RUN!']), 2);
    }
    return true;
  }

  private pickFleePoint(): THREE.Vector3 {
    const a = this.a, g = this.game, k = g.killer;
    // lure: run across the rigged garment
    if (this.order?.kind === 'lure') {
      const gm = g.garments.find(x => x.trapped && !x.gone);
      if (gm) {
        const toTrap = Math.hypot(gm.pos.x - a.pos.x, gm.pos.z - a.pos.z);
        if (toTrap > 2) return gm.pos.clone();
        const away = new THREE.Vector3(gm.pos.x - k.pos.x, 0, gm.pos.z - k.pos.z).normalize().multiplyScalar(10);
        return g.nav.randomFreePoint(Math.random, gm.pos.x + away.x, gm.pos.z + away.z, 3);
      }
    }
    let best = a.pos.clone(); let bestS = -1e9;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4; const r = 10 + Math.random() * 8;
      const x = a.pos.x + Math.cos(ang) * r, z = a.pos.z + Math.sin(ang) * r;
      if (!g.space.pointFree(x, z, 0.5)) continue;
      const dk = Math.hypot(x - k.pos.x, z - k.pos.z);
      const dirK = Math.atan2(k.pos.x - a.pos.x, k.pos.z - a.pos.z), dirP = Math.atan2(x - a.pos.x, z - a.pos.z);
      let dd = Math.abs(dirK - dirP); if (dd > Math.PI) dd = Math.PI * 2 - dd;
      const s = dk + dd * 4 + (g.space.segmentBlocked(x, z, k.pos.x, k.pos.z) ? 6 : 0) - (Math.abs(x) > 50 || Math.abs(z) > 50 ? 8 : 0);
      if (s > bestS) { bestS = s; best.set(x, 0, z); }
    }
    return best;
  }

  private goEscape(dt: number) {
    const g = this.game, a = this.a;
    const gate = new THREE.Vector3(0, 0, 61);
    this.mover.setGoal(gate);
    a.sprint = a.stamina > 0.3;
    this.mover.step(dt, 1, 0.5);
    if (a.pos.z > 58.6 && Math.abs(a.pos.x) < 2.5) g.escape(a);
  }

  /** Executes a player's request. Returns true when it handled this frame. */
  private doOrder(dt: number): boolean {
    const a = this.a, g = this.game, o = this.order!; const p = g.player;
    const finish = (line?: string) => { if (line) g.say(a, line, 1); this.order = null; this.mover.clear(); };
    switch (o.kind) {
      case 'follow': {
        if (!p.alive || p.escaped) { finish(); return false; }
        this.label = 'Following you';
        const d = a.pos.distanceTo(p.pos);
        if (p.hiding && (g.time - this.killerSeenT < 10)) {
          const l = g.nearestFreeLocker(a.pos, 12);
          if (l) { this.mover.setGoal(l.out); if (a.pos.distanceTo(l.out) < 1.1) g.enterLocker(a, l); else this.mover.step(dt, 1, 0.6); return true; }
        }
        if (d > 3.2) {
          const behind = p.pos.clone().sub(p.forward().multiplyScalar(1.8));
          this.mover.setGoal(behind); a.sprint = d > 6; a.crouch = p.crouch && d < 6;
          this.mover.step(dt, 1, 1.2);
        } else { a.crouch = p.crouch; a.move(0, 0, 0, dt, g.resolveFn); a.faceTowards(Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z), dt, 3); }
        return true;
      }
      case 'stay': {
        this.label = 'Staying put';
        if (a.pos.distanceTo(this.orderPos) > 1.5) { this.mover.setGoal(this.orderPos); this.mover.step(dt, 1); }
        else a.move(0, 0, 0, dt, g.resolveFn);
        if (this.orderT > 150) finish();
        return true;
      }
      case 'hide': {
        this.label = 'Looking for a hiding spot';
        const l = g.nearestFreeLocker(p.alive ? p.pos : a.pos, 25) ?? g.nearestFreeLocker(a.pos, 40);
        if (!l) { finish('There\'s nowhere left to hide!'); return false; }
        this.mover.setGoal(l.out);
        if (a.pos.distanceTo(l.out) < 1.1) g.enterLocker(a, l);
        else this.mover.step(dt, 1, 0.6);
        return true;
      }
      case 'help': {
        this.label = 'Helping you';
        if (this.orderT > 90) { finish(); return false; }
        const panel = g.world.towerPanel;
        const playerAtPanel = p.pos.distanceTo(panel) < 6;
        if (playerAtPanel && g.towerWorkAvailable()) {
          const spot = panel.clone().add(new THREE.Vector3(a.id % 2 ? 1.2 : -1.2, 0, 1.3));
          this.mover.setGoal(spot);
          if (a.pos.distanceTo(spot) < 1.0) { a.yaw = Math.atan2(panel.x - a.pos.x, panel.z - a.pos.z); g.assistTower(a, dt); a.move(0, 0, 0, dt, g.resolveFn); }
          else this.mover.step(dt, 1, 0.8);
          return true;
        }
        const gm = g.garments.find(x => !x.gone && !x.trapped && p.pos.distanceTo(x.pos) < 6);
        if (gm) { return this.workTrap(dt, gm); }
        // otherwise go hunting for parts if any remain, close to the player
        if (g.partsInstalled + g.partsCarried() < g.partsTotal) { this.label = 'Searching for parts'; this.objective(dt, true); return true; }
        // stick near
        const d = a.pos.distanceTo(p.pos);
        if (d > 3) { this.mover.setGoal(p.pos); this.mover.step(dt, 1, 2.5); } else a.move(0, 0, 0, dt, g.resolveFn);
        return true;
      }
      case 'distract':
      case 'lure': {
        this.label = o.kind === 'lure' ? 'Luring the Killer to the trap' : 'Distracting the Killer';
        if (this.orderT > 45) { finish(); return false; }
        if (this.phase === 0) {
          // go find him, make noise when in his view
          const k = g.killer;
          const target = this.killerSeenT > -50 && g.time - this.killerSeenT < 30 ? this.killerSeenPos : k.pos;
          this.mover.setGoal(target);
          a.sprint = a.pos.distanceTo(target) > 18;
          this.mover.step(dt, 1, 6);
          if (this.killerDist < 15 && this.killerVisible) {
            this.phase = 1; this.orderT = Math.min(this.orderT, 25);
            g.say(a, pickLine(['Hey! Over here, you freak!', 'Come on! Come get me!', 'Over here! Follow the noise!']), 3);
            g.makeNoise(a.pos.x, a.pos.z, 30, 'shout', a);
          }
          return true;
        }
        // phase 1: keep making noise + kite (danger handler already flees)
        if (Math.random() < dt * 0.3) g.makeNoise(a.pos.x, a.pos.z, 22, 'shout', a);
        if (!this.killerVisible && g.time - this.killerSeenT > 10) { finish('I think I lost him. That bought you some time.'); return false; }
        if (this.orderT > 40) { finish(); return false; }
        // if not currently in danger range, move toward trap / keep away
        if (o.kind === 'lure') { const gm = g.garments.find(x => x.trapped && !x.gone); if (gm) { this.mover.setGoal(gm.pos); this.mover.step(dt, 1, 0.5); return true; } }
        a.move(0, 0, 0, dt, g.resolveFn);
        return true;
      }
      case 'supplies': {
        this.label = 'Finding supplies';
        if (this.orderT > 120) { finish("I couldn't find anything. Sorry."); return false; }
        if (this.phase === 0) {
          const want = p.weapon ? ['medkit'] : ['weapon', 'medkit'];
          const pk = this.nearestKnownPickup(want) ?? this.nearestPickupAny(want, 30);
          if (!pk) { finish("I looked everywhere close. Nothing left."); return false; }
          this.mover.setGoal(pk.pos);
          if (this.mover.step(dt, 1, 1.0) || a.pos.distanceTo(pk.pos) < 1.4) { g.pickup(a, pk); this.phase = 1; }
          return true;
        }
        this.mover.setGoal(p.pos);
        if (a.pos.distanceTo(p.pos) < 2.4) { g.giveItem(a, p); finish(); return true; }
        a.sprint = a.pos.distanceTo(p.pos) > 8; this.mover.step(dt, 1, 2);
        return true;
      }
      case 'heal': {
        const target = o.target === 'player' || !o.target ? p : g.npcByKey(o.target)?.actor;
        if (!target || !target.alive || target.hp >= target.maxHp - 5) { finish(target && target.alive ? 'There. Good as I can make it.' : undefined); return false; }
        this.label = `Helping ${target === p ? 'you' : target.name.split(' ')[0]}`;
        this.mover.setGoal(target.pos);
        if (a.pos.distanceTo(target.pos) < 1.8) { a.yaw = Math.atan2(target.pos.x - a.pos.x, target.pos.z - a.pos.z); g.heal(a, target); this.order = target === p ? { kind: 'follow', at: g.time } : null; }
        else { a.sprint = true; this.mover.step(dt, 1, 1.2); }
        return true;
      }
      case 'give': {
        this.label = 'Bringing you something';
        this.mover.setGoal(p.pos);
        if (a.pos.distanceTo(p.pos) < 2.6) { g.giveItem(a, p); finish(); }
        else this.mover.step(dt, 1, 2);
        return true;
      }
      case 'trap': {
        const gm = this.nearestGarment(false);
        if (!gm) { finish(g.garments.some(x => x.trapped && !x.gone) ? 'It\'s rigged. Now we wait.' : 'I can\'t find any of his clothes.'); return false; }
        this.label = 'Rigging a trap';
        return this.workTrap(dt, gm);
      }
      case 'parts': {
        if (g.partsInstalled >= g.partsTotal) { finish('All the parts are in!'); return false; }
        this.label = 'Hunting radio parts';
        this.objective(dt, true);
        return true;
      }
      case 'fight': {
        this.label = 'Ready to fight';
        if (this.orderT > 40) { finish(); return false; }
        const k = g.killer;
        this.mover.setGoal(k.pos); a.sprint = true; this.mover.step(dt, 1, 1.5);
        return true;
      }
      case 'flee': {
        this.label = 'Running';
        if (this.orderT > 8) { finish(); return false; }
        if (!this.fleeGoal || this.mover.remaining < 1.5) { this.fleeGoal = this.pickFleePoint(); this.mover.setGoal(this.fleeGoal, true); }
        a.sprint = true; this.mover.step(dt, 1);
        return true;
      }
    }
    return false;
  }

  private workTrap(dt: number, gm: Garment): boolean {
    const a = this.a, g = this.game;
    this.label = 'Rigging a trap';
    if (a.pos.distanceTo(gm.pos) < 1.6) {
      a.yaw = Math.atan2(gm.pos.x - a.pos.x, gm.pos.z - a.pos.z); a.move(0, 0, 0, dt, g.resolveFn);
      if (g.prepTrap(a, gm, dt)) {
        g.say(a, pickLine([`The ${gm.label} is rigged. Lead him over it.`, `Trap's set. Now we just need him to step on it.`]), 2);
        if (this.order?.kind === 'trap' || this.order?.kind === 'help') this.order = null;
      }
    } else { this.mover.setGoal(gm.pos); this.mover.step(dt, 1, 1.2); }
    return true;
  }

  private nearestGarment(trapped: boolean): Garment | null {
    let best: Garment | null = null, bd = 1e9;
    for (const gm of this.game.garments) {
      if (gm.gone || gm.trapped !== trapped) continue;
      if (!this.knownGarments.has(gm.id) && this.mode !== 'npc') continue;
      const d = this.a.pos.distanceTo(gm.pos); if (d < bd) { bd = d; best = gm; }
    }
    return best;
  }

  private nearestKnownPickup(kinds: string[]): Pickup | null {
    let best: Pickup | null = null, bd = 1e9;
    for (const p of this.game.pickups) {
      if (p.taken || !this.known.has(p.id) || !kinds.includes(p.kind)) continue;
      const d = this.a.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  private nearestPickupAny(kinds: string[], maxD: number): Pickup | null {
    let best: Pickup | null = null, bd = maxD;
    for (const p of this.game.pickups) {
      if (p.taken || !kinds.includes(p.kind)) continue;
      const d = this.a.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** The radio-tower objective: find parts, install them, send the call. */
  private objective(dt: number, forced = false) {
    const a = this.a, g = this.game;
    const panel = g.world.towerPanel;
    if (a.parts > 0 || (g.partsInstalled >= g.partsTotal && !g.transmitDone && (this.mode === 'opponent' || forced))) {
      this.label = a.parts > 0 ? 'Bringing a part to the tower' : 'Sending the distress call';
      const spot = panel.clone().add(new THREE.Vector3(0, 0, 1.2));
      this.mover.setGoal(spot);
      if (a.pos.distanceTo(spot) < 1.1) { a.yaw = Math.PI; a.move(0, 0, 0, dt, g.resolveFn); g.workTower(a, dt); }
      else { a.sprint = this.mode === 'opponent' && a.stamina > 0.5; this.mover.step(dt, 1, 0.8); }
      return;
    }
    const part = this.nearestKnownPickup(['part']);
    if (part) {
      this.label = 'Grabbing a radio part';
      this.mover.setGoal(part.pos);
      if (a.pos.distanceTo(part.pos) < 1.3 || this.mover.step(dt, 1, 1.0)) g.pickup(a, part);
      return;
    }
    // explore unexplored part spots
    const spawns = g.world.partSpawns;
    let bi = -1, bd = 1e9;
    for (let i = 0; i < spawns.length; i++) {
      if (this.explored.has(i)) continue;
      const d = a.pos.distanceTo(spawns[i].pos); if (d < bd) { bd = d; bi = i; }
    }
    if (bi < 0) { this.explored.clear(); return; }
    this.label = 'Searching for radio parts';
    this.mover.setGoal(spawns[bi].pos);
    if (a.pos.distanceTo(spawns[bi].pos) < 2.2 || this.mover.step(dt, 1, 1.5)) this.explored.add(bi);
  }

  private autonomous(dt: number) {
    const a = this.a, g = this.game;
    // grab a weapon or medkit if one is close and known
    if (!a.weapon || a.medkits === 0) {
      const kinds = [!a.weapon ? 'weapon' : '', a.medkits === 0 ? 'medkit' : ''].filter(Boolean);
      const pk = this.nearestKnownPickup(kinds);
      if (pk && a.pos.distanceTo(pk.pos) < (this.mode === 'opponent' ? 22 : 12)) {
        this.label = 'Grabbing supplies';
        this.mover.setGoal(pk.pos);
        if (a.pos.distanceTo(pk.pos) < 1.3 || this.mover.step(dt, 1, 1.0)) g.pickup(a, pk);
        return;
      }
    }
    if (this.mode === 'civilian') { this.routine(dt); return; }
    // the survivor counterplay: rig discarded garments when the killer is far
    const gm = this.nearestGarment(false);
    const smart = this.mode === 'opponent' || (this.mind && this.mind.p.traits.intelligence > 0.6);
    if (gm && smart && (this.killerDist > 22 || g.time - this.killerSeenT > 15) && a.pos.distanceTo(gm.pos) < 40) { this.workTrap(dt, gm); return; }
    if (this.mode === 'npc') {
      this.workSwitchT -= dt;
      if (this.workSwitchT <= 0) {
        const t = this.mind!.p.traits;
        this.workSwitchT = 25 + Math.random() * 20;
        this.work = Math.random() < 0.35 + t.curiosity * 0.3 + t.courage * 0.2 - this.mind!.emo.fear * 0.3;
      }
      if (!this.work) { this.routine(dt); return; }
    }
    if (g.partsInstalled >= g.partsTotal && g.transmitDone) { this.routine(dt); return; }
    this.objective(dt);
  }

  private routine(dt: number) {
    const a = this.a, g = this.game;
    this.label = 'Wandering';
    if (!this.mover.goal || this.mover.step(dt, 0.55, 1.4)) {
      this.idleT += dt; this.label = 'Waiting';
      a.move(0, 0, 0, dt, g.resolveFn);
      if (this.idleT > 6 + Math.random() * 10) {
        this.idleT = 0;
        // drift toward company, the campfire, or a random landmark
        const others = g.npcs.filter(n => n.actor !== a && n.actor.alive && !n.actor.escaped);
        let goal: THREE.Vector3;
        if (others.length && Math.random() < 0.45) { const o = others[Math.floor(Math.random() * others.length)].actor; goal = g.nav.randomFreePoint(Math.random, o.pos.x, o.pos.z, 2.5); }
        else goal = g.world.poi[Math.floor(Math.random() * g.world.poi.length)].clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
        this.mover.setGoal(goal, true);
      }
    }
  }
}

let lineSeed = 0;
function pickLine(arr: string[]) { lineSeed = (lineSeed + 1 + Math.floor(Math.random() * 3)) % 997; return arr[lineSeed % arr.length]; }
