// Burger Lab: monta hambúrgueres em 3D (procedural), exporta o GLB para a realidade aumentada
// e renderiza o vídeo giratório e a capa no estilo da marca Primavista
// (prato no centro, câmera na altura da mesa, fundo escuro, luz lateral, pedestal laranja).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RECEPTOR = 'http://127.0.0.1:5199/salvar';
const PRETO = 0x0e0c0b;
const LARANJA = 0xff5b1f;

// ---------- aleatório e ruído com semente (o mesmo hambúrguer sai igual toda vez) ----------
const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (x, y, z, s) => {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const noise = (x, y, z, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = fade(x - xi), fy = fade(y - yi), fz = fade(z - zi);
  const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz, s);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), fx), lerp(c(0, 1, 0), c(1, 1, 0), fx), fy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), fx), lerp(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
};
const smooth = (a, b, x) => fade(Math.min(1, Math.max(0, (x - a) / (b - a))));
const mix = (c1, c2, t) => c1.map((v, i) => lerp(v, c2[i], Math.min(1, Math.max(0, t))));
const hex = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];

// ---------- utilidades de geometria ----------
const finish = (geo) => {
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
};
const lin = (v) => Math.pow(Math.min(1, Math.max(0, v)), 2.2); // as cores acima estão em sRGB; o glTF guarda linear
const paint = (geo, fn) => {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const colors = new Uint16Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
    colors[i * 3] = Math.round(lin(c[0]) * 65535);
    colors[i * 3 + 1] = Math.round(lin(c[1]) * 65535);
    colors[i * 3 + 2] = Math.round(lin(c[2]) * 65535);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
  return geo;
};
const material = (roughness, extra = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0, ...extra });
const mesh = (geo, mat, name) => {
  const m = new THREE.Mesh(geo, mat);
  m.name = name; m.castShadow = true; m.receiveShadow = true;
  return m;
};
const place = (obj, x, y, z, ry = 0) => { obj.position.set(x, y, z); obj.rotation.y = ry; return obj; };
const withAttrs = (geo) => { // todas as geometrias a juntar precisam ter os mesmos atributos, todas indexadas
  geo.deleteAttribute('uv');
  return geo;
};

// ---------- peças ----------
const bunTop = ({ R, H, seed, sesame = true, tone = 0 }) => {
  const r = rng(seed);
  const pts = [new THREE.Vector2(0.0005, 0), new THREE.Vector2(R * 0.9, 0), new THREE.Vector2(R * 0.985, 0.0035), new THREE.Vector2(R * 1.0, 0.007)];
  const N = 30;
  for (let i = 1; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.0005, R * Math.cos(a)), 0.007 + H * Math.pow(Math.sin(a), 0.82))); }
  const dome = new THREE.LatheGeometry(pts, 72);
  const pos = dome.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > 0.008) {
      const k = 1 + 0.03 * (noise(x * 55, y * 55, z * 55, seed) - 0.5) + 0.018 * (noise(x * 14, y * 14, z * 14, seed + 5) - 0.5);
      pos.setXYZ(i, x * k, y * (1 + 0.04 * (noise(x * 20, 0, z * 20, seed + 9) - 0.5)), z * k);
    }
  }
  finish(dome);
  paint(dome, (x, y, z, nx, ny) => {
    const h = Math.min(1, y / (H + 0.007));
    const n1 = noise(x * 70, y * 70, z * 70, seed + 3), n2 = noise(x * 18, y * 18, z * 18, seed + 7);
    if (ny < -0.6) return hex(0xe9c690); // miolo claro por baixo
    let c = mix(hex(0xe0ac62), hex(0xb9702a), smooth(0.05, 0.55, h) + 0.3 * (n2 - 0.5));
    c = mix(c, hex(0x8b4619), smooth(0.55, 1, h) * (0.6 + 0.6 * n1) + tone);
    c = mix(c, hex(0xf0c27a), smooth(0.62, 0.72, n1) * 0.28); // manchas claras do brilho
    return c;
  });
  const parts = [withAttrs(dome)];
  if (sesame) {
    const seeds = [];
    for (let i = 0; i < 52; i++) {
      const a = 0.45 + r() * 1.0, th = r() * Math.PI * 2;
      const radius = R * Math.cos(a) * 0.985, y = 0.007 + H * Math.pow(Math.sin(a), 0.82);
      const s = new THREE.SphereGeometry(0.0021, 7, 5);
      s.scale(1, 0.5, 0.72);
      s.rotateZ(-(Math.PI / 2 - a) * 0.6);
      s.rotateY(r() * 6.28);
      s.translate(radius * Math.cos(th), y + 0.0004, radius * Math.sin(th));
      paint(s, () => hex(0xf3e5c2));
      seeds.push(withAttrs(s));
    }
    parts.push(...seeds);
  }
  const merged = mergeGeometries(parts, false);
  return mesh(finish(merged), material(0.42), 'pao-de-cima');
};

