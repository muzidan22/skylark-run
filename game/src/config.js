// Skylark Run — Coral Bay. Every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to
// the window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second. */
export const STEP = 1 / 60;

export const PLANE = {
  maxSpeed: 260,
  /** Seconds for the throttle to move from idle to full. */
  throttleRate: 0.55,
  /** Maximum bank, radians, and how fast the wings answer. */
  maxRoll: 0.7,
  rollRate: 3.0,
  /** Maximum pitch, radians, and how fast the nose answers. */
  maxPitch: 0.45,
  pitchRate: 1.8,
  /** How fast a bank turns the nose, radians per second at full speed. */
  turnRate: 1.25,
  fuelMax: 120,
  /** Fuel burned per second at idle and at full throttle. */
  fuelIdle: 0.35,
  fuelFull: 0.75,
};

export const LIVES = 3;

/** The island. All names are invented: Coral Bay is not a real place. */
export const ISLAND = 'Coral Bay';
export const CALLSIGN = 'Skylark';
export const GAME_NAME = 'Skylark Run';

/**
 * Displayed knots per unit of internal speed. The physics flies in metres
 * per second, and the island is compressed, so the raw speed would read as
 * an absurd 468 kt at full throttle. A light aircraft cruises near 90 kt
 * and lands near 65 kt; 0.5 puts the game's cruise at 85-95 kt and the
 * landing leg at 60-70 kt, which is what the neighbours fly.
 */
export const KNOTS_PER_SPEED = 0.5;

/** Five rings, then a landing strip. Altitudes are metres above the sea. */
export const RINGS = [
  { x: -60, z: 1100, alt: 170, radius: 55 },
  { x: 140, z: 2100, alt: 210, radius: 55 },
  { x: -120, z: 3100, alt: 150, radius: 55 },
  { x: 90, z: 4100, alt: 230, radius: 55 },
  { x: -40, z: 5000, alt: 180, radius: 55 },
];

/** Night Mail's six rings: a different route over the same island, flown in the dark. */
export const NIGHT_RINGS = [
  { x: 100, z: 900, alt: 160, radius: 55 },
  { x: -140, z: 1800, alt: 200, radius: 55 },
  { x: 40, z: 2700, alt: 140, radius: 55 },
  { x: -120, z: 3600, alt: 220, radius: 55 },
  { x: 160, z: 4500, alt: 170, radius: 55 },
  { x: -30, z: 5400, alt: 200, radius: 55 },
];

export const RING_POINTS = 500;

/** Runway 1 (take-off) and runway 2 (landing), both flat strips on the island. */
export const RUNWAYS = [
  { x: 0, z0: 0, z1: 600, name: 'North Strip' },
  { x: 0, z0: 6900, z1: 7500, name: 'South Strip' },
];
export const RUNWAY_HALF_WIDTH = 20;

export const LANDING_POINTS = 1000;

/** The two missions. Day Sortie is the v1 mission; Night Mail flies the same
 * island after dark with a different goal and a different look. */
export const MISSIONS = {
  day: {
    id: 'day',
    name: 'Day Sortie',
    rings: RINGS,
    goal: 'Fly 5 gold rings over the island, then land on South Strip.',
    endTitle: 'SORTIE COMPLETE',
    endLine: `Pilot ${CALLSIGN} brought her home to ${ISLAND}.`,
  },
  night: {
    id: 'night',
    name: 'Night Mail',
    rings: NIGHT_RINGS,
    goal: 'Deliver the night mail: 6 glowing rings, then land on the lit South Strip.',
    endTitle: 'MAIL DELIVERED',
    endLine: `Pilot ${CALLSIGN} delivered the mail to ${ISLAND} by moonlight.`,
  },
};

export const PALETTE = {
  backdrop: '#0b1020',
  skyTop: '#2f6fb8',
  skyMid: '#7fb2e0',
  skyLow: '#cfe6f2',
  sun: '#ffe9a8',
  moon: '#f4ecd8',
  star: '#ffffff',
  mountainFar: '#6b7fa3',
  mountainNear: '#4d6b52',
  fieldA: '#7fae56',
  fieldB: '#a8b45e',
  fieldC: '#5d9a4e',
  fieldD: '#c2a95e',
  river: '#3f8fd2',
  townRoof: '#b0563f',
  townWall: '#e8dcc8',
  runway: '#3a3f47',
  runwayLine: '#f2f2e8',
  ringNext: '#ffc93c',
  ringDone: '#58d68d',
  ringLater: '#9fb4c8',
  panel: '#141a26',
  panelEdge: '#2c3648',
  gaugeFace: '#0d1522',
  litAmber: '#ffb347',
  litCyan: '#5fd4e6',
  litGreen: '#7ee787',
  litRed: '#ff6b5e',
  text: '#eef3f7',
  muted: '#9fb0c3',
  aircraftTop: '#e8eef4',
  aircraftBelly: '#c25a3a',
  aircraftTrim: '#2f6fb8',
  /** LIGH-X1 fighter colours (v3): slate-blue airframe, orange accents,
   * teal canopy glass. The HUD's neon cyan, from the same board. */
  fighterTop: '#93a7ba',
  fighterDark: '#4c5e70',
  fighterOrange: '#ff8c2e',
  canopyGlass: '#35b6d9',
  hudCyan: '#2ee6d2',
  hudCyanDim: 'rgba(46, 230, 210, 0.45)',
};

/** Night Mail's palette: the same keys, darkened, so the night scene is the
 * same game in a different light — dark sky and fields, lit windows and
 * runway lights, brighter glowing rings. */
export const NIGHT_PALETTE = {
  backdrop: '#04060f',
  skyTop: '#050914',
  skyMid: '#0c1530',
  skyLow: '#1e2c50',
  sun: '#f4ecd8',
  moon: '#f4ecd8',
  star: '#dfe8ff',
  mountainFar: '#131c2e',
  mountainNear: '#0e1626',
  fieldA: '#16281c',
  fieldB: '#1b3020',
  fieldC: '#14241a',
  fieldD: '#2e2c1c',
  river: '#12294d',
  townRoof: '#241c14',
  townWall: '#33291d',
  runway: '#1d2027',
  runwayLine: '#d8d8c8',
  ringNext: '#ffd75e',
  ringDone: '#58d68d',
  ringLater: '#5a6b80',
  panel: '#0d1119',
  panelEdge: '#2c3648',
  gaugeFace: '#0a0f1a',
  litAmber: '#ffb347',
  litCyan: '#5fd4e6',
  litGreen: '#7ee787',
  litRed: '#ff6b5e',
  text: '#eef3f7',
  muted: '#8fa3b8',
  aircraftTop: '#c8d2dc',
  aircraftBelly: '#a34a30',
  aircraftTrim: '#3a6ea8',
  fighterTop: '#7c8a99',
  fighterDark: '#39434f',
  fighterOrange: '#ff8c2e',
  canopyGlass: '#2fa8c8',
  hudCyan: '#2ee6d2',
  hudCyanDim: 'rgba(46, 230, 210, 0.45)',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'skylark-run.best';
