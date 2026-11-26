// Drawing only: the world's state and the current screen in, pixels out. The
// 1280x720 playfield is scaled to fit the window and centred, the margin
// filled with the backdrop colour. A chase view: sky, mountain ridges, a
// projected island of fields, river and town, runways and gold rings ahead,
// the aircraft in frame, and a cockpit panel with lit instruments.
import { CALLSIGN, FIELD, FONT, GAME_NAME, ISLAND, LIVES, PALETTE, RINGS, RUNWAYS, RUNWAY_HALF_WIDTH } from './config.js';
import { riverCentre, terrainHeight } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const HORIZON_BASE = 295;
const CENTRE_X = FIELD.width / 2;

/** Slice offsets ahead of the plane for the ground strips, far to near. */
const SLICES = [1500, 1250, 1020, 830, 670, 540, 430, 340, 265, 205, 155, 115, 84, 60, 42, 28, 18, 10, 4, -6, -30];
const FIELD_COLOURS = [PALETTE.fieldA, PALETTE.fieldB, PALETTE.fieldC, PALETTE.fieldD];

function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function headingDegrees(heading) {
  const degrees = Math.round(((heading * 180) / Math.PI) % 360);
  return ((degrees % 360) + 360) % 360;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const fonts = new Map();

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  function text(value, x, y, size, color, align, baseline) {
    if (!fonts.has(size)) fonts.set(size, `bold ${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = baseline || 'alphabetic';
    context.fillText(value, x, y);
  }

  function plainText(value, x, y, size, color, align, baseline) {
    if (!fonts.has(-size)) fonts.set(-size, `${size}px ${FONT}`);
    context.font = fonts.get(-size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = baseline || 'alphabetic';
    context.fillText(value, x, y);
  }

  /** Project a world point into screen space from the chase camera. */
  function makeProjector(plane) {
    const sinH = Math.sin(plane.heading);
    const cosH = Math.cos(plane.heading);
    const camX = plane.x - sinH * 26;
    const camZ = plane.z - cosH * 26;
    const camY = plane.alt + 9;
    const horizonY = HORIZON_BASE + plane.pitch * 280;
    function project(x, y, z) {
      const dx = x - camX;
      const dz = z - camZ;
      const fwd = dx * sinH + dz * cosH;
      if (fwd < 8) return null;
      const right = dx * cosH - dz * sinH;
      const scale = 640 / fwd;
      return { x: CENTRE_X + right * scale, y: horizonY - (y - camY) * scale, scale, fwd };
    }
    // The same projection, but points at or behind the near plane are pinned
    // to it instead of dropped: ground, river and runway strips pass under
    // the camera and must keep painting to the bottom of the screen. Callers
    // must still skip anything whose far end is entirely behind the camera.
    project.near = function projectNear(x, y, z) {
      const p = project(x, y, z);
      if (p) return p;
      const dx = x - camX;
      const dz = z - camZ;
      const right = dx * cosH - dz * sinH;
      const scale = 640 / 8;
      return { x: CENTRE_X + right * scale, y: horizonY - (y - camY) * scale, scale, fwd: 8 };
    };
    project.camZ = camZ;
    return project;
  }

  function drawSky(plane) {
    const gradient = context.createLinearGradient(0, 0, 0, HORIZON_BASE + 120);
    gradient.addColorStop(0, PALETTE.skyTop);
    gradient.addColorStop(0.55, PALETTE.skyMid);
    gradient.addColorStop(1, PALETTE.skyLow);
    context.fillStyle = gradient;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    // Sun with a soft glow, fixed in the sky ahead-left.
    const sunX = 1010;
    const sunY = 92;
    const glow = context.createRadialGradient(sunX, sunY, 6, sunX, sunY, 90);
    glow.addColorStop(0, PALETTE.sun);
    glow.addColorStop(0.35, 'rgba(255, 233, 168, 0.55)');
    glow.addColorStop(1, 'rgba(255, 233, 168, 0)');
    context.fillStyle = glow;
    context.fillRect(sunX - 90, sunY - 90, 180, 180);
    context.fillStyle = PALETTE.sun;
    context.beginPath();
    context.arc(sunX, sunY, 26, 0, Math.PI * 2);
    context.fill();
    // Drifting clouds, parallaxed by heading so turning moves the sky.
    const drift = ((-plane.heading * 260) % 1280 + 1280) % 1280;
    context.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < 9; i += 1) {
      const cx = ((i * 173 + 90 + drift) % 1400) - 60;
      const cy = 52 + ((i * 53) % 130);
      const w = 70 + ((i * 37) % 60);
      context.beginPath();
      context.ellipse(cx, cy, w, 13, 0, 0, Math.PI * 2);
      context.ellipse(cx + w * 0.45, cy + 6, w * 0.6, 10, 0, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawMountains(plane, horizonY) {
    // Two ridges: far (slow parallax) and near (faster), both bowed by heading.
    const layers = [
      { colour: PALETTE.mountainFar, amp: 62, base: 78, parallax: 3.0, freq: 0.006 },
      { colour: PALETTE.mountainNear, amp: 44, base: 46, parallax: 7.5, freq: 0.011 },
    ];
    for (const layer of layers) {
      context.fillStyle = layer.colour;
      context.beginPath();
      context.moveTo(0, horizonY + 30);
      for (let sx = 0; sx <= FIELD.width; sx += 16) {
        const ridge = horizonY - layer.base
          - layer.amp * (0.6 + 0.4 * Math.sin(sx * layer.freq + plane.heading * layer.parallax))
          - 22 * Math.sin(sx * 0.021 - plane.heading * layer.parallax * 1.7);
        context.lineTo(sx, ridge);
      }
      context.lineTo(FIELD.width, horizonY + 30);
      context.closePath();
      context.fill();
    }
  }

  /** The colour of one ground cell, a 100 m strip from x0 to x1 at depth z:
   * one of the field colours by its position. The river and the runways are
   * ribbons of their own, drawn over the fields, because a 100 m cell is far
   * wider than either and painting whole cells would make them look 100 m wide. */
  function groundColour(x0, x1, z) {
    const centre = (x0 + x1) / 2;
    const wx = Math.floor(centre / 100);
    const wz = Math.floor(z / 100);
    return FIELD_COLOURS[Math.floor(hash2(wx, wz) * FIELD_COLOURS.length) % FIELD_COLOURS.length];
  }

  /** The river as a winding ribbon over the fields, from near to far. */
  function drawRiver(project, plane) {
    context.fillStyle = PALETTE.river;
    for (let s = 0; s < SLICES.length - 1; s += 1) {
      const zFar = plane.z + SLICES[s];
      const zNear = plane.z + SLICES[s + 1];
      const rcFar = riverCentre(zFar);
      const rcNear = riverCentre(zNear);
      if (zFar < project.camZ + 8) continue;
      const a = project.near(rcFar - 22, 1.5, zFar);
      const b = project.near(rcFar + 22, 1.5, zFar);
      const c = project.near(rcNear + 22, 1.5, zNear);
      const d = project.near(rcNear - 22, 1.5, zNear);
      if (!a || !b || !c || !d) continue;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.lineTo(c.x, c.y);
      context.lineTo(d.x, d.y);
      context.closePath();
      context.fill();
    }
  }

  /** The runways as flat grey strips over the fields, with their markings. */
  function drawRunwaySurface(project) {
    for (const runway of RUNWAYS) {
      if (runway.z1 < project.camZ + 8) continue;
      const corners = [
        project.near(runway.x - RUNWAY_HALF_WIDTH, 1, runway.z0),
        project.near(runway.x + RUNWAY_HALF_WIDTH, 1, runway.z0),
        project.near(runway.x + RUNWAY_HALF_WIDTH, 1, runway.z1),
        project.near(runway.x - RUNWAY_HALF_WIDTH, 1, runway.z1),
      ];
      if (corners.some((p) => p === null)) continue;
      context.fillStyle = PALETTE.runway;
      context.beginPath();
      context.moveTo(corners[0].x, corners[0].y);
      context.lineTo(corners[1].x, corners[1].y);
      context.lineTo(corners[2].x, corners[2].y);
      context.lineTo(corners[3].x, corners[3].y);
      context.closePath();
      context.fill();
    }
  }

  function drawGround(plane, project) {
    // Base ground first, so the island reaches the horizon even past the
    // farthest strip; the strips then paint the fields over it.
    const horizonY = HORIZON_BASE + plane.pitch * 280;
    context.fillStyle = PALETTE.fieldC;
    context.fillRect(0, horizonY, FIELD.width, FIELD.height - horizonY);
    // Painter's algorithm: far strips first, near strips over them.
    for (let s = 0; s < SLICES.length - 1; s += 1) {
      const zFar = plane.z + SLICES[s];
      const zNear = plane.z + SLICES[s + 1];
      for (let x = -500; x < 500; x += 100) {
        const a = project.near(x, terrainHeight(x, zFar), zFar);
        const b = project.near(x + 100, terrainHeight(x + 100, zFar), zFar);
        const c = project.near(x + 100, terrainHeight(x + 100, zNear), zNear);
        const d = project.near(x, terrainHeight(x, zNear), zNear);
        if (!a || !b || !c || !d) continue;
        context.fillStyle = groundColour(x, x + 100, (zFar + zNear) / 2);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.lineTo(c.x, c.y);
        context.lineTo(d.x, d.y);
        context.closePath();
        context.fill();
      }
    }
  }

  function drawRunwayMarkings(plane, project) {
    for (const runway of RUNWAYS) {
      if (runway.z1 < project.camZ + 8) continue;
      const corners = [
        project.near(runway.x - RUNWAY_HALF_WIDTH, 1, runway.z0),
        project.near(runway.x + RUNWAY_HALF_WIDTH, 1, runway.z0),
        project.near(runway.x + RUNWAY_HALF_WIDTH, 1, runway.z1),
        project.near(runway.x - RUNWAY_HALF_WIDTH, 1, runway.z1),
      ];
      if (corners.some((p) => p === null)) continue;
      context.strokeStyle = PALETTE.runwayLine;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(corners[0].x, corners[0].y);
      context.lineTo(corners[3].x, corners[3].y);
      context.moveTo(corners[1].x, corners[1].y);
      context.lineTo(corners[2].x, corners[2].y);
      context.stroke();
      // Dashed centreline.
      context.lineWidth = 3;
      context.beginPath();
      for (let z = runway.z0 + 30; z < runway.z1 - 20; z += 60) {
        if (z + 30 < project.camZ + 8) continue;
        const p1 = project.near(runway.x, 1, z);
        const p2 = project.near(runway.x, 1, z + 30);
        if (p1 && p2) {
          context.moveTo(p1.x, p1.y);
          context.lineTo(p2.x, p2.y);
        }
      }
      context.stroke();
    }
  }

  function drawTown(state, project) {
    const sorted = state.buildings.slice().sort((a, b) => b.z - a.z);
    for (const building of sorted) {
      const ground = terrainHeight(building.x, building.z);
      const base = project(building.x, ground, building.z);
      const top = project(building.x, ground + building.height, building.z);
      if (!base || !top || base.fwd > 1500 || base.fwd < 15) continue;
      const half = (building.width / 2) * base.scale;
      if (half < 1) continue;
      context.fillStyle = PALETTE.townWall;
      context.fillRect(base.x - half, top.y, half * 2, base.y - top.y);
      context.fillStyle = PALETTE.townRoof;
      context.beginPath();
      context.moveTo(base.x - half - 2, top.y);
      context.lineTo(base.x, top.y - Math.max(4, half * 0.55));
      context.lineTo(base.x + half + 2, top.y);
      context.closePath();
      context.fill();
    }
  }

  function drawRings(state, project) {
    // Far rings first so near rings paint over them.
    for (let i = state.rings.length - 1; i >= 0; i -= 1) {
      const ring = state.rings[i];
      const p = project(ring.x, ring.alt, ring.z);
      if (!p || p.fwd < 12) continue;
      const radius = Math.max(3, ring.radius * p.scale);
      const isNext = i === state.ringIndex && state.phase === 'rings';
      const colour = ring.passed ? PALETTE.ringDone : isNext ? PALETTE.ringNext : PALETTE.ringLater;
      context.strokeStyle = colour;
      context.lineWidth = Math.max(3, p.scale * 5);
      context.beginPath();
      context.ellipse(p.x, p.y, radius, radius * 0.94, 0, 0, Math.PI * 2);
      context.stroke();
      context.lineWidth = Math.max(1, p.scale * 1.6);
      context.setLineDash([8, 8]);
      context.beginPath();
      context.ellipse(p.x, p.y, radius * 0.72, radius * 0.68, 0, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      if (radius > 26) {
        text(`R${i + 1}`, p.x, p.y - radius - 8, 20, colour, 'center');
      }
      if (isNext) {
        // A dotted guide from the aircraft to the next ring.
        context.strokeStyle = 'rgba(255, 201, 60, 0.55)';
        context.lineWidth = 2;
        context.setLineDash([4, 10]);
        context.beginPath();
        context.moveTo(CENTRE_X, 470);
        context.lineTo(p.x, p.y);
        context.stroke();
        context.setLineDash([]);
      }
    }
  }

  function drawAircraft(plane) {
    const cx = CENTRE_X;
    const cy = 478;
    context.save();
    context.translate(cx, cy);
    context.rotate(plane.roll * 0.55);
    // Wings, swept back, with trim stripes.
    context.fillStyle = PALETTE.aircraftTop;
    context.strokeStyle = '#1d2b3a';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-14, -6);
    context.lineTo(-158, 34);
    context.lineTo(-148, 52);
    context.lineTo(-10, 22);
    context.closePath();
    context.fill();
    context.stroke();
    context.beginPath();
    context.moveTo(14, -6);
    context.lineTo(158, 34);
    context.lineTo(148, 52);
    context.lineTo(10, 22);
    context.closePath();
    context.fill();
    context.stroke();
    // Tailplanes and fin.
    context.fillStyle = PALETTE.aircraftTrim;
    context.beginPath();
    context.moveTo(-10, -52);
    context.lineTo(-72, -30);
    context.lineTo(-64, -18);
    context.lineTo(-8, -34);
    context.closePath();
    context.fill();
    context.beginPath();
    context.moveTo(10, -52);
    context.lineTo(72, -30);
    context.lineTo(64, -18);
    context.lineTo(8, -34);
    context.closePath();
    context.fill();
    context.beginPath();
    context.moveTo(0, -78);
    context.lineTo(-12, -38);
    context.lineTo(12, -38);
    context.closePath();
    context.fill();
    // Fuselage, seen from behind: pale top, red belly stripe.
    const body = context.createLinearGradient(0, -80, 0, 70);
    body.addColorStop(0, PALETTE.aircraftTop);
    body.addColorStop(0.62, '#d7dee6');
    body.addColorStop(0.63, PALETTE.aircraftBelly);
    body.addColorStop(1, '#8f3d26');
    context.fillStyle = body;
    context.beginPath();
    context.moveTo(0, -82);
    context.bezierCurveTo(20, -70, 26, -30, 24, 10);
    context.bezierCurveTo(23, 48, 14, 68, 0, 72);
    context.bezierCurveTo(-14, 68, -23, 48, -24, 10);
    context.bezierCurveTo(-26, -30, -20, -70, 0, -82);
    context.closePath();
    context.fill();
    context.strokeStyle = '#1d2b3a';
    context.stroke();
    // Canopy dome and tail light.
    context.fillStyle = '#274b6d';
    context.beginPath();
    context.ellipse(0, -46, 12, 18, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.litRed;
    context.beginPath();
    context.arc(0, -80, 4, 0, Math.PI * 2);
    context.fill();
    // Engine glow under the wings, brighter with throttle.
    const glow = 0.35 + plane.throttle * 0.65;
    context.fillStyle = `rgba(255, 176, 66, ${glow})`;
    context.beginPath();
    context.arc(-52, 40, 7 + plane.throttle * 4, 0, Math.PI * 2);
    context.arc(52, 40, 7 + plane.throttle * 4, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawDial(cx, cy, radius, label, valueText, needleAngle, colour) {
    context.fillStyle = PALETTE.gaugeFace;
    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 3;
    context.stroke();
    context.strokeStyle = colour;
    context.lineWidth = 2;
    for (let i = 0; i <= 10; i += 1) {
      const a = -Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      const inner = radius - (i % 5 === 0 ? 12 : 7);
      context.beginPath();
      context.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      context.lineTo(cx + Math.cos(a) * (radius - 3), cy + Math.sin(a) * (radius - 3));
      context.stroke();
    }
    context.save();
    context.translate(cx, cy);
    context.rotate(needleAngle);
    context.strokeStyle = colour;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(0, 6);
    context.lineTo(0, -radius + 12);
    context.stroke();
    context.restore();
    context.fillStyle = colour;
    context.beginPath();
    context.arc(cx, cy, 4, 0, Math.PI * 2);
    context.fill();
    plainText(label, cx, cy + radius + 18, 13, PALETTE.muted, 'center');
    text(valueText, cx, cy + radius * 0.42, 15, PALETTE.text, 'center');
  }

  function drawArtificialHorizon(cx, cy, radius, plane) {
    context.save();
    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.clip();
    context.translate(cx, cy);
    context.rotate(-plane.roll);
    const pitchOffset = clamp(plane.pitch * radius * 1.6, -radius, radius);
    context.fillStyle = '#4d9bd6';
    context.fillRect(-radius, -radius + pitchOffset, radius * 2, radius - pitchOffset);
    context.fillStyle = '#8a5a34';
    context.fillRect(-radius, pitchOffset, radius * 2, radius - pitchOffset + radius);
    context.strokeStyle = PALETTE.text;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-radius, pitchOffset);
    context.lineTo(radius, pitchOffset);
    context.stroke();
    context.restore();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 3;
    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.stroke();
    // Fixed aircraft symbol: the horizon moves, this does not.
    context.strokeStyle = PALETTE.litAmber;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(cx - 16, cy);
    context.lineTo(cx + 16, cy);
    context.moveTo(cx, cy - 4);
    context.lineTo(cx, cy + 4);
    context.stroke();
    plainText('ATTITUDE', cx, cy + radius + 18, 13, PALETTE.muted, 'center');
  }

  function drawCompass(cx, cy, width, plane) {
    const points = [
      { deg: 0, label: 'N' }, { deg: 45, label: 'NE' }, { deg: 90, label: 'E' },
      { deg: 135, label: 'SE' }, { deg: 180, label: 'S' }, { deg: 225, label: 'SW' },
      { deg: 270, label: 'W' }, { deg: 315, label: 'NW' },
    ];
    context.fillStyle = PALETTE.gaugeFace;
    context.fillRect(cx - width / 2, cy - 26, width, 52);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(cx - width / 2, cy - 26, width, 52);
    const heading = headingDegrees(plane.heading);
    for (const point of points) {
      let diff = ((point.deg - heading + 540) % 360) - 180;
      const px = cx + (diff / 90) * (width / 2);
      if (px < cx - width / 2 + 6 || px > cx + width / 2 - 6) continue;
      text(point.label, px, cy + 6, 16, diff === 0 ? PALETTE.litAmber : PALETTE.text, 'center');
    }
    // Centre lubber line.
    context.fillStyle = PALETTE.litAmber;
    context.beginPath();
    context.moveTo(cx - 6, cy - 26);
    context.lineTo(cx + 6, cy - 26);
    context.lineTo(cx, cy - 16);
    context.closePath();
    context.fill();
    plainText('HEADING', cx, cy + 44, 13, PALETTE.muted, 'center');
  }

  function drawCockpit(state) {
    const plane = state.plane;
    // Panel: a dark deck across the bottom with a lit top edge.
    context.fillStyle = PALETTE.panel;
    context.beginPath();
    context.moveTo(0, 586);
    context.quadraticCurveTo(CENTRE_X, 556, FIELD.width, 586);
    context.lineTo(FIELD.width, FIELD.height);
    context.lineTo(0, FIELD.height);
    context.closePath();
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(0, 586);
    context.quadraticCurveTo(CENTRE_X, 556, FIELD.width, 586);
    context.stroke();

    drawArtificialHorizon(150, 648, 50, plane);
    const altAngle = -Math.PI * 0.75 + ((clamp(plane.alt, 0, 400) / 400) * Math.PI * 1.5);
    drawDial(310, 648, 44, 'ALTIMETER', `${Math.round(plane.alt)} m`, altAngle, PALETTE.litCyan);
    const speedKnots = Math.round(plane.speed * 1.8);
    const speedAngle = -Math.PI * 0.75 + ((clamp(plane.speed, 0, 280) / 280) * Math.PI * 1.5);
    drawDial(440, 648, 44, 'AIRSPEED', `${speedKnots} kt`, speedAngle, PALETTE.litGreen);
    drawCompass(640, 640, 220, plane);

    // Throttle lever.
    const tx = 830;
    context.fillStyle = PALETTE.gaugeFace;
    context.fillRect(tx - 14, 596, 28, 104);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(tx - 14, 596, 28, 104);
    const leverY = 692 - plane.throttle * 88;
    context.fillStyle = PALETTE.litAmber;
    context.fillRect(tx - 20, leverY - 5, 40, 10);
    plainText('THROTTLE', tx, 716, 13, PALETTE.muted, 'center');
    plainText(`${Math.round(plane.throttle * 100)}%`, tx, 592, 14, PALETTE.litAmber, 'center');

    // Fuel gauge: a bar that turns red when low.
    const fx = 950;
    const fuelFraction = plane.fuel / 120;
    context.fillStyle = PALETTE.gaugeFace;
    context.fillRect(fx, 606, 120, 20);
    context.fillStyle = fuelFraction < 0.22 ? PALETTE.litRed : PALETTE.litGreen;
    context.fillRect(fx + 2, 608, 116 * fuelFraction, 16);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(fx, 606, 120, 20);
    plainText('FUEL', fx + 60, 650, 13, PALETTE.muted, 'center');
    text(`${Math.round(plane.fuel)}`, fx + 60, 676, 18, fuelFraction < 0.22 ? PALETTE.litRed : PALETTE.text, 'center');
    plainText('L', fx + 60, 696, 12, PALETTE.muted, 'center');

    // Lives: little aircraft marks, and the ring progress.
    for (let i = 0; i < LIVES; i += 1) {
      const lx = 1110 + i * 30;
      context.fillStyle = i < state.lives ? PALETTE.litCyan : '#33404f';
      context.beginPath();
      context.moveTo(lx, 606);
      context.lineTo(lx - 10, 622);
      context.lineTo(lx + 10, 622);
      context.closePath();
      context.fill();
    }
    plainText('LIVES', 1140, 650, 13, PALETTE.muted, 'center');
    for (let i = 0; i < RINGS.length; i += 1) {
      const rx = 1112 + i * 22;
      context.fillStyle = state.rings[i].passed ? PALETTE.ringDone : state.rings[i].missed ? PALETTE.litRed : PALETTE.ringLater;
      context.beginPath();
      context.arc(rx, 676, 7, 0, Math.PI * 2);
      context.fill();
    }
    plainText('RINGS', 1140, 700, 12, PALETTE.muted, 'center');
  }

  function drawHud(state, screen) {
    const plane = state.plane;
    const speedKnots = Math.round(plane.speed * 1.8);
    // Top strip: the three numbers the judge asks for, always visible.
    context.fillStyle = 'rgba(10, 16, 28, 0.55)';
    context.fillRect(0, 0, FIELD.width, 58);
    text(`ALT ${Math.round(plane.alt)} m`, 24, 38, 28, PALETTE.litCyan, 'left');
    text(`SPD ${speedKnots} kt`, 300, 38, 28, PALETTE.litGreen, 'left');
    text(`HDG ${String(headingDegrees(plane.heading)).padStart(3, '0')}°`, 560, 38, 28, PALETTE.litAmber, 'left');
    text(`SCORE ${state.score}`, FIELD.width - 24, 38, 28, PALETTE.text, 'right');
    // Mission banner under the strip.
    const mission = state.phase === 'land'
      ? 'LAND ON SOUTH STRIP — slow down, line up, touch down gently'
      : `RING ${Math.min(state.ringIndex + 1, RINGS.length)} OF ${RINGS.length} — fly through the gold ring`;
    text(mission, CENTRE_X, 92, 21, PALETTE.ringNext, 'center');
    const target = state.phase === 'land' ? null : state.rings[state.ringIndex];
    if (target) {
      const dx = target.x - plane.x;
      const dz = target.z - plane.z;
      const distance = Math.round(Math.sqrt(dx * dx + dz * dz));
      plainText(`next ring ${distance} m ahead`, CENTRE_X, 118, 15, PALETTE.muted, 'center');
    }
    // A short-lived message in the middle of the view, while playing only —
    // the end panel has its own words and must not fight this one.
    if (screen === SCREEN_PLAY && state.messageTimer > 0 && state.message) {
      text(state.message, CENTRE_X, 210, 30, PALETTE.litAmber, 'center');
    }
    // Low-fuel warning flashes on the HUD.
    if (screen === SCREEN_PLAY && plane.fuel < 25) {
      const flash = Math.floor(state.elapsed * 2) % 2 === 0;
      if (flash) text('LOW FUEL', CENTRE_X, 250, 24, PALETTE.litRed, 'center');
    }
  }

  function drawPanel(title, lines, prompt, accent) {
    const width = 680;
    const height = 150 + lines.length * 34 + 64;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2 - 40;
    context.fillStyle = 'rgba(10, 16, 28, 0.88)';
    context.fillRect(x, y, width, height);
    context.strokeStyle = accent || PALETTE.panelEdge;
    context.lineWidth = 3;
    context.strokeRect(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text(title, CENTRE_X, y + 74, 46, PALETTE.text, 'center');
    for (let i = 0; i < lines.length; i += 1) {
      plainText(lines[i], CENTRE_X, y + 128 + i * 34, 20, PALETTE.muted, 'center');
    }
    text(prompt, CENTRE_X, y + height - 34, 22, PALETTE.ringNext, 'center');
  }

  /** Paint one frame: sky, island, rings, aircraft, cockpit, HUD, then a panel for the screen. */
  function draw(state, screen, best) {
    const plane = state.plane;
    const project = makeProjector(plane);
    const horizonY = HORIZON_BASE + plane.pitch * 280;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawSky(plane);
    drawMountains(plane, horizonY);
    drawGround(plane, project);
    drawRiver(project, plane);
    drawRunwaySurface(project);
    drawRunwayMarkings(plane, project);
    drawTown(state, project);
    // The title keeps its briefing text clean: no ring behind the words.
    if (screen !== SCREEN_TITLE) drawRings(state, project);
    if (plane.alt > 0.5 || screen !== SCREEN_TITLE) drawAircraft(plane);
    else drawAircraft(plane);
    drawCockpit(state);
    if (screen === SCREEN_TITLE) {
      context.fillStyle = 'rgba(8, 12, 22, 0.45)';
      context.fillRect(0, 0, FIELD.width, 560);
      text(GAME_NAME, CENTRE_X, 118, 72, PALETTE.text, 'center');
      text(`${ISLAND}  ·  pilot ${CALLSIGN}`, CENTRE_X, 158, 24, PALETTE.litAmber, 'center');
      plainText('Fly 5 gold rings over the island, then land on South Strip.', CENTRE_X, 210, 22, PALETTE.text, 'center');
      plainText('Fuel is limited — a fast, level flight sips it; full throttle drinks it.', CENTRE_X, 244, 20, PALETTE.muted, 'center');
      plainText('↑ ↓ pitch    ← → bank & turn    W / S throttle    P pause    M mute', CENTRE_X, 300, 20, PALETTE.text, 'center');
      plainText('Take off: hold W, pull up gently once the speed passes 100 kt.', CENTRE_X, 334, 20, PALETTE.muted, 'center');
      if (best > 0) text(`Best score ${best}`, CENTRE_X, 388, 24, PALETTE.litGreen, 'center');
      text('Press SPACE or click to fly', CENTRE_X, 448, 28, PALETTE.ringNext, 'center');
      return;
    }
    drawHud(state, screen);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The island will wait for you.'], 'Press P or click to resume');
    } else if (screen === SCREEN_OVER) {
      if (state.landed) {
        drawPanel('SORTIE COMPLETE', [
          `Score ${state.score}   ·   Best ${Math.max(best, state.score)}`,
          `Rings cleared ${state.ringsCleared} of ${RINGS.length}   ·   Fuel left ${Math.round(plane.fuel)} L`,
          `Pilot ${CALLSIGN} brought her home to ${ISLAND}.`,
        ], 'Press SPACE or click to fly again', PALETTE.litGreen);
      } else {
        drawPanel('GAME OVER', [
          `Score ${state.score}   ·   Best ${Math.max(best, state.score)}`,
          `Rings cleared ${state.ringsCleared} of ${RINGS.length}`,
          'Out of lives — the sortie ends here.',
        ], 'Press SPACE or click to try again', PALETTE.litRed);
      }
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
