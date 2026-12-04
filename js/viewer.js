import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { demoDishes } from './demo-dishes.js';

const DISH_SIZE = 2.6;
const TABLE_TOP_Y = 0;
const PLATE_TOP_Y = 0.12;

const buildPlate = () => {
  const profile = [
    [0, 0], [1.5, 0], [2.1, 0.08], [2.45, 0.2], [2.5, 0.22], [2.4, 0.2], [2.0, 0.1], [1.5, 0.05], [0, 0.05]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const plate = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 64),
    new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.25, metalness: 0.05, side: THREE.DoubleSide })
  );
  plate.castShadow = true;
  plate.receiveShadow = true;
  return plate;
};

const themeValue = (name, fallback) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};

const buildTable = (color, grain) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 512);
  const wobble = () => (Math.random() - 0.5) * 14;
  for (let i = 0; i < (grain > 0 ? 90 : 0); i++) {
    const y = Math.random() * 512;
    ctx.strokeStyle = `rgba(${90 + Math.random() * 40}, ${52 + Math.random() * 28}, 24, ${(0.06 + Math.random() * 0.14) * grain})`;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + wobble(), 340, y + wobble(), 512, y + wobble());
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;

  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 7, 0.4, 96),
    new THREE.MeshStandardMaterial({ map: texture, roughness: Number(themeValue('--table-rough', '0.6')) })
  );
  table.position.y = TABLE_TOP_Y - 0.2;
  table.receiveShadow = true;
  return table;
};

const fitToSize = (object, size) => {
  const box = new THREE.Box3().setFromObject(object);
  const dims = box.getSize(new THREE.Vector3());
  object.scale.multiplyScalar(size / Math.max(dims.x, dims.y, dims.z));
};

const sitOn = (object, surfaceY) => {
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.z -= center.z;
  object.position.y += surfaceY - box.min.y;
};

export class DishViewer {
  constructor(container) {
    this.container = container;
    this.frameId = null;
    this.dish = null;
    this.userTouched = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.canvas = this.renderer.domElement;
    container.appendChild(this.canvas);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(new THREE.Color(themeValue('--fog-color', '#f3e6d2')), 13, 26);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(0, 4.2, 7.2);

    const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -5;
    key.shadow.camera.right = key.shadow.camera.top = 5;
    key.shadow.bias = -0.0004;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xffc98a, 1.1);
    rim.position.set(-5, 3, -4);
    this.scene.add(rim);

    this.scene.add(buildTable(themeValue('--table-color', '#c4915b'), Number(themeValue('--table-grain', '1'))));

