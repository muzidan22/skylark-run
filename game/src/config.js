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

/** Five rings, then a landing strip. Altitudes are metres above the sea. */
export const RINGS = [
  { x: -60, z: 1100, alt: 170, radius: 55 },
  { x: 140, z: 2100, alt: 210, radius: 55 },
  { x: -120, z: 3100, alt: 150, radius: 55 },
  { x: 90, z: 4100, alt: 230, radius: 55 },
  { x: -40, z: 5000, alt: 180, radius: 55 },
];
export const RING_POINTS = 500;

/** Runway 1 (take-off) and runway 2 (landing), both flat strips on the island. */
export const RUNWAYS = [
  { x: 0, z0: 0, z1: 600, name: 'North Strip' },
  { x: 0, z0: 6900, z1: 7500, name: 'South Strip' },
];
export const RUNWAY_HALF_WIDTH = 20;

export const LANDING_POINTS = 1000;

export const PALETTE = {
  backdrop: '#0b1020',
  skyTop: '#2f6fb8',
  skyMid: '#7fb2e0',
  skyLow: '#cfe6f2',
  sun: '#ffe9a8',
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
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'skylark-run.best';
