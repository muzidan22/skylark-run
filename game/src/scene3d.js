// The 3D scene: Three.js (vendored, game/vendor/three.module.min.js) renders
// Coral Bay as a low-poly island — displaced terrain with field colours, a
// sea, a river ribbon, two runways, a town, gold rings and the LIGH-X1
// fighter built from code primitives — while the neon HUD stays a 2D canvas
// overlay (render.js). World coordinates are the same as the 2D game:
// x east-west, z north along the course, alt up. Three.js flips z, so world
// (x, alt, z) becomes three (x, alt, -z); heading 0 flies toward -z.
import * as THREE from 'three';
import { DUSK_PALETTE, FIELD, NIGHT_PALETTE, PALETTE, RUNWAYS, RUNWAY_HALF_WIDTH } from './config.js';
import { riverCentre, terrainHeight } from './world.js';

function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

/** A seeded random (mulberry32) — the same seed gives the same island. */
function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A hard-edged disc texture, drawn in code: a bright core with a sharp
 * falloff, so the sun and moon read as discs inside their soft glow. */
function discTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255, 250, 230, 1)');
  gradient.addColorStop(0.5, 'rgba(255, 238, 175, 1)');
  gradient.addColorStop(0.62, 'rgba(255, 233, 168, 0)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A radial glow texture, drawn in code: a soft disc fading to transparent. */
function glowTexture(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.4, outer);
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createScene3d(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 22000);
  const random = createRandom(1);
  // A second seed for the scenery, so the new elements never disturb the
  // sequence the island, clouds and mountains already draw from.
  const sceneryRandom = createRandom(42);

  /** Smooth pseudo-random field: bilinear interpolation of the cell hash,
   * so terrain colours blend instead of changing at hard 100 m cell edges. */
  function smoothNoise(x, z) {
    const cx = x / 200;
    const cz = z / 200;
    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const fx = cx - x0;
    const fz = cz - z0;
    const sx = fx * fx * (3 - 2 * fx);
    const sz = fz * fz * (3 - 2 * fz);
    const h00 = hash2(x0, z0);
    const h10 = hash2(x0 + 1, z0);
    const h01 = hash2(x0, z0 + 1);
    const h11 = hash2(x0 + 1, z0 + 1);
    const a = h00 + (h10 - h00) * sx;
    const b = h01 + (h11 - h01) * sx;
    return a + (b - a) * sz;
  }

  /** 1 inland, 0 at the shoreline: fades the relief and blends the beach. */
  function shoreFactor(x, worldZ) {
    const ex = clamp((950 - Math.abs(x)) / 160, 0, 1);
    const ez = clamp(Math.min(worldZ + 200, 7700 - worldZ) / 260, 0, 1);
    return ex * ez;
  }

  /** Rolling hills away from the flight corridor: zero within 420 m of the
   * river (the rings, the runways and the race valley stay exactly as the
   * rules built them) and fading back to the shore. Visual only — world.js
   * never sees it, so the physics ground and the autopilot are untouched. */
  function reliefHeight(x, z) {
    const d = Math.abs(x - riverCentre(z));
    if (d < 420) return 0;
    const t = clamp((d - 420) / 380, 0, 1);
    const hills = 70 * t * t * (0.55 + 0.45 * Math.sin(x * 0.006 + z * 0.003 + 1.1))
      + 30 * t * Math.max(0, Math.sin(x * 0.013 + 2.1) * Math.sin(z * 0.009 + 0.7));
    return Math.max(0, hills) * shoreFactor(x, z);
  }

  /** The height the eye sees: physics ground + race ridges + relief, dipped
   * to the water at the shoreline. The terrain mesh and every object placed
   * on the ground use this, never the physics height alone. */
  function visualGroundHeight(x, z, race) {
    const sf = shoreFactor(x, z);
    const h = terrainHeight(x, z) + (race ? ridgeHeight(x, z) : 0) + reliefHeight(x, z);
    return h * sf + 0.5 * (1 - sf);
  }

  // ---- lights ------------------------------------------------------------
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
  sun.position.set(900, 1600, -2500);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbcd8f0, 0x5d9a4e, 0.9);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.25);
  scene.add(ambient);

  // ---- sky: two gradient domes (day / night), toggled by mission --------
  function skyDome(top, mid, horizon, low) {
    const geometry = new THREE.SphereGeometry(9500, 24, 16);
    const colours = [];
    const position = geometry.attributes.position;
    const cTop = new THREE.Color(top);
    const cMid = new THREE.Color(mid);
    const cHorizon = new THREE.Color(horizon);
    const cLow = new THREE.Color(low);
    const tmp = new THREE.Color();
    for (let i = 0; i < position.count; i += 1) {
      const y = position.getY(i) / 9500;
      if (y > 0.3) tmp.copy(cMid).lerp(cTop, (y - 0.3) / 0.7);
      else if (y > 0.02) tmp.copy(cHorizon).lerp(cMid, (y - 0.02) / 0.28);
      else tmp.copy(cLow).lerp(cHorizon, (y + 0.12) / 0.14);
      colours.push(tmp.r, tmp.g, tmp.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
    );
    mesh.frustumCulled = false;
    return mesh;
  }
  const skyDay = skyDome(PALETTE.skyTop, PALETTE.skyMid, PALETTE.skyHorizon, PALETTE.skyLow);
  const skyNight = skyDome(NIGHT_PALETTE.skyTop, NIGHT_PALETTE.skyMid, NIGHT_PALETTE.skyHorizon, NIGHT_PALETTE.skyLow);
  const skyRace = skyDome(DUSK_PALETTE.skyTop, DUSK_PALETTE.skyMid, DUSK_PALETTE.skyHorizon, DUSK_PALETTE.skyLow);
  scene.add(skyDay);
  scene.add(skyNight);
  scene.add(skyRace);

  // Stars (night only): fixed points on the upper dome.
  const starPositions = [];
  for (let i = 0; i < 420; i += 1) {
    const a = random() * Math.PI * 2;
    const e = 0.12 + random() * 1.35;
    const r = 8800;
    starPositions.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
    color: 0xdfe8ff, size: 2.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.95,
  }));
  stars.frustumCulled = false;
  scene.add(stars);

  // Sun and moon: glowing sprites, fixed far away in the sky.
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('rgba(255, 233, 168, 1)', 'rgba(255, 233, 168, 0.55)'), fog: false, depthWrite: false,
  }));
  sunSprite.position.set(2600, 1700, -6800);
  sunSprite.scale.set(420, 420, 1);
  scene.add(sunSprite);
  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('rgba(244, 236, 216, 1)', 'rgba(244, 236, 216, 0.4)'), fog: false, depthWrite: false,
  }));
  moonSprite.position.set(-2400, 1900, -6800);
  moonSprite.scale.set(320, 320, 1);
  scene.add(moonSprite);
  // Hard cores inside the glows, so the sun and moon read as discs: the
  // sun core follows the sun sprite when setLightMode moves it (day vs
  // dusk); the moon never moves, so its core is placed once.
  const sunCore = new THREE.Sprite(new THREE.SpriteMaterial({
    map: discTexture(), fog: false, depthWrite: false,
  }));
  sunCore.position.copy(sunSprite.position);
  sunCore.scale.set(170, 170, 1);
  scene.add(sunCore);
  const moonCore = new THREE.Sprite(new THREE.SpriteMaterial({
    map: discTexture(), color: 0xf4ecd8, fog: false, depthWrite: false,
  }));
  moonCore.position.copy(moonSprite.position);
  moonCore.scale.set(150, 150, 1);
  scene.add(moonCore);

  // Day clouds: puffy multi-sphere clusters, varied sizes and heights, plus
  // a few high thin wisps — fixed by the seed, so the sky is the same every
  // run. Dusk warms them through cloudMaterial (setLightMode).
  const clouds = new THREE.Group();
  const cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
  for (let i = 0; i < 22; i += 1) {
    const puff = new THREE.Group();
    const n = 3 + Math.floor(random() * 3);
    for (let j = 0; j < n; j += 1) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMaterial);
      ball.position.set(j * 62 - n * 30, (random() - 0.5) * 12, (random() - 0.5) * 30);
      ball.scale.set(62 + random() * 68, 14 + random() * 10, 38 + random() * 24);
      puff.add(ball);
    }
    puff.position.set((random() - 0.5) * 2600, 300 + random() * 350, -(400 + random() * 7000));
    clouds.add(puff);
  }
  for (let i = 0; i < 6; i += 1) {
    const wisp = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMaterial);
    wisp.scale.set(220 + random() * 160, 8 + random() * 5, 40 + random() * 20);
    wisp.position.set((random() - 0.5) * 3000, 700 + random() * 200, -(600 + random() * 6800));
    clouds.add(wisp);
  }
  scene.add(clouds);

  // Birds: tiny dark V shapes high in the day sky, fixed by the seed. They
  // are scenery, not gameplay — static, like the clouds.
  const birds = new THREE.Group();
  {
    const birdMaterial = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });
    for (let i = 0; i < 6; i += 1) {
      const bird = new THREE.Group();
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.4), birdMaterial);
        wing.position.set(side * 1.0, 0, 0);
        wing.rotation.z = side * 0.5;
        bird.add(wing);
      }
      bird.position.set((random() - 0.5) * 1400, 280 + random() * 100, -(1200 + random() * 4800));
      bird.rotation.y = random() * Math.PI * 2;
      birds.add(bird);
    }
  }
  scene.add(birds);

  // ---- terrain: displaced plane, vertex colours by field cell ------------
  const terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  const terrainGeometry = new THREE.PlaneGeometry(1900, 7900, 95, 200);
  terrainGeometry.rotateX(-Math.PI / 2);
  terrainGeometry.translate(0, 0, -3750);
  /** The canyon ridges (race only, visual — the physics ground in world.js
   * never changes, and there is no terrain collision): two long walls
   * flanking the river valley, peaking ~150 m where the valley is 140–360 m
   * from the river's centre line, so the race flies down a canyon. */
  function ridgeHeight(x, z) {
    const d = Math.abs(x - riverCentre(z));
    if (d < 140 || d > 360) return 0;
    const t = (d - 140) / 220;
    return 150 * Math.sin(t * Math.PI) * (0.75 + 0.25 * Math.sin(z * 0.004 + 1.3));
  }
  /** Paint the terrain heights for the mode: the plain island by day and
   * night, canyon walls along the river for the race. Heights are the
   * visual ground (physics + race ridges + relief, dipped at the shore);
   * colours are fixed at build; only the heights move, and only when the
   * mission changes. */
  function applyTerrain(race) {
    const position = terrainGeometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const worldZ = -position.getZ(i);
      position.setY(i, visualGroundHeight(x, worldZ, race));
    }
    terrainGeometry.computeVertexNormals();
  }
  {
    // Vertex colours, blended instead of hard-edged: a smooth field gradient
    // between the field colours, darker forest patches where a second field
    // runs high, sandy banks along the river and a sandy beach ring where
    // the island meets the sea.
    const position = terrainGeometry.attributes.position;
    const colours = [];
    const tmp = new THREE.Color();
    const cA = new THREE.Color(PALETTE.fieldA);
    const cB = new THREE.Color(PALETTE.fieldB);
    const cC = new THREE.Color(PALETTE.fieldC);
    const cD = new THREE.Color(PALETTE.fieldD);
    const cSand = new THREE.Color(0xd9c28a);
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const worldZ = -position.getZ(i);
      const n1 = smoothNoise(x, worldZ);
      const n2 = smoothNoise(x * 0.5 + 911, worldZ * 0.5 + 317);
      tmp.copy(cA).lerp(cB, n1);
      if (n2 > 0.58) tmp.lerp(cC, clamp((n2 - 0.58) / 0.3, 0, 0.7));
      else tmp.lerp(cD, clamp((0.5 - n1) * 0.5, 0, 0.35));
      const riverDistance = Math.abs(x - riverCentre(worldZ));
      if (riverDistance < 48) tmp.lerp(cSand, ((48 - riverDistance) / 48) * 0.6);
      const sf = shoreFactor(x, worldZ);
      if (sf < 0.85) tmp.lerp(cSand, ((0.85 - sf) / 0.85) * 0.9);
      tmp.multiplyScalar(0.94 + hash2(Math.floor(x / 20), Math.floor(worldZ / 20)) * 0.12);
      colours.push(tmp.r, tmp.g, tmp.b);
    }
    terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  }
  applyTerrain(false);
  const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
  scene.add(terrain);

  // Sea: a vertex-coloured gradient — shallow turquoise near the beach
  // fading to deep blue far out — instead of one flat blue. The day tint
  // is white, so the vertex colours carry the sea; night and dusk keep
  // their dark tints as multipliers (setLightMode).
  const seaMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const seaGeometry = new THREE.PlaneGeometry(16000, 16000, 64, 64);
  seaGeometry.rotateX(-Math.PI / 2);
  seaGeometry.translate(0, 0, -3750);
  {
    const position = seaGeometry.attributes.position;
    const colours = [];
    const tmp = new THREE.Color();
    const shallow = new THREE.Color(0x35b5a0);
    const deep = new THREE.Color(0x14478f);
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const dx = Math.max(0, Math.abs(x) - 950);
      const dz = Math.max(0, Math.abs(z + 3750) - 3950);
      const d = Math.sqrt(dx * dx + dz * dz);
      tmp.copy(shallow).lerp(deep, clamp(d / 3500, 0, 1));
      colours.push(tmp.r, tmp.g, tmp.b);
    }
    seaGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  }
  const sea = new THREE.Mesh(seaGeometry, seaMaterial);
  sea.position.set(0, -2.5, 0);
  scene.add(sea);

  // Sun glint: a long soft band of light on the water toward the sun,
  // additive and subtle — day and dusk only. Its angle follows the sun
  // (setLightMode), so the band always points at the light.
  function glintTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 256, 0);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
    gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.6)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  const glintMaterial = new THREE.MeshBasicMaterial({
    map: glintTexture(), color: 0xfff2c0, transparent: true, opacity: 0.22,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(2600, 150), glintMaterial);
  glint.rotation.x = -Math.PI / 2;
  glint.position.set(1000, -1.2, -5400);
  scene.add(glint);

  // Foam: a thin white ring hugging the shoreline, a rounded rectangle
  // matching the island's footprint, so the island reads as sitting in the
  // water instead of floating over a flat plane.
  const foamMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
  let foam = null;
  {
    function roundedRect(shape, w, h, r) {
      shape.moveTo(-w / 2 + r, -h / 2);
      shape.lineTo(w / 2 - r, -h / 2);
      shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
      shape.lineTo(w / 2, h / 2 - r);
      shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
      shape.lineTo(-w / 2 + r, h / 2);
      shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
      shape.lineTo(-w / 2, -h / 2 + r);
      shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
      return shape;
    }
    const shape = roundedRect(new THREE.Shape(), 2040, 8040, 300);
    shape.holes.push(roundedRect(new THREE.Path(), 1900, 7900, 280));
    const geometry = new THREE.ShapeGeometry(shape, 8);
    geometry.rotateX(-Math.PI / 2);
    foam = new THREE.Mesh(geometry, foamMaterial);
    foam.position.set(0, -1.8, -3750);
    scene.add(foam);
  }

  // Distant mountains: two ridged rings around the far horizon, heights
  // and widths varied so they read as a range, not a row of identical
  // cones — the five tallest peaks carry white snow caps.
  const mountainMaterial = new THREE.MeshStandardMaterial({ color: 0x4d6b52, flatShading: true, roughness: 1 });
  const snowMaterial = new THREE.MeshStandardMaterial({ color: 0xf2f5f7, flatShading: true, roughness: 0.9 });
  const mountains = new THREE.Group();
  const peakHeights = [];
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2 + random() * 0.4;
    const radius = 6800 + random() * 1500;
    const height = 500 + random() * 700;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(900 + random() * 700, height, 5 + Math.floor(random() * 4)), mountainMaterial);
    cone.position.set(Math.cos(angle) * radius, height / 2 - 10, -3750 + Math.sin(angle) * radius);
    cone.rotation.y = random() * Math.PI;
    mountains.add(cone);
    peakHeights.push({ x: cone.position.x, z: cone.position.z, height, radius: cone.geometry.parameters.radius });
  }
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 + 0.35 + random() * 0.4;
    const radius = 5200 + random() * 800;
    const height = 280 + random() * 320;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(650 + random() * 450, height, 5 + Math.floor(random() * 3)), mountainMaterial);
    cone.position.set(Math.cos(angle) * radius, height / 2 - 10, -3750 + Math.sin(angle) * radius);
    cone.rotation.y = random() * Math.PI;
    mountains.add(cone);
  }
  peakHeights.sort((a, b) => b.height - a.height);
  for (let i = 0; i < 5; i += 1) {
    const peak = peakHeights[i];
    // The cap's base sits 30% of the height below the apex, where the cone
    // has tapered to 30% of its base radius — so the cap sits flush.
    const cap = new THREE.Mesh(new THREE.ConeGeometry(peak.radius * 0.3, peak.height * 0.3, 7), snowMaterial);
    cap.position.set(peak.x, peak.height - 10 - peak.height * 0.15, peak.z);
    mountains.add(cap);
  }
  scene.add(mountains);

  // River: a ribbon following the riverbed, just above the ground there.
  const riverMaterial = new THREE.MeshStandardMaterial({ color: 0x3f8fd2, roughness: 0.2, metalness: 0.15 });
  {
    const positions = [];
    const indices = [];
    let vi = 0;
    for (let z = 0; z <= 7500; z += 100) {
      const rc = riverCentre(z);
      const y = 1.4;
      positions.push(rc - 22, y, -z, rc + 22, y, -z);
      if (z > 0) {
        indices.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
      }
      vi += 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    scene.add(new THREE.Mesh(geometry, riverMaterial));
  }

  // Runways: asphalt strips with centreline dashes and edge lines; amber
  // edge lights (instanced small spheres) make the strips findable at night.
  const runwayMaterial = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.9 });
  const lineMaterial = new THREE.MeshBasicMaterial({ color: 0xf2f2e8 });
  const edgeLightGeometry = new THREE.SphereGeometry(1.4, 8, 6);
  const edgeLightMaterial = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const edgeLights = [];
  for (const runway of RUNWAYS) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(RUNWAY_HALF_WIDTH * 2, 1, runway.z1 - runway.z0), runwayMaterial);
    strip.position.set(runway.x, 0.5, -(runway.z0 + runway.z1) / 2);
    scene.add(strip);
    for (let z = runway.z0 + 30; z < runway.z1 - 20; z += 60) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 30), lineMaterial);
      dash.position.set(runway.x, 1.1, -z);
      scene.add(dash);
    }
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.2, runway.z1 - runway.z0), lineMaterial);
      edge.position.set(runway.x + side * (RUNWAY_HALF_WIDTH - 1), 1.1, -(runway.z0 + runway.z1) / 2);
      scene.add(edge);
      for (let z = runway.z0 + 20; z <= runway.z1; z += 60) {
        const light = new THREE.Mesh(edgeLightGeometry, edgeLightMaterial);
        light.position.set(runway.x + side * RUNWAY_HALF_WIDTH, 1.6, -z);
        light.visible = false;
        scene.add(light);
        edgeLights.push(light);
      }
    }
  }

  // Town: a real small coastal town, not a row of identical boxes. The 46
  // seeded buildings are classified by hash into cottages (one storey,
  // gable roof), two-storey houses (set-back upper floor), three-storey
  // blocks (flat roof with a parapet and rooftop plant) and L-shaped
  // houses; one building carries a dome. Every house gets daylight
  // windows (dark glass with a light frame, instanced), a door, most get
  // a chimney, and the town centre gets shop awnings. Three landmarks
  // give the town a skyline: a control tower by North Strip, a striped
  // lighthouse on the west shore, and a church with a spire in the town
  // centre. Street lamps line both streets and glow at night. At night
  // some windows glow amber, as before.
  const LANDMARKS = {
    tower: { x: -90, z: 680 },
    lighthouse: { x: -880, z: 2900 },
    church: { x: 300, z: 3400 },
  };
  const lampSpots = [];
  const wallMaterials = [0xe8dcc8, 0xd8c8b0, 0xc8d8e8, 0xe8c8a8, 0xf2e8d8, 0xd8b8a8].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }),
  );
  const roofMaterials = [0xb0563f, 0x8a4a3a, 0x6a7a9a, 0x9a6a3a, 0x7a4a5a, 0x4a6a5a].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.9 }),
  );
  const awningMaterials = [0xc23a3a, 0x2e6db4, 0x3a9a4a, 0xe8a13a].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }),
  );
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xf2f2e8, roughness: 0.8 });
  const brickMaterial = new THREE.MeshStandardMaterial({ color: 0x9a5a44, roughness: 0.95 });
  const glassMaterial = new THREE.MeshBasicMaterial({ color: 0x1d2b3a });
  const frameMaterial = new THREE.MeshBasicMaterial({ color: 0xf2f2e8 });
  const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x4a3226, roughness: 0.9 });
  const domeMaterial = new THREE.MeshStandardMaterial({ color: 0x3a6ea8, roughness: 0.5, metalness: 0.2 });
  const windowMaterial = new THREE.MeshBasicMaterial({ color: 0xffc45e });
  const town = new THREE.Group();
  const windows = [];
  const nightLights = [];

  /** A gable roof: a triangular prism, ridge along z (rotate the geometry
   * for a ridge along x). The base is slightly wider than the walls, so
   * the eaves overhang. */
  function gableRoofGeometry(width, depth, rise) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  }

  function buildTown(buildings) {
    while (town.children.length > 0) town.remove(town.children[0]);
    windows.length = 0;
    nightLights.length = 0;
    lampSpots.length = 0;
    // Daylight details, collected per building and built as instanced
    // meshes at the end: window frames, window glass, doors, lamp poles,
    // lamp heads, lamp glows. Entries are {x, y, z, rotY, w, h}.
    const frames = [];
    const panes = [];
    const doors = [];
    const poles = [];
    const heads = [];
    const glows = [];
    const dummy = new THREE.Object3D();
    function addBox(mat, cx, y, cz, sx, sy, sz) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(cx, y, cz);
      town.add(m);
      return m;
    }
    // A daylight window on the centre-facing side wall (normal along ±x).
    function xFace(bx, y, bz, face, zOff, bw, w, h) {
      const px = bx + face * (bw / 2 + 0.08);
      const rotY = face > 0 ? Math.PI / 2 : -Math.PI / 2;
      frames.push({ x: px, y, z: -bz + zOff, rotY, w: w + 0.7, h: h + 0.7 });
      panes.push({ x: px + face * 0.07, y, z: -bz + zOff, rotY, w, h });
    }
    // A daylight window on the south face (the side the chase camera sees).
    function sFace(bx, y, bz, xOff, bw, w, h) {
      const pz = -bz + bw / 2 + 0.08;
      frames.push({ x: bx + xOff, y, z: pz, rotY: 0, w: w + 0.7, h: h + 0.7 });
      panes.push({ x: bx + xOff, y, z: pz + 0.07, rotY: 0, w, h });
    }
    function instanced(list, geometry, material) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((e, i) => {
        dummy.position.set(e.x, e.y, e.z);
        dummy.rotation.set(0, e.rotY || 0, 0);
        dummy.scale.set(e.w || 1, e.h || 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      return mesh;
    }
    // The dome house: the building with the largest hash2(i, 23).
    let domeIndex = 0;
    let domeHash = -1;
    buildings.forEach((b, i) => {
      const h = hash2(i, 23);
      if (h > domeHash) { domeHash = h; domeIndex = i; }
    });
    buildings.forEach((building, i) => {
      // Landmarks own their ground: never put a generated house on one.
      if (Math.hypot(building.x - LANDMARKS.church.x, building.z - LANDMARKS.church.z) < 70) return;
      if (Math.hypot(building.x - LANDMARKS.tower.x, building.z - LANDMARKS.tower.z) < 70) return;
      if (Math.hypot(building.x - LANDMARKS.lighthouse.x, building.z - LANDMARKS.lighthouse.z) < 70) return;
      const ground = visualGroundHeight(building.x, building.z, false);
      const bw = building.width;
      const hgt = building.height;
      const wall = wallMaterials[Math.floor(hash2(i, 11) * wallMaterials.length) % wallMaterials.length];
      const roof = roofMaterials[Math.floor(hash2(i, 7) * roofMaterials.length) % roofMaterials.length];
      const face = building.x < 0 ? 1 : -1;
      const ridgeX = hash2(i, 13) < 0.5;
      const kind = hash2(i, 21);
      let type = 'cottage';
      if (i === domeIndex) type = 'dome';
      else if (kind < 0.38) type = 'cottage';
      else if (kind < 0.72) type = 'house';
      else if (kind < 0.88) type = 'block';
      else type = 'lshape';
      let topY;
      let floors;
      if (type === 'cottage') {
        const wallH = Math.max(10, hgt * 0.45);
        addBox(wall, building.x, ground + wallH / 2, -building.z, bw, wallH, bw);
        topY = ground + wallH;
        const roofGeo = gableRoofGeometry(bw + 2, bw + 2, bw * 0.38);
        if (ridgeX) roofGeo.rotateY(Math.PI / 2);
        const rm = new THREE.Mesh(roofGeo, roof);
        rm.position.set(building.x, topY, -building.z);
        town.add(rm);
        floors = 1;
      } else if (type === 'house') {
        const lowerH = hgt * 0.62;
        const upperH = hgt * 0.38;
        addBox(wall, building.x, ground + lowerH / 2, -building.z, bw, lowerH, bw);
        const uw = bw * 0.68;
        addBox(wall, building.x, ground + lowerH + upperH / 2, -building.z, uw, upperH, uw);
        topY = ground + hgt;
        const roofGeo = gableRoofGeometry(uw + 2, uw + 2, uw * 0.38);
        if (ridgeX) roofGeo.rotateY(Math.PI / 2);
        const rm = new THREE.Mesh(roofGeo, roof);
        rm.position.set(building.x, topY, -building.z);
        town.add(rm);
        floors = 2;
      } else if (type === 'block') {
        addBox(wall, building.x, ground + hgt / 2, -building.z, bw, hgt, bw);
        topY = ground + hgt;
        // Flat roof: a slab with a parapet rim around it.
        addBox(roof, building.x, topY + 0.5, -building.z, bw + 1, 1, bw + 1);
        addBox(trimMaterial, building.x, topY + 1.2, -(building.z - bw / 2 - 0.2), bw + 1, 1.4, 0.6);
        addBox(trimMaterial, building.x, topY + 1.2, -(building.z + bw / 2 + 0.2), bw + 1, 1.4, 0.6);
        addBox(trimMaterial, building.x - bw / 2 - 0.2, topY + 1.2, -building.z, 0.6, 1.4, bw + 1);
        addBox(trimMaterial, building.x + bw / 2 + 0.2, topY + 1.2, -building.z, 0.6, 1.4, bw + 1);
        // Rooftop plant: a water tank, an AC box and an antenna.
        const tx = building.x + (hash2(i, 29) < 0.5 ? -bw / 4 : bw / 4);
        const tz = -building.z + (hash2(i, 31) < 0.5 ? -bw / 4 : bw / 4);
        const tank = new THREE.Mesh(
          new THREE.CylinderGeometry(2, 2, 3.2, 10),
          new THREE.MeshStandardMaterial({ color: 0x7a8a9a, roughness: 0.6, metalness: 0.3 }),
        );
        tank.position.set(tx, topY + 2.6, tz);
        town.add(tank);
        const tankCap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 1.4, 10), roof);
        tankCap.position.set(tx, topY + 4.9, tz);
        town.add(tankCap);
        const ax = building.x - (hash2(i, 29) < 0.5 ? -bw / 4 : bw / 4);
        const az = -building.z - (hash2(i, 31) < 0.5 ? -bw / 4 : bw / 4);
        addBox(new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.7 }), ax, topY + 1.6, az, 2.6, 1.2, 2);
        const antenna = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.15, 7, 6),
          new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.6, metalness: 0.4 }),
        );
        antenna.position.set(building.x + bw / 4, topY + 4.5, -building.z - bw / 4);
        town.add(antenna);
        floors = 3;
      } else if (type === 'lshape') {
        const mainH = hgt * 0.7;
        addBox(wall, building.x, ground + mainH / 2, -building.z, bw, mainH, bw);
        topY = ground + mainH;
        const roofGeo = gableRoofGeometry(bw + 2, bw + 2, bw * 0.36);
        if (ridgeX) roofGeo.rotateY(Math.PI / 2);
        const rm = new THREE.Mesh(roofGeo, roof);
        rm.position.set(building.x, topY, -building.z);
        town.add(rm);
        const side = hash2(i, 17) < 0.5 ? -1 : 1;
        const wingW = bw * 0.6;
        const wingH = hgt * 0.45;
        const wingX = building.x + side * (bw / 2 + wingW / 2 - 1);
        addBox(wall, wingX, ground + wingH / 2, -building.z, wingW, wingH, bw * 0.7);
        const wingRoofGeo = gableRoofGeometry(wingW + 2, bw * 0.7 + 2, wingW * 0.36);
        if (!ridgeX) wingRoofGeo.rotateY(Math.PI / 2);
        const wrm = new THREE.Mesh(wingRoofGeo, roof);
        wrm.position.set(wingX, ground + wingH, -building.z);
        town.add(wrm);
        sFace(wingX, ground + wingH * 0.55, building.z, 0, bw * 0.7, 2.4, 3);
        floors = 1;
      } else { // dome
        const wallH = hgt * 0.6;
        addBox(wall, building.x, ground + wallH / 2, -building.z, bw, wallH, bw);
        topY = ground + wallH;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(bw * 0.42, bw * 0.42, 2.5, 12), wall);
        drum.position.set(building.x, topY + 1.25, -building.z);
        town.add(drum);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(bw * 0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
          domeMaterial,
        );
        dome.position.set(building.x, topY + 2.5, -building.z);
        town.add(dome);
        floors = 1;
      }
      // Chimney on the roof, except on flat-roofed blocks (they have plant).
      if (type !== 'block' && hash2(i, 5) < 0.35) {
        const cx = building.x + (hash2(i, 19) < 0.5 ? -bw / 4 : bw / 4);
        const cz = -building.z + (hash2(i, 23) < 0.5 ? -bw / 4 : bw / 4);
        addBox(brickMaterial, cx, topY + 1, cz, 1.6, 4.5, 1.6);
      }
      // Daylight windows: two per floor on the centre-facing side and on
      // the south face, plus a door on the centre-facing side.
      for (let f = 0; f < floors; f += 1) {
        const y = ground + (topY - ground) * ((f + 0.55) / floors);
        for (const off of [-bw / 4, bw / 4]) {
          xFace(building.x, y, building.z, face, off, bw, 2.4, 3.2);
          sFace(building.x, y, building.z, off, bw, 2.4, 3.2);
        }
      }
      doors.push({
        x: building.x + face * (bw / 2 + 0.08),
        y: ground + 2.3,
        z: -building.z,
        rotY: face > 0 ? Math.PI / 2 : -Math.PI / 2,
        w: 3.2,
        h: 4.6,
      });
      // Coloured awning over the door for shop fronts near the centre.
      if (Math.abs(building.z - 3300) < 500 && hash2(i, 31) < 0.45) {
        const awn = new THREE.Mesh(
          new THREE.BoxGeometry(3.4, 0.25, 6.5),
          awningMaterials[Math.floor(hash2(i, 37) * awningMaterials.length) % awningMaterials.length],
        );
        awn.position.set(building.x + face * (bw / 2 + 1.6), ground + 5.6, -building.z);
        awn.rotation.z = -face * 0.3;
        town.add(awn);
      }
      // Night window: one amber pane per house, as before.
      if (hash2(i, 3) < 0.6) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(bw * 0.5, Math.max(3, hgt * 0.2)), windowMaterial);
        win.position.set(building.x + face * (bw / 2 + 0.2), ground + hgt * 0.45, -building.z);
        win.rotation.y = face > 0 ? Math.PI / 2 : -Math.PI / 2;
        win.visible = false;
        town.add(win);
        windows.push(win);
      }
    });
    // ---- landmarks -------------------------------------------------------
    // Control tower by North Strip: a tall shaft, a glass cab that glows
    // amber at night, and a red beacon on the mast.
    {
      const t = LANDMARKS.tower;
      const g = visualGroundHeight(t.x, t.z, false);
      const shaftMat = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, roughness: 0.85 });
      addBox(shaftMat, t.x, g + 15, -t.z, 10, 30, 10);
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(17, 6, 17),
        new THREE.MeshStandardMaterial({ color: 0x2a6a7a, roughness: 0.2, metalness: 0.3 }),
      );
      cab.position.set(t.x, g + 33, -t.z);
      town.add(cab);
      const cabLight = new THREE.Mesh(new THREE.BoxGeometry(17.4, 1.2, 17.4), windowMaterial);
      cabLight.position.set(t.x, g + 33, -t.z);
      cabLight.visible = false;
      town.add(cabLight);
      nightLights.push(cabLight);
      addBox(trimMaterial, t.x, g + 36.5, -t.z, 18, 1, 18);
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.2, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.6, metalness: 0.4 }),
      );
      mast.position.set(t.x, g + 40, -t.z);
      town.add(mast);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
      beacon.position.set(t.x, g + 44.2, -t.z);
      beacon.visible = false;
      town.add(beacon);
      nightLights.push(beacon);
    }
    // Lighthouse on the west shore: striped bands, a glass light room and
    // a lamp that glows at night.
    {
      const l = LANDMARKS.lighthouse;
      const g = visualGroundHeight(l.x, l.z, false);
      const stone = new THREE.MeshStandardMaterial({ color: 0xb8b0a0, roughness: 0.95 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7.5, 4, 12), stone);
      base.position.set(l.x, g + 2, -l.z);
      town.add(base);
      const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.8 });
      const red = new THREE.MeshStandardMaterial({ color: 0xc23a3a, roughness: 0.8 });
      let y = g + 4;
      let r = 5.2;
      for (let b = 0; b < 4; b += 1) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.4, r, 6, 12), b % 2 === 0 ? white : red);
        band.position.set(l.x, y + 3, -l.z);
        town.add(band);
        y += 6;
        r -= 0.4;
      }
      const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 10), glassMaterial);
      lampRoom.position.set(l.x, y + 2, -l.z);
      town.add(lampRoom);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
      lamp.position.set(l.x, y + 2, -l.z);
      town.add(lamp);
      nightLights.push(lamp);
      const lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture('rgba(255, 233, 168, 0.9)', 'rgba(255, 233, 168, 0.25)'),
        transparent: true, depthWrite: false, fog: false,
      }));
      lampGlow.position.set(l.x, y + 2, -l.z);
      lampGlow.scale.set(26, 26, 1);
      lampGlow.visible = false;
      town.add(lampGlow);
      nightLights.push(lampGlow);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 3, 10), red);
      cap.position.set(l.x, y + 5.5, -l.z);
      town.add(cap);
    }
    // Church in the town centre: white nave, dark gable roof, a steeple
    // with a spire, a door on the south face and windows on the sides.
    {
      const c = LANDMARKS.church;
      const g = visualGroundHeight(c.x, c.z, false);
      const white = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.85 });
      const slate = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, flatShading: true, roughness: 0.9 });
      addBox(white, c.x, g + 6, -c.z, 20, 12, 26);
      const roofGeo = gableRoofGeometry(22, 28, 7);
      const churchRoof = new THREE.Mesh(roofGeo, slate);
      churchRoof.position.set(c.x, g + 12, -c.z);
      town.add(churchRoof);
      addBox(white, c.x, g + 11, -(c.z - 13), 8, 22, 8);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(5.2, 13, 4), slate);
      spire.position.set(c.x, g + 28.5, -(c.z - 13));
      spire.rotation.y = Math.PI / 4;
      town.add(spire);
      doors.push({ x: c.x, y: g + 2.6, z: -(c.z - 17) + 0.08, rotY: 0, w: 4, h: 5.2 });
      for (const off of [-6, 6]) {
        xFace(c.x, g + 7, c.z, 1, off, 20, 2.4, 3.2);
        xFace(c.x, g + 7, c.z, -1, off, 20, 2.4, 3.2);
      }
    }
    // Street lamps along both streets, skipping any that would stand
    // inside a building or on the church.
    for (const side of [-1, 1]) {
      for (let z = 900; z <= 5700; z += 400) {
        const x = side * 272;
        if (buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 25)) continue;
        if (Math.hypot(x - LANDMARKS.church.x, z - LANDMARKS.church.z) < 30) continue;
        const g = visualGroundHeight(x, z, false);
        lampSpots.push({ x, z });
        poles.push({ x, y: g + 2.6, z: -z, rotY: 0, w: 1, h: 1 });
        heads.push({ x, y: g + 5.3, z: -z, rotY: 0, w: 1, h: 1 });
        glows.push({ x, y: g + 4.9, z: -z, rotY: 0, w: 1, h: 1 });
      }
    }
    // Daylight details as instanced meshes: frames, glass, doors, poles,
    // heads. The lamp glows are one instanced mesh that lights at night.
    if (frames.length > 0) town.add(instanced(frames, new THREE.PlaneGeometry(1, 1), frameMaterial));
    if (panes.length > 0) town.add(instanced(panes, new THREE.PlaneGeometry(1, 1), glassMaterial));
    if (doors.length > 0) town.add(instanced(doors, new THREE.PlaneGeometry(1, 1), doorMaterial));
    if (poles.length > 0) {
      town.add(instanced(
        poles,
        new THREE.CylinderGeometry(0.18, 0.24, 5.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.6, metalness: 0.4 }),
      ));
    }
    if (heads.length > 0) {
      town.add(instanced(
        heads,
        new THREE.BoxGeometry(1.5, 0.5, 0.7),
        new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.6, metalness: 0.4 }),
      ));
    }
    if (glows.length > 0) {
      const glowMesh = instanced(
        glows,
        new THREE.SphereGeometry(0.6, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffc45e }),
      );
      glowMesh.visible = false;
      town.add(glowMesh);
      nightLights.push(glowMesh);
    }
  }
  scene.add(town);

  // Streets: dark ribbons following the visual ground through the town —
  // two along the island, one across — so the town has roads, not just
  // houses on grass.
  {
    const streetMaterial = new THREE.MeshBasicMaterial({ color: 0x2e3238 });
    function streetRibbon(points, width) {
      const positions = [];
      const indices = [];
      let vi = 0;
      for (let i = 0; i < points.length; i += 1) {
        const p = points[i];
        const q = points[Math.min(i + 1, points.length - 1)];
        const r = points[Math.max(i - 1, 0)];
        const dx = q.x - r.x;
        const dz = q.z - r.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = (-dz / len) * width / 2;
        const nz = (dx / len) * width / 2;
        const y1 = visualGroundHeight(p.x + nx, p.z + nz, false) + 0.5;
        const y2 = visualGroundHeight(p.x - nx, p.z - nz, false) + 0.5;
        positions.push(p.x + nx, y1, -(p.z + nz), p.x - nx, y2, -(p.z - nz));
        if (i > 0) indices.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
        vi += 2;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return new THREE.Mesh(geometry, streetMaterial);
    }
    const along = [];
    for (let z = 800; z <= 5800; z += 200) along.push({ x: 0, z });
    scene.add(streetRibbon(along.map((p) => ({ x: -280, z: p.z })), 12));
    scene.add(streetRibbon(along.map((p) => ({ x: 280, z: p.z })), 12));
    const across = [];
    for (let x = -500; x <= 500; x += 200) across.push({ x, z: 3300 });
    scene.add(streetRibbon(across, 12));
  }

  // Harbour: a wooden pier on the west coast and three small boats on the
  // water beside it, so the town has a working waterfront.
  {
    const pierMaterial = new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.95 });
    const pier = new THREE.Mesh(new THREE.BoxGeometry(90, 2, 8), pierMaterial);
    pier.position.set(-945, 0, -3000);
    scene.add(pier);
    const hullColours = [0xf2f2ee, 0x3a6ea8, 0xb0563f];
    const boatSpots = [
      { x: -975, z: 2950, heading: 0.3 },
      { x: -990, z: 3050, heading: -0.4 },
      { x: -965, z: 3130, heading: 0.1 },
    ];
    boatSpots.forEach((spot, i) => {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(9, 1.6, 3.5),
        new THREE.MeshStandardMaterial({ color: hullColours[i % hullColours.length], roughness: 0.7 }),
      );
      boat.add(hull);
      const bow = new THREE.Mesh(
        new THREE.ConeGeometry(1.75, 3, 4),
        new THREE.MeshStandardMaterial({ color: hullColours[i % hullColours.length], roughness: 0.7 }),
      );
      bow.rotation.z = -Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(6, 0, 0);
      boat.add(bow);
      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(3, 1.5, 2.5),
        new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.8 }),
      );
      cabin.position.set(-1, 1.5, 0);
      boat.add(cabin);
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.15, 7, 6),
        new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.9 }),
      );
      mast.position.set(0.5, 4.5, 0);
      boat.add(mast);
      boat.position.set(spot.x, -1.7, -spot.z);
      boat.rotation.y = spot.heading;
      scene.add(boat);
    });
  }

  // North Strip furniture: two hangars with curved roofs and doors facing
  // the runway, a windsock by the threshold, and taxiway strips joining
  // the runway to the hangars — so the airfield reads as worked, not bare.
  {
    const hangarWallMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.85 });
    const hangarRoofMaterial = new THREE.MeshStandardMaterial({ color: 0x5a6a5a, flatShading: true, roughness: 0.9 });
    const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.9 });
    function hangarRoofGeometry() {
      const shape = new THREE.Shape();
      shape.moveTo(-13, 0);
      shape.absarc(0, 0, 13, Math.PI, 0, true);
      shape.lineTo(13, 0);
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 22, bevelEnabled: false });
      geometry.translate(0, 0, -11);
      return geometry;
    }
    const roofGeometry = hangarRoofGeometry();
    for (const hangar of [{ x: 75, z: 300, door: -1 }, { x: -75, z: 430, door: 1 }]) {
      const ground = visualGroundHeight(hangar.x, hangar.z, false);
      const box = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 22), hangarWallMaterial);
      box.position.set(hangar.x, ground + 5, -hangar.z);
      scene.add(box);
      const roof = new THREE.Mesh(roofGeometry, hangarRoofMaterial);
      roof.position.set(hangar.x, ground + 10, -hangar.z);
      scene.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 16), doorMaterial);
      door.position.set(hangar.x + hangar.door * 13.3, ground + 4, -hangar.z);
      scene.add(door);
      // Door frame (trim strips around the door), an orange signboard
      // stripe above it, and a roof vent — so the hangar reads as a
      // hangar, not a blank shed.
      const fx = hangar.x + hangar.door * 13.4;
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 17.6), trimMaterial);
      frameTop.position.set(fx, ground + 8.6, -hangar.z);
      scene.add(frameTop);
      for (const sz of [-8.4, 8.4]) {
        const frameSide = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.6, 0.9), trimMaterial);
        frameSide.position.set(fx, ground + 4.3, -hangar.z + sz);
        scene.add(frameSide);
      }
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 1.6, 20),
        new THREE.MeshStandardMaterial({ color: 0xff8c2e, roughness: 0.7 }),
      );
      sign.position.set(fx, ground + 9, -hangar.z);
      scene.add(sign);
      const vent = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 2, 8),
        new THREE.MeshStandardMaterial({ color: 0x6a7076, roughness: 0.7, metalness: 0.3 }),
      );
      vent.position.set(hangar.x, ground + 23.5, -hangar.z);
      scene.add(vent);
    }
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.6, metalness: 0.4 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 12, 6), poleMaterial);
    pole.position.set(45, 6, -60);
    scene.add(pole);
    const sock = new THREE.Mesh(
      new THREE.ConeGeometry(0.9, 4.5, 8),
      new THREE.MeshStandardMaterial({ color: 0xff8c2e, roughness: 0.8 }),
    );
    sock.rotation.x = -Math.PI / 2;
    sock.position.set(45, 12, -62.25);
    scene.add(sock);
    for (const taxiway of [{ x: 47.5, z: 300 }, { x: -47.5, z: 430 }]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(55, 0.4, 9), runwayMaterial);
      strip.position.set(taxiway.x, 0.7, -taxiway.z);
      scene.add(strip);
    }
  }

  // Trees and rocks, instanced: one draw call for all trunks, one for all
  // foliage, one for all rocks. Built lazily on the first frame (like the
  // town) because placement avoids the town's buildings. Trees stay clear
  // of the river, the canyon valley, the runways and the beach, and sit on
  // the visual ground.
  let sceneryBuilt = false;
  function buildScenery(buildings) {
    const dummy = new THREE.Object3D();
    const spots = [];
    let guard = 0;
    while (spots.length < 140 && guard < 4000) {
      guard += 1;
      const x = (sceneryRandom() * 2 - 1) * 900;
      const z = 100 + sceneryRandom() * 7500;
      if (Math.abs(x - riverCentre(z)) < 130) continue;
      if (Math.abs(x) < 80 && ((z > -100 && z < 700) || (z > 6800 && z < 7600))) continue;
      if (buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 45)) continue;
      if (Math.hypot(x - LANDMARKS.tower.x, z - LANDMARKS.tower.z) < 45) continue;
      if (Math.hypot(x - LANDMARKS.lighthouse.x, z - LANDMARKS.lighthouse.z) < 45) continue;
      if (Math.hypot(x - LANDMARKS.church.x, z - LANDMARKS.church.z) < 45) continue;
      if (lampSpots.some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue;
      if (shoreFactor(x, z) < 0.35) continue;
      spots.push({ x, z, s: 0.7 + sceneryRandom() * 0.9 });
    }
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.7, 1.1, 5, 5),
      new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.95 }),
      spots.length,
    );
    const foliage = new THREE.InstancedMesh(
      new THREE.ConeGeometry(4.2, 13, 6),
      new THREE.MeshStandardMaterial({ color: 0x3a6a2e, flatShading: true, roughness: 0.95 }),
      spots.length,
    );
    spots.forEach((spot, i) => {
      const gy = visualGroundHeight(spot.x, spot.z, false);
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(spot.x, gy + 2.5 * spot.s, -spot.z);
      dummy.scale.setScalar(spot.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(spot.x, gy + 11.5 * spot.s, -spot.z);
      dummy.updateMatrix();
      foliage.setMatrixAt(i, dummy.matrix);
    });
    scene.add(trunks);
    scene.add(foliage);
    const rockSpots = [];
    guard = 0;
    while (rockSpots.length < 50 && guard < 2000) {
      guard += 1;
      const x = (sceneryRandom() * 2 - 1) * 900;
      const z = 100 + sceneryRandom() * 7500;
      if (Math.abs(x - riverCentre(z)) < 100) continue;
      if (Math.abs(x) < 80 && ((z > -100 && z < 700) || (z > 6800 && z < 7600))) continue;
      if (buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 40)) continue;
      if (Math.hypot(x - LANDMARKS.tower.x, z - LANDMARKS.tower.z) < 40) continue;
      if (Math.hypot(x - LANDMARKS.lighthouse.x, z - LANDMARKS.lighthouse.z) < 40) continue;
      if (Math.hypot(x - LANDMARKS.church.x, z - LANDMARKS.church.z) < 40) continue;
      if (lampSpots.some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue;
      if (shoreFactor(x, z) < 0.2) continue;
      rockSpots.push({ x, z, s: 0.5 + sceneryRandom() * 1.7, r: sceneryRandom() * Math.PI });
    }
    const rocks = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(3, 0),
      new THREE.MeshStandardMaterial({ color: 0x8a8a8a, flatShading: true, roughness: 1 }),
      rockSpots.length,
    );
    rockSpots.forEach((spot, i) => {
      const gy = visualGroundHeight(spot.x, spot.z, false);
      dummy.position.set(spot.x, gy + 1, -spot.z);
      dummy.scale.setScalar(spot.s);
      dummy.rotation.set(0, spot.r, 0);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    });
    scene.add(rocks);
  }

  // Rings: six torus meshes, repositioned and recoloured from the world state
  // every frame (the mission decides how many exist and which is next).
  const ringGeometry = new THREE.TorusGeometry(55, 3, 12, 48);
  const ringMaterials = [];
  const rings = [];
  const ringGlowTexture = glowTexture('rgba(255, 215, 94, 0.7)', 'rgba(255, 215, 94, 0.15)');
  for (let i = 0; i < 6; i += 1) {
    const material = new THREE.MeshStandardMaterial({
      color: 0x9fb4c8, metalness: 0.5, roughness: 0.4, emissive: 0x000000, emissiveIntensity: 1,
      transparent: true, opacity: 0.9,
    });
    ringMaterials.push(material);
    const mesh = new THREE.Mesh(ringGeometry, material);
    mesh.visible = false;
    scene.add(mesh);
    rings.push(mesh);
  }
  const ringGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: ringGlowTexture, transparent: true, depthWrite: false, fog: false,
  }));
  ringGlow.scale.set(170, 170, 1);
  ringGlow.visible = false;
  scene.add(ringGlow);

  // ---- the LIGH-X1 fighter, built from primitives -----------------------
  const jet = new THREE.Group();
  const jetTop = new THREE.MeshStandardMaterial({ color: 0x93a7ba, metalness: 0.55, roughness: 0.45, flatShading: true });
  const jetDark = new THREE.MeshStandardMaterial({ color: 0x4c5e70, metalness: 0.55, roughness: 0.5, flatShading: true });
  const jetOrange = new THREE.MeshStandardMaterial({ color: 0xff8c2e, metalness: 0.4, roughness: 0.5, flatShading: true });
  const canopyMaterial = new THREE.MeshStandardMaterial({ color: 0x35b6d9, metalness: 0.2, roughness: 0.08 });
  const exhaustMaterial = new THREE.MeshStandardMaterial({ color: 0x22262c, metalness: 0.8, roughness: 0.4 });
  // Twin afterburner flames, two layers each: a short orange outer cone and
  // a brighter inner core. Both are small on purpose — at cruise throttle
  // they read as afterburner flames, not torches — and their length is
  // capped so they never dominate the jet in daylight.
  const flameOuterMaterial = new THREE.MeshBasicMaterial({
    color: 0xff7a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const flameCoreMaterial = new THREE.MeshBasicMaterial({
    color: 0xffe9a8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  {
    // Nose cone, mid fuselage, tapered rear — nose toward -z.
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.0, 4.2, 12), jetTop);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0, -4.4);
    jet.add(nose);
    const mid = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, 5.5, 12), jetTop);
    mid.rotation.x = Math.PI / 2;
    mid.position.set(0, 0, -0.6);
    jet.add(mid);
    const rear = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 0.95, 3.2, 12), jetDark);
    rear.rotation.x = Math.PI / 2;
    rear.position.set(0, 0, 3.4);
    jet.add(rear);
    // Canopy: teal glass bubble.
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), canopyMaterial);
    canopy.scale.set(0.72, 0.55, 2.1);
    canopy.position.set(0, 0.85, -2.2);
    jet.add(canopy);
    // Wings: swept trapezoids, extruded flat, mirrored. Orange tip panels.
    function wingShape() {
      const shape = new THREE.Shape();
      shape.moveTo(0, 2.0);
      shape.lineTo(6.0, -0.8);
      shape.lineTo(6.0, -2.2);
      shape.lineTo(0, -3.0);
      shape.closePath();
      return shape;
    }
    const wingGeometry = new THREE.ExtrudeGeometry(wingShape(), { depth: 0.22, bevelEnabled: false });
    wingGeometry.rotateX(-Math.PI / 2);
    wingGeometry.translate(0, -0.11, 0);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeometry, jetTop);
      wing.scale.x = side;
      wing.position.set(0, 0, 0.6);
      jet.add(wing);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.24, 1.5), jetOrange);
      tip.position.set(side * 5.7, 0, 0.6 + 0.4);
      tip.rotation.y = side * 0.42;
      jet.add(tip);
      // Canards: small foreplanes behind the canopy.
      const canard = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.16, 1.5), jetDark);
      canard.position.set(side * 1.7, 0.1, -3.4);
      canard.rotation.y = side * -0.35;
      jet.add(canard);
      // Twin canted tails, dark with an orange leading edge.
      const finGroup = new THREE.Group();
      finGroup.position.set(side * 1.0, 0.7, 3.8);
      finGroup.rotation.z = side * -0.3;
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0);
      finShape.lineTo(2.4, 0);
      finShape.lineTo(1.7, 2.7);
      finShape.lineTo(0.3, 2.9);
      finShape.closePath();
      const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: 0.18, bevelEnabled: false });
      finGeometry.rotateY(Math.PI / 2);
      const fin = new THREE.Mesh(finGeometry, jetDark);
      finGroup.add(fin);
      const finEdge = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.5, 0.3), jetOrange);
      finEdge.position.set(0, 1.35, -1.05);
      finEdge.rotation.x = 0.28;
      finGroup.add(finEdge);
      jet.add(finGroup);
      // Exhaust nozzle + afterburner flame + nav light.
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 1.3, 10), exhaustMaterial);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.85, 0, 5.2);
      jet.add(nozzle);
    }
    // Twin afterburner flames: short two-layer cones pointing back, length
    // follows throttle but stays capped (outer 2.0 m, core 1.3 m at scale 1).
    const flameOuterGeometry = new THREE.ConeGeometry(0.42, 2.0, 10);
    flameOuterGeometry.rotateX(Math.PI / 2);
    const flameCoreGeometry = new THREE.ConeGeometry(0.22, 1.3, 10);
    flameCoreGeometry.rotateX(Math.PI / 2);
    const flames = [];
    for (const side of [-1, 1]) {
      const outer = new THREE.Mesh(flameOuterGeometry, flameOuterMaterial);
      outer.position.set(side * 0.85, 0, 6.5);
      jet.add(outer);
      const core = new THREE.Mesh(flameCoreGeometry, flameCoreMaterial);
      core.position.set(side * 0.85, 0, 6.3);
      jet.add(core);
      flames.push(outer, core);
    }
    jet.userData.flames = flames;
    // Afterburner light: an orange point light at the tail.
    const burnerLight = new THREE.PointLight(0xff8c2e, 0, 40, 2);
    burnerLight.position.set(0, 0, 7);
    jet.add(burnerLight);
    jet.userData.burnerLight = burnerLight;
    // Nav lights: red port, green starboard, white tail strobe.
    const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff6b5e }));
    navRed.position.set(-6, 0, 0.6);
    jet.add(navRed);
    const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7ee787 }));
    navGreen.position.set(6, 0, 0.6);
    jet.add(navGreen);
    const navWhite = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    navWhite.position.set(0, 0.3, 6.4);
    jet.add(navWhite);
    jet.userData.navLights = [navRed, navGreen, navWhite];
  }
  jet.rotation.order = 'YXZ';
  scene.add(jet);

  // Blob shadow: a soft dark ellipse on the ground under the jet, following
  // its ground position and shrinking with altitude, so the aircraft reads
  // as flying over the world instead of floating on it. Updated in draw().
  const blobShadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({
      map: glowTexture('rgba(0, 0, 0, 0.55)', 'rgba(0, 0, 0, 0.25)'),
      transparent: true, opacity: 0.45, depthWrite: false,
    }),
  );
  blobShadow.rotation.x = -Math.PI / 2;
  scene.add(blobShadow);

  // ---- per-frame state ----------------------------------------------------
  // null until the first draw applies the matching configuration; starting
  // at 'day' would make the first setLightMode('day') a no-op and leave the
  // night sky, stars and moon visible in the day mission.
  let mode = null;
  let night = false;
  let terrainRace = false;
  let townBuilt = false;
  const projected = new THREE.Vector3();

  /** Apply the mission's light: day, night, or the race's dusk. The race
   * also raises the visual canyon walls (applyTerrain) — the physics
   * ground never changes. */
  function setLightMode(value) {
    if (value === mode) return;
    mode = value;
    night = value === 'night';
    const race = value === 'race';
    skyDay.visible = !night && !race;
    skyNight.visible = night;
    skyRace.visible = race;
    stars.visible = night;
    sunSprite.visible = !night;
    moonSprite.visible = night;
    sunCore.visible = !night;
    moonCore.visible = night;
    clouds.visible = !night;
    birds.visible = !night;
    glint.visible = !night;
    for (const light of edgeLights) light.visible = night;
    for (const win of windows) win.visible = night || race;
    for (const light of nightLights) light.visible = night || race;
    for (const nav of jet.userData.navLights) nav.visible = night;
    if (race !== terrainRace) {
      terrainRace = race;
      applyTerrain(race);
    }
    if (night) {
      // Night stays dark, but the terrain must still read as shapes: the
      // moon light and the sky/ground fill are lifted a touch, and the
      // material tints are lightened so the island, river and town are
      // visible instead of near-black.
      scene.fog = new THREE.Fog(0x101a2e, 600, 4500);
      sun.intensity = 0.85;
      sun.color.set(0xbfd0ff);
      sun.position.set(-700, 1300, -3000);
      hemi.intensity = 0.62;
      hemi.color.set(0x1a2440);
      hemi.groundColor.set(0x16202e);
      ambient.intensity = 0.22;
      terrainMaterial.color.set(0x707f88);
      seaMaterial.color.set(0x101f33);
      mountainMaterial.color.set(0x1e2a3f);
      riverMaterial.color.set(0x1e3f6e);
      foamMaterial.opacity = 0.15;
    } else if (race) {
      // Dusk: a low orange sun on the horizon, warm haze, purple-brown
      // mountains and a dusk-blue sea — clearly a different time of day
      // from the bright day mission and the dark night one.
      scene.fog = new THREE.Fog(0xe8a06a, 900, 6500);
      sun.intensity = 2.2;
      sun.color.set(0xff9a3c);
      sun.position.set(2400, 450, -6800);
      hemi.intensity = 0.75;
      hemi.color.set(0xd89a5a);
      hemi.groundColor.set(0x6a4a2a);
      ambient.intensity = 0.22;
      ambient.color.set(0xffc890);
      terrainMaterial.color.set(0xffd9b0);
      seaMaterial.color.set(0x3a4a6a);
      mountainMaterial.color.set(0x5a3a4a);
      riverMaterial.color.set(0x4a6a9a);
      cloudMaterial.color.set(0xffd9b0);
      sunSprite.position.set(2800, 500, -6800);
      sunSprite.scale.set(520, 520, 1);
      sunSprite.material.color.set(0xffb36b);
      sunCore.position.copy(sunSprite.position);
      sunCore.scale.set(300, 300, 1);
      sunCore.material.color.set(0xffb36b);
      glintMaterial.color.set(0xff9a3c);
      glintMaterial.opacity = 0.18;
      glint.rotation.z = Math.atan2(6800, 2800);
      foamMaterial.opacity = 0.3;
    } else {
      scene.fog = new THREE.Fog(0xcfe6f2, 900, 6500);
      sun.intensity = 2.6;
      sun.color.set(0xfff2d8);
      sun.position.set(900, 1600, -2500);
      hemi.intensity = 0.9;
      hemi.color.set(0xbcd8f0);
      hemi.groundColor.set(0x5d9a4e);
      ambient.intensity = 0.25;
      ambient.color.set(0xffffff);
      terrainMaterial.color.set(0xffffff);
      // White: the sea's vertex colours carry the gradient.
      seaMaterial.color.set(0xffffff);
      mountainMaterial.color.set(0x4d6b52);
      riverMaterial.color.set(0x3f8fd2);
      cloudMaterial.color.set(0xffffff);
      sunSprite.position.set(2600, 1700, -6800);
      sunSprite.scale.set(420, 420, 1);
      sunSprite.material.color.set(0xffffff);
      sunCore.position.copy(sunSprite.position);
      sunCore.scale.set(170, 170, 1);
      sunCore.material.color.set(0xffffff);
      glintMaterial.color.set(0xfff2c0);
      glintMaterial.opacity = 0.22;
      glint.rotation.z = Math.atan2(6800, 2600);
      foamMaterial.opacity = 0.35;
    }
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /** Project a world point (x, alt, z) into the 1280x720 logical screen, or
   * null when it is behind the camera. The HUD overlay draws in the same
   * logical space, so the reticle lands on the ring. */
  function project(x, y, z) {
    projected.set(x, y, -z).project(camera);
    if (projected.z > 1) return null;
    return {
      x: (projected.x * 0.5 + 0.5) * FIELD.width,
      y: (-projected.y * 0.5 + 0.5) * FIELD.height,
      scale: (FIELD.height / 2) / Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, camera.position.distanceTo(new THREE.Vector3(x, y, -z))),
    };
  }

  /** Paint one frame from the world state. */
  function draw(state, screen) {
    setLightMode(state.mission);
    if (!townBuilt) {
      buildTown(state.buildings);
      townBuilt = true;
      // buildTown runs after the first setLightMode, so apply the night
      // visibility here too — otherwise the amber windows and lamp glows
      // would stay hidden on the first night frame and never be toggled.
      for (const win of windows) win.visible = night || terrainRace;
      for (const light of nightLights) light.visible = night || terrainRace;
    }
    if (!sceneryBuilt) {
      buildScenery(state.buildings);
      sceneryBuilt = true;
    }
    const plane = state.plane;
    const jetPosition = new THREE.Vector3(plane.x, plane.alt, -plane.z);
    jet.position.copy(jetPosition);
    jet.rotation.y = -plane.heading;
    jet.rotation.x = plane.pitch;
    jet.rotation.z = -plane.roll;
    const throttle = plane.throttle;
    for (const flame of jet.userData.flames) {
      // Capped: outer cone at most ~1.9 m, core ~1.2 m, even at full throttle.
      flame.scale.set(1, 1, 0.35 + throttle * 0.6);
      flame.visible = throttle > 0.05;
    }
    jet.userData.burnerLight.intensity = throttle * 22;

    // Blob shadow on the ground under the jet: over the sea it sits on the
    // water; over land it follows the visual ground. It shrinks and fades
    // with altitude, and reads dimmer at night.
    {
      const overSea = Math.abs(plane.x) > 950 || plane.z < -200 || plane.z > 7700;
      const groundY = overSea ? -2.5 : visualGroundHeight(plane.x, plane.z, terrainRace);
      const altAbove = Math.max(0, plane.alt - groundY);
      const shadowScale = clamp(1.15 - altAbove / 500, 0.3, 1.15);
      blobShadow.position.set(plane.x, groundY + 0.8, -plane.z);
      blobShadow.scale.set(14 * shadowScale, 9 * shadowScale, 1);
      blobShadow.material.opacity = clamp(0.5 - altAbove / 700, 0.1, 0.5) * (night ? 0.6 : 1);
    }

    // Chase camera first: the ring distance fade below uses this frame's
    // camera position, not the previous frame's.
    const sinH = Math.sin(plane.heading);
    const cosH = Math.cos(plane.heading);
    camera.position.set(
      plane.x - sinH * 30,
      plane.alt + 10,
      -plane.z + cosH * 30,
    );
    camera.lookAt(
      plane.x + sinH * 80,
      Math.max(2, plane.alt - 2),
      -plane.z - cosH * 80,
    );

    // Rings: reposition and recolour from the world state.
    let nextRing = null;
    for (let i = 0; i < rings.length; i += 1) {
      const mesh = rings[i];
      const ring = state.rings[i];
      if (!ring) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(ring.x, ring.alt, -ring.z);
      const material = ringMaterials[i];
      const isNext = i === state.ringIndex && state.phase === 'rings';
      if (ring.passed) {
        material.color.set(0x58d68d);
        material.emissive.set(0x1a5c34);
        material.emissiveIntensity = 0.6;
        material.opacity = 0.9;
      } else if (isNext) {
        material.color.set(night ? 0xffd75e : 0xffc93c);
        material.emissive.set(0xffb020);
        material.emissiveIntensity = night ? 1.6 : 0.7;
        material.opacity = 1;
        nextRing = ring;
      } else {
        // Later rings: pale sunlit gold by day — the old grey-blue went
        // dark on its shadow side and read as black hoops against the sky —
        // dim blue-grey at night, fading with distance in both so far rings
        // read as distant, not stark.
        if (night) {
          material.color.set(0x5a6b80);
          material.emissive.set(0x1c2836);
          material.emissiveIntensity = 0.8;
        } else {
          material.color.set(0xe3cf8e);
          material.emissive.set(0x8a6d2f);
          material.emissiveIntensity = 0.45;
        }
        const ringDist = camera.position.distanceTo(mesh.position);
        material.opacity = clamp(1.05 - ringDist / 2600, 0.35, 0.9);
      }
    }
    if (nextRing && night) {
      ringGlow.position.set(nextRing.x, nextRing.alt, -nextRing.z);
      // Fade the halo as the ring gets close: at 236 m the torus itself is
      // big enough, and a full-strength glow would wash out the scene.
      const dist = camera.position.distanceTo(ringGlow.position);
      ringGlow.material.opacity = Math.min(1, Math.max(0.3, dist / 600));
      ringGlow.visible = true;
    } else {
      ringGlow.visible = false;
    }

    renderer.render(scene, camera);
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, project };
}
