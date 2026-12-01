// Planar collision, line of sight and grid navigation for the camp.
import * as THREE from 'three';

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; tall: boolean }
export interface Circle { x: number; z: number; r: number }

export const BOUNDS = 58;

export class Space {
  boxes: Box[] = [];
  circles: Circle[] = [];
  // dynamic blockers (e.g. closed gate)
  gateBox: Box | null = null;
  gateOpen = false;

  addBox(cx: number, cz: number, w: number, d: number, tall = true): Box {
    const b = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, tall };
    this.boxes.push(b);
    return b;
  }
  addCircle(x: number, z: number, r: number) { this.circles.push({ x, z, r }); }

  private allBoxes(): Box[] {
    if (this.gateBox && !this.gateOpen) return [...this.boxes, this.gateBox];
    return this.boxes;
  }

  /** Push a circle at pos out of all obstacles. */
  resolve(pos: THREE.Vector3, r: number) {
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.allBoxes()) {
        const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        let dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 < 1e-8) {
            // inside: push out along smallest axis
            const l = pos.x - b.minX, rr = b.maxX - pos.x, t = pos.z - b.minZ, bb = b.maxZ - pos.z;
            const m = Math.min(l, rr, t, bb);
            if (m === l) pos.x = b.minX - r; else if (m === rr) pos.x = b.maxX + r;
            else if (m === t) pos.z = b.minZ - r; else pos.z = b.maxZ + r;
          } else {
            const d = Math.sqrt(d2);
            dx /= d; dz /= d;
            pos.x = cx + dx * r; pos.z = cz + dz * r;
          }
        }
      }
      for (const c of this.circles) {
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const rr = r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x = c.x + (dx / d) * rr; pos.z = c.z + (dz / d) * rr;
        }
      }
    }
    const lim = BOUNDS + (this.gateOpen && Math.abs(pos.x) < 2.5 ? 6 : 0);
    pos.x = Math.max(-BOUNDS, Math.min(BOUNDS, pos.x));
    pos.z = Math.max(-BOUNDS, Math.min(lim, pos.z));
  }

  /** True when a tall obstacle blocks the segment (used for sight). */
  segmentBlocked(ax: number, az: number, bx: number, bz: number, includeLow = false): boolean {
    const dx = bx - ax, dz = bz - az;
    for (const b of this.allBoxes()) {
      if (!b.tall && !includeLow) continue;
      let t0 = 0, t1 = 1;
      if (Math.abs(dx) < 1e-9) { if (ax < b.minX || ax > b.maxX) continue; }
      else {
        let ta = (b.minX - ax) / dx, tb = (b.maxX - ax) / dx;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
      if (Math.abs(dz) < 1e-9) { if (az < b.minZ || az > b.maxZ) continue; }
      else {
        let ta = (b.minZ - az) / dz, tb = (b.maxZ - az) / dz;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
      return true;
    }
    return false;
  }

  pointFree(x: number, z: number, r: number): boolean {
    if (Math.abs(x) > BOUNDS - r || Math.abs(z) > BOUNDS - r) return false;
    for (const b of this.boxes) {
      if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return false;
    }
    for (const c of this.circles) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (r + c.r) * (r + c.r)) return false;
    }
    return true;
  }
}

// ---------------------------------------------------------------- navigation
const CELL = 1;
const N = Math.ceil((BOUNDS * 2) / CELL) + 1;

class Heap {
  items: number[] = []; prio: number[] = [];
  push(i: number, p: number) {
    const a = this.items, q = this.prio; a.push(i); q.push(p);
    let k = a.length - 1;
    while (k > 0) {
      const par = (k - 1) >> 1;
      if (q[par] <= q[k]) break;
      [a[par], a[k]] = [a[k], a[par]]; [q[par], q[k]] = [q[k], q[par]]; k = par;
    }
  }
  pop(): number {
    const a = this.items, q = this.prio;
    const top = a[0];
    const li = a.pop()!, lp = q.pop()!;
    if (a.length) {
      a[0] = li; q[0] = lp;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < a.length && q[l] < q[m]) m = l;
        if (r < a.length && q[r] < q[m]) m = r;
        if (m === k) break;
        [a[m], a[k]] = [a[k], a[m]]; [q[m], q[k]] = [q[k], q[m]]; k = m;
      }
    }
    return top;
  }
  get size() { return this.items.length; }
}