const bunBottom = ({ R, H, seed }) => {
  const pts = [new THREE.Vector2(0.0005, 0), new THREE.Vector2(R * 0.82, 0), new THREE.Vector2(R * 0.97, 0.004), new THREE.Vector2(R, 0.010)];
  const N = 8;
  for (let i = 1; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(R * (0.99 - 0.03 * Math.sin(a)), 0.010 + (H - 0.010) * Math.sin(a))); }
  pts.push(new THREE.Vector2(0.0005, H));
  const g = new THREE.LatheGeometry(pts, 72);
  finish(g);
  paint(g, (x, y, z, nx, ny) => {
    if (ny > 0.7) return mix(hex(0xe2b56f), hex(0xc98b3a), 0.4 * noise(x * 40, 0, z * 40, seed)); // face tostada
    const h = y / H;
    return mix(hex(0xe5b46a), hex(0xc47c33), smooth(0, 0.35, 1 - h) * 0.8 + 0.2 * noise(x * 50, y * 50, z * 50, seed));
  });
  return mesh(g, material(0.5), 'pao-de-baixo');
};

const patty = ({ R, H, seed, smash = false, crispy = false }) => {
  const prof = [];
  if (smash) {
    prof.push([0, 0], [R * 0.96, 0], [R, 0.002], [R * 1.01, H * 0.6], [R * 0.99, H], [R * 0.6, H * 1.02], [0, H * 1.02]);
  } else if (crispy) {
    prof.push([0, 0], [R * 0.95, 0], [R, 0.004], [R * 1.02, H * 0.5], [R * 0.99, H * 0.92], [R * 0.9, H], [R * 0.5, H * 1.02], [0, H * 1.02]);
  } else {
    prof.push([0, 0], [R * 0.96, 0], [R, 0.004], [R * 1.012, H * 0.45], [R * 1.0, H * 0.85], [R * 0.93, H], [R * 0.5, H * 1.01], [0, H * 1.01]);
  }
  const fine = [];
  for (let i = 0; i < prof.length - 1; i++) {
    for (let k = 0; k < 6; k++) fine.push(new THREE.Vector2(lerp(prof[i][0], prof[i + 1][0], k / 6), lerp(prof[i][1], prof[i + 1][1], k / 6)));
  }
  fine.push(new THREE.Vector2(prof.at(-1)[0] + 0.0004, prof.at(-1)[1]));
  const g = new THREE.LatheGeometry(fine, 96);
  const p = g.attributes.position;
  const amp = smash ? 0.0035 : crispy ? 0.0045 : 0.0028;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ang = Math.atan2(z, x), rad = Math.hypot(x, z);
    let rk = 1;
    if (smash) rk += 0.07 * (noise(Math.cos(ang) * 4 + 9, Math.sin(ang) * 4 + 9, 0, seed) - 0.5) + 0.03 * (noise(Math.cos(ang) * 13, Math.sin(ang) * 13, 3, seed) - 0.5);
    else rk += 0.025 * (noise(Math.cos(ang) * 3 + 5, Math.sin(ang) * 3 + 5, 1, seed) - 0.5);
    const bump = (noise(x * (crispy ? 120 : 90), y * 90, z * (crispy ? 120 : 90), seed + 2) - 0.5) * amp * (y > H * 0.5 ? 1 : 0.4);
    p.setXYZ(i, x * rk, Math.max(0, y + bump * (rad > 0.001 ? 1 : 0)), z * rk);
  }
  finish(g);
  paint(g, (x, y, z, nx, ny) => {
    const n1 = noise(x * 95, y * 95, z * 95, seed + 4), n2 = noise(x * 28, y * 28, z * 28, seed + 6);
    const rad = Math.hypot(x, z) / R;
    if (crispy) {
      let c = mix(hex(0xd9a043), hex(0xb26d25), n2);
      c = mix(c, hex(0x8a4d17), smooth(0.55, 0.9, n1) * 0.7);
      return mix(c, hex(0xf0c26b), smooth(0.7, 0.85, n1) * 0.35);
    }
    if (smash) {
      let c = mix(hex(0x96623a), hex(0x6e3d20), n2);
      c = mix(c, hex(0x2e170c), smooth(0.86, 1.02, rad) * 0.9 + smooth(0.66, 0.92, n1) * 0.3);
      return mix(c, hex(0x8a5330), smooth(0.7, 0.8, n1) * 0.4);
    }
    let c = mix(hex(0x9a6038), hex(0x72421f), n2);
    c = mix(c, hex(0x40200f), smooth(0.92, 1.02, rad) * 0.8 + smooth(0.7, 0.93, n1) * 0.3);
    return mix(c, hex(0xb07445), smooth(0.7, 0.8, n1) * 0.45);
  });
  return mesh(g, material(crispy ? 0.85 : 0.8), crispy ? 'frango' : 'carne');
};

