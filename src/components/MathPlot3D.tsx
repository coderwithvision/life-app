import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import * as MP from '../utils/mathPlot';
import type { PlotItem } from './MathPlot2D';

/**
 * The 3D graph (three.js). Drag to turn, pinch or wheel to zoom. Z points up.
 * Surfaces are sampled inside the box you choose, so nothing outside the window is drawn.
 * This file is loaded only when the 3D tab is opened (it carries the three.js library).
 */

type Props = {
  items: PlotItem[];
  solutions: Record<string, number[][]>;
  bounds: MP.Bounds3;
  quality: 'normal' | 'sharp';
  wire: boolean;
  /** Changes whenever a slider moves. */
  paramsKey: string;
  /** Change to turn the camera back to the starting view. */
  resetKey: number;
};

const SIZES = {
  normal: { surf: 90, implicit: 40, param: 80, curve: 500, cut: 40 },
  sharp: { surf: 150, implicit: 64, param: 130, curve: 900, cut: 56 },
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function label(text: string, color: string, ext: number, big = false) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = `bold ${big ? 50 : 38}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = '#ffffff'; g.strokeText(text, 64, 34);
  g.fillStyle = color; g.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const h = ext * (big ? 0.085 : 0.06);
  sp.scale.set(h * 2, h, 1);
  sp.renderOrder = 20;
  return sp;
}

/** Chunky lines: one thin cylinder per segment (plain GL lines are 1 pixel wide, which is invisible on a phone). */
function tubes(segs: ArrayLike<number>, color: string, radius: number): THREE.Object3D | null {
  const count = Math.min(Math.floor(segs.length / 6), 24000);
  if (count <= 0) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, 1, 6, 1, true);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), mid = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), m = new THREE.Matrix4();
  let n = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    dir.set(segs[o + 3] - segs[o], segs[o + 4] - segs[o + 1], segs[o + 5] - segs[o + 2]);
    const len = dir.length();
    if (!(len > 1e-12)) continue;
    dir.multiplyScalar(1 / len);
    mid.set((segs[o] + segs[o + 3]) / 2, (segs[o + 1] + segs[o + 4]) / 2, (segs[o + 2] + segs[o + 5]) / 2);
    q.setFromUnitVectors(up, dir);
    sc.set(1, len * 1.02, 1);
    m.compose(mid, q, sc);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

const polylinesToSegs = (lines: number[][]): number[] => {
  const out: number[] = [];
  for (const l of lines) for (let i = 3; i < l.length; i += 3) out.push(l[i - 3], l[i - 2], l[i - 1], l[i], l[i + 1], l[i + 2]);
  return out;
};

function geometryOf(m: MP.Mesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeVertexNormals();
  return g;
}

function meshOf(m: MP.Mesh, color: string, wire: boolean, opts: { opacity?: number; heightColors?: MP.Bounds3 } = {}): THREE.Object3D | null {
  if (m.indices.length === 0) return null;
  const g = geometryOf(m);
  let vertexColors = false;
  if (opts.heightColors) {
    const b = opts.heightColors, base = new THREE.Color(color), light = new THREE.Color('#ffffff'), c = new THREE.Color();
    const cols = new Float32Array(m.positions.length);
    for (let i = 0; i < m.positions.length; i += 3) {
      const t = clamp((m.positions[i + 2] - b.zmin) / (b.zmax - b.zmin || 1), 0, 1);
      c.copy(base).lerp(light, 0.55 - 0.55 * t).multiplyScalar(0.55 + 0.45 * t);
      cols[i] = c.r; cols[i + 1] = c.g; cols[i + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    vertexColors = true;
  }
  const transparent = opts.opacity !== undefined && opts.opacity < 1;
  const mat = new THREE.MeshStandardMaterial({
    color: vertexColors ? '#ffffff' : color, vertexColors, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05,
    wireframe: wire, transparent, opacity: opts.opacity ?? 1, depthWrite: !transparent,
  });
  return new THREE.Mesh(g, mat);
}

/** Builds everything that is drawn for the current rows. */
function buildScene(P: Pick<Props, 'items' | 'solutions' | 'bounds' | 'quality' | 'wire'>): { group: THREE.Group; notes: string[] } {
  const B = P.bounds, SZ = SIZES[P.quality];
  const group = new THREE.Group();
  const notes: string[] = [];
  const ext = Math.max(B.xmax - B.xmin, B.ymax - B.ymin, B.zmax - B.zmin);
  const clampTo = (v: number, lo: number, hi: number) => clamp(v, lo, hi);
  const ox = clampTo(0, B.xmin, B.xmax), oy = clampTo(0, B.ymin, B.ymax), oz = clampTo(0, B.zmin, B.zmax);

  // box, floor grid, axes, numbers
  const edges: number[] = [];
  const cx = [B.xmin, B.xmax], cy = [B.ymin, B.ymax], cz = [B.zmin, B.zmax];
  for (const y of cy) for (const z of cz) edges.push(B.xmin, y, z, B.xmax, y, z);
  for (const x of cx) for (const z of cz) edges.push(x, B.ymin, z, x, B.ymax, z);
  for (const x of cx) for (const y of cy) edges.push(x, y, B.zmin, x, y, B.zmax);
  const box = new THREE.BufferGeometry();
  box.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
  group.add(new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: '#b6c2d1' })));

  const xt = MP.niceTicks(B.xmin, B.xmax, 5), yt = MP.niceTicks(B.ymin, B.ymax, 5), zt = MP.niceTicks(B.zmin, B.zmax, 5);
  const grid: number[] = [];
  for (const t of xt) grid.push(t, B.ymin, B.zmin, t, B.ymax, B.zmin);
  for (const t of yt) grid.push(B.xmin, t, B.zmin, B.xmax, t, B.zmin);
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
  group.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: '#e2e8f0' })));

  const axes: Array<[number[], string]> = [
    [[B.xmin, oy, oz, B.xmax, oy, oz], '#ef4444'],
    [[ox, B.ymin, oz, ox, B.ymax, oz], '#16a34a'],
    [[ox, oy, B.zmin, ox, oy, B.zmax], '#2563eb'],
  ];
  for (const [s, c] of axes) { const t = tubes(s, c, ext * 0.003); if (t) group.add(t); }
  const put = (sp: THREE.Sprite, x: number, y: number, z: number) => { sp.position.set(x, y, z); group.add(sp); };
  put(label('x', '#ef4444', ext, true), B.xmax + ext * 0.05, oy, oz);
  put(label('y', '#16a34a', ext, true), ox, B.ymax + ext * 0.05, oz);
  put(label('z', '#2563eb', ext, true), ox, oy, B.zmax + ext * 0.05);
  for (const t of xt) if (t !== 0) put(label(MP.formatTick(t), '#475569', ext), t, B.ymin - ext * 0.03, B.zmin);
  for (const t of yt) if (t !== 0) put(label(MP.formatTick(t), '#475569', ext), B.xmin - ext * 0.03, t, B.zmin);
  for (const t of zt) if (t !== 0) put(label(MP.formatTick(t), '#475569', ext), B.xmin, B.ymin, t);

  const n = SZ;
  const R = ext * 0.006;
  for (const it of P.items) {
    const part = it.row.part, col = it.color;
    try {
      switch (part.kind) {
        case 'surface': {
          const o = meshOf(MP.surfaceGrid(part.f.f, B, n.surf, n.surf), col, P.wire, { heightColors: B });
          if (o) group.add(o); else notes.push('Nothing of this surface is inside the box. Widen the z range.');
          break;
        }
        case 'implicit3': {
          const o = meshOf(MP.marchingTets(part.f.f as any, B, n.implicit, n.implicit, n.implicit), col, P.wire);
          if (o) group.add(o); else notes.push('This surface does not pass through the box. Widen the window.');
          break;
        }
        case 'explicit': {
          const f = part.f.f;
          const o = meshOf(MP.marchingTets((x, y, _z) => y - f(x), B, n.implicit, n.implicit, 2), col, P.wire);
          if (o) group.add(o);
          break;
        }
        case 'implicit2': {
          const f = part.f.f;
          const o = meshOf(MP.marchingTets((x, y, _z) => f(x, y), B, n.implicit, n.implicit, 2), col, P.wire);
          if (o) group.add(o);
          break;
        }
        case 'psurface': {
          const o = meshOf(MP.paramSurface((u, v) => part.fx.f(u, v), (u, v) => part.fy.f(u, v), (u, v) => part.fz.f(u, v), part.u0, part.u1, part.v0, part.v1, n.param, n.param), col, P.wire);
          if (o) group.add(o);
          break;
        }
        case 'curve3': {
          const t = tubes(polylinesToSegs(MP.sampleCurve3(part.fx.f, part.fy.f, part.fz.f, part.t0, part.t1, n.curve)), col, R);
          if (t) group.add(t); else notes.push('This curve has no real points.');
          break;
        }
        case 'system': {
          if (part.dim !== 3) break;
          const cut = n.cut;
          const { segments, mesh } = MP.intersectCurve(part.fns, B, cut);
          const first = meshOf(mesh, col, P.wire, { opacity: 0.28 });
          if (first) group.add(first);
          for (let k = 1; k < part.fns.length; k++) {
            const other = meshOf(MP.marchingTets(part.fns[k].f as any, B, cut, cut, cut), col, P.wire, { opacity: 0.28 });
            if (other) group.add(other);
          }
          if (part.fns.length === 2) {
            const t = tubes(segments, '#111827', R * 1.3);
            if (t) group.add(t); else notes.push('These two surfaces do not meet inside the box.');
          } else {
            const t = tubes(segments, col, R * 0.8);
            if (t) group.add(t);
          }
          const pts = P.solutions[it.id] || [];
          const sg = new THREE.SphereGeometry(ext * 0.02, 16, 12), sm = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4 });
          for (const p of pts) { const s = new THREE.Mesh(sg, sm); s.position.set(p[0], p[1], p[2]); group.add(s); }
          break;
        }
      }
    } catch { notes.push('One of the rows could not be drawn.'); }
  }
  return { group, notes };
}

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o: any) => {
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) { m.map?.dispose?.(); m.dispose?.(); }
  });
}

export default function MathPlot3D(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const gl = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; group: THREE.Group | null } | null>(null);
  const orbit = useRef({ theta: -0.9, phi: 1.0, r: 20, c: [0, 0, 0] as number[], ext: 10 });
  const raf = useRef(0);

  const render = useCallback(() => {
    raf.current = 0;
    const g = gl.current;
    if (!g) return;
    const { theta, phi, r, c, ext } = orbit.current;
    g.camera.up.set(0, 0, 1);
    g.camera.position.set(c[0] + r * Math.sin(phi) * Math.cos(theta), c[1] + r * Math.sin(phi) * Math.sin(theta), c[2] + r * Math.cos(phi));
    g.camera.lookAt(c[0], c[1], c[2]);
    g.camera.near = ext * 0.02;
    g.camera.far = ext * 60;
    g.camera.updateProjectionMatrix();
    g.camera.updateMatrixWorld();
    g.renderer.render(g.scene, g.camera);
  }, []);
  const schedule = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(render); }, [render]);

  const resetCamera = useCallback(() => {
    const B = props.bounds;
    const ext = Math.max(B.xmax - B.xmin, B.ymax - B.ymin, B.zmax - B.zmin);
    orbit.current = { theta: -0.9, phi: 1.0, r: ext * 1.9, c: [(B.xmin + B.xmax) / 2, (B.ymin + B.ymax) / 2, (B.zmin + B.zmax) / 2], ext };
    schedule();
  }, [props.bounds, schedule]);

  // start up and shut down WebGL
  useEffect(() => {
    const el = wrap.current, cv = canvas.current;
    if (!el || !cv) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
    } catch {
      setFailed('This phone could not start 3D drawing (WebGL). The 2D graphs still work.');
      return;
    }
    renderer.setClearColor(0xffffff, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1000);
    scene.add(camera);
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(0.6, 1, 1.2);
    camera.add(sun);
    const back = new THREE.DirectionalLight(0xffffff, 0.5);
    back.position.set(-0.6, -0.4, -1);
    camera.add(back);
    gl.current = { renderer, scene, camera, group: null };
    const apply = () => {
      const w = Math.max(50, el.clientWidth), h = Math.max(50, el.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      schedule();
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = 0;
      if (gl.current?.group) { scene.remove(gl.current.group); disposeGroup(gl.current.group); }
      renderer.dispose();
      renderer.forceContextLoss?.();
      gl.current = null;
    };
  }, [schedule]);

  // rebuild the picture when anything it depends on changes
  useEffect(() => {
    if (!gl.current) return;
    setBusy(true);
    const id = setTimeout(() => {
      const g = gl.current;
      if (!g) return;
      try {
        const { group, notes: n } = buildScene(props);
        if (g.group) { g.scene.remove(g.group); disposeGroup(g.group); }
        g.group = group;
        g.scene.add(group);
        setNotes(n);
      } catch {
        setNotes(['This one is too heavy to draw. Try a smaller window.']);
      }
      setBusy(false);
      schedule();
    }, 30);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.items, props.solutions, props.bounds, props.quality, props.wire, props.paramsKey, failed]);

  // camera back to start when the window or the reset button changes
  const boundsKey = `${props.bounds.xmin},${props.bounds.xmax},${props.bounds.ymin},${props.bounds.ymax},${props.bounds.zmin},${props.bounds.zmax}`;
  useEffect(() => { resetCamera(); }, [boundsKey, props.resetKey, resetCamera]);

  // touch and mouse
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const zoom = (factor: number) => {
    const o = orbit.current;
    o.r = clamp(o.r * factor, o.ext * 0.25, o.ext * 10);
    schedule();
  };
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0013)); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; pinch.current = Math.hypot(a.x - b.x, a.y - b.y) || 1; }
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (ptrs.current.size === 1) {
      const o = orbit.current;
      o.theta -= (cur.x - prev.x) * 0.008;
      o.phi = clamp(o.phi - (cur.y - prev.y) * 0.008, 0.05, Math.PI - 0.05);
      ptrs.current.set(e.pointerId, cur);
      schedule();
    } else if (ptrs.current.size === 2) {
      ptrs.current.set(e.pointerId, cur);
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoom(pinch.current / d);
      pinch.current = d;
    }
  };
  const onUp = (e: React.PointerEvent) => { ptrs.current.delete(e.pointerId); pinch.current = 0; };

  const btn = 'w-9 h-9 rounded-lg bg-white/90 border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 active:bg-slate-100';
  if (failed) {
    return <div className="w-full h-full flex items-center justify-center p-6 text-center text-[13px] font-semibold text-slate-500 bg-slate-50">{failed}</div>;
  }
  return (
    <div ref={wrap} className="relative w-full h-full overflow-hidden bg-white select-none">
      <canvas
        ref={canvas}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'none' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <div className="absolute right-2 top-2 flex flex-col gap-1.5">
        <button aria-label="Zoom in" className={btn} onClick={() => zoom(1 / 1.3)}><Plus className="w-4 h-4" /></button>
        <button aria-label="Zoom out" className={btn} onClick={() => zoom(1.3)}><Minus className="w-4 h-4" /></button>
        <button aria-label="Reset view" className={btn} onClick={resetCamera}><Maximize2 className="w-4 h-4" /></button>
      </div>
      {busy && <div className="absolute left-2 top-2 px-2 py-0.5 rounded-md bg-white/90 text-[11px] font-bold text-slate-500">Drawing…</div>}
      {notes.length > 0 && !busy && (
        <div className="absolute left-2 bottom-2 right-14 px-2 py-1 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">{notes[0]}</div>
      )}
    </div>
  );
}