export class Nav {
  blocked: Uint8Array;
  g: Float32Array; parent: Int32Array; stamp: Uint32Array; closed: Uint32Array; run = 1;
  constructor(public space: Space) {
    this.blocked = new Uint8Array(N * N);
    this.g = new Float32Array(N * N); this.parent = new Int32Array(N * N);
    this.stamp = new Uint32Array(N * N); this.closed = new Uint32Array(N * N);
    this.rebuild();
  }
  rebuild() {
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = -BOUNDS + i * CELL, z = -BOUNDS + j * CELL;
      this.blocked[i + j * N] = this.space.pointFree(x, z, 0.45) ? 0 : 1;
    }
  }
  private cell(x: number, z: number): [number, number] {
    return [Math.round((x + BOUNDS) / CELL), Math.round((z + BOUNDS) / CELL)];
  }
  private free(i: number, j: number) { return i >= 0 && j >= 0 && i < N && j < N && !this.blocked[i + j * N]; }
  nearestFree(i: number, j: number): [number, number] | null {
    if (this.free(i, j)) return [i, j];
    for (let r = 1; r < 8; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (this.free(i + di, j + dj)) return [i + di, j + dj];
    }
    return null;
  }
  lineWalkable(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax, dz = bz - az; const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / 0.4);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const [i, j] = this.cell(ax + dx * t, az + dz * t);
      if (!this.free(i, j)) return false;
    }
    return true;
  }
  /** A* path from a to b. Returns waypoints (excluding start). */
  findPath(ax: number, az: number, bx: number, bz: number): THREE.Vector3[] | null {
    if (this.lineWalkable(ax, az, bx, bz)) return [new THREE.Vector3(bx, 0, bz)];
    const s0 = this.cell(ax, az), e0 = this.cell(bx, bz);
    const s = this.nearestFree(s0[0], s0[1]); const e = this.nearestFree(e0[0], e0[1]);
    if (!s || !e) return null;
    const run = ++this.run;
    const start = s[0] + s[1] * N, goal = e[0] + e[1] * N;
    const heap = new Heap();
    this.g[start] = 0; this.stamp[start] = run; this.parent[start] = -1;
    const h = (i: number) => { const x = i % N, y = (i / N) | 0; const ddx = Math.abs(x - e[0]), ddy = Math.abs(y - e[1]); return Math.max(ddx, ddy) + 0.414 * Math.min(ddx, ddy); };
    heap.push(start, h(start));
    let found = false; let expanded = 0;
    while (heap.size) {
      const cur = heap.pop();
      if (this.closed[cur] === run) continue;
      this.closed[cur] = run;
      if (cur === goal) { found = true; break; }
      if (++expanded > 9000) break;
      const cx = cur % N, cy = (cur / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!this.free(nx, ny)) continue;
        if (dx && dy && (!this.free(cx + dx, cy) || !this.free(cx, cy + dy))) continue;
        const ni = nx + ny * N;
        if (this.closed[ni] === run) continue;
        const ng = this.g[cur] + (dx && dy ? 1.414 : 1);
        if (this.stamp[ni] !== run || ng < this.g[ni]) {
          this.stamp[ni] = run; this.g[ni] = ng; this.parent[ni] = cur;
          heap.push(ni, ng + h(ni));
        }
      }
    }
    if (!found) return null;
    const cells: THREE.Vector3[] = [];
    let c = goal;
    while (c !== -1) {
      cells.push(new THREE.Vector3(-BOUNDS + (c % N) * CELL, 0, -BOUNDS + ((c / N) | 0) * CELL));
      c = this.parent[c];
    }
    cells.reverse();
    cells[cells.length - 1].set(bx, 0, bz);
    // string pulling
    const out: THREE.Vector3[] = [];
    let ox = ax, oz = az; let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--) {
        if (this.lineWalkable(ox, oz, cells[m].x, cells[m].z)) { far = m; break; }
      }
      out.push(cells[far]);
      ox = cells[far].x; oz = cells[far].z; k = far + 1;
    }
    return out;
  }
  randomFreePoint(rng: () => number, cx = 0, cz = 0, radius = BOUNDS - 3): THREE.Vector3 {
    for (let t = 0; t < 60; t++) {
      const x = cx + (rng() * 2 - 1) * radius, z = cz + (rng() * 2 - 1) * radius;
      const [i, j] = this.cell(x, z);
      if (this.free(i, j) && Math.abs(x) < BOUNDS - 2 && Math.abs(z) < BOUNDS - 2) return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(cx, 0, cz);
  }
}