    this.plate = buildPlate();
    this.scene.add(this.plate);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 0.7, 0);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 14;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.6;
    this.controls.addEventListener('start', () => {
      this.userTouched = true;
      this.controls.autoRotate = false;
    });

    this.onResize = this.onResize.bind(this);
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(container);
    this.onResize();
  }

  onResize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.position.z = w / h < 0.8 ? 10.8 : 7.2;
    this.camera.updateProjectionMatrix();
  }

  clearDish() {
    if (!this.dish) return;
    this.scene.remove(this.dish);
    this.dish.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      [].concat(o.material).forEach((m) => m.dispose());
    });
    this.dish = null;
  }

  async show(view) {
    this.clearDish();
    this.userTouched = false;
    this.controls.autoRotate = true;
    this.controls.reset();
    this.camera.position.set(0, 4.2, this.camera.position.z);
    this.controls.target.set(0, 0.7, 0);

    if (view.type === 'glb') {
      const gltf = await new GLTFLoader().loadAsync(view.src);
      if (this.disposed) return;
      this.dish = gltf.scene;
      this.plate.visible = view.plate === true;
      fitToSize(this.dish, DISH_SIZE * (view.scale ?? 1));
      sitOn(this.dish, this.plate.visible ? PLATE_TOP_Y : TABLE_TOP_Y);
    } else {
      const build = demoDishes[view.dish];
      if (!build) throw new Error(`Prato de demonstração desconhecido: ${view.dish}`);
      this.dish = build();
      this.plate.visible = true;
      fitToSize(this.dish, DISH_SIZE * (view.scale ?? 1));
      sitOn(this.dish, PLATE_TOP_Y);
    }

    this.dish.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.scene.add(this.dish);
    this.start();
  }

  start() {
    if (this.frameId || this.disposed) return;
    const loop = () => {
      this.frameId = requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  stop() {
    cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.resizeObserver.disconnect();
    this.clearDish();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

// Visualizador 360° feito com uma sequência de fotos tiradas num prato giratório.
export class SpinViewer {
  constructor(container) {
    this.container = container;
    this.img = document.createElement('img');
    this.img.className = 'spin-img';
    this.img.draggable = false;
    this.img.alt = '';
    container.appendChild(this.img);

    this.frames = [];
    this.index = 0;
    this.timer = null;
    this.bindDrag();
  }

  async show(view) {
    const count = view.frames ?? 36;
    const ext = view.ext ?? 'jpg';
    this.frames = Array.from({ length: count }, (_, i) => `${view.folder}/${String(i + 1).padStart(2, '0')}.${ext}`);

    await Promise.all(this.frames.map((src) => new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = resolve;
      im.onerror = () => reject(new Error(`Foto não encontrada: ${src}`));
      im.src = src;
    })));

    if (this.disposed) return;
    this.index = 0;
    this.render();
    this.autoplay();
  }

  render() {
    this.img.src = this.frames[this.index];
  }

  step(delta) {
    this.index = (this.index + delta + this.frames.length) % this.frames.length;
    this.render();
  }

  autoplay() {
    this.stopAutoplay();
    this.timer = setInterval(() => this.step(1), 110);
  }

  stopAutoplay() {
    clearInterval(this.timer);
    this.timer = null;
  }

  bindDrag() {
    let startX = 0;
    let startIndex = 0;
    let dragging = false;

    const target = this.img;
    target.style.touchAction = 'none';
    target.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX;
      startIndex = this.index;
      this.stopAutoplay();
      target.setPointerCapture(e.pointerId);
    });
    target.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const pxPerFrame = this.container.clientWidth / this.frames.length;
      const moved = Math.round((e.clientX - startX) / pxPerFrame);
      this.index = (((startIndex - moved) % this.frames.length) + this.frames.length) % this.frames.length;
      this.render();
    });
    const end = () => { dragging = false; };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  dispose() {
    this.disposed = true;
    this.stopAutoplay();
    this.img.remove();
  }
}

// Foto única com inclinação em 3D: serve de prévia até existirem as fotos 360° do prato.
export class PhotoViewer {
  constructor(container) {
    this.container = container;

    this.root = document.createElement('div');
    this.root.className = 'photo-view';

    this.backdrop = document.createElement('img');
    this.backdrop.className = 'photo-backdrop';
    this.backdrop.alt = '';

    this.float = document.createElement('div');
    this.float.className = 'photo-float';

    this.card = document.createElement('div');
    this.card.className = 'photo-card';

    this.img = document.createElement('img');
    this.img.className = 'photo-img';
    this.img.draggable = false;
    this.img.alt = '';

    this.glare = document.createElement('div');
    this.glare.className = 'photo-glare';

    this.card.append(this.img, this.glare);
    this.float.append(this.card);
    this.root.append(this.backdrop, this.float);
    container.appendChild(this.root);

    this.bindTilt();
  }

  async show(view) {
    await new Promise((resolve, reject) => {
      this.img.onload = resolve;
      this.img.onerror = () => reject(new Error(`Foto não encontrada: ${view.src}`));
      this.img.src = view.src;
    });
    this.backdrop.src = view.src;
  }

  tilt(e) {
    const box = this.root.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width - 0.5;
    const y = (e.clientY - box.top) / box.height - 0.5;
    this.card.style.transform = `rotateY(${x * 28}deg) rotateX(${-y * 22}deg) scale(1.03)`;
    this.glare.style.setProperty('--mx', `${(x + 0.5) * 100}%`);
    this.glare.style.setProperty('--my', `${(y + 0.5) * 100}%`);
    this.glare.style.opacity = '1';
  }

  reset() {
    this.card.style.transform = '';
    this.glare.style.opacity = '0';
  }

  bindTilt() {
    let dragging = false;
    this.root.style.touchAction = 'none';

    this.root.addEventListener('pointerdown', (e) => {
      dragging = true;
      this.root.setPointerCapture(e.pointerId);
      this.card.style.transition = 'transform 0.08s linear';
      this.tilt(e);
    });
    this.root.addEventListener('pointermove', (e) => {
      if (dragging || e.pointerType === 'mouse') this.tilt(e);
    });
    const end = () => {
      dragging = false;
      this.card.style.transition = '';
      this.reset();
    };
    this.root.addEventListener('pointerup', end);
    this.root.addEventListener('pointercancel', end);
    this.root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') end(); });
  }

  dispose() {
    this.root.remove();
  }
}