const cheese = ({ size, seed, tone = 0xf5a623, droop = 0.02 }) => {
  const g = new THREE.PlaneGeometry(size, size, 36, 36);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (size / 2);
    const corner = smooth(0.45, 1.0, Math.hypot(x, z) / (size * 0.7071));
    const wave = 0.0016 * Math.sin(x * 160 + seed) * Math.sin(z * 140 + seed * 2) * edge;
    p.setY(i, -droop * corner * corner - wave);
  }
  g.rotateY(Math.PI / 4);
  finish(g);
  paint(g, (x, y, z) => mix(hex(tone), hex(0xffc247), smooth(-0.012, 0.0, y) * 0.5 + 0.2 * noise(x * 60, 0, z * 60, seed)));
  return mesh(g, material(0.28, { side: THREE.DoubleSide }), 'queijo');
};

const lettuce = ({ R, seed, phase = 0 }) => {
  const rings = 24, segs = 240;
  const pos = [], idx = [];
  for (let ri = 0; ri <= rings; ri++) {
    const rn = ri / rings;
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      const ruffle = (0.0068 * Math.sin(th * 7 + phase + rn * 3) + 0.0042 * Math.sin(th * 13 + phase * 2) + 0.0022 * Math.sin(th * 21 + phase * 3)) * Math.pow(rn, 1.5);
      const wob = 1 + 0.07 * (noise(Math.cos(th) * 2 + phase, Math.sin(th) * 2, 0, seed) - 0.5) * rn;
      const rr = R * rn * wob;
      pos.push(rr * Math.cos(th), ruffle + 0.0035 * Math.pow(rn, 2.4) * 2 - 0.004 * rn, rr * Math.sin(th));
    }
  }
  for (let ri = 0; ri < rings; ri++) {
    for (let s = 0; s < segs; s++) {
      const a = ri * (segs + 1) + s, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  finish(g);
  paint(g, (x, y, z) => {
    const rad = Math.hypot(x, z) / R;
    const vein = Math.abs(Math.sin(Math.atan2(z, x) * 7 + phase)) < 0.08 ? 0.12 : 0;
    return mix(mix(hex(0x5f9a2e), hex(0xa4d04f), smooth(0.2, 1, rad) + 0.25 * (noise(x * 50, y * 80, z * 50, seed) - 0.5)), hex(0xe8f2a8), vein + smooth(0.92, 1.1, rad) * 0.25);
  });
  return mesh(g, material(0.42, { side: THREE.DoubleSide }), 'alface');
};

const slice = ({ R, H, seed, kind }) => {
  const prof = [new THREE.Vector2(0.0004, 0), new THREE.Vector2(R * 0.97, 0), new THREE.Vector2(R, H * 0.3), new THREE.Vector2(R, H * 0.7), new THREE.Vector2(R * 0.97, H)];
  for (let i = 1; i <= 14; i++) prof.push(new THREE.Vector2(R * 0.97 * (1 - i / 14), H));
  const g = new THREE.LatheGeometry(prof, 64);
  const p = g.attributes.position;
  if (kind === 'pickle') {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.04 * Math.sin(a * 22 + seed);
      p.setXYZ(i, x * k, p.getY(i), z * k);
    }
  }
  finish(g);
  paint(g, (x, y, z, nx, ny) => {
    const rad = Math.hypot(x, z) / R, a = Math.atan2(z, x);
    if (kind === 'tomato') {
      if (ny < 0.5) return hex(0xb12119);
      const wedge = Math.sin(a * 5 + seed) > 0.35 && rad < 0.62;
      let c = mix(hex(0xd8402c), hex(0xee6a52), 0.5 * noise(x * 80, 0, z * 80, seed));
      if (wedge) c = mix(c, hex(0xf6a08a), 0.75);
      if (rad < 0.18) c = hex(0xf3c9ac);
      return mix(c, hex(0xaa1b14), smooth(0.86, 1, rad));
    }
    if (kind === 'pickle') {
      let c = mix(hex(0x7f9b3c), hex(0xb7c76a), smooth(0.2, 0.85, 1 - rad));
      return mix(c, hex(0x44601f), smooth(0.8, 1, rad));
    }
    return hex(0xd9c7b0);
  });
  return mesh(g, material(kind === 'tomato' ? 0.3 : 0.4), kind === 'tomato' ? 'tomate' : 'picles');
};

const onionRings = ({ R, seed }) => {
  const parts = [];
  [[R, 0.0032], [R * 0.7, 0.0029], [R * 0.42, 0.0026]].forEach(([rr, tube], i) => {
    const t = new THREE.TorusGeometry(rr, tube, 8, 56);
    t.rotateX(Math.PI / 2);
    t.scale(1 + 0.04 * i, 1, 1 - 0.03 * i);
    t.translate(0, 0.0042 + 0.0006 * i, 0);
    paint(t, (x, y, z) => mix(hex(0xf1e7ea), hex(0xcda4c8), 0.35 * noise(x * 60, 0, z * 60, seed + i) + 0.1 * i));
    parts.push(withAttrs(t));
  });
  return mesh(finish(mergeGeometries(parts, false)), material(0.5), 'cebola');
};

