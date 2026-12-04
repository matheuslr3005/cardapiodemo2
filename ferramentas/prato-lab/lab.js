// Prato Lab: monta pratos de restaurante em 3D (procedural, estilizado), exporta o GLB para a realidade aumentada
// e renderiza a capa e o vídeo giratório no estilo "restaurante premium": porcelana com filete dourado,
// fundo claro (água-marinha), pedestal marfim com aro dourado, luz lateral suave.
// Mesmo fluxo do burger-lab: servir o projeto + `node ferramentas/receptor.js` e, no console, `await lab.gerar('id')`.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const RECEPTOR = 'http://127.0.0.1:5199/salvar';
const PASTA = 'restaurantes/maison-aurea';

// ---------- aleatório e ruído com semente (o mesmo prato sai igual toda vez) ----------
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
const finish = (geo) => { geo.deleteAttribute('uv'); geo.computeVertexNormals(); return geo; };
const lin = (v) => Math.pow(Math.min(1, Math.max(0, v)), 2.2); // cores em sRGB; o glTF guarda linear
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
const mesh = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; return m; };
const place = (obj, x, y, z, ry = 0) => { obj.position.set(x, y, z); obj.rotation.y = ry; return obj; };
const lathe = (pts, seg = 72) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0004), y)), seg);
// todas as peças a juntar precisam dos mesmos atributos e todas indexadas
const prep = (geo) => { geo.deleteAttribute('uv'); return geo; };
const merge = (parts) => finish(mergeGeometries(parts.map(prep), false));
// formas extrudadas (cogumelo, folha) saem sem índice: reindexa para suavizar e poder juntar
const indexed = (geo) => { geo.deleteAttribute('uv'); geo.deleteAttribute('normal'); return mergeVertices(geo, 1e-5); };

// disco fino com borda irregular, torneado em anéis (a cor varia ao longo da superfície sem o "leque" dos cilindros)
const disco = (rad, esp, { seed = 0, borda = 0.1, seg = 44, aneis = 8 } = {}) => {
  const g = lathe(refine([[0, 0], [rad, 0], [rad * 1.01, esp * 0.5], [rad, esp], [0, esp]], aneis), seg);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = 1 + borda * (noise(Math.cos(a) * 3 + seed, Math.sin(a) * 3, seed, seed) - 0.5) * 2;
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  return finish(g);
};

// matriz de uma peça: posição, rotação e escala aplicadas direto na geometria
const put = (geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = [1, 1, 1] } = {}) => {
  geo.scale(...s); geo.rotateX(rx); geo.rotateZ(rz); geo.rotateY(ry); geo.translate(x, y, z);
  return geo;
};

// ---------- peças de uso geral ----------
const PRATO_Y = 0.0085; // altura do fundo do prato, onde a comida pousa

// prato de porcelana com filete dourado
const prato = ({ R = 0.135, fundo = 0.0085, seed = 1 } = {}) => {
  const rf = R * 0.44;
  const pts = [
    [0, 0], [rf, 0], [rf + 0.004, 0.0028], [R * 0.78, 0.0075], [R * 0.95, 0.0138], [R, 0.0168], [R * 0.992, 0.0188],
    [R * 0.84, 0.0172], [R * 0.7, 0.0118], [R * 0.56, fundo + 0.0012], [R * 0.4, fundo], [0, fundo]
  ];
  const g = finish(lathe(pts, 96));
  paint(g, (x, y, z, nx, ny) => {
    const r = Math.hypot(x, z) / R;
    let c = mix(hex(0xf7f3ec), hex(0xe7e0d5), smooth(0.0, 0.5, 1 - r) * 0.35 + 0.15 * noise(x * 30, y * 30, z * 30, seed));
    if (ny > 0.2 && r > 0.935) c = hex(0xc9a45c);         // filete dourado na borda
    if (ny > 0.55 && r > 0.905 && r < 0.915) c = hex(0xc9a45c); // fio fino mais para dentro
    return c;
  });
  return mesh(g, material(0.22), 'prato');
};

// folhinha / broto: elipsoide achatado e curvado
const folha = ({ L = 0.012, W = 0.005, seed = 1, tom = 0x5fa83a, tom2 = 0xa8d66a }) => {
  const g = new THREE.SphereGeometry(1, 10, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, p.getY(i) * 0.12 + 0.18 * x * x);   // curva da folha
    p.setZ(i, z * (1 - 0.45 * Math.abs(x)));       // ponta afilada
  }
  g.scale(L, L, W);
  finish(g);
  paint(g, (x, y, z) => mix(hex(tom), hex(tom2), smooth(-L, L, x) * 0.6 + 0.3 * noise(x * 300, y * 300, z * 300, seed)));
  return g;
};

// broto com caule fino e duas folhas
const broto = ({ x, y, z, seed, alt = 0.016, tom }) => {
  const r = rng(seed);
  const partes = [];
  const caule = new THREE.CylinderGeometry(0.0006, 0.0008, alt, 5, 1);
  caule.translate(0, alt / 2, 0);
  paint(caule, () => hex(0x8fc25a));
  partes.push(put(caule, { rz: (r() - 0.5) * 0.5, ry: r() * 6.28, x, y, z }));
  for (let k = 0; k < 2; k++) {
    const f = folha({ L: 0.0085, W: 0.0035, seed: seed + k, tom });
    partes.push(put(f, { x: 0.004 * (k ? 1 : -1), y: alt * 0.95, z: 0.001, rz: (k ? -1 : 1) * (0.3 + r() * 0.4), ry: r() * 6.28 }));
    partes[partes.length - 1].translate(x, y, z);
  }
  return partes;
};

const microverdes = (pontos, seed, tom) => {
  const partes = pontos.flatMap(([x, y, z], i) => broto({ x, y, z, seed: seed + i * 3, tom }));
  return mesh(merge(partes), material(0.5), 'brotos');
};

// mancha de molho: disco irregular e brilhante
const molho = ({ R = 0.04, seed = 1, esticar = 1, h = 0.0022, tom = 0x3a0a10, tom2 = 0x6a1a22, rough = 0.1, alt = 0.9 }) => {
  const g = new THREE.SphereGeometry(1, 56, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.2 * (noise(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, seed, seed) - 0.5) * 2 + 0.05 * Math.sin(a * 5 + seed);
    p.setXYZ(i, x * k * R * esticar, p.getY(i) * h, z * k * R);
  }
  finish(g);
  paint(g, (x, y, z) => mix(hex(tom), hex(tom2), 0.6 * noise(x * 120, y * 120, z * 120, seed) + smooth(0.3, 1, y / h) * 0.35));
  return mesh(g, material(rough), 'molho');
};

// ---------- cena de estúdio ----------
const OURO = 0xc8a45c;

const refine = (pts, n = 6) => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < n; k++) out.push([lerp(pts[i][0], pts[i + 1][0], k / n), lerp(pts[i][1], pts[i + 1][1], k / n)]);
  }
  out.push(pts.at(-1));
  return out;
};

// flor comestível: cinco pétalas e miolo
const flor = ({ x, y, z, r = 0.007, tom = 0x8a52b8, tom2 = 0xc79be0, miolo = 0xffd34a, seed = 1 }) => {
  const partes = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + seed;
    const p = new THREE.SphereGeometry(1, 12, 8);
    p.scale(r, r * 0.16, r * 0.62);
    p.translate(r * 0.95, 0, 0);
    p.rotateZ(0.18);
    p.rotateY(-a);
    paint(finish(p), (px, py, pz) => mix(hex(tom), hex(tom2), smooth(0, r * 2, Math.hypot(px, pz)) * 0.8));
    partes.push(p);
  }
  const c = new THREE.SphereGeometry(r * 0.32, 10, 8);
  c.translate(0, r * 0.1, 0);
  paint(finish(c), () => hex(miolo));
  partes.push(c);
  return partes.map((p) => p.translate(x, y, z));
};

