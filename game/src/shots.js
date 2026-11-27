// The screenshot scenes behind ?shot=.... Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by a
// simple autopilot (bank toward the next ring or the runway, pitch toward its
// altitude, throttle to hold speed), so the frame is what a short game really
// looks like and the same seed always gives the same frame.
//
// Scenes: start (title, day), play (day sortie in flight), end (day sortie
// flown to a landing), night (Night Mail in flight — the cover), night-land
// (Night Mail on final approach to the lit runway), night-end (Night Mail
// flown to a landing).
import { STEP } from './config.js';
import { EVENT_LANDED, EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 3;
const PLAY_SECONDS = 16;
// The night shot is staged earlier than the day one: at 16 s the plane is
// only ~236 m from ring R3, so the ring fills the frame and hides the
// terrain. At 12 s it has just passed R2 — the green ring fills the frame
// edges and the "Ring 2 of 6" message is still up. At 15 s the plane is
// ~285 m out, settled on course, the message has expired and R2 is behind
// the camera. Shot timing only; the mission itself is unchanged.
const NIGHT_SECONDS = 15;
const END_LIMIT_SECONDS = 150;

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * The autopilot's control for one step: where the plane is, where its target
 * is, and how far away — bank to close the heading error, pitch to close the
 * altitude error, throttle to hold a sensible speed for the leg.
 */
export function autopilot(state, world) {
  const plane = state.plane;
  const target = world.currentTarget();

  // Landing leg: aim at a point beyond the strip so the heading never flips
  // when the plane crosses it, and descend on a gentle slope to the threshold.
  // Bank is damped by the current roll so the nose stops swinging past the
  // centreline; pitch chases a target sink rate instead of a raw altitude
  // error, so the plane actually settles onto the strip. Overshoot the strip
  // and the pilot goes around: climb straight ahead first, turn only once
  // high enough to do it safely, then try again.
  if (target.runway) {
    const pastStrip = plane.z > 7600;
    const highEnough = plane.alt > 150 || plane.z > 8300;
    let aim = { x: 0, z: 8000 };
    let wantAlt = 220;
    let throttle = 0.7;
    if (!pastStrip) {
      // Final segment: aim at a near point on the centreline so a lateral
      // offset actually steers the nose back. The descent is flown to the
      // middle of the strip (z 7200), not to the threshold: at a 65 kt
      // approach the plane covers a lot of ground while it sinks, so a
      // proportional altitude error leaves it high over the strip and it
      // overshoots into a go-around loop. The glidepath sink below puts it
      // on the strip on the first try; the flare is steep enough (-8) that
      // the touchdown still happens inside the strip at this speed.
      const final = plane.z > 6400;
      aim = { x: 0, z: plane.z + (final ? 300 : 2000) };
      throttle = plane.z < 6200 ? 0.35 : 0.5;
      let wantSink;
      if (final) {
        wantSink = plane.alt > 10 ? -16 : -8;
      } else {
        const distToStrip = 7200 - plane.z;
        const timeToStrip = Math.max(distToStrip, 60) / Math.max(plane.speed, 40);
        wantSink = clamp(-plane.alt / timeToStrip, -25, -3);
      }
      const dx = aim.x - plane.x;
      const dz = aim.z - plane.z;
      const wantHeading = Math.atan2(dx, dz);
      const headingError = wrapAngle(wantHeading - plane.heading);
      const bank = clamp(headingError * (final ? 3.0 : 1.8) - plane.roll * 1.1, -1, 1);
      if (plane.alt < 1 && plane.speed < 70) return { pitch: 0, bank: 0, throttleSet: 1 };
      const pitch = clamp((wantSink - state.verticalSpeed) * 0.08, -0.5, 0.65);
      return { pitch, bank, throttleSet: throttle };
    }
    if (!highEnough) {
      aim = { x: plane.x, z: plane.z + 1000 };
      wantAlt = 220;
      throttle = 0.7;
    } else {
      aim = { x: 0, z: 6200 };
      wantAlt = 220;
      throttle = 0.6;
    }
    const dx = aim.x - plane.x;
    const dz = aim.z - plane.z;
    const wantHeading = Math.atan2(dx, dz);
    const headingError = wrapAngle(wantHeading - plane.heading);
    const bank = clamp(headingError * 1.8 - plane.roll * 1.1, -1, 1);
    if (plane.alt < 1 && plane.speed < 70) return { pitch: 0, bank: 0, throttleSet: 1 };
    const wantSink = clamp((wantAlt - plane.alt) * 0.22, -20, 12);
    const pitch = clamp((wantSink - state.verticalSpeed) * 0.08, -0.5, 0.65);
    return { pitch, bank, throttleSet: throttle };
  }

  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const distance = Math.sqrt(dx * dx + dz * dz);
  const wantHeading = Math.atan2(dx, dz);
  const headingError = wrapAngle(wantHeading - plane.heading);
  const bank = clamp(headingError * 1.4 - plane.roll * 0.8, -1, 1);

  // Altitude to aim for: the ring's height.
  const wantAlt = target.alt;
  const throttle = 0.72;
  // Take-off: hold the runway, then pull up once the speed is there.
  if (plane.alt < 1 && plane.speed < 70) {
    return { pitch: 0, bank: 0, throttleSet: 1 };
  }
  const altError = wantAlt - plane.alt;
  const pitch = clamp(altError * 0.006, -0.5, 0.65);
  return { pitch, bank, throttleSet: throttle };
}

/**
 * Set `world` to the named scene and return the screen to draw over it and
 * the best score to show. Night scenes switch the world to the Night Mail
 * mission first, so the rings, the goal and the light all change with it.
 */
export function stageShot(name, world) {
  const night = name === 'night' || name === 'night-land' || name === 'night-end';
  world.setMission(night ? 'night' : 'day');
  if (name === 'start') {
    for (let i = 0; i < START_SECONDS / STEP; i += 1) world.step(STEP, { pitch: 0, bank: 0, throttle: 0 }, true);
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'play' || name === 'night') {
    const seconds = name === 'night' ? NIGHT_SECONDS : PLAY_SECONDS;
    for (let i = 0; i < seconds / STEP; i += 1) {
      world.step(STEP, autopilot(world.state, world), false);
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  if (name === 'night-land') {
    // Fly the night mission until the plane is on final approach to the lit
    // strip: low, slow, runway ahead — the landing shot.
    for (let i = 0; i < END_LIMIT_SECONDS / STEP; i += 1) {
      const events = world.step(STEP, autopilot(world.state, world), false);
      if (events & EVENT_OVER) break;
      if (world.state.phase === 'land' && world.state.plane.z >= 6700 && world.state.plane.alt < 130) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  // 'end' or 'night-end': fly the whole mission to a landing (or out of lives).
  let landed = false;
  for (let i = 0; i < END_LIMIT_SECONDS / STEP; i += 1) {
    const events = world.step(STEP, autopilot(world.state, world), false);
    if (events & EVENT_LANDED) {
      landed = true;
      break;
    }
    if (events & EVENT_OVER) break;
  }
  const over = world.state.lives === 0 || landed;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
