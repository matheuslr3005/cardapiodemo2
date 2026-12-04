import * as THREE from 'three';

// Pratos procedurais usados como demonstração enquanto o restaurante
// ainda não tem seus próprios modelos .glb ou fotos 360°.

const mat = (color, roughness = 0.7, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const mesh = (geometry, material, { x = 0, y = 0, z = 0 } = {}) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

const buildBurger = () => {
  const g = new THREE.Group();
  const bun = mat(0xd9923a, 0.55);
  const sesame = mat(0xf5e6c4, 0.6);

  g.add(mesh(new THREE.CylinderGeometry(0.95, 0.85, 0.28, 48), bun, { y: 0.14 }));

  const lettuce = mesh(new THREE.TorusGeometry(0.88, 0.1, 12, 48), mat(0x5fae3c, 0.8), { y: 0.36 });
  lettuce.rotation.x = Math.PI / 2;
  lettuce.scale.set(1, 1, 1.4);
  g.add(lettuce);

  g.add(mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.12, 48), mat(0xd0372f, 0.5), { y: 0.5 }));
  g.add(mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.34, 48), mat(0x4a2a1a, 0.9), { y: 0.68 }));

  const cheese = mesh(new THREE.BoxGeometry(1.7, 0.05, 1.7), mat(0xf6b81b, 0.4), { y: 0.88 });
  cheese.rotation.y = Math.PI / 4;
  g.add(cheese);

  const top = mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), bun, { y: 0.92 });
  top.scale.set(0.98, 0.78, 0.98);
  g.add(top);

  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 0.62;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = Math.sqrt(Math.max(0, 1 - (x * x + z * z) / 0.96)) * 0.78;
    const seed = mesh(new THREE.SphereGeometry(0.05, 8, 6), sesame, { x, y: 0.92 + h, z });
    seed.scale.set(1, 0.5, 1.7);
    seed.rotation.y = Math.random() * Math.PI;
    g.add(seed);
  }
  return g;
};

const buildPizza = () => {
  const g = new THREE.Group();

  g.add(mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.12, 64), mat(0xe2b172, 0.8), { y: 0.06 }));

  const rim = mesh(new THREE.TorusGeometry(1.65, 0.1, 16, 64), mat(0xd49a52, 0.8), { y: 0.14 });
  rim.rotation.x = Math.PI / 2;
  g.add(rim);

  g.add(mesh(new THREE.CylinderGeometry(1.55, 1.55, 0.04, 64), mat(0xc2331f, 0.6), { y: 0.14 }));
  g.add(mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.05, 64), mat(0xf7dc8a, 0.45), { y: 0.17 }));

  const pepperoni = mat(0xa8281d, 0.5);
  const spots = [[0, 0], [0.7, 0.3], [-0.7, 0.4], [0.3, -0.75], [-0.4, -0.7], [1.0, -0.5], [-1.05, -0.2], [0.2, 1.0], [-0.5, 1.0], [1.05, 0.6]];
  spots.forEach(([x, z]) => g.add(mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 24), pepperoni, { x, y: 0.22, z })));

  const basil = mat(0x2f8a3a, 0.7);
  [[0.4, 0.1], [-0.2, -0.3], [-0.9, 0.9], [0.8, -0.9]].forEach(([x, z]) => {
    const leaf = mesh(new THREE.SphereGeometry(0.14, 12, 8), basil, { x, y: 0.24, z });
    leaf.scale.set(1, 0.25, 1.6);
    leaf.rotation.y = Math.random() * Math.PI;
    g.add(leaf);
  });
  return g;
};

const buildPudim = () => {
  const g = new THREE.Group();

  g.add(mesh(new THREE.CylinderGeometry(0.95, 1.2, 1.2, 64), mat(0xe9b23e, 0.35), { y: 0.6 }));

  const caramel = mat(0x7a3a0c, 0.15, 0.1);
  g.add(mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.06, 64), caramel, { y: 1.2 }));

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + Math.random() * 0.3;
    const len = 0.25 + Math.random() * 0.5;
    const drip = mesh(new THREE.CapsuleGeometry(0.07, len, 6, 10), caramel, {
      x: Math.cos(a) * 1.0,
      y: 1.18 - len / 2,
      z: Math.sin(a) * 1.0
    });
    g.add(drip);
  }

  const pool = mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.03, 64), caramel, { y: 0.015 });
  g.add(pool);
  return g;
};

export const demoDishes = {
  burger: buildBurger,
  pizza: buildPizza,
  pudim: buildPudim
};
