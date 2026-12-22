// ============================================================================
// 물감 던지기 (2026-12-22): 본부에서 날아간 물감 덩어리가 칸에 부딪혀 터진다.
// 1. throwBlob  출발점 → 도착점으로 포물선을 그리며 날아간다. 뒤에 방울이 따라온다.
// 2. burst      방울이 사방으로 튀고, 떨어진 자리에 얼룩이 3초쯤 남았다가 마른다.
// 방울·얼룩은 각각 InstancedMesh 하나로 그린다. 개수가 정해져 있어 오래 켜 두어도 늘지 않는다.
// ============================================================================
import * as THREE from 'three';
import { FLIGHT_MS } from './atlasRevealTiming.js';
import { hash01 } from './atlasTextures.js';

const DROPS = 420;
const STAINS = 110;
const GRAVITY = 9.5;

interface Drop { p: THREE.Vector3; v: THREE.Vector3; size: number; life: number; color: THREE.Color; stain: boolean }
interface Stain { p: THREE.Vector3; size: number; born: number; spin: number; color: THREE.Color }
interface Blob { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; arc: number; color: THREE.Color; trail: number; done: () => void }

function stainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r = 34 + Math.sin(a * 5 + 1) * 7 + Math.sin(a * 9) * 5 + Math.sin(a * 3 + 2) * 4;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.fill();
  for (let i = 0; i < 9; i++) {
    const a = hash01(i, 1) * 7;
    g.beginPath();
    g.arc(64 + Math.cos(a) * (46 + hash01(i, 2) * 12), 64 + Math.sin(a) * (46 + hash01(i, 2) * 12), 2 + hash01(i, 3) * 4, 0, 7);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

export class PaintSplash {
  readonly group = new THREE.Group();
  private drops: Drop[] = [];
  private stains: Stain[] = [];
  private blobs: Blob[] = [];
  private dropMesh: THREE.InstancedMesh;
  private stainMesh: THREE.InstancedMesh;
  private blobGeo = new THREE.SphereGeometry(0.3, 18, 14);
  private stainTex = stainTexture();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private seed = 1;

  /** heightAt: 그 자리의 땅 높이. 섬 밖이면 null (방울이 계속 떨어진다). */
  constructor(private heightAt: (x: number, z: number) => number | null, env: THREE.Texture | null) {
    const wet = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0, envMap: env, envMapIntensity: 0.7 });
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 7), wet, DROPS);
    const flat = new THREE.PlaneGeometry(1, 1);
    flat.rotateX(-Math.PI / 2);
    this.stainMesh = new THREE.InstancedMesh(
      flat,
      new THREE.MeshStandardMaterial({ map: this.stainTex, alphaTest: 0.4, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      STAINS,
    );
    for (const mesh of [this.dropMesh, this.stainMesh]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, new THREE.Color('#fff'));
      this.group.add(mesh);
    }
  }

  get active(): boolean {
    return this.drops.length + this.stains.length + this.blobs.length > 0;
  }

  private rnd() {
    this.seed += 1;
    return hash01(this.seed, this.seed * 0.37, 5);
  }

  throwBlob(from: THREE.Vector3, to: THREE.Vector3, color: string, now: number, delay: number, done: () => void) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.12, emissive: color, emissiveIntensity: 0.18, envMap: (this.dropMesh.material as THREE.MeshStandardMaterial).envMap });
    const mesh = new THREE.Mesh(this.blobGeo, mat);
    mesh.visible = false;
    this.group.add(mesh);
    this.blobs.push({ mesh, from: from.clone(), to: to.clone(), t0: now + delay, dur: FLIGHT_MS, arc: 1.3 + from.distanceTo(to) * 0.24, color: new THREE.Color(color), trail: 0, done });
  }

  burst(at: THREE.Vector3, color: string | THREE.Color, count: number, power = 1, fat = 1) {
    const c = new THREE.Color(color);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    for (let i = 0; i < count; i++) {
      if (this.drops.length >= DROPS) this.drops.shift();
      const a = this.rnd() * Math.PI * 2;
      const out = (0.5 + this.rnd() * 2.1) * power;
      this.drops.push({
        p: at.clone(),
        v: new THREE.Vector3(Math.cos(a) * out, (2.1 + this.rnd() * 3.1) * power, Math.sin(a) * out),
        size: (0.032 + this.rnd() ** 2 * 0.11) * fat,
        life: 2.6,
        color: c.clone().setHSL(hsl.h, hsl.s, Math.min(0.85, hsl.l * (0.86 + this.rnd() * 0.42))),
        stain: this.rnd() > 0.45,
      });
    }
  }

  /** 한 프레임 진행한다. dt는 초. */
  step(now: number, dt: number) {
    this.blobs = this.blobs.filter((b) => {
      const k = (now - b.t0) / b.dur;
      if (k < 0) return true;
      if (k >= 1) {
        this.group.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        b.done();
        return false;
      }
      b.mesh.visible = true;
      const y = Math.sin(k * Math.PI) * b.arc;
      b.mesh.position.lerpVectors(b.from, b.to, k);
      b.mesh.position.y += y;
      const wob = Math.sin(now * 0.03) * 0.14;
      b.mesh.scale.set(1 + wob, 1 - wob, 1 + wob * 0.5).multiplyScalar(0.75 + Math.sin(k * Math.PI) * 0.6);
      b.trail += dt;
      while (b.trail > 0.022) {
        b.trail -= 0.022;
        if (this.drops.length >= DROPS) this.drops.shift();
        this.drops.push({
          p: b.mesh.position.clone(),
          v: new THREE.Vector3((this.rnd() - 0.5) * 0.7, (this.rnd() - 0.3) * 0.8, (this.rnd() - 0.5) * 0.7),
          size: 0.03 + this.rnd() * 0.06,
          life: 1.1,
          color: b.color.clone(),
          stain: false,
        });
      }
      return true;
    });

    this.drops = this.drops.filter((d) => {
      d.life -= dt;
      d.v.y -= GRAVITY * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.life <= 0 || d.p.y < -9) return false;
      if (d.v.y < 0 && d.p.y < 1) {
        const y = this.heightAt(d.p.x, d.p.z);
        if (y !== null && d.p.y <= y) {
          if (d.stain) {
            if (this.stains.length >= STAINS) this.stains.shift();
            this.stains.push({ p: d.p.clone().setY(y + 0.004), size: d.size * 4.6, born: now, spin: d.life * 9, color: d.color });
          }
          return false;
        }
      }
      return true;
    });
    this.stains = this.stains.filter((s) => now - s.born < 3200);

    this.drops.forEach((d, i) => {
      const speed = d.v.length();
      // 빠를수록 길쭉하게 늘어난다
      this.q.setFromUnitVectors(this.up, this.s.copy(d.v).normalize());
      const long = 1 + Math.min(1.3, speed * 0.16);
      const fade = Math.min(1, d.life * 3);
      this.m.compose(d.p, this.q, new THREE.Vector3(d.size / Math.sqrt(long), d.size * long, d.size / Math.sqrt(long)).multiplyScalar(fade));
      this.dropMesh.setMatrixAt(i, this.m);
      this.dropMesh.setColorAt(i, d.color);
    });
    this.stains.forEach((s, i) => {
      const age = (now - s.born) / 3200;
      const k = Math.min(1, age * 18) * (age > 0.7 ? 1 - (age - 0.7) / 0.3 : 1);
      this.q.setFromAxisAngle(this.up, s.spin);
      this.m.compose(s.p, this.q, this.s.setScalar(Math.max(0.001, s.size * k)));
      this.stainMesh.setMatrixAt(i, this.m);
      this.stainMesh.setColorAt(i, s.color);
    });
    for (const [mesh, n] of [[this.dropMesh, this.drops.length], [this.stainMesh, this.stains.length]] as const) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this.blobs.forEach((b) => (b.mesh.material as THREE.Material).dispose());
    this.blobGeo.dispose();
    this.stainTex.dispose();
    for (const mesh of [this.dropMesh, this.stainMesh]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