const baconStrip = ({ L, W, seed, bend = 0.012 }) => {
  const g = new THREE.PlaneGeometry(L, W, 80, 10);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const nx = x / (L / 2);
    p.setY(i, 0.0045 * Math.sin(x * 210 + seed) * (0.6 + 0.4 * Math.sin(z * 90)) - bend * nx * nx + 0.0018 * Math.sin(z * 260 + x * 90));
    p.setZ(i, z + 0.0035 * Math.sin(x * 95 + seed * 2));
  }
  finish(g);
  paint(g, (x, y, z) => {
    const v = z / (W / 2);
    const band = Math.abs(Math.sin(v * 5.2 + 0.4));
    let c = mix(hex(0x9c2616), hex(0xefbf9a), smooth(0.4, 0.8, band));
    c = mix(c, hex(0x5e1a0f), 0.5 * noise(x * 90, 0, z * 90, seed));
    return mix(c, hex(0x3a0f08), smooth(0.8, 1, Math.abs(v)) * 0.6);
  });
  return mesh(g, material(0.38, { side: THREE.DoubleSide }), 'bacon');
};

const sauce = ({ R, seed, drips = 3, tone = 0xe9b79b }) => {
  const parts = [];
  const blob = new THREE.SphereGeometry(R, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  blob.scale(1, 0.1, 1);
  const bp = blob.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), z = bp.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.16 * (noise(Math.cos(a) * 3, Math.sin(a) * 3, seed, seed) - 0.5) * 2;
    bp.setXYZ(i, x * k, bp.getY(i), z * k);
  }
  parts.push(withAttrs(blob));
  const r = rng(seed);
  for (let i = 0; i < drips; i++) {
    const a = r() * Math.PI * 2, len = 0.006 + r() * 0.007;
    const d = new THREE.CapsuleGeometry(0.0045 + r() * 0.0015, len, 4, 10);
    d.translate(0, -len / 2 + 0.002, 0);
    d.translate(R * 0.93 * Math.cos(a), 0, R * 0.93 * Math.sin(a));
    parts.push(withAttrs(d));
  }
  const g = mergeGeometries(parts, false);
  finish(g);
  paint(g, (x, y, z) => mix(hex(tone), hex(0xf6d6c0), 0.4 * noise(x * 90, y * 90, z * 90, seed)));
  return mesh(g, material(0.2), 'molho');
};

const slaw = ({ R, seed }) => {
  const r = rng(seed), parts = [];
  for (let i = 0; i < 34; i++) {
    const pts = [];
    const a0 = r() * Math.PI * 2, rr = Math.sqrt(r()) * R;
    for (let k = 0; k < 5; k++) pts.push(new THREE.Vector3(rr * Math.cos(a0) + (r() - 0.5) * 0.04, (r() - 0.5) * 0.008 + k * 0.0006, rr * Math.sin(a0) + (r() - 0.5) * 0.04));
    const t = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.0013, 5, false);
    const purple = r() > 0.35;
    paint(t, () => mix(purple ? hex(0x7a2f78) : hex(0xe6c8e0), purple ? hex(0xa24b9a) : hex(0xf6e6f2), r()));
    parts.push(withAttrs(t));
  }
  return mesh(finish(mergeGeometries(parts, false)), material(0.5), 'repolho');
};