// framboesa: esfera "em gomos" (ruído de alta frequência)
const framboesa = ({ R = 0.0085, seed = 1 }) => {
  const g = new THREE.SphereGeometry(R, 22, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.16 * (noise(x * 700, y * 700, z * 700, seed) - 0.5);
    p.setXYZ(i, x * k, y * k * 0.96, z * k);
  }
  finish(g);
  paint(g, (x, y, z) => mix(hex(0x9c0f2a), hex(0xd8304c), noise(x * 600, y * 600, z * 600, seed + 4) * 0.9 + 0.1 * smooth(-R, R, y)));
  return g;
};

const gota = ({ x, y, z, R = 0.004, seed = 1, tom = 0xe8c04a }) => {
  const g = new THREE.SphereGeometry(R, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, 0.34, 1);
  g.translate(x, y, z);
  paint(finish(g), () => hex(tom));
  return g;
};

const lasca = ({ x, y, z, ry = 0, rz = 0.2, L = 0.014, W = 0.007, tom = 0xf0dfa8, tom2 = 0xf8efcf, seed = 1 }) => {
  const g = folha({ L, W, seed, tom, tom2 });
  return put(g, { x, y, z, ry, rz });
};

// folha de ouro comestível: material metálico, peça à parte (não usa cor por vértice)
const OURO_MAT = () => new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 1, roughness: 0.28, side: THREE.DoubleSide });
const ouroFlocos = (pontos, seed = 1) => {
  const r = rng(seed), partes = [];
  pontos.forEach(([x, y, z]) => {
    const g = new THREE.CircleGeometry(0.0032 + r() * 0.0025, 5 + Math.floor(r() * 2));
    g.rotateX(-Math.PI / 2 + (r() - 0.5) * 0.5);
    g.rotateY(r() * 6.28);
    g.translate(x, y, z);
    partes.push(g);
  });
  const m = new THREE.Mesh(mergeGeometries(partes.map((p) => { p.deleteAttribute('uv'); return p; }), false), OURO_MAT());
  m.name = 'folha-de-ouro'; m.castShadow = false;
  return m;
};

// ================= os pratos =================
const PRATOS = {};

// ---------- Entradas ----------
PRATOS['carpaccio-wagyu'] = (g) => {
  const R = 0.122, Y = PRATO_Y, r = rng(12);
  g.add(prato({ R, seed: 2 }));

  // fatias finas, marmorizadas, sobrepostas em dois anéis
  const fatias = [];
  const fatia = (x, z, rad, n, yy) => {
    const c = disco(rad, 0.0016, { seed: n, borda: 0.07, seg: 56, aneis: 14 });
    c.scale(1.1, 1, 1);
    paint(c, (px, py, pz, nx, ny) => {
      const veio = smooth(0.62, 0.7, noise(px * 150 + n, 0, pz * 150, n)) * 0.7 + smooth(0.86, 0.95, Math.sin((px + pz * 0.6) * 300 + noise(px * 40, 0, pz * 40, n) * 8) * 0.5 + 0.5) * 0.3;
      let col = mix(hex(0x8e1826), hex(0xb42e3a), noise(px * 40, 0, pz * 40, n + 7));
      col = mix(col, hex(0xe9c4ba), veio * 0.8);
      const edge = smooth(0.8, 1.05, Math.hypot(px / 1.1, pz) / rad);
      return mix(col, hex(0x7a1522), edge * 0.55);
    });
    return put(c, { x, z, y: yy, ry: r() * 6.28 });
  };
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.2; fatias.push(fatia(0.058 * Math.cos(a), 0.058 * Math.sin(a), 0.036, i, Y + 0.0008 + (i % 2) * 0.0009)); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.7; fatias.push(fatia(0.027 * Math.cos(a), 0.027 * Math.sin(a), 0.032, 30 + i, Y + 0.0026 + (i % 2) * 0.0009)); }
  fatias.push(fatia(0, 0, 0.03, 50, Y + 0.0046));
  g.add(mesh(merge(fatias), material(0.28), 'carpaccio'));

  // rúcula, lascas de parmesão, alcaparras
  const verdes = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = 0.012 + r() * 0.05;
    verdes.push(put(folha({ L: 0.02, W: 0.0085, seed: 60 + i, tom: 0x2f6e1c, tom2: 0x7db63e }), { x: d * Math.cos(a), y: Y + 0.0078 + r() * 0.004, z: d * Math.sin(a), ry: r() * 6.28, rz: (r() - 0.5) * 0.5 }));
  }
  g.add(mesh(merge(verdes), material(0.45, { side: THREE.DoubleSide }), 'rucula'));

  const queijo = [];
  for (let i = 0; i < 8; i++) {
    const a = r() * Math.PI * 2, d = 0.01 + r() * 0.05;
    queijo.push(lasca({ x: d * Math.cos(a), y: Y + 0.0095 + r() * 0.004, z: d * Math.sin(a), ry: r() * 6.28, rz: 0.15 + r() * 0.3, seed: 90 + i }));
  }
  g.add(mesh(merge(queijo), material(0.5, { side: THREE.DoubleSide }), 'parmesao'));

  const alcaparras = [];
  for (let i = 0; i < 8; i++) {
    const a = r() * Math.PI * 2, d = 0.015 + r() * 0.05;
    const s = new THREE.SphereGeometry(0.0034, 12, 9);
    s.scale(1, 0.9, 1); s.translate(d * Math.cos(a), Y + 0.007, d * Math.sin(a));
    paint(finish(s), (x, y, z) => mix(hex(0x5e6e26), hex(0x8fa23c), noise(x * 500, y * 500, z * 500, 3)));
    alcaparras.push(s);
  }
  g.add(mesh(merge(alcaparras), material(0.35), 'alcaparras'));

  // azeite em gotas ao redor
  const gotas = [];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.3; const d = 0.085 + r() * 0.012; gotas.push(gota({ x: d * Math.cos(a), y: Y, z: d * Math.sin(a), R: 0.0032 + r() * 0.0028 })); }
  g.add(mesh(merge(gotas), material(0.04), 'azeite'));
  const pimenta = [];
  for (let i = 0; i < 44; i++) { const a = r() * 6.28, d = r() * 0.05; const s = new THREE.SphereGeometry(0.00075, 5, 4); s.translate(d * Math.cos(a), Y + 0.0105 + r() * 0.003, d * Math.sin(a)); paint(s, () => hex(0x1a1411)); pimenta.push(s); }
  g.add(mesh(merge(pimenta), material(0.7), 'pimenta'));

  const flores = [...flor({ x: 0.034, y: Y + 0.0105, z: -0.03, r: 0.0085, seed: 1 }), ...flor({ x: -0.024, y: Y + 0.0105, z: 0.03, r: 0.0075, tom: 0xf2c04a, tom2: 0xfbe39a, miolo: 0xd9822b, seed: 3 })];
  g.add(mesh(merge(flores), material(0.5, { side: THREE.DoubleSide }), 'flores'));
  return { width: R * 2, height: 0.03, cam: { elev: 0.78 } };
};

