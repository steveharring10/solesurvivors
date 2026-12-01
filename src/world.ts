// Builds the Abandoned Summer Camp: terrain, buildings, props, hiding lockers and spawn points.
import * as THREE from 'three';
import { Space, BOUNDS } from './space';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface Landmark { name: string; x: number; z: number; r: number }
export interface Locker { id: number; pos: THREE.Vector3; out: THREE.Vector3; yaw: number; group: THREE.Group; door: THREE.Mesh; occupant: unknown | null; shake: number }
export interface SpawnPoint { pos: THREE.Vector3; place: string }

function rngFrom(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const M = {
  wood: new THREE.MeshStandardMaterial({ color: 0x4a3324, roughness: 0.9 }),
  woodDark: new THREE.MeshStandardMaterial({ color: 0x2e1f17, roughness: 0.95 }),
  woodLight: new THREE.MeshStandardMaterial({ color: 0x6b4c36, roughness: 0.85 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.8 }),
  roofRed: new THREE.MeshStandardMaterial({ color: 0x4a1c1e, roughness: 0.8 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x585e66, roughness: 0.5, metalness: 0.7 }),
  rust: new THREE.MeshStandardMaterial({ color: 0x5c3a2a, roughness: 0.7, metalness: 0.4 }),
  locker: new THREE.MeshStandardMaterial({ color: 0x3f5249, roughness: 0.6, metalness: 0.5 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x4a4a50, roughness: 1, flatShading: true }),
  windowLit: new THREE.MeshStandardMaterial({ color: 0x221100, emissive: 0xff9a3c, emissiveIntensity: 1.2 }),
  windowDark: new THREE.MeshStandardMaterial({ color: 0x101418, roughness: 0.2, metalness: 0.6 }),
  canvas: new THREE.MeshStandardMaterial({ color: 0x6d6a55, roughness: 1 }),
  floor: new THREE.MeshStandardMaterial({ color: 0x3a2a1f, roughness: 0.95 }),
  white: new THREE.MeshStandardMaterial({ color: 0xbbb5a6, roughness: 0.9 }),
};

function makeGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26301f'; g.fillRect(0, 0, 512, 512);
  const r = rngFrom(7);
  for (let i = 0; i < 9000; i++) {
    const x = r() * 512, y = r() * 512, s = 1 + r() * 3;
    const v = r();
    g.fillStyle = v < 0.5 ? `rgba(55,70,40,${0.3 + r() * 0.4})` : v < 0.8 ? `rgba(20,26,16,${0.4})` : `rgba(70,58,40,0.35)`;
    g.fillRect(x, y, s, s * (1 + r() * 2));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(24, 24);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function makeDirtTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4a3a2a'; g.fillRect(0, 0, 256, 256);
  const r = rngFrom(11);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(30,22,15,0.4)' : 'rgba(95,78,58,0.35)';
    g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  scene: THREE.Scene;
  space = new Space();
  landmarks: Landmark[] = [];
  lockers: Locker[] = [];
  occluders: THREE.Object3D[] = []; // camera collision
  weaponSpawns: SpawnPoint[] = [];
  partSpawns: SpawnPoint[] = [];
  medSpawns: SpawnPoint[] = [];
  campfireLight!: THREE.PointLight;
  towerLight!: THREE.Mesh;
  towerPanel = new THREE.Vector3(6, 0, -40.6);
  towerStatus!: THREE.Mesh;
  gateZone = new THREE.Vector3(0, 0, 58);
  gateDoors: THREE.Object3D[] = [];
  gateOpenT = 0;
  moon!: THREE.DirectionalLight;
  flames: THREE.Mesh[] = [];
  poi: THREE.Vector3[] = [];
  private lockerId = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.build();
  }

  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.scene, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private build() {
    const s = this.scene;
    s.background = new THREE.Color(0x0c0812);
    s.fog = new THREE.FogExp2(0x120c18, 0.024);

    // lights
    s.add(new THREE.HemisphereLight(0x7a6aa0, 0x2a2020, 1.6));
    const moon = new THREE.DirectionalLight(0xc89aa8, 1.3);
    moon.position.set(-30, 50, -40);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const sc = moon.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 140;
    moon.shadow.bias = -0.0008; moon.shadow.normalBias = 0.03;
    s.add(moon); s.add(moon.target);
    this.moon = moon;

    // sky: blood moon + stars
    const mc = document.createElement('canvas'); mc.width = mc.height = 256;
    const mg = mc.getContext('2d')!;
    const grad = mg.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,120,110,1)'); grad.addColorStop(0.35, 'rgba(200,50,50,1)');
    grad.addColorStop(0.42, 'rgba(160,30,40,0.5)'); grad.addColorStop(1, 'rgba(80,0,20,0)');
    mg.fillStyle = grad; mg.fillRect(0, 0, 256, 256);
    const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(mc), fog: false, depthWrite: false }));
    moonSprite.scale.set(70, 70, 1); moonSprite.position.set(-90, 110, -170);
    s.add(moonSprite);
    const starGeo = new THREE.BufferGeometry(); const sp: number[] = []; const r0 = rngFrom(3);
    for (let i = 0; i < 900; i++) {
      const th = r0() * Math.PI * 2, ph = r0() * 1.2 + 0.15;
      sp.push(Math.cos(th) * Math.cos(ph) * 300, Math.sin(ph) * 300, Math.sin(th) * Math.cos(ph) * 300);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    s.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffdede, size: 1.1, fog: false, sizeAttenuation: false })));

    // ground
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    s.add(ground);
    const dirtTex = makeDirtTexture();
    const path = (x: number, z: number, w: number, d: number) => {
      const t = dirtTex.clone(); t.needsUpdate = true; t.repeat.set(w / 6, d / 6);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.01, z); m.receiveShadow = true; s.add(m);
    };
    path(0, 34, 4, 50); path(0, 8, 26, 22); path(0, -18, 3.5, 30); path(3, -40, 10, 8);
    path(-16, -14, 26, 3); path(18, -14, 26, 3); path(-28, 8, 3, 30);

    // ---------------- camp layout
    this.cabin(-16, 0, 7, 5.5, 'e', 'Cabin 1', true);
    this.cabin(-16, 17, 7, 5.5, 'e', 'Cabin 2', false);
    this.cabin(16, 0, 7, 5.5, 'w', 'Cabin 3', true);
    this.cabin(16, 17, 7, 5.5, 'w', 'Cabin 4', false);
    this.cabin(-34, 24, 7, 5.5, 'e', 'Cabin 5', false);
    this.cabin(30, 34, 7, 5.5, 'n', 'Cabin 6', true);
    this.cabin(24, -40, 8, 6, 's', "the Director's Office", true);
    this.messHall(-30, -18);
    this.boathouse(34, -26);
    this.shed(-40, 40, 'the Storage Shed');
    this.shed(-44, -44, 'the Archery Shed');
    this.campfire(0, 8);
    this.tower(6, -46);
    this.lake(44, 4);
    this.gate();
    this.outhouse(-6, -26); this.outhouse(-9, -26);
    this.archery(-40, -36);
    this.picnic(6, 22); this.picnic(-7, 26); this.picnic(-20, -6);
    this.lampPost(3, 30); this.lampPost(-3, -14); this.lampPost(12, -16); this.lampPost(-24, 8);
    this.landmark('the Campfire', 0, 8, 7);
    this.landmark('the Front Gate', 0, 54, 8);
    this.landmark('the Radio Tower', 6, -45, 9);
    this.landmark('the Lake', 44, 4, 16);
    this.landmark('the Archery Range', -40, -36, 8);
    this.landmark('the Outhouses', -7, -26, 4);
    this.landmark('the Picnic Area', 0, 24, 7);
    this.landmark('the North Woods', 0, -54, 14);
    this.landmark('the West Woods', -52, 0, 14);
    this.landmark('the South Woods', -30, 50, 12);

    this.trees();
    this.rocks();

    // spawn lists
    const sp2 = (x: number, z: number, place: string) => ({ pos: new THREE.Vector3(x, 0, z), place });
    this.weaponSpawns.push(
      sp2(-17.5, 1.5, 'Cabin 1'), sp2(17.5, -1.5, 'Cabin 3'), sp2(-14.5, 18.5, 'Cabin 2'), sp2(14.5, 15.5, 'Cabin 4'),
      sp2(-26, -18, 'the Mess Hall'), sp2(-35, -16, 'the Mess Hall'), sp2(34, -27, 'the Boathouse'), sp2(-40, 41, 'the Storage Shed'),
      sp2(-44, -43.5, 'the Archery Shed'), sp2(3, 11, 'the Campfire'), sp2(26, -41, "the Director's Office"), sp2(9, -42, 'the Radio Tower'),
      sp2(-34, 25.5, 'Cabin 5'), sp2(30, 35, 'Cabin 6'), sp2(-6, -23.5, 'the Outhouses'), sp2(20, 26, 'the Picnic Area'),
    );
    this.partSpawns.push(
      sp2(-18, -0.8, 'Cabin 1'), sp2(18, 18, 'Cabin 4'), sp2(-32, -20.5, 'the Mess Hall'), sp2(36, -24.5, 'the Boathouse'),
      sp2(-41, 39, 'the Storage Shed'), sp2(22, -38.6, "the Director's Office"), sp2(-35.5, 23, 'Cabin 5'), sp2(31.5, 33, 'Cabin 6'),
      sp2(-45, -45, 'the Archery Shed'), sp2(-14.5, 15.8, 'Cabin 2'),
    );
    this.medSpawns.push(
      sp2(-27, -21, 'the Mess Hall'), sp2(15, 1.5, 'Cabin 3'), sp2(25, -38.5, "the Director's Office"), sp2(-38.5, 40.5, 'the Storage Shed'),
      sp2(32, -25, 'the Boathouse'), sp2(-2, 6, 'the Campfire'),
    );
    this.mergeStatic();
    this.poi.push(...this.landmarks.filter(l => !l.name.includes('Woods')).map(l => new THREE.Vector3(l.x, 0, l.z + l.r * 0.3)));
  }

  /** Bake static props into one mesh per material to keep draw calls low. */
  private mergeStatic() {
    const keep = new Set<THREE.Object3D>();
    for (const l of this.lockers) l.group.traverse(o => keep.add(o));
    for (const d of this.gateDoors) d.traverse(o => keep.add(o));
    for (const f of this.flames) keep.add(f);
    keep.add(this.towerLight); keep.add(this.towerStatus);
    this.scene.updateMatrixWorld(true);
    const groups = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; shadow: boolean }>();
    const remove: THREE.Mesh[] = [];
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || keep.has(m) || Array.isArray(m.material)) return;
      const mat = m.material as THREE.Material;
      if ((mat as THREE.MeshBasicMaterial).map && !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
      const e = groups.get(mat) ?? { geos: [], shadow: false };
      e.geos.push(g); e.shadow = e.shadow || m.castShadow; groups.set(mat, e);
      remove.push(m);
    });
    for (const m of remove) m.parent?.remove(m);
    for (const [mat, e] of groups) {
      const merged = mergeGeometries(e.geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat); mesh.castShadow = e.shadow; mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    // occluders stay usable for camera rays even though they are no longer in the scene
  }

  landmark(name: string, x: number, z: number, r: number) { this.landmarks.push({ name, x, z, r }); }

  /** Describe a position for dialogue: "Cabin 3", "near the Lake". */
  describe(p: THREE.Vector3): string {
    let best: Landmark | null = null; let bd = 1e9;
    for (const l of this.landmarks) {
      const d = Math.hypot(p.x - l.x, p.z - l.z) - l.r;
      if (d < bd) { bd = d; best = l; }
    }
    if (!best) return 'somewhere out there';
    if (bd < 0) return best.name.startsWith('Cabin') || best.name.includes('Hall') || best.name.includes('Office') || best.name.includes('Shed') || best.name.includes('Boathouse') ? `in ${best.name}` : `at ${best.name}`;
    if (bd < 10) return `near ${best.name}`;
    return `out past ${best.name}`;
  }

  private wallsRoom(cx: number, cz: number, w: number, d: number, doors: string, h: number, wallMat: THREE.Material, roofMat: THREE.Material, lit: boolean) {
    const t = 0.25; const g = new THREE.Group(); this.scene.add(g);
    const door = 1.7;
    const wall = (x: number, z: number, ww: number, dd: number) => {
      const m = this.box(ww, h, dd, wallMat, x, h / 2, z, g);
      this.space.addBox(x, z, ww, dd, true);
      this.occluders.push(m);
    };
    const side = (axis: 'x' | 'z', fixed: number, from: number, to: number, hasDoor: boolean) => {
      if (!hasDoor) {
        if (axis === 'x') wall((from + to) / 2, fixed, to - from, t); else wall(fixed, (from + to) / 2, t, to - from);
        return;
      }
      const mid = (from + to) / 2; const a = mid - door / 2, b = mid + door / 2;
      if (axis === 'x') { wall((from + a) / 2, fixed, a - from, t); wall((b + to) / 2, fixed, to - b, t); this.box(door, h - 2.2, t, wallMat, mid, 2.2 + (h - 2.2) / 2, fixed, g); }
      else { wall(fixed, (from + a) / 2, t, a - from); wall(fixed, (b + to) / 2, t, to - b); this.box(t, h - 2.2, door, wallMat, fixed, 2.2 + (h - 2.2) / 2, mid, g); }
    };
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    side('x', z0, x0, x1, doors.includes('n'));
    side('x', z1, x0, x1, doors.includes('s'));
    side('z', x0, z0, z1, doors.includes('w'));
    side('z', x1, z0, z1, doors.includes('e'));
    // floor
    const f = this.box(w, 0.06, d, M.floor, cx, 0.03, cz, g, false); f.castShadow = false;
    // gabled roof along longer axis
    const along = w >= d ? 'x' : 'z';
    const span = along === 'x' ? d : w; const len = (along === 'x' ? w : d) + 0.8;
    const pitch = 0.5; const half = span / 2 + 0.5; const slope = half / Math.cos(pitch);
    for (const sgn of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(along === 'x' ? len : slope, 0.15, along === 'x' ? slope : len), roofMat);
      r.castShadow = true; r.receiveShadow = true;
      const off = (half / 2) * sgn; const rise = h + Math.tan(pitch) * half / 2;
      if (along === 'x') { r.position.set(cx, rise, cz + off); r.rotation.x = pitch * sgn; }
      else { r.position.set(cx + off, rise, cz); r.rotation.z = -pitch * sgn; }
      g.add(r); this.occluders.push(r);
    }
    // gables
    const gableShape = new THREE.Shape(); gableShape.moveTo(-span / 2, 0); gableShape.lineTo(span / 2, 0); gableShape.lineTo(0, Math.tan(pitch) * span / 2); gableShape.closePath();
    const gGeo = new THREE.ShapeGeometry(gableShape);
    for (const sgn of [-1, 1]) {
      const gm = new THREE.Mesh(gGeo, wallMat); gm.material = wallMat;
      (gm.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      if (along === 'x') { gm.position.set(cx + sgn * w / 2, h, cz); gm.rotation.y = Math.PI / 2; }
      else { gm.position.set(cx, h, cz + sgn * d / 2); }
      g.add(gm);
    }
    // windows
    const win = lit ? M.windowLit : M.windowDark;
    const wins: [number, number, number][] = [];
    if (!doors.includes('n')) wins.push([cx - w / 4, z0 - 0.14, 0]);
    if (!doors.includes('s')) wins.push([cx + w / 4, z1 + 0.14, 0]);
    if (!doors.includes('w')) wins.push([x0 - 0.14, cz, Math.PI / 2]);
    if (!doors.includes('e')) wins.push([x1 + 0.14, cz, Math.PI / 2]);
    for (const [x, z, ry] of wins) {
      const wm = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), win);
      wm.position.set(x, 1.6, z); wm.rotation.y = ry; g.add(wm);
      const wm2 = wm.clone(); wm2.rotation.y = ry + Math.PI; wm2.position.copy(wm.position); g.add(wm2);
    }
    return g;
  }

  private addLocker(x: number, z: number, yaw: number) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.0, 0.6), M.locker); body.position.y = 1.0; body.castShadow = true; body.receiveShadow = true; g.add(body);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.9, 0.05), new THREE.MeshStandardMaterial({ color: 0x4d6458, roughness: 0.5, metalness: 0.5 }));
    door.position.set(0, 1.0, 0.31); g.add(door);
    for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.02), M.woodDark); v.position.set(0, 1.6 + i * 0.07, 0.34); g.add(v); }
    this.scene.add(g);
    // locker collider (approx axis-aligned)
    const horiz = Math.abs(Math.sin(yaw)) > 0.5;
    this.space.addBox(x, z, horiz ? 0.6 : 0.9, horiz ? 0.9 : 0.6, true);
    const out = new THREE.Vector3(x + Math.sin(yaw) * 0.95, 0, z + Math.cos(yaw) * 0.95);
    this.lockers.push({ id: this.lockerId++, pos: new THREE.Vector3(x, 0, z), out, yaw, group: g, door, occupant: null, shake: 0 });
  }

  private cabin(cx: number, cz: number, w: number, d: number, doorSide: 'n' | 's' | 'e' | 'w', name: string, lit: boolean) {
    this.wallsRoom(cx, cz, w, d, doorSide, 2.8, M.wood, name.includes('Office') ? M.roofRed : M.roof, lit);
    this.landmark(name, cx, cz, Math.max(w, d) / 2);
    // locker on the wall opposite the door, facing into the room
    const inset = 0.5;
    if (doorSide === 'e') this.addLocker(cx - w / 2 + inset, cz - d / 2 + 0.9, Math.PI / 2);
    if (doorSide === 'w') this.addLocker(cx + w / 2 - inset, cz + d / 2 - 0.9, -Math.PI / 2);
    if (doorSide === 'n') this.addLocker(cx + w / 2 - 0.9, cz + d / 2 - inset, Math.PI);
    if (doorSide === 's') this.addLocker(cx - w / 2 + 0.9, cz - d / 2 + inset, 0);
    // bunk beds along long sides
    const bunk = (x: number, z: number, rot: boolean) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); if (rot) g.rotation.y = Math.PI / 2; this.scene.add(g);
      for (const y of [0.45, 1.5]) { this.box(2, 0.12, 0.9, M.woodLight, 0, y, 0, g); this.box(1.9, 0.12, 0.8, M.canvas, 0, y + 0.1, 0, g); }
      for (const [px, pz] of [[-0.95, -0.4], [0.95, -0.4], [-0.95, 0.4], [0.95, 0.4]]) this.box(0.08, 1.8, 0.08, M.woodDark, px, 0.9, pz, g);
      this.space.addBox(x, z, rot ? 0.9 : 2, rot ? 2 : 0.9, false);
    };
    if (doorSide === 'e' || doorSide === 'w') {
      const sx = doorSide === 'e' ? 1 : -1;
      bunk(cx + 0.6 * sx, cz - d / 2 + 0.7 * (doorSide === 'e' ? 1 : 1) + (doorSide === 'w' ? 0 : 0), false);
      bunk(cx + (doorSide === 'e' ? 0.4 : -0.4), cz + d / 2 - 0.7, false);
    } else {
      bunk(cx - w / 2 + 0.7, cz + (doorSide === 'n' ? 0.6 : -0.6), true);
      bunk(cx + (doorSide === 'n' ? -0.4 : 0.6), doorSide === 'n' ? cz + d / 2 - 0.6 : cz - d / 2 + 0.6, false);
    }
  }

  private messHall(cx: number, cz: number) {
    this.wallsRoom(cx, cz, 16, 10, 'se', 3.4, M.woodDark, M.roofRed, true);
    this.landmark('the Mess Hall', cx, cz, 7);
    for (const [tx, tz] of [[-4, -2], [0, -2], [4, -2], [-4, 2], [0, 2.5]]) {
      this.box(3, 0.1, 1.1, M.woodLight, cx + tx, 0.8, cz + tz);
      this.box(0.15, 0.8, 0.9, M.woodDark, cx + tx - 1.2, 0.4, cz + tz);
      this.box(0.15, 0.8, 0.9, M.woodDark, cx + tx + 1.2, 0.4, cz + tz);
      this.space.addBox(cx + tx, cz + tz, 3, 1.1, false);
    }
    this.box(5, 1.0, 0.8, M.metal, cx - 5, 0.5, cz - 4.4); this.space.addBox(cx - 5, cz - 4.4, 5, 0.8, false);
    this.addLocker(cx - 7.4, cz + 3.5, Math.PI / 2);
    this.addLocker(cx + 2, cz - 4.5, 0);
  }

  private boathouse(cx: number, cz: number) {
    this.wallsRoom(cx, cz, 8, 6, 'ws', 3, M.woodLight, M.roof, false);
    this.landmark('the Boathouse', cx, cz, 4);
    // canoe
    const canoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 3, 4, 8), new THREE.MeshStandardMaterial({ color: 0x8a3020, roughness: 0.6 }));
    canoe.rotation.z = Math.PI / 2; canoe.scale.set(1, 1, 0.6); canoe.position.set(cx + 1, 0.35, cz - 1.8); this.scene.add(canoe);
    this.space.addBox(cx + 1, cz - 1.8, 3.8, 0.8, false);
    this.addLocker(cx + 3.4, cz + 1.8, -Math.PI / 2);
  }

  private shed(cx: number, cz: number, name: string) {
    this.wallsRoom(cx, cz, 5, 4, 'e', 2.5, M.woodDark, M.roof, false);
    this.landmark(name, cx, cz, 3);
    this.addLocker(cx - 1.9, cz - 1.2, Math.PI / 2);
    this.box(0.8, 0.8, 0.8, M.woodLight, cx - 1.6, 0.4, cz + 1.3); this.space.addBox(cx - 1.6, cz + 1.3, 0.8, 0.8, false);
  }

  private outhouse(x: number, z: number) {
    this.box(1.4, 2.4, 1.4, M.wood, x, 1.2, z); this.space.addBox(x, z, 1.4, 1.4, true);
    this.box(1.6, 0.1, 1.6, M.roof, x, 2.45, z);
  }

  private picnic(x: number, z: number) {
    this.box(2.4, 0.08, 0.9, M.woodLight, x, 0.75, z);
    this.box(2.4, 0.06, 0.3, M.woodLight, x, 0.45, z - 0.7); this.box(2.4, 0.06, 0.3, M.woodLight, x, 0.45, z + 0.7);
    this.box(0.1, 0.75, 1.6, M.woodDark, x - 1, 0.37, z); this.box(0.1, 0.75, 1.6, M.woodDark, x + 1, 0.37, z);
    this.space.addBox(x, z, 2.4, 1.8, false);
  }

  private lampPost(x: number, z: number) {
    this.box(0.12, 3.2, 0.12, M.metal, x, 1.6, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshStandardMaterial({ color: 0x331a00, emissive: 0xffb060, emissiveIntensity: 2.5 }));
    bulb.position.set(x, 3.25, z); this.scene.add(bulb);
    this.space.addCircle(x, z, 0.15);
  }

  private campfire(x: number, z: number) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), M.rock);
      st.position.set(x + Math.cos(a) * 0.9, 0.15, z + Math.sin(a) * 0.9); this.scene.add(st);
    }
    for (let i = 0; i < 4; i++) {
      const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 6), M.woodDark);
      lg.rotation.z = Math.PI / 2.4; lg.rotation.y = (i / 4) * Math.PI * 2; lg.position.set(x, 0.3, z); this.scene.add(lg);
    }
    const fm = new THREE.MeshBasicMaterial({ color: 0xff7020, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.35 - i * 0.08, 1.1 - i * 0.2, 6), fm);
      f.position.set(x + (i - 1) * 0.15, 0.6, z + (i % 2) * 0.12); this.scene.add(f); this.flames.push(f);
    }
    this.campfireLight = new THREE.PointLight(0xff8a3a, 40, 22, 1.6);
    this.campfireLight.position.set(x, 1.4, z); this.scene.add(this.campfireLight);
    this.space.addCircle(x, z, 1.1);
    // log benches
    for (const a of [0.3, 1.9, 3.5, 5.0]) {
      const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 2.4, 8), M.wood);
      lg.rotation.z = Math.PI / 2; lg.rotation.y = a + Math.PI / 2;
      const bx = x + Math.cos(a) * 3.6, bz = z + Math.sin(a) * 3.6;
      lg.position.set(bx, 0.25, bz); lg.castShadow = true; this.scene.add(lg);
    }
  }

  private tower(x: number, z: number) {
    const H = 20; const legMat = M.rust;
    const legs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const base = 2.2, top = 0.5;
    for (const [sx, sz] of legs) {
      const a = new THREE.Vector3(x + sx * base, 0, z + sz * base), b = new THREE.Vector3(x + sx * top, H, z + sz * top);
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, len, 5), legMat);
      m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b); m.rotateX(Math.PI / 2); m.castShadow = true; this.scene.add(m);
      this.space.addCircle(a.x, a.z, 0.25);
    }
    for (let lvl = 0; lvl < 6; lvl++) {
      const y = 1.5 + lvl * 3.2; const t = y / H; const half = base + (top - base) * t;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
        const p0 = new THREE.Vector3(x + ax * half, y, z + az * half), p1 = new THREE.Vector3(x + bx * half, y, z + bz * half);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, p0.distanceTo(p1), 4), legMat);
        m.position.copy(p0).add(p1).multiplyScalar(0.5); m.lookAt(p1); m.rotateX(Math.PI / 2); this.scene.add(m);
        const yy = y + 3.2; const tt = yy / H; const hh = base + (top - base) * tt;
        if (yy < H) {
          const q1 = new THREE.Vector3(x + bx * hh, yy, z + bz * hh);
          const d = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, p0.distanceTo(q1), 4), legMat);
          d.position.copy(p0).add(q1).multiplyScalar(0.5); d.lookAt(q1); d.rotateX(Math.PI / 2); this.scene.add(d);
        }
      }
    }
    // antenna + dish
    this.box(0.08, 4, 0.08, M.metal, x, H + 2, z);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3), M.white);
    dish.position.set(x + 0.6, H - 3, z + 0.2); dish.rotation.z = -Math.PI / 2; this.scene.add(dish);
    this.towerLight = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    this.towerLight.position.set(x, H + 4.1, z); this.scene.add(this.towerLight);
    // control panel + generator
    const px = this.towerPanel.x, pz = this.towerPanel.z;
    this.box(1.6, 1.5, 0.7, M.metal, px, 0.75, pz - 0.35); this.space.addBox(px, pz - 0.35, 1.6, 0.7, false);
    this.towerStatus = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 0.05), new THREE.MeshBasicMaterial({ color: 0x661010 }));
    this.towerStatus.position.set(px, 1.25, pz + 0.02); this.scene.add(this.towerStatus);
    this.box(2.2, 1.2, 1.3, M.locker, x - 4, 0.6, z + 3.5); this.space.addBox(x - 4, z + 3.5, 2.2, 1.3, false);
    this.box(1, 1, 1, M.woodLight, x + 4, 0.5, z + 2); this.space.addBox(x + 4, z + 2, 1, 1, false);
  }

  private lake(cx: number, cz: number) {
    const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x0b1420, roughness: 0.08, metalness: 0.85 }));
    water.rotation.x = -Math.PI / 2; water.scale.set(14, 18, 1); water.position.set(cx, 0.03, cz); this.scene.add(water);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      this.space.addCircle(cx + Math.cos(a) * 9, cz + Math.sin(a) * 12, 5.2);
    }
    this.space.addCircle(cx, cz, 9);
    // dock
    this.box(8, 0.2, 2, M.woodLight, cx - 12, 0.25, cz - 2);
    for (let i = 0; i < 4; i++) this.box(0.2, 1, 0.2, M.woodDark, cx - 15.5 + i * 2.4, 0, cz - 2.9);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + (i % 3) * 0.2, 0), M.rock);
      rk.position.set(cx + Math.cos(a) * 14.2, 0.1, cz + Math.sin(a) * 18.2); this.scene.add(rk);
    }
  }

  private gate() {
    const z = BOUNDS + 0.3;
    // perimeter fence (visual) with posts
    const fenceMat = M.woodDark;
    for (const side of [-1, 1]) {
      const len = BOUNDS - 2.5;
      this.box(len, 0.12, 0.08, fenceMat, side * (2.5 + len / 2), 1.0, z, this.scene, false);
      this.box(len, 0.12, 0.08, fenceMat, side * (2.5 + len / 2), 1.6, z, this.scene, false);
      for (let x = 2.5; x < BOUNDS; x += 3) this.box(0.15, 2, 0.15, fenceMat, side * x, 1, z, this.scene, false);
    }
    // gate pillars + sign
    this.box(0.5, 4, 0.5, M.woodDark, -2.6, 2, z); this.box(0.5, 4, 0.5, M.woodDark, 2.6, 2, z);
    this.box(6, 0.8, 0.2, M.wood, 0, 4, z);
    const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d')!;
    g.fillStyle = '#3a2418'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#d8c39a'; g.font = 'bold 40px Georgia'; g.textAlign = 'center'; g.fillText('CAMP BLACKWATER PINES', 256, 46);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 0.72), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c), roughness: 1 }));
    sign.position.set(0, 4, z - 0.12); sign.rotation.y = Math.PI; this.scene.add(sign);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(side * 2.35, 0, z); this.scene.add(pivot);
      const door = new THREE.Group(); pivot.add(door);
      for (const y of [0.5, 1.2, 1.9]) this.box(2.3, 0.15, 0.1, M.metal, -side * 1.15, y, 0, door, true);
      for (const x of [0.2, 1.15, 2.1]) this.box(0.1, 2.2, 0.1, M.metal, -side * x, 1.1, 0, door, true);
      this.gateDoors.push(pivot);
    }
    this.space.gateBox = { minX: -2.5, maxX: 2.5, minZ: z - 0.3, maxZ: z + 0.3, tall: false };
    // road beyond the gate
    const road = new THREE.Mesh(new THREE.PlaneGeometry(4, 40), new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 1 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.012, z + 20); this.scene.add(road);
  }

  private archery(x: number, z: number) {
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group(); g.position.set(x + i * 3 - 3, 0, z - 4); this.scene.add(g);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.2, 16), new THREE.MeshStandardMaterial({ color: 0xc8b890, roughness: 1 }));
      t.rotation.x = Math.PI / 2 - 0.2; t.position.y = 1.2; g.add(t);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.22, 16), new THREE.MeshStandardMaterial({ color: 0x8a1a1a }));
      r.rotation.x = Math.PI / 2 - 0.2; r.position.y = 1.2; g.add(r);
      this.box(0.08, 1.4, 0.08, M.woodDark, 0, 0.6, 0.3, g);
      this.space.addCircle(x + i * 3 - 3, z - 4, 0.5);
    }
  }

  private trees() {
    const r = rngFrom(42);
    const pts: [number, number, number][] = [];
    const ok = (x: number, z: number) => {
      if (!this.space.pointFree(x, z, 1.6)) return false;
      if (Math.abs(x) < 4 && z > -30 && z < 60) return false; // main road
      if (Math.hypot(x - 0, z - 8) < 14) return false;
      if (Math.hypot(x - 6, z + 45) < 7) return false;
      if (Math.abs(x + 28) < 3 && z > -8 && z < 24) return false;
      for (const p of pts) if (Math.hypot(p[0] - x, p[1] - z) < 3.2) return false;
      return true;
    };
    for (let i = 0; i < 2200 && pts.length < 170; i++) {
      const x = (r() * 2 - 1) * (BOUNDS - 1), z = (r() * 2 - 1) * (BOUNDS - 1);
      const edge = Math.max(Math.abs(x), Math.abs(z)) > 38;
      if (!edge && r() < 0.55) continue;
      if (ok(x, z)) pts.push([x, z, 0.8 + r() * 0.6]);
    }
    for (const p of pts) this.space.addCircle(p[0], p[1], 0.4 * p[2]);
    // border forest outside bounds
    for (let i = 0; i < 520; i++) {
      const a = r() * Math.PI * 2; const d = BOUNDS + 2 + r() * 30;
      let x = Math.cos(a) * d, z = Math.sin(a) * d;
      x = Math.max(-BOUNDS - 30, Math.min(BOUNDS + 30, x)); z = Math.max(-BOUNDS - 30, Math.min(BOUNDS + 30, z));
      if (Math.abs(x) < BOUNDS + 1 && Math.abs(z) < BOUNDS + 1) continue;
      if (Math.abs(x) < 6 && z > 0) continue; // road
      pts.push([x, z, 1 + r() * 0.8]);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 3, 6); trunkGeo.translate(0, 1.5, 0);
    const c1 = new THREE.ConeGeometry(2.2, 4.2, 7); c1.translate(0, 4.2, 0);
    const c2 = new THREE.ConeGeometry(1.7, 3.6, 7); c2.translate(0, 6.2, 0);
    const c3 = new THREE.ConeGeometry(1.1, 2.8, 7); c3.translate(0, 8, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x2d2017, roughness: 1 }), pts.length);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1a2a1e, roughness: 1, flatShading: true });
    const leaves = [c1, c2, c3].map(g => new THREE.InstancedMesh(g, leafMat, pts.length));
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const sc = new THREE.Vector3(); const pos = new THREE.Vector3();
    pts.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
      sc.set(p[2], p[2] * (0.9 + r() * 0.3), p[2]); pos.set(p[0], 0, p[1]);
      m.compose(pos, q, sc); trunk.setMatrixAt(i, m); for (const l of leaves) l.setMatrixAt(i, m);
    });
    trunk.castShadow = true; this.scene.add(trunk);
    for (const l of leaves) { l.castShadow = true; l.receiveShadow = true; this.scene.add(l); }
  }

  private rocks() {
    const r = rngFrom(99);
    for (let i = 0; i < 40; i++) {
      const x = (r() * 2 - 1) * 54, z = (r() * 2 - 1) * 54; const s = 0.4 + r() * 1.2;
      if (!this.space.pointFree(x, z, s + 1.5) || (Math.abs(x) < 4 && z > -30)) continue;
      const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), M.rock);
      rk.position.set(x, s * 0.4, z); rk.rotation.set(r() * 3, r() * 3, r() * 3); rk.castShadow = true; rk.receiveShadow = true;
      this.scene.add(rk);
      if (s > 0.7) this.space.addCircle(x, z, s * 0.8);
    }
  }

  update(dt: number, t: number, gateOpen: boolean) {
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.scale.set(1 + Math.sin(t * 13 + i) * 0.12, 1 + Math.sin(t * 9 + i * 2) * 0.2, 1 + Math.cos(t * 11 + i) * 0.12);
    }
    this.campfireLight.intensity = 34 + Math.sin(t * 17) * 5 + Math.sin(t * 7.3) * 4;
    if (gateOpen && this.gateOpenT < 1) {
      this.gateOpenT = Math.min(1, this.gateOpenT + dt * 0.5);
      this.gateDoors[0].rotation.y = -this.gateOpenT * 1.6; this.gateDoors[1].rotation.y = this.gateOpenT * 1.6;
    }
    for (const l of this.lockers) {
      if (l.shake > 0) { l.shake -= dt; l.group.rotation.z = Math.sin(t * 60) * 0.03 * Math.min(1, l.shake * 3); }
      else l.group.rotation.z = 0;
    }
  }
}
