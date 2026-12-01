// Procedural stylized characters with simple procedural animation.
import * as THREE from 'three';

export type WeaponId = 'bat' | 'knife' | 'axe' | 'pipe' | 'flaregun' | 'shotgun';

export interface Look {
  skin: number; shirt: number; pants: number; hair: number;
  hairStyle: 'short' | 'long' | 'curly' | 'bun' | 'bald' | 'ponytail';
  height: number; build: number;
  glasses?: boolean; cap?: number; jacket?: number; beard?: number; shoes?: number;
}

export type Action = 'none' | 'attack' | 'shed' | 'redress' | 'interact' | 'heal' | 'aim' | 'throw' | 'grab';

export interface PoseInput {
  speed: number; // horizontal m/s
  crouch: boolean;
  action: Action;
  actionT: number; // 0..1 progress
  stunned: boolean;
  dead: boolean;
  limp: boolean;
  fear: number; // 0..1, hunches
}

function mat(color: number, rough = 0.75, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = geo.type === 'CapsuleGeometry' || geo.type === 'CylinderGeometry'; o.receiveShadow = false; parent.add(o); return o;
}

export function makeWeaponMesh(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x8a5a32, 0.7), metal = mat(0x9aa0a8, 0.35, { metalness: 0.8 }), dark = mat(0x222428, 0.5, { metalness: 0.6 });
  switch (id) {
    case 'bat': { const b = mesh(new THREE.CylinderGeometry(0.05, 0.025, 0.9, 8), wood, g, 0, -0.4, 0); b.rotation.x = 0; break; }
    case 'knife': { mesh(new THREE.BoxGeometry(0.03, 0.12, 0.04), dark, g, 0, -0.02, 0); mesh(new THREE.BoxGeometry(0.012, 0.22, 0.045), metal, g, 0, -0.18, 0); break; }
    case 'axe': {
      mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), wood, g, 0, -0.4, 0);
      mesh(new THREE.BoxGeometry(0.04, 0.16, 0.24), mat(0xb01818, 0.5, { metalness: 0.5 }), g, 0, -0.78, 0.1);
      break;
    }
    case 'pipe': mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8), metal, g, 0, -0.38, 0); break;
    case 'flaregun': {
      mesh(new THREE.BoxGeometry(0.05, 0.14, 0.05), mat(0xe86a10, 0.5), g, 0, -0.05, 0);
      const br = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), mat(0xff7a1a, 0.5), g, 0, -0.1, 0.11); br.rotation.x = Math.PI / 2;
      break;
    }
    case 'shotgun': {
      const b1 = mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.75, 6), dark, g, 0.018, -0.06, 0.38); b1.rotation.x = Math.PI / 2;
      const b2 = mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.75, 6), dark, g, -0.018, -0.06, 0.38); b2.rotation.x = Math.PI / 2;
      mesh(new THREE.BoxGeometry(0.06, 0.12, 0.4), wood, g, 0, -0.08, -0.1);
      break;
    }
  }
  return g;
}

export class Rig {
  root = new THREE.Group();
  body = new THREE.Group();
  hips = new THREE.Group();
  torso = new THREE.Group();
  neck = new THREE.Group();
  head = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group();
  foreL = new THREE.Group(); foreR = new THREE.Group();
  handL = new THREE.Group(); handR = new THREE.Group();
  legL = new THREE.Group(); legR = new THREE.Group();
  shinL = new THREE.Group(); shinR = new THREE.Group();
  phase = 0; t = 0; deadT = 0;
  weaponMesh: THREE.Group | null = null;
  weaponId: WeaponId | null = null;
  h: number; s: number;
  skinMat: THREE.MeshStandardMaterial;
  bubbleAnchor = new THREE.Object3D();