PRATOS['vieiras-couve-flor'] = (g) => {
  const R = 0.108, Y = PRATO_Y, r = rng(21);
  g.add(prato({ R, seed: 5 }));

  // purê de couve-flor: duas pinceladas largas
  g.add(place(molho({ R: 0.05, seed: 4, esticar: 1.45, h: 0.0048, tom: 0xf2e6c8, tom2: 0xfbf3df, rough: 0.35 }), 0.004, Y, 0.012, 0.25));
  g.add(place(molho({ R: 0.026, seed: 8, esticar: 1.2, h: 0.003, tom: 0xf2e6c8, tom2: 0xfbf3df, rough: 0.35 }), -0.045, Y, -0.042, 1.1));

  // três vieiras seladas
  const vieira = ({ R: rr = 0.027, H = 0.025, seed }) => {
    const pts = refine([[0, 0], [rr * 0.94, 0], [rr, 0.0035], [rr * 1.04, H * 0.45], [rr * 1.0, H * 0.88], [rr * 0.86, H * 1.0], [rr * 0.5, H * 1.012], [0, H * 1.012]], 5);
    const gg = lathe(pts, 56);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.045 * (noise(Math.cos(a) * 2 + seed, Math.sin(a) * 2, y * 30, seed) - 0.5);
      p.setXYZ(i, x * k, y + 0.0006 * (noise(x * 180, 0, z * 180, seed) - 0.5), z * k);
    }
    finish(gg);
    paint(gg, (x, y, z, nx, ny) => {
      const top = smooth(0.55, 0.9, ny), base = smooth(0.0, 0.0045, 0.0045 - y);
      const lado = mix(hex(0xf4e7cf), hex(0xe9d3ad), noise(x * 90, y * 90, z * 90, seed));
      const dourado = mix(hex(0xc9893a), hex(0x8a5017), smooth(0.35, 0.8, noise(x * 140, 0, z * 140, seed + 2)) + 0.25 * (1 - Math.hypot(x, z) / rr));
      return mix(mix(lado, dourado, top), hex(0x9a6425), base);
    });
    return mesh(gg, material(0.38), 'vieira');
  };
  [[-0.034, 0.02, 0.3], [0.03, 0.03, 1.2], [0.004, -0.036, 2.2]].forEach(([x, z, a], i) => g.add(place(vieira({ seed: 70 + i }), x, Y + 0.004, z, a)));

  // crocante de avelã e óleo de ervas
  const migalhas = [];
  for (let i = 0; i < 34; i++) {
    const a = r() * 6.28, d = 0.02 + r() * 0.07;
    const b = new THREE.BoxGeometry(0.0034 + r() * 0.003, 0.0026, 0.0034 + r() * 0.003, 1, 1, 1);
    b.rotateY(r() * 6.28);
    b.translate(d * Math.cos(a), Y + 0.002, d * Math.sin(a));
    paint(finish(b), (x, y, z) => mix(hex(0xa87848), hex(0x6f4a22), noise(x * 800, y * 800, z * 800, i)));
    migalhas.push(b);
  }
  g.add(mesh(merge(migalhas), material(0.7), 'avela'));
  const verde = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28 + 0.5; const d = 0.07 + r() * 0.014; verde.push(gota({ x: d * Math.cos(a), y: Y, z: d * Math.sin(a), R: 0.0028 + r() * 0.0032, tom: 0x78a82c })); }
  g.add(mesh(merge(verde), material(0.05), 'oleo-de-ervas'));

  const pontos = [[-0.034, Y + 0.03, 0.02], [0.03, Y + 0.03, 0.03], [0.004, Y + 0.03, -0.036], [-0.012, Y + 0.0036, 0.05], [0.05, Y + 0.0036, -0.012]];
  g.add(microverdes(pontos.map(([x, y, z]) => [x, y, z]), 400, 0x4f9a2a));
  g.add(mesh(merge([...flor({ x: 0.052, y: Y + 0.006, z: 0.03, r: 0.0085, seed: 2 }), ...flor({ x: -0.056, y: Y + 0.005, z: -0.01, r: 0.007, seed: 5, tom: 0xf2c04a, tom2: 0xfbe39a, miolo: 0xd9822b })]), material(0.5, { side: THREE.DoubleSide }), 'flores'));
  g.add(ouroFlocos([[-0.036, Y + 0.0305, 0.022], [0.028, Y + 0.0305, 0.03]], 3));
  return { width: R * 2, height: 0.045, cam: { elev: 0.78 } };
};

