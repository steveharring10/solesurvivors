// Rigged, animated character models (Rowan). Falls back to the procedural body until the model has loaded.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Rig, makeWeaponMesh, type Look, type PoseInput, type WeaponId } from './rig';

interface ModelData { scene: THREE.Object3D; clips: THREE.AnimationClip[] }
const cache = new Map<string, Promise<ModelData | null>>();

/** Load (once) and cache a character model. Resolves null on failure so the procedural body stays. */
export function loadCharacterModel(url: string): Promise<ModelData | null> {
  let p = cache.get(url);
  if (!p) {
    p = new GLTFLoader().loadAsync(url).then(g => {
      g.scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; }
      });
      return { scene: g.scene, clips: g.animations };
    }).catch(e => { console.warn('character model failed to load', e); return null; });
    cache.set(url, p);
  }
  return p;
}

export const ROWAN_MODEL = 'assets/models/rowan.glb';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _ax = new THREE.Vector3();

export class ModelRig extends Rig {
  model: THREE.Object3D | null = null;
  mixer: THREE.AnimationMixer | null = null;
  acts: Record<string, THREE.AnimationAction> = {};
  cur = '';
  bones: Record<string, THREE.Bone> = {};
  handHolder = new THREE.Group();
  ready = false;
  private yOff = 0;

  constructor(look: Look, url = ROWAN_MODEL, private scale = 0.0095) {
    super(look);
    loadCharacterModel(url).then(d => { if (d) this.attach(d); });
  }

  private attach(d: ModelData) {
    const m = cloneSkinned(d.scene);
    m.scale.setScalar(this.scale);
    this.model = m;
    m.traverse(o => { if ((o as THREE.Bone).isBone) this.bones[o.name.replace(/^mixamorig:?/, '')] = o as THREE.Bone; });
    this.body.add(m);
    this.hips.visible = false; // hide the procedural body
    this.mixer = new THREE.AnimationMixer(m);
    for (const c of d.clips) this.acts[c.name] = this.mixer.clipAction(c);
    if (this.acts.jump) { this.acts.jump.setLoop(THREE.LoopOnce, 1); this.acts.jump.clampWhenFinished = true; }
    this.play('idle', 0);
    // weapon holder in the right hand, cancelling the armature's scale and aligned with the body at rest
    const hand = this.bones.RightHand;
    if (hand) {
      m.updateMatrixWorld(true); this.root.updateMatrixWorld(true);
      hand.add(this.handHolder);
      const ws = new THREE.Vector3(); hand.getWorldScale(ws);
      const rs = new THREE.Vector3(); this.root.getWorldScale(rs);
      this.handHolder.scale.setScalar(rs.x / ws.x);
      hand.getWorldQuaternion(_q); this.root.getWorldQuaternion(_q2);
      this.handHolder.quaternion.copy(_q.invert().multiply(_q2));
      this.handHolder.position.set(0, 0.08 / (ws.x / rs.x), 0);
    }
    if (this.weaponId) { const w = this.weaponId; this.weaponId = null; this.setWeapon(w); }
    this.ready = true;
  }

  play(name: string, fade = 0.2, rate = 1) {
    const a = this.acts[name]; if (!a) return;
    a.timeScale = rate;
    if (this.cur === name) return;
    const prev = this.acts[this.cur];
    a.reset().setEffectiveWeight(1).play();
    if (prev && fade > 0) a.crossFadeFrom(prev, fade, false); else if (prev) prev.stop();
    this.cur = name;
  }

  override setWeapon(id: WeaponId | null) {
    if (!this.ready) { super.setWeapon(id); return; }
    if (this.weaponMesh) { this.weaponMesh.parent?.remove(this.weaponMesh); this.weaponMesh = null; }
    this.weaponId = id;
    if (id) {
      this.weaponMesh = makeWeaponMesh(id);
      this.weaponMesh.rotation.x = -Math.PI / 2 - 0.3;
      this.handHolder.add(this.weaponMesh);
    }
  }

  /** Rotate a bone about an axis given in the character's own space (x = right, y = up, z = forward). */
  private turn(name: string, x: number, y: number, z: number, ang: number) {
    const b = this.bones[name]; if (!b || !b.parent || Math.abs(ang) < 1e-4) return;
    _ax.set(x, y, z).normalize();
    this.root.getWorldQuaternion(_q2); _ax.applyQuaternion(_q2);
    b.parent.getWorldQuaternion(_q); _ax.applyQuaternion(_q.invert());
    b.quaternion.premultiply(_q2.setFromAxisAngle(_ax, ang));
    b.updateMatrixWorld(true);
  }