  constructor(public look: Look) {
    const H = look.height, B = look.build; this.h = H; this.s = H / 1.75;
    const s = this.s;
    this.skinMat = mat(look.skin, 0.6);
    const shirtM = mat(look.shirt, 0.85), pantsM = mat(look.pants, 0.9), hairM = mat(look.hair, 0.9);
    const shoeM = mat(look.shoes ?? 0x1c1a18, 0.8);
    this.root.add(this.body);
    this.body.add(this.hips);
    const hipY = 0.92 * s; this.hips.position.y = hipY;
    // legs
    for (const [leg, shin, side] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as const) {
      leg.position.set(side * 0.11 * s * B, 0, 0); this.hips.add(leg);
      mesh(new THREE.CapsuleGeometry(0.075 * s * B, 0.34 * s, 4, 8), pantsM, leg, 0, -0.22 * s, 0);
      shin.position.y = -0.45 * s; leg.add(shin);
      mesh(new THREE.CapsuleGeometry(0.065 * s * B, 0.34 * s, 4, 8), pantsM, shin, 0, -0.2 * s, 0);
      mesh(new THREE.BoxGeometry(0.11 * s * B, 0.08 * s, 0.24 * s), shoeM, shin, 0, -0.44 * s, 0.05 * s);
    }
    // torso
    this.torso.position.y = 0.02 * s; this.hips.add(this.torso);
    mesh(new THREE.BoxGeometry(0.3 * s * B, 0.16 * s, 0.19 * s), pantsM, this.hips, 0, 0.02 * s, 0);
    const chest = mesh(new THREE.CapsuleGeometry(0.16 * s * B, 0.3 * s, 4, 10), shirtM, this.torso, 0, 0.3 * s, 0);
    chest.scale.set(1.05, 1, 0.7);
    if (look.jacket !== undefined) {
      const j = mesh(new THREE.CapsuleGeometry(0.17 * s * B, 0.28 * s, 4, 10), mat(look.jacket, 0.8), this.torso, 0, 0.32 * s, -0.005);
      j.scale.set(1.1, 1, 0.74);
    }
    // neck + head
    this.neck.position.y = 0.58 * s; this.torso.add(this.neck);
    mesh(new THREE.CylinderGeometry(0.05 * s, 0.06 * s, 0.1 * s, 8), this.skinMat, this.neck, 0, 0.03 * s, 0);
    this.head.position.y = 0.16 * s; this.neck.add(this.head);
    const headM = mesh(new THREE.SphereGeometry(0.115 * s, 16, 12), this.skinMat, this.head, 0, 0, 0);
    headM.scale.set(0.92, 1.08, 1);
    const eyeM = mat(0x111111, 0.3);
    mesh(new THREE.SphereGeometry(0.014 * s, 6, 6), eyeM, this.head, -0.04 * s, 0.01 * s, 0.1 * s);
    mesh(new THREE.SphereGeometry(0.014 * s, 6, 6), eyeM, this.head, 0.04 * s, 0.01 * s, 0.1 * s);
    mesh(new THREE.BoxGeometry(0.02 * s, 0.035 * s, 0.03 * s), this.skinMat, this.head, 0, -0.02 * s, 0.11 * s);
    this.addHair(look, hairM);
    if (look.glasses) {
      const gm = mat(0x111111, 0.3);
      for (const x of [-0.045, 0.045]) { const r = mesh(new THREE.TorusGeometry(0.03 * s, 0.006 * s, 4, 12), gm, this.head, x * s, 0.01 * s, 0.112 * s); r.rotation.y = 0; }
      mesh(new THREE.BoxGeometry(0.03 * s, 0.006 * s, 0.006 * s), gm, this.head, 0, 0.015 * s, 0.115 * s);
    }
    if (look.beard !== undefined) {
      const b = mesh(new THREE.SphereGeometry(0.09 * s, 10, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(look.beard, 0.95), this.head, 0, -0.02 * s, 0.035 * s);
      b.scale.set(1, 0.9, 1);
    }
    if (look.cap !== undefined) {
      const cm = mat(look.cap, 0.8);
      mesh(new THREE.SphereGeometry(0.122 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), cm, this.head, 0, 0.03 * s, 0);
      const bill = mesh(new THREE.BoxGeometry(0.17 * s, 0.015 * s, 0.11 * s), cm, this.head, 0, 0.04 * s, 0.14 * s); bill.rotation.x = 0.15;
    }
    // arms
    const sleeveM = look.jacket !== undefined ? mat(look.jacket, 0.8) : shirtM;
    for (const [arm, fore, hand, side] of [[this.armL, this.foreL, this.handL, -1], [this.armR, this.foreR, this.handR, 1]] as const) {
      arm.position.set(side * 0.22 * s * B, 0.5 * s, 0); this.torso.add(arm);
      mesh(new THREE.CapsuleGeometry(0.055 * s * B, 0.22 * s, 4, 8), sleeveM, arm, 0, -0.14 * s, 0);
      fore.position.y = -0.3 * s; arm.add(fore);
      mesh(new THREE.CapsuleGeometry(0.045 * s * B, 0.2 * s, 4, 8), this.skinMat, fore, 0, -0.12 * s, 0);
      hand.position.y = -0.27 * s; fore.add(hand);
      mesh(new THREE.SphereGeometry(0.045 * s, 8, 6), this.skinMat, hand, 0, 0, 0);
    }
    this.bubbleAnchor.position.y = H + 0.35; this.root.add(this.bubbleAnchor);
  }

  protected addHair(look: Look, hairM: THREE.Material) {
    const s = this.s;
    switch (look.hairStyle) {
      case 'bald': break;
      case 'short': { const h = mesh(new THREE.SphereGeometry(0.122 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.1), hairM, this.head, 0, 0.012 * s, -0.008 * s); h.scale.set(0.95, 1.05, 1.05); break; }
      case 'curly': {
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2; const y = 0.04 + (i % 3) * 0.03;
          mesh(new THREE.SphereGeometry(0.055 * s, 8, 6), hairM, this.head, Math.cos(a) * 0.1 * s, y * s, Math.sin(a) * 0.09 * s - 0.02 * s);
        }
        for (let i = 0; i < 6; i++) mesh(new THREE.SphereGeometry(0.06 * s, 8, 6), hairM, this.head, (i % 2 ? -1 : 1) * 0.1 * s, -0.08 * s - (i >> 1) * 0.05 * s, -0.04 * s);
        break;
      }
      case 'long': {
        const h = mesh(new THREE.SphereGeometry(0.125 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hairM, this.head, 0, 0.01 * s, -0.01 * s); h.scale.set(1, 1.05, 1.05);
        const back = mesh(new THREE.BoxGeometry(0.22 * s, 0.34 * s, 0.07 * s), hairM, this.head, 0, -0.13 * s, -0.08 * s); back.rotation.x = 0.1;
        break;
      }
      case 'bun': {
        mesh(new THREE.SphereGeometry(0.122 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hairM, this.head, 0, 0.01 * s, -0.01 * s);
        mesh(new THREE.SphereGeometry(0.06 * s, 8, 6), hairM, this.head, 0, 0.1 * s, -0.08 * s);
        break;
      }
      case 'ponytail': {
        mesh(new THREE.SphereGeometry(0.123 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hairM, this.head, 0, 0.01 * s, -0.01 * s);
        const p = mesh(new THREE.CapsuleGeometry(0.035 * s, 0.2 * s, 4, 6), hairM, this.head, 0, -0.06 * s, -0.14 * s); p.rotation.x = 0.4;
        break;
      }
    }
  }

  setWeapon(id: WeaponId | null) {
    if (this.weaponMesh) { this.handR.remove(this.weaponMesh); this.weaponMesh = null; }
    this.weaponId = id;
    if (id) {
      this.weaponMesh = makeWeaponMesh(id);
      this.weaponMesh.rotation.x = -Math.PI / 2 - 0.3;
      this.weaponMesh.position.z = 0.02;
      this.handR.add(this.weaponMesh);
    }
  }

  update(dt: number, p: PoseInput) {
    this.t += dt;
    const lerp = (o: THREE.Object3D, ax: 'x' | 'y' | 'z', v: number, k = 12) => { o.rotation[ax] += (v - o.rotation[ax]) * Math.min(1, dt * k); };
    if (p.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 1.6);
      const e = 1 - Math.pow(1 - this.deadT, 3);
      this.body.rotation.x = -e * Math.PI / 2; this.body.position.y = e * 0.15;
      lerp(this.armL, 'z', -1.2, 4); lerp(this.armR, 'z', 1.2, 4); lerp(this.legL, 'x', 0.1, 4); lerp(this.legR, 'x', -0.1, 4);
      return;
    }
    this.deadT = 0; this.body.rotation.x = 0;
    const sp = p.speed;
    const run = sp > 4.2;
    const stride = p.crouch ? 1.6 : run ? 1.2 : 1.6;
    this.phase += dt * sp * (Math.PI / stride) * (p.limp ? 0.8 : 1);
    const amp = Math.min(1, sp / 3.2) * (run ? 0.85 : 0.55);
    const sw = Math.sin(this.phase);
    const crouchK = p.crouch ? 1 : 0;
    // body height & lean
    const bob = Math.abs(Math.cos(this.phase)) * 0.05 * amp;
    this.body.position.y = -crouchK * 0.28 * this.s + bob;
    lerp(this.torso, 'x', (run ? 0.25 : 0.05) * Math.min(1, sp / 3) + crouchK * 0.45 + p.fear * 0.15);
    // legs
    const limp = p.limp ? 0.5 : 1;
    let lL = sw * amp, lR = -sw * amp * limp;
    let kL = Math.max(0, -Math.cos(this.phase)) * amp * 1.4, kR = Math.max(0, Math.cos(this.phase)) * amp * 1.4;
    if (p.crouch) { lL -= 0.9; lR -= 0.9; kL += 1.4; kR += 1.4; }
    lerp(this.legL, 'x', -lL); lerp(this.legR, 'x', -lR);
    lerp(this.shinL, 'x', kL); lerp(this.shinR, 'x', kR);
    // arms default swing
    let aLx = sw * amp * 0.9, aRx = -sw * amp * 0.9, aLz = -0.08, aRz = 0.08, fL = -0.25 - amp * 0.4, fR = -0.25 - amp * 0.4;
    const breathe = Math.sin(this.t * 2) * 0.02;
    this.torso.scale.y = 1 + breathe * 0.3;
    if (this.weaponId && p.action === 'none') { aRx = -0.4 + aRx * 0.3; fR = -0.9; }
    let twist = 0; let headX = 0;
    const T = p.actionT;
    switch (p.action) {
      case 'attack': {
        // windup then swing
        if (T < 0.35) { const k = T / 0.35; aRx = -2.6 * k; aRz = 0.5 * k; fR = -1.2 * k; twist = 0.5 * k; }
        else { const k = Math.min(1, (T - 0.35) / 0.3); aRx = -2.6 + 3.0 * k; aRz = 0.5 - 0.9 * k; fR = -1.2 + 1.0 * k; twist = 0.5 - 1.0 * k; }
        break;
      }
      case 'aim': aRx = -1.5; fR = -0.1; aLx = -1.3; aLz = 0.5; fL = -0.6; break;
      case 'throw': { const k = T; aRx = k < 0.4 ? -2.8 * (k / 0.4) : -2.8 + 2.2 * ((k - 0.4) / 0.6); fR = -0.4; twist = k < 0.4 ? 0.4 : -0.3; break; }
      case 'interact': aLx = -1.1 + Math.sin(this.t * 9) * 0.15; aRx = -1.1 - Math.sin(this.t * 9) * 0.15; fL = -0.5; fR = -0.5; headX = 0.3; break;
      case 'heal': aLx = -0.9; aRx = -1.0 + Math.sin(this.t * 6) * 0.1; aLz = 0.5; aRz = -0.5; fL = -1.2; fR = -1.2; headX = 0.4; break;
      case 'grab': aLx = -1.5; aRx = -1.5; fL = -0.2; fR = -0.2; break;
      case 'shed': {
        // arms cross up over the head, pulling garment off
        const k = Math.sin(Math.min(1, T) * Math.PI);
        aLx = -2.9 * k; aRx = -2.9 * k; aLz = 0.6 * k; aRz = -0.6 * k; fL = -1.0 * k; fR = -1.0 * k; headX = -0.3 * k;
        this.torso.rotation.x = -0.25 * k;
        break;
      }
      case 'redress': {
        // forced, struggling re-dressing
        const w = Math.sin(this.t * 14), w2 = Math.cos(this.t * 11);
        aLx = -1.8 + w * 0.7; aRx = -1.6 - w2 * 0.8; aLz = 0.8 + w2 * 0.3; aRz = -0.9 - w * 0.3; fL = -1.6; fR = -1.4;
        twist = w * 0.25; headX = 0.4 + w2 * 0.2;
        this.body.position.x = Math.sin(this.t * 23) * 0.03;
        break;
      }
    }
    if (p.stunned) {
      aLx = 0.2; aRx = 0.3; aLz = -0.3; aRz = 0.3; fL = -0.1; fR = -0.1; headX = 0.6;
      twist = Math.sin(this.t * 5) * 0.3;
      this.body.position.x = Math.sin(this.t * 4) * 0.06;
    } else if (p.action !== 'redress') this.body.position.x *= 0.8;
    if (p.fear > 0.6 && p.action === 'none' && sp < 0.5) { aLx = -0.6; aRx = -0.6; fL = -1.8; fR = -1.8; aLz = 0.35; aRz = -0.35; }
    lerp(this.armL, 'x', aLx, 16); lerp(this.armR, 'x', aRx, 16);
    lerp(this.armL, 'z', aLz, 16); lerp(this.armR, 'z', aRz, 16);
    lerp(this.foreL, 'x', fL, 16); lerp(this.foreR, 'x', fR, 16);
    lerp(this.torso, 'y', twist, 16);
    lerp(this.head, 'x', headX, 8);
    if (this.weaponMesh && (this.weaponId === 'flaregun' || this.weaponId === 'shotgun')) {
      this.weaponMesh.rotation.x = -(this.armR.rotation.x + this.foreR.rotation.x) - Math.PI / 2 + Math.PI / 2;
    }
  }
}

// ------------------------------------------------------------------ Killer 001
export type GarmentKind = 'poncho' | 'upper' | 'lower';

export class KillerRig extends Rig {
  garments: Record<GarmentKind, THREE.Group> = { poncho: new THREE.Group(), upper: new THREE.Group(), lower: new THREE.Group() };
  garmentHome: Record<GarmentKind, { parent: THREE.Object3D; pos: THREE.Vector3; rot: THREE.Euler }[]> = { poncho: [], upper: [], lower: [] };
  trouserParts: THREE.Group[] = [];
  upperSleeves: THREE.Group[] = [];
  lantern = new THREE.Group();
  lanternCore: THREE.Mesh;
  chain = new THREE.Group();
  markings: THREE.Mesh[] = [];
  eyes: THREE.Mesh[] = [];

  constructor() {
    super({ skin: 0x8a99a8, shirt: 0x8a99a8, pants: 0x8a99a8, hair: 0x15110f, hairStyle: 'long', height: 2.35, build: 1.35, shoes: 0x241a14 });
    const s = this.s, B = 1.35;
    // bare torso is skin; add pecs/abs definition + ritual markings
    const skin = this.skinMat;
    mesh(new THREE.SphereGeometry(0.09 * s, 10, 8), skin, this.torso, -0.08 * s, 0.42 * s, 0.07 * s).scale.set(1.2, 0.8, 0.6);
    mesh(new THREE.SphereGeometry(0.09 * s, 10, 8), skin, this.torso, 0.08 * s, 0.42 * s, 0.07 * s).scale.set(1.2, 0.8, 0.6);
    const markM = new THREE.MeshStandardMaterial({ color: 0x401008, emissive: 0xff5a10, emissiveIntensity: 1.6 });
    const marks: [number, number, number, number][] = [[0, 0.3, 0.13, 0], [-0.06, 0.22, 0.12, 0.5], [0.06, 0.22, 0.12, -0.5], [0, 0.46, 0.14, 1.57], [-0.11, 0.33, 0.11, 0.9], [0.11, 0.33, 0.11, -0.9]];
    for (const [x, y, z, r] of marks) { const m = mesh(new THREE.BoxGeometry(0.012 * s, 0.12 * s, 0.01 * s), markM, this.torso, x * s, y * s, z * s); m.rotation.z = r; this.markings.push(m); }
    const fm = mesh(new THREE.BoxGeometry(0.01 * s, 0.07 * s, 0.01 * s), markM, this.head, -0.05 * s, 0.03 * s, 0.105 * s); fm.rotation.z = 0.3;
    // glowing eyes
    const eyeGlow = new THREE.MeshBasicMaterial({ color: 0xffe6c0 });
    for (const x of [-0.04, 0.04]) this.eyes.push(mesh(new THREE.SphereGeometry(0.017 * s, 6, 6), eyeGlow, this.head, x * s, 0.012 * s, 0.103 * s));
    // wide-brimmed hat (kept in all stages)
    const hatM = mat(0x3a2a1e, 0.85);
    const brim = mesh(new THREE.CylinderGeometry(0.33 * s, 0.33 * s, 0.015 * s, 20), hatM, this.head, 0, 0.07 * s, 0); brim.rotation.x = -0.12;
    mesh(new THREE.CylinderGeometry(0.11 * s, 0.13 * s, 0.13 * s, 14), hatM, this.head, 0, 0.14 * s, -0.01 * s);
    mesh(new THREE.CylinderGeometry(0.132 * s, 0.132 * s, 0.025 * s, 14), mat(0x6a1a1a, 0.7), this.head, 0, 0.09 * s, -0.01 * s);

    // ---- permanent ritual-wrapped shorts (always worn)
    const wrapM = mat(0x241814, 0.9), bandM = mat(0x5a2418, 0.7);
    const hipW = mesh(new THREE.BoxGeometry(0.33 * s * B, 0.2 * s, 0.21 * s), wrapM, this.hips, 0, 0.0, 0);
    hipW.castShadow = true;
    for (const leg of [this.legL, this.legR]) {
      const sh = mesh(new THREE.CapsuleGeometry(0.083 * s * B, 0.16 * s, 4, 8), wrapM, leg, 0, -0.1 * s, 0);
      sh.castShadow = true;
      for (const y of [-0.06, -0.16]) { const b = mesh(new THREE.TorusGeometry(0.085 * s * B, 0.01 * s, 4, 12), bandM, leg, 0, y * s, 0); b.rotation.x = Math.PI / 2; }
    }
    const ropeBelt = mesh(new THREE.TorusGeometry(0.17 * s * B, 0.018 * s, 4, 16), bandM, this.hips, 0, 0.07 * s, 0); ropeBelt.rotation.x = Math.PI / 2; ropeBelt.scale.set(1, 0.72, 1);
    // ---- LOWER garment: heavy trousers over the wraps
    const trM = mat(0x2c2420, 0.9);
    const lo = this.garments.lower; this.hips.add(lo);
    mesh(new THREE.BoxGeometry(0.35 * s * B, 0.22 * s, 0.23 * s), trM, lo, 0, 0.01 * s, 0);
    for (const [leg, shin] of [[this.legL, this.shinL], [this.legR, this.shinR]] as const) {
      const t1 = new THREE.Group(); leg.add(t1); mesh(new THREE.CapsuleGeometry(0.088 * s * B, 0.34 * s, 4, 8), trM, t1, 0, -0.22 * s, 0);
      const t2 = new THREE.Group(); shin.add(t2); mesh(new THREE.CapsuleGeometry(0.077 * s * B, 0.3 * s, 4, 8), trM, t2, 0, -0.19 * s, 0);
      this.trouserParts.push(t1, t2);
    }

    // ---- UPPER garment: inner shirt + leather vest (+ sleeves on arms)
    const up = this.garments.upper; this.torso.add(up);
    const shirtM = mat(0xb9ad94, 0.9), vestM = mat(0x4a2c1a, 0.65);
    const sh = mesh(new THREE.CapsuleGeometry(0.168 * s * B, 0.3 * s, 4, 10), shirtM, up, 0, 0.31 * s, 0); sh.scale.set(1.06, 1, 0.74);
    const vest = mesh(new THREE.CapsuleGeometry(0.176 * s * B, 0.26 * s, 4, 10), vestM, up, 0, 0.29 * s, 0); vest.scale.set(1.08, 1, 0.76);
    const belt = mesh(new THREE.TorusGeometry(0.2 * s * B, 0.02 * s, 4, 16), mat(0x2a1810, 0.6), up, 0, 0.12 * s, 0); belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.72, 1);
    mesh(new THREE.BoxGeometry(0.05 * s, 0.04 * s, 0.02 * s), mat(0xb08a40, 0.3, { metalness: 0.8 }), up, 0, 0.12 * s, 0.15 * s);
    for (const arm of [this.armL, this.armR]) {
      const sl = new THREE.Group(); arm.add(sl);
      mesh(new THREE.CapsuleGeometry(0.063 * s * B, 0.2 * s, 4, 8), shirtM, sl, 0, -0.14 * s, 0);
      this.upperSleeves.push(sl);
    }
    // ---- PONCHO: torn burgundy
    const po = this.garments.poncho; this.torso.add(po);
    const pg = new THREE.CylinderGeometry(0.2 * s, 0.62 * s, 0.62 * s, 14, 3, true);
    const pos = pg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < -0.2 * s) pos.setY(i, y - (Math.sin(i * 12.9898) * 0.5 + 0.5) * 0.16 * s); // torn hem
    }
    pg.computeVertexNormals();
    const pm = new THREE.MeshStandardMaterial({ color: 0x6e1820, roughness: 0.9, side: THREE.DoubleSide });
    const pc = mesh(pg, pm, po, 0, 0.36 * s, 0); pc.scale.set(1.05, 1, 0.78);
    const collar = mesh(new THREE.TorusGeometry(0.14 * s, 0.04 * s, 6, 14), pm, po, 0, 0.66 * s, 0); collar.rotation.x = Math.PI / 2;
    // remember attach points
    this.rememberHome('poncho', [po]);
    this.rememberHome('upper', [up, ...this.upperSleeves]);
    this.rememberHome('lower', [lo, ...this.trouserParts]);