// ---------- Pratos principais ----------
PRATOS['file-mignon-trufado'] = (g) => {
  const R = 0.138, Y = PRATO_Y, r = rng(33);
  g.add(prato({ R, seed: 7 }));

  // molho de vinho tinto: poça larga e um risco até a borda
  g.add(place(molho({ R: 0.058, seed: 3, esticar: 1.3, h: 0.0032, tom: 0x32070d, tom2: 0x6e1a24, rough: 0.07 }), -0.014, Y, 0.016, 0.35));
  g.add(place(molho({ R: 0.012, seed: 9, esticar: 3.4, h: 0.0022, tom: 0x32070d, tom2: 0x6e1a24, rough: 0.07 }), -0.07, Y, 0.045, 0.9));

  // medalhão selado com marcas de grelha
  const medalhao = ({ R: rr = 0.043, H = 0.055, seed = 5 }) => {
    const pts = refine([[0, 0], [rr * 0.9, 0], [rr * 0.99, 0.004], [rr * 1.045, H * 0.42], [rr * 1.0, H * 0.88], [rr * 0.9, H * 0.985], [rr * 0.55, H * 1.006], [0, H * 1.006]], 7);
    const gg = lathe(pts, 84);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), rad = Math.hypot(x, z);
      const k = 1 + 0.035 * (noise(Math.cos(a) * 2.5 + seed, Math.sin(a) * 2.5, y * 25, seed) - 0.5) + 0.012 * (noise(x * 140, y * 140, z * 140, seed + 1) - 0.5);
      p.setXYZ(i, x * k, y + 0.0011 * (noise(x * 150, y * 150, z * 150, seed + 2) - 0.5) * (rad > 0.001 ? 1 : 0), z * k);
    }
    finish(gg);
    paint(gg, (x, y, z, nx, ny) => {
      const n1 = noise(x * 130, y * 130, z * 130, seed + 4), n2 = noise(x * 36, y * 36, z * 36, seed + 6);
      let c = mix(hex(0x5a2d17), hex(0x3a1c0d), n2);
      c = mix(c, hex(0x1e0e06), smooth(0.5, 0.9, n1) * 0.6);
      if (ny > 0.6) { // marcas da grelha na face de cima
        const faixa = Math.abs(Math.sin((x * 0.8 + z * 0.6) * 230));
        c = mix(c, hex(0x0f0603), smooth(0.82, 0.97, faixa) * 0.8);
      }
      if (ny < 0.5) c = mix(c, hex(0x9a5a30), smooth(0.35, 0.55, y / H) * 0.25 * (1 - smooth(0.7, 0.95, y / H)));
      return c;
    });
    return mesh(gg, material(0.62), 'medalhao');
  };
  g.add(place(medalhao({ seed: 6 }), -0.022, Y + 0.004, 0.004, 0.4));

  // lâminas de trufa negra sobre o bife
  const lamina = ({ x, y, z, rad, seed }) => {
    const c = disco(rad, 0.0017, { seed, borda: 0.12, seg: 40, aneis: 12 });
    paint(c, (px, py, pz) => mix(hex(0x15110e), hex(0x8a8274), smooth(0.7, 0.82, noise(px * 330 + seed, 0, pz * 330, seed)) * 0.55));
    return put(c, { x, y, z, ry: seed, rz: (seed % 3 - 1) * 0.08 });
  };
  const topY = Y + 0.004 + 0.055 * 1.006;
  g.add(mesh(merge([lamina({ x: -0.03, y: topY, z: 0.006, rad: 0.0125, seed: 1 }), lamina({ x: -0.014, y: topY + 0.0012, z: -0.008, rad: 0.0105, seed: 2 }), lamina({ x: -0.022, y: topY + 0.0012, z: 0.014, rad: 0.009, seed: 3 })]), material(0.5), 'trufa'));

  // purê trufado em quenelle, com pontinhos de trufa
  const quenelle = new THREE.SphereGeometry(1, 40, 28);
  { const p = quenelle.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.05 * Math.sin(z * 6) * (y > 0 ? 1 : 0); p.setXYZ(i, x * 0.046 * k, y * 0.027, z * 0.027 * k); }
    quenelle.rotateY(-0.55); quenelle.translate(0.062, Y + 0.0085, 0.006); finish(quenelle);
    paint(quenelle, (x, y, z) => { const n = noise(x * 400, y * 400, z * 400, 4); return n > 0.86 ? hex(0x1a1410) : mix(hex(0xf2e2b0), hex(0xe3cd88), noise(x * 60, y * 60, z * 60, 2) * 0.8); }); }
  g.add(mesh(quenelle, material(0.42), 'pure'));

  // espargos
  const espargo = ({ L = 0.085, seed }) => {
    const partes = [];
    const hastePts = refine([[0.0046, 0], [0.0042, L * 0.5], [0.0036, L * 0.86], [0.0032, L * 0.93]], 8);
    const haste = lathe(hastePts, 14); haste.rotateZ(-Math.PI / 2); // deitado ao longo de x (0 → L)
    paint(finish(haste), (x) => mix(mix(hex(0xd4e1a4), hex(0x5f9a2e), smooth(0, L * 0.35, x)), hex(0x3f7a22), smooth(L * 0.6, L, x) * 0.6));
    const ponta = new THREE.SphereGeometry(0.0034, 12, 9); ponta.scale(2.1, 1, 1); ponta.translate(L * 0.95, 0, 0);
    paint(finish(ponta), (x, y, z) => mix(hex(0x4a7a2a), hex(0x6b4d73), noise(x * 300, y * 300, z * 300, seed) * 0.8));
    partes.push(haste, ponta);
    return merge(partes);
  };
  [[-0.09, -0.058, 0.1], [-0.088, -0.07, 0.06], [-0.092, -0.082, 0.12], [-0.085, -0.094, 0.07]].forEach(([x, z, a], i) => {
    const gg = espargo({ seed: i + 40 }); gg.rotateY(-0.1 + i * 0.04); gg.translate(x + (i % 2) * 0.01, Y + 0.0048, z);
    g.add(mesh(gg, material(0.5), 'espargo'));
  });

  // batatas noisette
  const noisettes = [];
  [[0.04, 0.062], [0.066, 0.055], [0.052, 0.082], [0.088, 0.036]].forEach(([x, z], i) => {
    const s = new THREE.SphereGeometry(0.0105, 22, 16); s.scale(1, 0.88, 1);
    const p = s.attributes.position;
    for (let k = 0; k < p.count; k++) { const q = 1 + 0.07 * (noise(p.getX(k) * 160, p.getY(k) * 160, p.getZ(k) * 160, i) - 0.5); p.setXYZ(k, p.getX(k) * q, p.getY(k) * q, p.getZ(k) * q); }
    s.translate(x, Y + 0.009, z); finish(s);
    paint(s, (px, py, pz) => mix(mix(hex(0xe6b34c), hex(0xb9731f), noise(px * 200, py * 200, pz * 200, i)), hex(0x7a4512), smooth(0.65, 0.9, noise(px * 400, py * 400, pz * 400, i + 9)) * 0.55));
    noisettes.push(s);
  });
  g.add(mesh(merge(noisettes), material(0.55), 'batatas'));

  // alecrim
  const alecrim = [];
  const cab = new THREE.CylinderGeometry(0.0006, 0.0008, 0.06, 5, 1); cab.rotateZ(Math.PI / 2); paint(cab, () => hex(0x6b5a3a)); alecrim.push(cab);
  for (let i = 0; i < 26; i++) { const n = new THREE.CapsuleGeometry(0.00055, 0.0085, 2, 5); n.rotateZ(Math.PI / 2 + ((i % 2) ? 0.7 : -0.7)); n.translate(-0.028 + i * 0.0023, ((i % 2) ? 1 : -1) * 0.0018, ((i % 2) ? 0.003 : -0.003)); paint(n, () => mix(hex(0x2f5a2a), hex(0x55803a), (i % 5) / 5)); alecrim.push(n); }
  { const m = mesh(merge(alecrim), material(0.6), 'alecrim'); m.position.set(-0.022, topY + 0.0035, 0.002); m.rotation.set(0.1, 0.55, -0.2); g.add(m); }
  g.add(ouroFlocos([[-0.04, topY + 0.0025, 0.004]], 7));
  return { width: R * 2, height: 0.075, cam: { elev: 0.74 } };
};