// ---------- montagem dos três hambúrgueres ----------
const BURGERS = {
  'x-bacon': (g) => {
    const R = 0.058;
    let y = 0;
    g.add(place(bunBottom({ R, H: 0.026, seed: 11 }), 0, y, 0)); y += 0.021;
    g.add(place(sauce({ R: 0.046, seed: 3 }), 0, y, 0)); y += 0.003;
    g.add(place(lettuce({ R: 0.066, seed: 1, phase: 0.6 }), 0, y + 0.004, 0, 0.4)); y += 0.006;
    g.add(place(slice({ R: 0.043, H: 0.0065, seed: 2, kind: 'tomato' }), 0.004, y, 0.002, 0.3)); y += 0.006;
    g.add(place(slice({ R: 0.041, H: 0.0065, seed: 4, kind: 'tomato' }), -0.006, y, -0.004, 1.2)); y += 0.0055;
    g.add(place(patty({ R: 0.0595, H: 0.021, seed: 21 }), 0, y, 0)); y += 0.0215;
    g.add(place(cheese({ size: 0.1, seed: 5, droop: 0.011 }), 0, y + 0.0028, 0, 0.1)); y += 0.0045;
    [[0.004, 0.012, 0.35], [-0.012, 0.015, -0.28], [0.012, -0.012, 0.9]].forEach(([x, z, r], i) => {
      g.add(place(baconStrip({ L: 0.15, W: 0.021, seed: 30 + i, bend: 0.014 }), x, y + 0.0045 + i * 0.0024, z, r));
    });
    y += 0.0062;
    g.add(place(bunTop({ R, H: 0.043, seed: 12 }), 0, y, 0, 0.5));
    return { width: 0.12, height: y + 0.05 };
  },
  'smash-duplo': (g) => {
    const R = 0.056;
    let y = 0;
    g.add(place(bunBottom({ R, H: 0.022, seed: 31 }), 0, y, 0)); y += 0.0175;
    g.add(place(sauce({ R: 0.044, seed: 8, drips: 2 }), 0, y, 0)); y += 0.003;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.5;
      g.add(place(slice({ R: 0.027, H: 0.0045, seed: 40 + i, kind: 'pickle' }), 0.026 * Math.cos(a), y + (i % 2) * 0.0007, 0.026 * Math.sin(a), a));
    }
    g.add(place(slice({ R: 0.026, H: 0.0045, seed: 49, kind: 'pickle' }), 0, y + 0.0012, 0, 0));
    y += 0.0052;
    g.add(place(patty({ R: 0.0635, H: 0.0105, seed: 51, smash: true }), 0, y, 0)); y += 0.0108;
    g.add(place(cheese({ size: 0.094, seed: 6, tone: 0xf7a41a, droop: 0.009 }), 0, y + 0.0026, 0, 0.35)); y += 0.0044;
    g.add(place(patty({ R: 0.0625, H: 0.0105, seed: 52, smash: true }), 0.001, y, 0.001, 1.1)); y += 0.0108;
    g.add(place(cheese({ size: 0.09, seed: 7, tone: 0xf7a41a, droop: 0.009 }), 0, y + 0.0026, 0, 1.0)); y += 0.0044;
    g.add(place(onionRings({ R: 0.036, seed: 9 }), 0, y, 0, 0.3)); y += 0.0062;
    g.add(place(sauce({ R: 0.046, seed: 13, drips: 3 }), 0, y, 0, 1)); y += 0.0035;
    g.add(place(bunTop({ R, H: 0.038, seed: 32, tone: -0.05 }), 0, y, 0, 1.4));
    return { width: 0.118, height: y + 0.046 };
  },
  'crispy-chicken': (g) => {
    const R = 0.062;
    let y = 0;
    g.add(place(bunBottom({ R, H: 0.026, seed: 61 }), 0, y, 0)); y += 0.0215;
    g.add(place(sauce({ R: 0.05, seed: 14, drips: 0, tone: 0xf3d9b0 }), 0, y, 0)); y += 0.003;
    g.add(place(lettuce({ R: 0.07, seed: 3, phase: 2.1 }), 0, y + 0.004, 0, 1.1)); y += 0.006;
    g.add(place(patty({ R: 0.0675, H: 0.028, seed: 71, crispy: true }), 0, y, 0, 0.2)); y += 0.0285;
    g.add(place(slaw({ R: 0.045, seed: 15 }), 0, y + 0.002, 0)); y += 0.005;
    [[-0.022, 0.014], [0.022, -0.006], [0.0, -0.026]].forEach(([x, z], i) => {
      g.add(place(slice({ R: 0.026, H: 0.0042, seed: 80 + i, kind: 'pickle' }), x, y + i * 0.0006, z, i));
    });
    y += 0.005;
    g.add(place(bunTop({ R, H: 0.048, seed: 62 }), 0, y, 0, 2.2));
    return { width: 0.136, height: y + 0.052 };
  }
};

// ---------- porções e bebidas (mesmo estúdio, mesmas regras: GLB em metros, base em y=0) ----------
const lathe = (pts, seg = 56) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const merge = (parts) => finish(mergeGeometries(parts.map(withAttrs), false));

const batataFrita = (g) => {
  const r = rng(77), parts = [];
  for (let i = 0; i < 58; i++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.031, L = 0.056 + r() * 0.042, seed = 100 + i;
    const f = new THREE.BoxGeometry(0.0088, L, 0.0088, 1, 8, 1);
    const p = f.attributes.position;
    for (let k = 0; k < p.count; k++) {
      p.setX(k, p.getX(k) + 0.0013 * Math.sin(p.getY(k) * 90 + seed));
      p.setZ(k, p.getZ(k) + 0.0013 * Math.cos(p.getY(k) * 70 + seed));
    }
    f.computeVertexNormals();
    paint(f, (x, y, z) => {
      const base = mix(hex(0xf4c95a), hex(0xd68a22), 0.55 * noise(x * 170, y * 60, z * 170, seed));
      return mix(base, hex(0x9a5a14), smooth(0.7, 1, noise(x * 300, y * 120, z * 300, seed + 9)) * 0.55);
    });
    f.translate(0, L / 2, 0);
    f.rotateY(r() * Math.PI);
    f.rotateZ(-(0.04 + (rad / 0.031) * 0.34 * (0.5 + r() * 0.5)));
    f.rotateY(-a);
    f.translate(rad * Math.cos(a), 0.012, rad * Math.sin(a));
    parts.push(f);
  }
  g.add(mesh(merge(parts), material(0.55), 'batatas'));

  const caixa = new THREE.CylinderGeometry(0.052, 0.036, 0.07, 4, 1, true);
  caixa.rotateY(Math.PI / 4);
  caixa.translate(0, 0.035, 0);
  paint(caixa, (x, y) => (y > 0.052 && y < 0.063 ? hex(0xf4f1ec) : mix(hex(0xff5b1f), hex(0xe2470f), 1 - smooth(0, 0.07, y))));
  g.add(mesh(finish(caixa), material(0.7, { side: THREE.DoubleSide }), 'caixa'));
  return { width: 0.115, height: 0.118 };
};