    // ---- lantern in left hand
    this.handL.add(this.lantern);
    this.lantern.position.set(0, -0.2 * s, 0.05);
    const cage = mat(0x2a2622, 0.4, { metalness: 0.8 });
    mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.03, 8), cage, this.lantern, 0, 0.14, 0);
    mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 8), cage, this.lantern, 0, -0.14, 0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; mesh(new THREE.BoxGeometry(0.015, 0.28, 0.015), cage, this.lantern, Math.cos(a) * 0.085, 0, Math.sin(a) * 0.085); }
    mesh(new THREE.TorusGeometry(0.05, 0.008, 4, 10), cage, this.lantern, 0, 0.2, 0);
    this.lanternCore = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
    this.lantern.add(this.lanternCore);
    // ---- heavy chain from right hand
    this.handR.add(this.chain);
    const linkM = mat(0x5a5a60, 0.35, { metalness: 0.9 });
    const linkG = new THREE.TorusGeometry(0.045, 0.014, 4, 8);
    for (let i = 0; i < 9; i++) { const l = mesh(linkG, linkM, this.chain, 0, -0.06 - i * 0.07, 0); l.rotation.y = i % 2 ? Math.PI / 2 : 0; }
    this.chain.rotation.x = 0.2;
  }

  private rememberHome(kind: GarmentKind, parts: THREE.Object3D[]) {
    this.garmentHome[kind] = parts.map(p => ({ parent: p.parent!, pos: p.position.clone(), rot: p.rotation.clone() }));
  }

  /** Visible garment parts for a kind (for detaching). */
  garmentParts(kind: GarmentKind): THREE.Object3D[] {
    return kind === 'poncho' ? [this.garments.poncho] : kind === 'upper' ? [this.garments.upper, ...this.upperSleeves] : [this.garments.lower, ...this.trouserParts];
  }

  setGarmentVisible(kind: GarmentKind, v: boolean) {
    for (const p of this.garmentParts(kind)) p.visible = v;
  }

  override update(dt: number, p: PoseInput) {
    super.update(dt, p);
    // chain sways
    this.chain.rotation.x = 0.2 + Math.sin(this.t * 3) * 0.1 + (p.speed > 0.5 ? Math.sin(this.phase) * 0.2 : 0);
    if (p.action === 'attack') this.chain.rotation.x = -0.6 + p.actionT * 2.2;
    // keep lantern hanging down
    this.lantern.rotation.x = -(this.armL.rotation.x + this.foreL.rotation.x);
    const flick = 0.85 + Math.sin(this.t * 20) * 0.08 + Math.sin(this.t * 7) * 0.07;
    this.lanternCore.scale.setScalar(flick);
    for (const m of this.markings) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + Math.sin(this.t * 3) * 0.5;
  }
}