PRATOS['risoto-cogumelos-trufa'] = (g) => {
  const R = 0.142, Y = PRATO_Y, r = rng(44);
  g.add(prato({ R, seed: 9 }));

  // monte cremoso de risoto
  const pts = refine([[0, 0], [0.058, 0], [0.0625, 0.005], [0.059, 0.016], [0.048, 0.028], [0.03, 0.037], [0.013, 0.0405], [0, 0.041]], 8);
  const mound = lathe(pts, 96);
  { const p = mound.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.06 * (noise(Math.cos(a) * 2 + 3, Math.sin(a) * 2, y * 40, 5) - 0.5) + 0.02 * (noise(x * 260, y * 260, z * 260, 8) - 0.5);
      p.setXYZ(i, x * k, y + 0.0016 * (noise(x * 300, y * 300, z * 300, 6) - 0.5), z * k); }
    finish(mound);
    paint(mound, (x, y, z) => {
      const grao = noise(x * 520, y * 520, z * 520, 3), cog = smooth(0.78, 0.84, noise(x * 140, y * 140, z * 140, 12));
      let c = mix(hex(0xf3e6bd), hex(0xe2cb8c), grao * 0.7 + 0.2 * noise(x * 40, y * 40, z * 40, 2));
      return mix(c, hex(0x9c7240), cog * 0.8);
    }); }
  g.add(place(mesh(mound, material(0.34), 'risoto'), 0, Y, 0));

  // cogumelos fatiados (corte vertical, cogumelo-de-paris)
  const cogumelo = (seed, esc = 1) => {
    const s = new THREE.Shape();
    s.moveTo(-0.0045, 0); s.lineTo(-0.005, 0.011); s.quadraticCurveTo(-0.024, 0.0125, -0.027, 0.025);
    s.quadraticCurveTo(-0.018, 0.042, 0, 0.043); s.quadraticCurveTo(0.018, 0.042, 0.027, 0.025);
    s.quadraticCurveTo(0.024, 0.0125, 0.005, 0.011); s.lineTo(0.0045, 0); s.closePath();
    const e = new THREE.ExtrudeGeometry(s, { depth: 0.0032, bevelEnabled: false, curveSegments: 12 });
    e.translate(0, 0, -0.0016); e.scale(0.62 * esc, 0.62 * esc, 1);
    const gg = indexed(e); finish(gg);
    paint(gg, (x, y, z, nx, ny, nz) => {
      if (Math.abs(nz) > 0.6) return mix(hex(0xece0c6), hex(0xd2bb92), smooth(0.004, 0.026, y) * 0.5 + 0.2 * noise(x * 200, y * 200, z * 200, seed));
      return mix(hex(0xa77d4e), hex(0x7a5530), noise(x * 150, y * 150, z * 150, seed));
    });
    return gg;
  };
  const cogs = [];
  [[-0.026, 0.012, 0.2], [0.012, -0.022, 1.3], [0.034, 0.014, 2.4], [-0.01, 0.034, 3.4], [0.0, 0.0, 0.7], [0.052, -0.02, 4.4], [-0.052, -0.006, 5.2], [0.02, 0.048, 0.9], [-0.04, -0.034, 2.9], [0.038, -0.04, 3.9]].forEach(([x, z, a], i) => {
    const c = cogumelo(i, 0.95 + (i % 3) * 0.08);
    const dist = Math.hypot(x, z);
    const alto = 0.041 - dist * 0.32;
    cogs.push(put(c, { rx: -Math.PI / 2 + 0.55 - (i % 2) * 0.2, ry: a, x, z, y: Y + Math.max(0.006, alto) }));
  });
  g.add(mesh(merge(cogs), material(0.45), 'cogumelos'));

  // trufa negra laminada, parmesão e cebolinha
  const trufas = [];
  for (let i = 0; i < 8; i++) {
    const a = r() * 6.28, d = 0.006 + r() * 0.036;
    const c = disco(0.0082 + r() * 0.004, 0.0016, { seed: i, borda: 0.12, seg: 32, aneis: 10 });
    paint(c, (x, y, z) => mix(hex(0x15110e), hex(0x8a8274), smooth(0.7, 0.82, noise(x * 330 + i, 0, z * 330, i)) * 0.55));
    trufas.push(put(c, { x: d * Math.cos(a), z: d * Math.sin(a), y: Y + 0.0405 - d * 0.42 + 0.002 + r() * 0.002, ry: r() * 6.28, rz: (r() - 0.5) * 0.4 }));
  }
  g.add(mesh(merge(trufas), material(0.5), 'trufa'));
  const queijo = [];
  for (let i = 0; i < 6; i++) { const a = r() * 6.28, d = 0.008 + r() * 0.04; queijo.push(lasca({ x: d * Math.cos(a), y: Y + 0.0435 - d * 0.4, z: d * Math.sin(a), ry: r() * 6.28, rz: 0.2 + r() * 0.4, L: 0.013, seed: 20 + i })); }
  g.add(mesh(merge(queijo), material(0.5, { side: THREE.DoubleSide }), 'parmesao'));
  const cebolinha = [];
  for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = r() * 0.052; const c = new THREE.CylinderGeometry(0.0011, 0.0011, 0.0048, 7, 1); c.rotateZ(Math.PI / 2); c.rotateY(r() * 6.28); c.translate(d * Math.cos(a), Y + 0.0405 - d * 0.42 + 0.002, d * Math.sin(a)); paint(c, () => mix(hex(0x4f8f2a), hex(0x8cc04a), r())); cebolinha.push(c); }
  g.add(mesh(merge(cebolinha), material(0.5), 'cebolinha'));
  // azeite trufado ao redor
  const gotas = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28 + 0.3; const d = 0.088 + r() * 0.012; gotas.push(gota({ x: d * Math.cos(a), y: Y + 0.0006, z: d * Math.sin(a), R: 0.003 + r() * 0.0028, tom: 0x6a8a24 })); }
  g.add(mesh(merge(gotas), material(0.05), 'azeite'));
  g.add(mesh(merge([...flor({ x: 0.014, y: Y + 0.0455, z: 0.006, r: 0.0085, seed: 4 })]), material(0.5, { side: THREE.DoubleSide }), 'flor'));
  return { width: R * 2, height: 0.065, cam: { elev: 0.78 } };
};

PRATOS['ravioli-ricota-brown-butter'] = (g) => {
  const R = 0.128, Y = PRATO_Y, r = rng(55);
  g.add(prato({ R, seed: 11 }));
  g.add(place(molho({ R: 0.062, seed: 11, esticar: 1.05, h: 0.0035, tom: 0x8a4a12, tom2: 0xd18a2a, rough: 0.08 }), 0, Y, 0, 0.4));

  // raviólis redondos com borda pregueada
  const raviolo = (seed) => {
    const pts = refine([[0, 0], [0.032, 0], [0.0365, 0.0022], [0.0378, 0.0048], [0.034, 0.0066], [0.026, 0.0098], [0.015, 0.0128], [0.006, 0.014], [0, 0.0143]], 6);
    const gg = lathe(pts, 96);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), rad = Math.hypot(x, z);
      const prega = smooth(0.026, 0.037, rad) * (1 - smooth(0.0075, 0.01, y));
      p.setXYZ(i, x * (1 + 0.035 * Math.sin(a * 26) * prega), y + 0.0009 * Math.sin(a * 26) * prega * (y > 0.002 ? 1 : 0), z * (1 + 0.035 * Math.sin(a * 26) * prega));
    }
    finish(gg);
    paint(gg, (x, y, z) => mix(mix(hex(0xf0d27a), hex(0xe0b04a), noise(x * 50, y * 50, z * 50, seed)), hex(0xc4902f), smooth(0.4, 0.8, noise(x * 300, y * 300, z * 300, seed + 3)) * 0.3));
    return mesh(gg, material(0.42), 'raviolo');
  };
  [[-0.04, -0.016, 0.3, 0.0], [0.014, -0.044, 1.2, 0.0], [0.044, 0.01, 2.0, 0.0], [-0.012, 0.036, 2.8, 0.0], [0.0, -0.002, 0.7, 0.012]].forEach(([x, z, a, up], i) => g.add(place(raviolo(60 + i), x, Y + 0.0028 + up, z, a)));

  // sálvia crocante, avelãs e parmesão
  const salvia = [];
  [[-0.03, -0.03, 0.4], [0.038, 0.034, 2.1], [0.0, 0.058, 4.2], [0.012, -0.002, 1.1]].forEach(([x, z, a], i) => salvia.push(put(folha({ L: 0.0155, W: 0.0092, seed: 80 + i, tom: 0x6d8250, tom2: 0xa3b27a }), { x, z, y: Y + (i === 3 ? 0.0205 : 0.0125), ry: a, rz: (i === 3 ? 0.25 : 0.12) })));
  g.add(mesh(merge(salvia), material(0.55, { side: THREE.DoubleSide }), 'salvia'));
  const avelas = [];
  for (let i = 0; i < 22; i++) { const a = r() * 6.28, d = 0.03 + r() * 0.07; const s = new THREE.SphereGeometry(0.0028 + r() * 0.0016, 9, 7); s.translate(d * Math.cos(a), Y + 0.003, d * Math.sin(a)); paint(finish(s), () => mix(hex(0xb2843f), hex(0x74491c), r())); avelas.push(s); }
  g.add(mesh(merge(avelas), material(0.6), 'avelas'));
  const queijo = [];
  for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = 0.015 + r() * 0.05; queijo.push(lasca({ x: d * Math.cos(a), y: Y + 0.016 + r() * 0.006, z: d * Math.sin(a), ry: r() * 6.28, rz: 0.2 + r() * 0.3, seed: 120 + i })); }
  g.add(mesh(merge(queijo), material(0.5, { side: THREE.DoubleSide }), 'parmesao'));
  const pimenta = [];
  for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = r() * 0.05; const s = new THREE.SphereGeometry(0.0007, 5, 4); s.translate(d * Math.cos(a), Y + 0.016 + r() * 0.004, d * Math.sin(a)); paint(s, () => hex(0x1a1411)); pimenta.push(s); }
  g.add(mesh(merge(pimenta), material(0.7), 'pimenta'));
  return { width: R * 2, height: 0.04, cam: { elev: 0.8 } };
};