const aneisDeCebola = (g) => {
  const r = rng(91), parts = [];
  const anel = (R, tube, seed, x, y, z, tiltX, tiltZ, spin) => {
    const t = new THREE.TorusGeometry(R, tube, 14, 44);
    t.rotateX(Math.PI / 2);
    const p = t.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const n = 1 + 0.16 * (noise(p.getX(k) * 150, p.getY(k) * 150, p.getZ(k) * 150, seed) - 0.5);
      p.setXYZ(k, p.getX(k) * n, p.getY(k) * (1 + 0.1 * (n - 1)), p.getZ(k) * n);
    }
    t.computeVertexNormals();
    paint(t, (px, py, pz) => mix(hex(0xe9ae45), hex(0xb96a1b), 0.65 * noise(px * 120, py * 120, pz * 120, seed) + 0.25 * smooth(0, 0.01, -py)));
    t.rotateY(spin); t.rotateX(tiltX); t.rotateZ(tiltZ);
    t.translate(x, y, z);
    parts.push(t);
  };
  const tube = 0.0085;
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5 + 0.3;
    anel(0.026, tube, 200 + i, 0.03 * Math.cos(a), tube + 0.001, 0.03 * Math.sin(a), (r() - 0.5) * 0.1, (r() - 0.5) * 0.1, r() * 3);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3 + 1;
    anel(0.024, tube, 220 + i, 0.017 * Math.cos(a), tube * 2.6, 0.017 * Math.sin(a), (r() - 0.5) * 0.16, (r() - 0.5) * 0.16, r() * 3);
  }
  anel(0.022, tube, 240, 0.002, tube * 4.3, -0.002, 0.12, -0.08, 1);
  g.add(mesh(merge(parts), material(0.6), 'aneis'));

  const x = -0.066, z = 0.046;
  const pote = lathe([[0, 0], [0.019, 0], [0.026, 0.004], [0.03, 0.024], [0.0285, 0.026], [0.0245, 0.007], [0, 0.007]], 40);
  paint(pote, () => hex(0xf4f1ec));
  pote.translate(x, 0, z);
  g.add(mesh(finish(pote), material(0.35), 'pote'));
  const molho = lathe([[0, 0.0215], [0.0262, 0.0215], [0.0262, 0.0235], [0.016, 0.0275], [0, 0.0285]], 40);
  paint(molho, (px, py, pz) => mix(hex(0xe2470f), hex(0xf0955a), 0.5 * noise(px * 90, 0, pz * 90, 5)));
  molho.translate(x, 0, z);
  g.add(mesh(finish(molho), material(0.25), 'molho'));
  return { width: 0.15, height: 0.06 };
};

const milkshake = (g) => {
  const r = rng(55);
  const copo = lathe([[0, 0], [0.027, 0], [0.031, 0.005], [0.035, 0.022], [0.0405, 0.15], [0.0415, 0.162], [0.0405, 0.162], [0.0395, 0.15], [0.034, 0.024], [0.0295, 0.009], [0, 0.009]]);
  paint(copo, () => hex(0xdcecf4));
  const copoMesh = mesh(finish(copo), material(0.08, { transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }), 'copo');
  copoMesh.castShadow = false;

  const liquido = lathe([[0, 0.011], [0.0292, 0.011], [0.0335, 0.024], [0.0392, 0.128], [0, 0.132]]);
  paint(liquido, (x, y, z) => mix(hex(0x5b3220), hex(0x8a5236), 0.45 * noise(x * 60, y * 60, z * 60, 3) + 0.4 * smooth(0.05, 0.14, y)));
  g.add(mesh(finish(liquido), material(0.4), 'milkshake'));
  g.add(copoMesh);

  // chantilly em espiral
  const perfil = [[0, 0.128]];
  for (let y = 0.128; y <= 0.19; y += 0.002) {
    const t = (y - 0.128) / 0.062;
    perfil.push([(0.037 * (1 - t * 0.78) ** 1.1) * (1 + 0.1 * Math.sin(y * 260)), y]);
  }
  perfil.push([0, 0.192]);
  const chantilly = lathe(perfil.sort((a, b) => a[1] - b[1] || a[0] - b[0]), 48);
  paint(chantilly, (x, y, z) => mix(hex(0xfaf1e4), hex(0xe9d6bd), 0.4 * noise(x * 80, y * 80, z * 80, 8)));
  g.add(mesh(finish(chantilly), material(0.55), 'chantilly'));

  // calda de chocolate escorrendo
  const calda = [];
  for (let i = 0; i < 5; i++) {
    const a = r() * Math.PI * 2, len = 0.02 + r() * 0.025;
    const c = new THREE.CapsuleGeometry(0.0028, len, 4, 10);
    c.translate(0.039 * Math.cos(a) * 0.98, 0.128 - len / 2 + 0.006, 0.039 * Math.sin(a) * 0.98);
    paint(c, () => hex(0x3b1f13));
    calda.push(c);
  }
  const topo = new THREE.TorusGeometry(0.02, 0.0028, 8, 40);
  topo.rotateX(Math.PI / 2);
  topo.translate(0, 0.165, 0);
  paint(topo, () => hex(0x3b1f13));
  calda.push(topo);
  g.add(mesh(merge(calda), material(0.2), 'calda'));

  // cereja e canudo
  const cereja = new THREE.SphereGeometry(0.0115, 28, 20);
  cereja.translate(-0.004, 0.2, 0.002);
  paint(cereja, (x, y) => mix(hex(0x8e0f1a), hex(0xd8212e), smooth(0.19, 0.212, y)));
  g.add(mesh(finish(cereja), material(0.15), 'cereja'));
  const canudo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.24, 14, 24, true);
  canudo.translate(0, 0.12, 0);
  paint(canudo, (x, y) => (Math.floor(y * 150) % 2 ? hex(0xff5b1f) : hex(0xf4f1ec)));
  canudo.rotateZ(-0.11);
  canudo.translate(0.011, 0.008, -0.004);
  g.add(mesh(finish(canudo), material(0.45, { side: THREE.DoubleSide }), 'canudo'));
  return { width: 0.1, height: 0.24 };
};