  override update(dt: number, p: PoseInput) {
    if (!this.ready || !this.mixer || !this.model) { super.update(dt, p); return; }
    this.t += dt;
    if (p.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 1.6);
      const e = 1 - Math.pow(1 - this.deadT, 3);
      this.body.rotation.x = -e * Math.PI / 2; this.body.position.y = e * 0.15;
      this.play('idle', 0.3, 0.05); this.mixer.update(dt);
      return;
    }
    this.deadT = 0; this.body.rotation.x = 0;
    const sp = p.speed;
    let rate = 1;
    if (sp < 0.25) this.play('idle', 0.25, 1);
    else if (sp > 4.2 && !p.crouch) { rate = sp / 5.3; this.play('run', 0.2, rate); }
    else { rate = Math.max(0.5, sp / (p.crouch ? 1.2 : 1.55)) * (p.limp ? 0.85 : 1); this.play('walk', 0.2, rate); }
    this.mixer.update(dt);
    this.model.updateMatrixWorld(true);
    // crouch: drop the hips and bend the legs on top of the animation
    const ck = p.crouch ? 1 : 0;
    this.yOff += (ck * -0.32 - this.yOff) * Math.min(1, dt * 10);
    this.body.position.y = this.yOff + 0.04;
    const cAmt = -this.yOff / 0.32;
    if (cAmt > 0.01) {
      this.turn('LeftUpLeg', 1, 0, 0, -1.0 * cAmt); this.turn('RightUpLeg', 1, 0, 0, -1.0 * cAmt);
      this.turn('LeftLeg', 1, 0, 0, 1.6 * cAmt); this.turn('RightLeg', 1, 0, 0, 1.6 * cAmt);
      this.turn('LeftFoot', 1, 0, 0, -0.6 * cAmt); this.turn('RightFoot', 1, 0, 0, -0.6 * cAmt);
      this.turn('Spine', 1, 0, 0, 0.45 * cAmt);
    }
    if (p.fear > 0.3) this.turn('Spine1', 1, 0, 0, p.fear * 0.18);
    // action layers
    const T = p.actionT;
    switch (p.action) {
      case 'attack': {
        const k = T < 0.35 ? T / 0.35 : 1 - Math.min(1, (T - 0.35) / 0.3);
        const swing = T < 0.35 ? 0 : Math.min(1, (T - 0.35) / 0.3);
        this.turn('Spine1', 0, 1, 0, 0.5 * k - 0.4 * swing);
        this.turn('RightArm', 1, 0, 0, -2.4 * k - 0.6 * swing);
        this.turn('RightArm', 0, 0, 1, -0.3 * k);
        this.turn('RightForeArm', 1, 0, 0, -1.0 * k);
        break;
      }
      case 'aim':
        this.turn('RightArm', 1, 0, 0, -1.4); this.turn('LeftArm', 1, 0, 0, -1.2); this.turn('LeftArm', 0, 1, 0, -0.5);
        break;
      case 'throw': {
        const a = T < 0.4 ? -2.6 * (T / 0.4) : -2.6 + 2.2 * ((T - 0.4) / 0.6);
        this.turn('RightArm', 1, 0, 0, a);
        break;
      }
      case 'interact': case 'heal': {
        const w = Math.sin(this.t * 9) * 0.15;
        this.turn('LeftArm', 1, 0, 0, -1.0 + w); this.turn('RightArm', 1, 0, 0, -1.0 - w);
        this.turn('LeftForeArm', 1, 0, 0, -0.6); this.turn('RightForeArm', 1, 0, 0, -0.6);
        this.turn('Head', 1, 0, 0, 0.35);
        break;
      }
      case 'grab':
        this.turn('LeftArm', 1, 0, 0, -1.4); this.turn('RightArm', 1, 0, 0, -1.4);
        break;
    }
    if (this.weaponId && p.action === 'none') this.turn('RightForeArm', 1, 0, 0, -0.6);
    if (p.stunned) {
      this.turn('Spine', 0, 0, 1, Math.sin(this.t * 5) * 0.2); this.turn('Head', 1, 0, 0, 0.5);
      this.body.position.x = Math.sin(this.t * 4) * 0.06;
    } else this.body.position.x *= 0.8;
  }
}