// ---------- Sobremesas ----------
PRATOS['petit-gateau-baunilha'] = (g) => {
  const R = 0.126, Y = PRATO_Y, r = rng(66);
  g.add(prato({ R, seed: 13 }));
  // calda de chocolate e coulis de framboesa no prato
  g.add(place(molho({ R: 0.05, seed: 6, esticar: 1.1, h: 0.003, tom: 0x1c0a05, tom2: 0x4a2012, rough: 0.07 }), -0.01, Y, -0.004, 0.5));
  const coulis = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + 0.4; const d = 0.082 + 0.01 * (i % 2); coulis.push(gota({ x: d * Math.cos(a), y: Y, z: d * Math.sin(a), R: 0.0042 + 0.0016 * (i % 3), tom: 0xa80f2c })); }
  g.add(mesh(merge(coulis), material(0.05), 'coulis'));

  // bolinho com a casca rachada e o chocolate escorrendo
  const pts = refine([[0, 0], [0.037, 0], [0.0405, 0.004], [0.0425, 0.02], [0.0405, 0.036], [0.034, 0.0455], [0.02, 0.0505], [0, 0.0515]], 7);
  const bolo = lathe(pts, 88);
  { const p = bolo.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.04 * (noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2, y * 30, 3) - 0.5) + 0.02 * (noise(x * 160, y * 160, z * 160, 9) - 0.5);
      p.setXYZ(i, x * k, y + 0.0013 * (noise(x * 180, y * 180, z * 180, 4) - 0.5), z * k); }
    finish(bolo);
    paint(bolo, (x, y, z, nx, ny) => {
      const crosta = mix(hex(0x4a2410), hex(0x2c140a), noise(x * 110, y * 110, z * 110, 5));
      const rachado = smooth(0.8, 0.9, noise(x * 220, y * 90, z * 220, 21));
      let c = mix(crosta, hex(0x1b0b05), rachado * 0.7);
      c = mix(c, hex(0x6b3a1c), smooth(0.84, 0.92, noise(x * 70, y * 70, z * 70, 31)) * 0.35); // brilho de açúcar
      return c;
    }); }
  g.add(place(mesh(bolo, material(0.7), 'bolinho'), -0.014, Y + 0.002, 0.004, 0.3));
  // lava no topo + dois fios escorrendo
  const lava = [];
  const topo = new THREE.SphereGeometry(0.0155, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2); topo.scale(1, 0.36, 1); topo.translate(-0.014, Y + 0.002 + 0.0505, 0.004); lava.push(topo);
  [[0.7, 0.026], [2.3, 0.02]].forEach(([a, len]) => { const c = new THREE.CapsuleGeometry(0.0042, len, 4, 10); c.translate(-0.014 + 0.0405 * Math.cos(a), Y + 0.002 + 0.0425 - len / 2, 0.004 + 0.0405 * Math.sin(a)); lava.push(c); });
  lava.forEach((l) => paint(finish(l), (x, y, z) => mix(hex(0x1e0b05), hex(0x4a2010), noise(x * 220, y * 220, z * 220, 8) * 0.6)));
  g.add(mesh(merge(lava), material(0.06), 'lava'));

  // quenelle de sorvete de baunilha
  const sorvete = new THREE.SphereGeometry(1, 40, 28);
  { const p = sorvete.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.045 * Math.sin(y * 9 + z * 3); p.setXYZ(i, x * 0.03 * k, y * 0.024, z * 0.0235 * k); }
    sorvete.rotateY(-0.5); sorvete.translate(0.058, Y + 0.018, 0.026); finish(sorvete);
    paint(sorvete, (x, y, z) => { const n = noise(x * 700, y * 700, z * 700, 4); return n > 0.88 ? hex(0x2a1a0e) : mix(hex(0xfaf2dc), hex(0xeedfb8), noise(x * 50, y * 50, z * 50, 3)); }); }
  g.add(mesh(sorvete, material(0.5), 'sorvete'));

  // framboesas, hortelã e ouro
  const fr = [framboesa({ R: 0.0092, seed: 1 }).translate(0.034, Y + 0.0092, -0.036), framboesa({ R: 0.0085, seed: 2 }).translate(0.047, Y + 0.0085, -0.05), framboesa({ R: 0.008, seed: 3 }).translate(0.021, Y + 0.008, -0.046)];
  g.add(mesh(merge(fr), material(0.4), 'framboesas'));
  const hortela = [put(folha({ L: 0.011, W: 0.0075, seed: 3, tom: 0x2e7a2a, tom2: 0x66b24a }), { x: 0.058, y: Y + 0.044, z: 0.026, ry: 0.4, rz: 0.3 }), put(folha({ L: 0.0105, W: 0.0072, seed: 6, tom: 0x2e7a2a, tom2: 0x66b24a }), { x: 0.066, y: Y + 0.0425, z: 0.03, ry: 2.2, rz: -0.35 })];
  g.add(mesh(merge(hortela), material(0.5, { side: THREE.DoubleSide }), 'hortela'));
  g.add(ouroFlocos([[0.052, Y + 0.0418, 0.022], [-0.022, Y + 0.0575, 0.006], [0.036, Y + 0.0092 + 0.017, -0.036]], 4));
  // açúcar de confeiteiro em poeira no prato
  const pó = [];
  for (let i = 0; i < 90; i++) { const a = r() * 6.28, d = 0.05 + r() * 0.06; const s = new THREE.SphereGeometry(0.0006 + r() * 0.0006, 4, 3); s.translate(d * Math.cos(a), Y + 0.0006, d * Math.sin(a)); paint(s, () => hex(0xfaf6ee)); pó.push(s); }
  g.add(mesh(merge(pó), material(0.9), 'acucar'));
  return { width: R * 2, height: 0.07, cam: { elev: 0.76 } };
};

