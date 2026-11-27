// The 3D scene: Three.js (vendored, game/vendor/three.module.min.js) renders
// Coral Bay as a low-poly island — displaced terrain with field colours, a
// sea, a river ribbon, two runways, a town, gold rings and the LIGH-X1
// fighter built from code primitives — while the neon HUD stays a 2D canvas
// overlay (render.js). World coordinates are the same as the 2D game:
// x east-west, z north along the course, alt up. Three.js flips z, so world
// (x, alt, z) becomes three (x, alt, -z); heading 0 flies toward -z.
import * as THREE from 'three';
import { FIELD, NIGHT_PALETTE, PALETTE, RUNWAYS, RUNWAY_HALF_WIDTH } from './config.js';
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

/** The field colour of one 100 m cell, the same hash the 2D game used. */
function cellColour(x, z, palette) {
  const colours = [palette.fieldA, palette.fieldB, palette.fieldC, palette.fieldD];
  const wx = Math.floor(x / 100);
  const wz = Math.floor(z / 100);
  return colours[Math.floor(hash2(wx, wz) * colours.length) % colours.length];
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

  // ---- lights ------------------------------------------------------------
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
  sun.position.set(900, 1600, -2500);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbcd8f0, 0x5d9a4e, 0.9);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.25);
  scene.add(ambient);

  // ---- sky: two gradient domes (day / night), toggled by mission --------
  function skyDome(top, mid, low) {
    const geometry = new THREE.SphereGeometry(9500, 24, 16);
    const colours = [];
    const position = geometry.attributes.position;
    const cTop = new THREE.Color(top);
    const cMid = new THREE.Color(mid);
    const cLow = new THREE.Color(low);
    const tmp = new THREE.Color();
    for (let i = 0; i < position.count; i += 1) {
      const y = position.getY(i) / 9500;
      if (y > 0.25) tmp.copy(cMid).lerp(cTop, (y - 0.25) / 0.75);
      else tmp.copy(cLow).lerp(cMid, (y + 0.12) / 0.37);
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
  const skyDay = skyDome(PALETTE.skyTop, PALETTE.skyMid, PALETTE.skyLow);
  const skyNight = skyDome(NIGHT_PALETTE.skyTop, NIGHT_PALETTE.skyMid, NIGHT_PALETTE.skyLow);
  scene.add(skyDay);
  scene.add(skyNight);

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

  // Day clouds: flattened white blobs, fixed by the seed.
  const clouds = new THREE.Group();
  const cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
  for (let i = 0; i < 14; i += 1) {
    const puff = new THREE.Group();
    const n = 2 + Math.floor(random() * 2);
    for (let j = 0; j < n; j += 1) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMaterial);
      ball.position.set(j * 55 - n * 26, (random() - 0.5) * 10, (random() - 0.5) * 24);
      ball.scale.set(58 + random() * 46, 13 + random() * 7, 34 + random() * 18);
      puff.add(ball);
    }
    puff.position.set((random() - 0.5) * 1700, 330 + random() * 170, -(400 + random() * 6800));
    clouds.add(puff);
  }
  scene.add(clouds);

  // ---- terrain: displaced plane, vertex colours by field cell ------------
  const terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  const terrainGeometry = new THREE.PlaneGeometry(1900, 7900, 95, 200);
  terrainGeometry.rotateX(-Math.PI / 2);
  terrainGeometry.translate(0, 0, -3750);
  {
    const position = terrainGeometry.attributes.position;
    const colours = [];
    const tmp = new THREE.Color();
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const worldZ = -position.getZ(i);
      position.setY(i, terrainHeight(x, worldZ));
      tmp.set(cellColour(x, worldZ, PALETTE));
      colours.push(tmp.r, tmp.g, tmp.b);
    }
    terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    terrainGeometry.computeVertexNormals();
  }
  const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
  scene.add(terrain);

  // Sea: a flat plane under and around the island, below the lowest ground.
  const seaMaterial = new THREE.MeshStandardMaterial({ color: 0x2f6fb8, roughness: 0.9, metalness: 0.0 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), seaMaterial);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, -2.5, -3750);
  scene.add(sea);

  // Distant mountains: dark cones ringing the far horizon.
  const mountainMaterial = new THREE.MeshStandardMaterial({ color: 0x4d6b52, flatShading: true, roughness: 1 });
  const mountains = new THREE.Group();
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2 + random() * 0.4;
    const radius = 6800 + random() * 1500;
    const height = 500 + random() * 700;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(900 + random() * 700, height, 7), mountainMaterial);
    cone.position.set(Math.cos(angle) * radius, height / 2 - 10, -3750 + Math.sin(angle) * radius);
    mountains.add(cone);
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

  // Town: boxes with pyramid roofs; at night some windows glow amber.
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.9 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0xb0563f, flatShading: true, roughness: 0.9 });
  const windowMaterial = new THREE.MeshBasicMaterial({ color: 0xffc45e });
  const town = new THREE.Group();
  const windows = [];
  function buildTown(buildings) {
    while (town.children.length > 0) town.remove(town.children[0]);
    windows.length = 0;
    buildings.forEach((building, i) => {
      const ground = terrainHeight(building.x, building.z);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(building.width, building.height, building.width), wallMaterial);
      wall.position.set(building.x, ground + building.height / 2, -building.z);
      town.add(wall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(building.width * 0.75, building.width * 0.45, 4), roofMaterial);
      roof.position.set(building.x, ground + building.height + building.width * 0.22, -building.z);
      roof.rotation.y = Math.PI / 4;
      town.add(roof);
      if (hash2(i, 3) < 0.6) {
        const face = building.x < 0 ? 1 : -1;
        const win = new THREE.Mesh(new THREE.PlaneGeometry(building.width * 0.5, Math.max(3, building.height * 0.2)), windowMaterial);
        win.position.set(building.x + face * (building.width / 2 + 0.2), ground + building.height * 0.45, -building.z);
        win.rotation.y = face > 0 ? Math.PI / 2 : -Math.PI / 2;
        win.visible = false;
        town.add(win);
        windows.push(win);
      }
    });
  }
  scene.add(town);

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

  // ---- per-frame state ----------------------------------------------------
  // null until the first draw applies the matching configuration; starting
  // at false would make the first setNight(false) a no-op and leave the
  // night sky, stars and moon visible in the day mission.
  let night = null;
  let townBuilt = false;
  const projected = new THREE.Vector3();

  function setNight(value) {
    if (value === night) return;
    night = value;
    skyDay.visible = !night;
    skyNight.visible = night;
    stars.visible = night;
    sunSprite.visible = !night;
    moonSprite.visible = night;
    clouds.visible = !night;
    for (const light of edgeLights) light.visible = night;
    for (const win of windows) win.visible = night;
    for (const nav of jet.userData.navLights) nav.visible = night;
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
    } else {
      scene.fog = new THREE.Fog(0xcfe6f2, 900, 6500);
      sun.intensity = 2.6;
      sun.color.set(0xfff2d8);
      sun.position.set(900, 1600, -2500);
      hemi.intensity = 0.9;
      hemi.color.set(0xbcd8f0);
      hemi.groundColor.set(0x5d9a4e);
      ambient.intensity = 0.25;
      terrainMaterial.color.set(0xffffff);
      seaMaterial.color.set(0x2f6fb8);
      mountainMaterial.color.set(0x4d6b52);
      riverMaterial.color.set(0x3f8fd2);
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
    setNight(state.mission === 'night');
    if (!townBuilt) {
      buildTown(state.buildings);
      townBuilt = true;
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