/** Builds a standalone copy of a garment for dropping into the world. */
export function makeDroppedGarment(kind: GarmentKind): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'poncho') {
    const geo = new THREE.CylinderGeometry(0.3, 0.9, 0.9, 14, 3, true);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < -0.3) pos.setY(i, y - (Math.sin(i * 12.9898) * 0.5 + 0.5) * 0.2); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x6e1820, roughness: 0.9, side: THREE.DoubleSide }));
    m.castShadow = true; g.add(m);
  } else if (kind === 'lower') {
    const trM = new THREE.MeshStandardMaterial({ color: 0x2c2420, roughness: 0.9 });
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.3, 0.3), trM); w.position.y = 0.45; w.castShadow = true; g.add(w);
    for (const x of [-0.17, 0.17]) {
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.85, 4, 8), trM);
      l.position.set(x, -0.15, 0); l.rotation.z = x * 0.6; l.castShadow = true; g.add(l);
    }
  } else {
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 10), new THREE.MeshStandardMaterial({ color: 0xb9ad94, roughness: 0.9 }));
    sh.scale.set(1.05, 1, 0.5); sh.castShadow = true; g.add(sh);
    const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, 0.38, 4, 10), new THREE.MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.65 }));
    v.scale.set(1.08, 1, 0.55); v.position.z = 0.02; v.castShadow = true; g.add(v);
    for (const x of [-0.42, 0.42]) {
      const sl = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.4, 4, 8), new THREE.MeshStandardMaterial({ color: 0xb9ad94, roughness: 0.9 }));
      sl.position.set(x, 0.1, 0); sl.rotation.z = x > 0 ? 1.1 : -1.1; sl.castShadow = true; g.add(sl);
    }
  }
  return g;
}
