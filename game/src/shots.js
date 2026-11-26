// The screenshot scenes behind ?shot=start|play|end. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by a
// simple autopilot (bank toward the next ring or the runway, pitch toward its
// altitude, throttle to hold speed), so the frame is what a short game really
// looks like and the same seed always gives the same frame.
import { STEP } from './config.js';
import { EVENT_LANDED, EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 3;
const PLAY_SECONDS = 16;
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
      // offset actually steers the nose back, and hold a constant sink rate
      // to the ground instead of flaring early on a proportional error.
      const final = plane.z > 6400;
      aim = { x: 0, z: plane.z + (final ? 300 : 2000) };
      wantAlt = final ? 4 : clamp((6900 - plane.z) * 0.10, 4, 170);
      throttle = plane.z < 6200 ? 0.2 : 0.28;
      const wantSink = final
        ? (plane.alt > 10 ? -13 : -4)
        : clamp((wantAlt - plane.alt) * 0.22, -20, 12);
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
 * Set `world` to the named scene (start, play or end; any other name is start)
 * and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'end') {
    for (let i = 0; i < START_SECONDS / STEP; i += 1) world.step(STEP, { pitch: 0, bank: 0, throttle: 0 }, true);
    return { screen: SCREEN_TITLE, best: 0 };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  let landed = false;
  for (let i = 0; i < limit / STEP; i += 1) {
    const events = world.step(STEP, autopilot(world.state, world), false);
    if (events & EVENT_LANDED) {
      landed = true;
      break;
    }
    if (events & EVENT_OVER) break;
    if (name === 'play' && i >= PLAY_SECONDS / STEP) break;
  }
  const over = world.state.lives === 0 || landed;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