PRATOS['tarte-chocolate-flor-de-sal'] = (g) => {
  const R = 0.12, Y = PRATO_Y, r = rng(77);
  g.add(prato({ R, seed: 15 }));
  { const cg = []; [[0.074, -0.03, 0.0046], [0.086, -0.012, 0.0032], [0.07, -0.006, 0.0058], [0.083, 0.012, 0.0036], [0.064, 0.014, 0.0028]].forEach(([x, z, rr]) => cg.push(gota({ x, y: Y, z, R: rr, tom: 0x9a0c26 }))); g.add(mesh(merge(cg), material(0.05), 'coulis')); }

  // fatia de tarte: base amanteigada + ganache espelhada
  const fatiaGeo = (raio, alt, ang) => {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.absarc(0, 0, raio, -ang / 2, ang / 2, false); s.lineTo(0, 0);
    const e = new THREE.ExtrudeGeometry(s, { depth: alt, bevelEnabled: false, curveSegments: 28 });
    e.rotateX(-Math.PI / 2); // a altura vira Y
    e.deleteAttribute('uv'); e.computeVertexNormals();
    return e;
  };
  const base = fatiaGeo(0.096, 0.013, 0.7);
  paint(base, (x, y, z, nx, ny) => mix(hex(0xc58a42), hex(0x9a6228), noise(x * 140, y * 140, z * 140, 4) * 0.9 + smooth(0.0, 0.012, y) * 0.0));
  const ganache = fatiaGeo(0.092, 0.03, 0.655);
  paint(ganache, (x, y, z, nx, ny) => ny > 0.9 ? mix(hex(0x1c0b06), hex(0x35170c), noise(x * 90, y * 90, z * 90, 2) * 0.6) : mix(hex(0x2a1209), hex(0x3d1d10), noise(x * 150, y * 150, z * 150, 6)));
  const wedge = new THREE.Group();
  wedge.add(mesh(base, material(0.7), 'massa'));
  { const gm = mesh(ganache, material(0.1), 'ganache'); gm.position.y = 0.013; wedge.add(gm); }
  wedge.position.set(-0.012, Y + 0.0006, 0.05); wedge.rotation.y = Math.PI / 2 - 0.12;
  g.add(wedge);
  const topY = Y + 0.0006 + 0.043;
  // flor de sal e nibs de cacau sobre a ganache (posição já no mundo, sobre a fatia)
  const wx = -0.012, wz = 0.05, rot = Math.PI / 2 - 0.12;
  const mundo = (lx, lz) => [wx + lx * Math.cos(rot) + lz * Math.sin(rot), wz - lx * Math.sin(rot) + lz * Math.cos(rot)];
  const sal = [];
  for (let i = 0; i < 16; i++) { const lx = 0.02 + r() * 0.06, lz = (r() - 0.5) * 0.05 * (lx / 0.08); const [x, z] = mundo(lx, lz); const b = new THREE.BoxGeometry(0.0034, 0.0026, 0.0034); b.rotateY(r() * 6.28); b.rotateX(r() * 1); b.translate(x, topY + 0.001, z); paint(finish(b), () => hex(0xf7f3ea)); sal.push(b); }
  g.add(mesh(merge(sal), material(0.4), 'flor-de-sal'));
  const nibs = [];
  for (let i = 0; i < 10; i++) { const lx = 0.02 + r() * 0.04, lz = (r() - 0.5) * 0.03; const [x, z] = mundo(lx, lz); const b = new THREE.BoxGeometry(0.0028, 0.0022, 0.0028); b.rotateY(r() * 6.28); b.translate(x, topY + 0.001, z); paint(finish(b), () => hex(0x4a2a14)); nibs.push(b); }
  g.add(mesh(merge(nibs), material(0.6), 'nibs'));
  const [fx, fz] = mundo(0.07, 0.002);
  g.add(mesh(merge([framboesa({ R: 0.0095, seed: 5 }).translate(fx, topY + 0.0092, fz)]), material(0.4), 'framboesa'));
  const [gx, gz] = mundo(0.04, 0.012);
  g.add(ouroFlocos([[gx, topY + 0.0016, gz], [fx + 0.004, topY + 0.0195, fz]], 6));
  // chantilly em quenelle ao lado
  const ch = new THREE.SphereGeometry(1, 32, 22);
  { const p = ch.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.026, Math.max(0, p.getY(i)) * 0.02, p.getZ(i) * 0.02); ch.rotateY(0.6); ch.translate(-0.066, Y, -0.034); finish(ch); paint(ch, (x, y, z) => mix(hex(0xfbf4e4), hex(0xefe2c6), noise(x * 80, y * 80, z * 80, 3))); }
  g.add(mesh(ch, material(0.55), 'chantilly'));
  g.add(microverdes([[-0.066, Y + 0.018, -0.034]], 700, 0x3f9a2a));
  return { width: R * 2, height: 0.055, cam: { elev: 0.78 } };
};

// ---------- Adega e drinks ----------
// vidro: mantém as normais do torno (recalcular no centro cria um 'starburst' brilhante no fundo)
const semUv = (geo) => { geo.deleteAttribute('uv'); return geo; };
const vidro = (extra = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, ...extra });

PRATOS['champagne-brut-taca'] = (g) => {
  const r = rng(88);
  // taça flûte: perfil externo e interno em uma só malha
  const fora = [[0, 0], [0.031, 0], [0.0318, 0.0022], [0.029, 0.0042], [0.012, 0.0062], [0.0042, 0.0095], [0.0033, 0.03], [0.0031, 0.085], [0.0042, 0.096], [0.012, 0.113], [0.0205, 0.134], [0.0248, 0.168], [0.0254, 0.2], [0.0246, 0.2205]];
  const dentro = [[0.0234, 0.2205], [0.0238, 0.2], [0.0232, 0.168], [0.019, 0.134], [0.0105, 0.112], [0.003, 0.101], [0, 0.1]];
  const taca = lathe(refine([...fora, ...dentro], 6), 72);
  paint(semUv(taca), () => hex(0xf2f7fa));
  const t = mesh(taca, vidro(), 'taca'); t.castShadow = false; t.receiveShadow = false;
  g.add(t);
  // champanhe
  const liq = lathe(refine([[0, 0.104], [0.0035, 0.104], [0.0108, 0.112], [0.0185, 0.134], [0.0229, 0.168], [0.0231, 0.192], [0, 0.192]], 4), 64);
  paint(semUv(liq), (x, y) => mix(hex(0xb8791a), hex(0xdca53a), smooth(0.1, 0.19, y)));
  g.add(mesh(liq, material(0.06, { emissive: new THREE.Color(0x4a2a04), emissiveIntensity: 0.12 }), 'champanhe'));
  // espuma no alto e fios de bolhas subindo
  const espuma = lathe([[0, 0.19], [0.0228, 0.1915], [0.0232, 0.1935], [0.021, 0.1955], [0.014, 0.1965], [0, 0.1965]], 48);
  paint(finish(espuma), (x, y, z) => mix(hex(0xfff6dc), hex(0xf2e0a8), noise(x * 300, y * 300, z * 300, 2)));
  g.add(mesh(espuma, material(0.5), 'espuma'));
  const bolhas = [];
  for (let i = 0; i < 70; i++) {
    const fio = i % 5, a = fio * 1.256 + 0.3, d = 0.004 + (fio % 2) * 0.006 + r() * 0.003, y = 0.11 + r() * 0.078;
    const dd = d * (0.4 + (y - 0.1) * 3);
    const s = new THREE.SphereGeometry(0.00055 + r() * 0.0007, 7, 5); s.translate(dd * Math.cos(a), y, dd * Math.sin(a)); paint(s, () => hex(0xfffbec)); bolhas.push(s);
  }
  g.add(mesh(merge(bolhas), material(0.1), 'bolhas'));
  // framboesa no fundo da taça e fio de ouro na borda (flocos)
  g.add(mesh(merge([framboesa({ R: 0.0092, seed: 9 }).translate(0.0045, 0.112, 0)]), material(0.4), 'framboesa'));
  return { width: 0.07, height: 0.22, cam: { elev: 0.12, fit: 1.06 } };
};

PRATOS['negroni-da-casa'] = (g) => {
  const r = rng(99);
  const fora = [[0, 0], [0.034, 0], [0.0385, 0.0035], [0.0422, 0.02], [0.0436, 0.08], [0.0432, 0.0845]];
  const dentro = [[0.0412, 0.0845], [0.0408, 0.0805], [0.0392, 0.026], [0.0, 0.0185]];
  const copo = lathe(refine([...fora, ...dentro], 8), 80);
  paint(semUv(copo), () => hex(0xf2f7fa));
  const c = mesh(copo, vidro({ opacity: 0.16 }), 'copo'); c.castShadow = false; c.receiveShadow = false; g.add(c);
  const liq = lathe(refine([[0, 0.0195], [0.0388, 0.0262], [0.0402, 0.0655], [0, 0.0655]], 4), 64);
  paint(semUv(liq), (x, y) => mix(hex(0x6a0710), hex(0xa01a14), smooth(0.03, 0.065, y) * 0.6));
  g.add(mesh(liq, material(0.06, { emissive: new THREE.Color(0x3a0204), emissiveIntensity: 0.12 }), 'negroni'));
  // gelo grande e claro
  const gelo = new THREE.BoxGeometry(0.05, 0.052, 0.05, 8, 8, 8);
  { const p = gelo.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)); const m = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) || 1; const s = v.clone().normalize().multiplyScalar(m * 1.0); v.lerp(s, 0.5); p.setXYZ(i, v.x, v.y, v.z); } gelo.rotateY(0.5); gelo.translate(0.002, 0.0475, 0); finish(gelo); paint(gelo, () => hex(0xeaf6ff)); }
  const ge = mesh(gelo, vidro({ opacity: 0.3 }), 'gelo'); ge.castShadow = false; ge.receiveShadow = false; g.add(ge);
  // casca de laranja em espiral, de pé dentro do copo e passando da borda
  const curva = [];
  for (let i = 0; i <= 90; i++) { const t = i / 90; const ang = t * Math.PI * 6; const rr = 0.0068 * (1 - 0.25 * t); curva.push(new THREE.Vector3(0.027 + rr * Math.cos(ang), 0.062 + t * 0.036, rr * Math.sin(ang))); }
  const casca = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curva), 220, 0.0026, 8, false);
  paint(finish(casca), (x, y, z) => mix(hex(0xe86d0c), hex(0xf9a52c), noise(x * 300, y * 300, z * 300, 4)));
  g.add(mesh(casca, material(0.3), 'casca-de-laranja'));
  return { width: 0.092, height: 0.115, cam: { elev: 0.3, fit: 1.08 } };
};