const refrigerante = (g) => {
  const corpo = [];
  for (let y = 0.011; y < 0.1; y += 0.0025) corpo.push([0.033, y]);
  const perfil = [[0, 0], [0.0235, 0], [0.0268, 0.003], ...corpo, [0.033, 0.1], [0.033, 0.103], [0.0305, 0.112], [0.0268, 0.1175], [0.0268, 0.1205], [0.0235, 0.1205], [0, 0.1195]];
  const lata = lathe(perfil, 64);
  paint(lata, (x, y) => {
    if (y < 0.011 || y > 0.1) return mix(hex(0xbfc3c6), hex(0x8f9498), smooth(0.1, 0.12, y));
    const faixa = smooth(0.034, 0.044, y) * (1 - smooth(0.066, 0.076, y));
    const fio = smooth(0.078, 0.082, y) * (1 - smooth(0.084, 0.088, y));
    return mix(mix(hex(0x15110f), hex(0xff5b1f), faixa), hex(0xf4f1ec), fio);
  });
  g.add(mesh(finish(lata), material(0.42, { metalness: 0.06 }), 'lata'));
  const argola = new THREE.TorusGeometry(0.0268, 0.0016, 8, 64);
  argola.rotateX(Math.PI / 2);
  argola.translate(0, 0.1205, 0);
  paint(argola, () => hex(0xb4b8bb));
  g.add(mesh(finish(argola), material(0.4, { metalness: 0.08 }), 'aro'));
  const aba = new THREE.CylinderGeometry(0.0095, 0.0095, 0.0014, 28);
  aba.scale(1, 1, 1.5);
  aba.translate(0.003, 0.1212, 0);
  paint(aba, () => hex(0xa9aeb2));
  g.add(mesh(finish(aba), material(0.4, { metalness: 0.08 }), 'aba'));
  // gotas de condensação
  const r = rng(31), gotas = [];
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2, y = 0.016 + r() * 0.08, s = 0.0011 + r() * 0.0012;
    const d = new THREE.SphereGeometry(s, 10, 8);
    d.scale(1, 1.25, 0.7);
    d.rotateY(-a);
    d.translate(0.0333 * Math.cos(a), y, 0.0333 * Math.sin(a));
    paint(d, () => hex(0xe6f0f5));
    gotas.push(d);
  }
  g.add(mesh(merge(gotas), material(0.05), 'gotas'));
  return { width: 0.09, height: 0.13 };
};

BURGERS['batata-rustica'] = batataFrita;
BURGERS['aneis-de-cebola'] = aneisDeCebola;
BURGERS['milkshake-chocolate'] = milkshake;
BURGERS['refrigerante-lata'] = refrigerante;

// ---------- cena de estúdio (padrão de foto da marca) ----------
const NOMES = {
  'x-bacon': 'X-Bacon', 'smash-duplo': 'Smash Duplo', 'crispy-chicken': 'Crispy Chicken',
  'batata-rustica': 'Batata Rústica', 'aneis-de-cebola': 'Anéis de Cebola',
  'milkshake-chocolate': 'Milkshake de Chocolate', 'refrigerante-lata': 'Refrigerante Lata'
};

const buildBurger = (id) => {
  const group = new THREE.Group();
  group.name = NOMES[id];
  const dims = BURGERS[id](group);
  return { group, dims };
};