// ================= estúdio =================
const NOMES = {
  'carpaccio-wagyu': 'Carpaccio de Wagyu', 'vieiras-couve-flor': 'Vieiras Douradas',
  'file-mignon-trufado': 'Filé Mignon ao Vinho Tinto', 'risoto-cogumelos-trufa': 'Risoto de Cogumelos e Trufa Negra',
  'ravioli-ricota-brown-butter': 'Ravióli de Ricota ao Brown Butter', 'petit-gateau-baunilha': 'Petit Gâteau',
  'tarte-chocolate-flor-de-sal': 'Tarte de Chocolate 70%', 'champagne-brut-taca': 'Taça de Champagne Brut', 'negroni-da-casa': 'Negroni da Casa'
};

const buildPrato = (id) => {
  const group = new THREE.Group();
  group.name = NOMES[id];
  const dims = PRATOS[id](group);
  return { group, dims };
};

const status = document.getElementById('status');
const log = (t) => { status.textContent += t + '\n'; status.scrollTop = status.scrollHeight; };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
{ // fundo claro de verão: branco-gelo no centro, água-marinha nas bordas
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 683;
  const c2 = cv.getContext('2d');
  const gr = c2.createRadialGradient(256, 330, 20, 256, 360, 430);
  gr.addColorStop(0, '#f7fcfa'); gr.addColorStop(0.5, '#cdeae4'); gr.addColorStop(1, '#8fcdc4');
  c2.fillStyle = gr; c2.fillRect(0, 0, 512, 683);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;

const key = new THREE.DirectionalLight(0xfff0d8, 2.4);
key.position.set(-0.45, 0.5, 0.3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -0.25, right: 0.25, top: 0.25, bottom: -0.25, near: 0.1, far: 1.4 });
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
scene.add(key);
const rim = new THREE.DirectionalLight(0xcfe4ff, 0.8); rim.position.set(0.5, 0.25, -0.5); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffe6c8, 0.6); fill.position.set(0.45, 0.2, 0.55); scene.add(fill);

// pedestal: disco claro (marfim) com aro dourado fino
const pedestal = new THREE.Group();
{
  const disco = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 120), new THREE.MeshStandardMaterial({ color: 0xfbf7ee, roughness: 0.5, metalness: 0 }));
  disco.position.y = -0.0034; disco.receiveShadow = true; // 1,4 mm abaixo de y=0: evita z-fighting com o fundo do copo
  const aro = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.0012, 10, 160), new THREE.MeshStandardMaterial({ color: OURO, roughness: 0.3, metalness: 1 }));
  aro.rotation.x = Math.PI / 2; aro.position.y = -0.0018;
  pedestal.add(disco, aro);
}
scene.add(pedestal);

const camera = new THREE.PerspectiveCamera(22, 3 / 4, 0.05, 5);
let current = null;

const show = (id) => {
  if (current) scene.remove(current.group);
  current = buildPrato(id);
  current.id = id;
  scene.add(current.group);
  const { width, height } = current.dims;
  const s = (width * 1.07) / 0.2;
  pedestal.scale.set(s, 1, s);
  camera.userData = { target: new THREE.Vector3(0, height * 0.5, 0), h: height, w: width, cam: current.dims.cam ?? {} };
  return current;
};

const frameCamera = (elevation) => {
  const { target, h, w, cam } = camera.userData;
  const elev = elevation ?? cam.elev ?? 0.5;
  const fit = cam.fit ?? 1;
  const d = Math.max(h * 1.55, w * 1.45) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.5 * (camera.aspect < 1 ? 1.05 / camera.aspect * 0.78 : 1) / fit;
  camera.position.set(0, target.y + Math.sin(elev) * d, Math.cos(elev) * d);
  camera.lookAt(target.x, target.y * 0.92, target.z);
};

const size = (w, h) => { renderer.setSize(w, h, true); camera.aspect = w / h; camera.updateProjectionMatrix(); };
const draw = (angle) => { current.group.rotation.y = angle; renderer.render(scene, camera); };

const salvar = async (caminho, blob) => {
  const resp = await fetch(`${RECEPTOR}?caminho=${encodeURIComponent(caminho)}`, { method: 'POST', body: blob });
  if (!resp.ok) throw new Error(`Receptor recusou ${caminho}: ${resp.status}`);
};
const jpeg = (q = 0.92) => new Promise((res) => renderer.domElement.toBlob(res, 'image/jpeg', q));

const exportGLB = (group) => new Promise((resolve, reject) => {
  // sem pedestal: o GLB é só o prato (com a louça), base em y=0, centrado
  new GLTFExporter().parse(group, (buf) => resolve(new Blob([buf], { type: 'model/gltf-binary' })), reject, { binary: true, onlyVisible: true });
});

const gerar = async (id, { frames = 120, video = true } = {}) => {
  log(`\n== ${NOMES[id]} ==`);
  show(id);
  const glb = await exportGLB(current.group);
  await salvar(`${PASTA}/models/${id}.glb`, glb);
  log(`GLB ${(glb.size / 1048576).toFixed(2)} MB`);

  size(1080, 1440);
  frameCamera();
  draw(0.6);
  await salvar(`${PASTA}/fotos/${id}.jpg`, await jpeg(0.9));
  log('capa ok');

  if (!video) return;
  size(720, 960);
  frameCamera();
  for (let i = 0; i < frames; i++) {
    draw(0.6 + (i / frames) * Math.PI * 2);
    await salvar(`_trabalho/frames/${id}/${String(i).padStart(4, '0')}.jpg`, await jpeg(0.9));
    if (i % 30 === 0) log(`quadro ${i}/${frames}`);
  }
  log('quadros ok');
};

window.lab = { show, size, frameCamera, draw, gerar, camera, renderer, scene, PRATOS, NOMES, current: () => current };

const botoes = document.getElementById('botoes');
for (const id of Object.keys(PRATOS)) {
  const b = document.createElement('button');
  b.textContent = NOMES[id];
  b.addEventListener('click', () => { show(id); size(540, 720); frameCamera(); draw(0.6); });
  botoes.append(b);
}
const params = new URLSearchParams(location.search);
show(params.get('p') ?? Object.keys(PRATOS)[0]);
size(540, 720);
frameCamera();
draw(0.6);

document.getElementById('gerar').addEventListener('click', async () => {
  try { for (const k of Object.keys(PRATOS)) await gerar(k); log('\nTUDO PRONTO'); }
  catch (e) { log('ERRO: ' + e.message); }
});
let spin = 0;
document.getElementById('girar').addEventListener('click', () => {
  const tick = () => { spin += 0.02; draw(spin); requestAnimationFrame(tick); };
  tick();
});