const status = document.getElementById('status');
const log = (t) => { status.textContent += t + '\n'; status.scrollTop = status.scrollHeight; };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(PRETO);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

const key = new THREE.DirectionalLight(0xffe3c4, 2.3);
key.position.set(-0.45, 0.35, 0.25);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -0.2; key.shadow.camera.right = 0.2; key.shadow.camera.top = 0.2; key.shadow.camera.bottom = -0.2;
key.shadow.camera.near = 0.1; key.shadow.camera.far = 1.2;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.002;
scene.add(key);
const rim = new THREE.DirectionalLight(0xbfd0ff, 1.1);
rim.position.set(0.5, 0.2, -0.45);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffb27a, 0.3);
fill.position.set(0.4, 0.1, 0.5);
scene.add(fill);

// pedestal: a elipse laranja onde o prato "pousa"
const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.003, 96), new THREE.MeshStandardMaterial({ color: LARANJA, roughness: 0.55 }));
pedestal.position.y = -0.0015;
pedestal.receiveShadow = true;
scene.add(pedestal);

const camera = new THREE.PerspectiveCamera(22, 3 / 4, 0.05, 5);
let current = null;

const show = (id) => {
  if (current) { scene.remove(current.group); }
  current = buildBurger(id);
  current.id = id;
  scene.add(current.group);
  const h = current.dims.height;
  pedestal.scale.set(current.dims.width * 0.92 / 0.1 * 0.62, 1, current.dims.width * 0.92 / 0.1 * 0.62);
  camera.userData = { target: new THREE.Vector3(0, h * 0.5, 0), h, w: current.dims.width };
  return current;
};

const frameCamera = (elevation = 0.28, dist = null) => {
  const { target, h, w } = camera.userData;
  const d = dist ?? Math.max(h * 1.55, w * 1.45) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.5 * (camera.aspect < 1 ? 1.05 / camera.aspect * 0.78 : 1);
  camera.position.set(0, target.y + Math.sin(elevation) * d, Math.cos(elevation) * d);
  camera.lookAt(target.x, target.y * 0.92, target.z);
};

const size = (w, h) => { renderer.setSize(w, h, true); camera.aspect = w / h; camera.updateProjectionMatrix(); };
const draw = (angle) => { current.group.rotation.y = angle; renderer.render(scene, camera); };

const salvar = async (caminho, blob) => {
  const r = await fetch(`${RECEPTOR}?caminho=${encodeURIComponent(caminho)}`, { method: 'POST', body: blob });
  if (!r.ok) throw new Error(`Receptor recusou ${caminho}: ${r.status}`);
};
const jpeg = (q = 0.92) => new Promise((res) => renderer.domElement.toBlob(res, 'image/jpeg', q));

const exportGLB = (group) => new Promise((resolve, reject) => {
  // sem pedestal: o GLB é só o lanche, base em y=0, centrado
  new GLTFExporter().parse(group, (buf) => resolve(new Blob([buf], { type: 'model/gltf-binary' })), reject, { binary: true, onlyVisible: true });
});

const PASTA = 'restaurantes/lax-burguer';

const gerar = async (id, { frames = 150, video = true } = {}) => {
  log(`\n== ${NOMES[id]} ==`);
  show(id);

  // GLB (tamanho real, em metros)
  const glb = await exportGLB(current.group);
  await salvar(`${PASTA}/models/${id}.glb`, glb);
  log(`GLB ${(glb.size / 1048576).toFixed(2)} MB`);

  // capa (3/4)
  size(1080, 1440);
  frameCamera(0.3);
  draw(0.6);
  await salvar(`${PASTA}/fotos/${id}.jpg`, await jpeg(0.9));
  log('capa ok');

  if (!video) return;
  size(720, 960);
  frameCamera(0.3);
  for (let i = 0; i < frames; i++) {
    draw(0.6 + (i / frames) * Math.PI * 2);
    await salvar(`_trabalho/frames/${id}/${String(i).padStart(4, '0')}.jpg`, await jpeg(0.9));
    if (i % 30 === 0) log(`quadro ${i}/${frames}`);
  }
  log('quadros ok');
};

window.lab = { show, size, frameCamera, draw, gerar, camera, renderer, scene, BURGERS, NOMES, current: () => current };

const params = new URLSearchParams(location.search);
const id = params.get('b') ?? 'x-bacon';
show(id);
size(540, 720);
frameCamera(0.3);
draw(0.6);

document.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => {
  show(b.dataset.b); size(540, 720); frameCamera(0.3); draw(0.6);
}));
document.getElementById('gerar').addEventListener('click', async () => {
  try { for (const k of Object.keys(BURGERS)) await gerar(k); log('\nTUDO PRONTO'); }
  catch (e) { log('ERRO: ' + e.message); }
});
let spin = 0;
document.getElementById('girar').addEventListener('click', () => {
  const tick = () => { spin += 0.02; draw(spin); requestAnimationFrame(tick); };
  tick();
});
