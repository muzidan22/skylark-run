// Skylark Run's rules and state, with no drawing and no browser in it: the
// aircraft, the island terrain, the rings, the runways, fuel, damage, score
// and lives. step() advances one fixed step and returns what happened as bit
// flags, so the caller can react without the world knowing about screens or
// sound. Nothing here allocates after createWorld returns.
import { LANDING_POINTS, LIVES, MISSIONS, PLANE, RACE_TIME_BONUS, RACE_TIME_LIMIT, RING_POINTS, RUNWAYS, RUNWAY_HALF_WIDTH } from './config.js';

export const EVENT_RING = 1;
export const EVENT_CRASH = 2;
export const EVENT_LANDED = 4;
export const EVENT_OVER = 8;
export const EVENT_MISSED = 16;
export const EVENT_FUEL_LOW = 32;
export const EVENT_FINISHED = 64;

/** A small seeded random number generator (mulberry32): the same seed gives
 * the same island, which is what makes the screenshot scenes repeatable. */
export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/** The river winds across the island; its centre line at a given z. Past
 * z 5800 it bends east, clear of the South Strip approach: v1 let it cross
 * the centreline near z 6300, right where a landing pilot lines up. */
export function riverCentre(z) {
  const base = 140 * Math.sin(z * 0.0035) + 60 * Math.sin(z * 0.0013 + 1.2);
  const t = clamp((z - 5800) / 900, 0, 1);
  return base + 190 * t * t * (3 - 2 * t);
}

/** How flat the ground is forced near a runway: 1 on the strip, 0 far away. */
function runwayFlatness(x, z) {
  let flat = 0;
  for (let i = 0; i < RUNWAYS.length; i += 1) {
    const runway = RUNWAYS[i];
    const dx = Math.max(0, Math.abs(x - runway.x) - RUNWAY_HALF_WIDTH - 30) / 120;
    const dz = z < runway.z0 ? (runway.z0 - z) / 150 : z > runway.z1 ? (z - runway.z1) / 150 : 0;
    const near = Math.max(dx, dz);
    flat = Math.max(flat, near >= 1 ? 0 : 1 - near);
  }
  return flat;
}

/** Island ground height in metres at (x, z): rolling hills, flat on runways,
 * and a shallow riverbed where the river runs. */
export function terrainHeight(x, z) {
  let height = 18 * Math.sin(x * 0.008 + 1.7) * Math.sin(z * 0.003 + 0.6)
    + 12 * Math.sin(x * 0.02 + z * 0.011)
    + 8 * Math.sin(z * 0.017 + x * 0.004);
  const flat = runwayFlatness(x, z);
  height *= 1 - flat;
  const riverDistance = Math.abs(x - riverCentre(z));
  if (riverDistance < 26) height = Math.min(height, 1 + riverDistance * 0.15);
  return height;
}

/** True when (x, z) is on a runway strip, within its half width. */
export function onRunway(x, z, runway) {
  return Math.abs(x - runway.x) <= RUNWAY_HALF_WIDTH && z >= runway.z0 && z <= runway.z1;
}

export function createWorld(random) {
  const plane = {
    x: 0, alt: 0, z: 100, heading: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, fuel: PLANE.fuelMax, damage: 0, airborne: false,
  };
  // The town's buildings are fixed by the seed: a position, a footprint and a height each.
  const buildings = [];
  for (let i = 0; i < 46; i += 1) {
    const side = random() < 0.5 ? -1 : 1;
    buildings.push({
      x: side * (170 + random() * 320),
      z: 700 + random() * 5200,
      width: 16 + random() * 22,
      height: 18 + random() * 42,
    });
  }
  const rings = [];
  const state = {
    plane, buildings, rings,
    mission: 'day',
    score: 0, lives: LIVES, elapsed: 0,
    phase: 'rings', ringIndex: 0, ringsCleared: 0,
    message: '', messageTimer: 0, landed: false, crashed: false,
    fuelWarned: false, verticalSpeed: 0,
    /** Canyon Race only: seconds left on the countdown, the time bonus
     * earned at the finish ring, and whether the race is done. */
    timeLeft: 0, timeBonus: 0, finished: false,
  };

  /** Switch mission (day sortie, night mail or canyon race) and reset the
   * sortie. The ring set belongs to the mission, so the route, the count
   * and the goal all change with it. Race rings sit over the river: their
   * x is the river's centre line at that z plus the slalom offset. */
  function setMission(missionId) {
    const mission = MISSIONS[missionId] || MISSIONS.day;
    state.mission = mission.id;
    rings.length = 0;
    for (const ring of mission.rings) {
      const resolved = { ...ring };
      if (mission.id === 'race') resolved.x = riverCentre(ring.z) + (ring.dx || 0);
      rings.push({ ...resolved, passed: false, missed: false });
    }
    state.timeLeft = mission.id === 'race' ? RACE_TIME_LIMIT : 0;
    state.timeBonus = 0;
    state.finished = false;
    reset();
  }

  function reset() {
    plane.x = 0;
    plane.alt = 0;
    plane.z = 100;
    plane.heading = 0;
    plane.pitch = 0;
    plane.roll = 0;
    plane.speed = 0;
    plane.throttle = 0;
    plane.fuel = PLANE.fuelMax;
    plane.damage = 0;
    plane.airborne = false;
    for (const ring of rings) {
      ring.passed = false;
      ring.missed = false;
    }
    state.score = 0;
    state.lives = LIVES;
    state.elapsed = 0;
    state.phase = 'rings';
    state.ringIndex = 0;
    state.ringsCleared = 0;
    state.message = '';
    state.messageTimer = 0;
    state.landed = false;
    state.crashed = false;
    state.fuelWarned = false;
    state.verticalSpeed = 0;
    state.timeLeft = state.mission === 'race' ? RACE_TIME_LIMIT : 0;
    state.timeBonus = 0;
    state.finished = false;
  }

  function say(message, seconds) {
    state.message = message;
    state.messageTimer = seconds;
  }

  /** The next objective: the next ring, or the landing strip once all rings are done. */
  function currentTarget() {
    if (state.phase === 'land') return { x: 0, z: 7200, alt: 0, runway: true };
    if (state.phase === 'finished') return null;
    return rings[state.ringIndex];
  }

  function respawn() {
    const checkpoint = state.phase === 'land' ? 6400 : state.ringIndex > 0 ? rings[state.ringIndex - 1].z : 0;
    plane.x = 0;
    plane.alt = 220;
    plane.z = Math.max(100, checkpoint);
    plane.heading = 0;
    plane.pitch = 0;
    plane.roll = 0;
    plane.speed = 130;
    plane.throttle = 0.6;
    plane.fuel = Math.min(PLANE.fuelMax, plane.fuel + 30);
    plane.damage = 0;
    plane.airborne = true;
    say('Back in the air — watch your fuel', 3);
  }

  /**
   * One fixed step. ctl holds pitch (-1..1), bank (-1..1) and throttle (-1..1
   * as a change, or throttleSet 0..1 as an absolute setting for the autopilot).
   * With `harmless` set (the title screen's backdrop) the plane sits on the
   * runway and nothing scores, crashes or runs out of fuel.
   */
  function step(dt, ctl, harmless) {
    let events = 0;
    state.elapsed += dt;
    if (state.messageTimer > 0) state.messageTimer -= dt;

    // Throttle: the pilot moves a lever; the autopilot sets it outright.
    if (ctl.throttleSet !== undefined && ctl.throttleSet !== null) {
      const want = clamp(ctl.throttleSet, 0, 1);
      const rate = PLANE.throttleRate * 1.6;
      plane.throttle += clamp(want - plane.throttle, -rate * dt, rate * dt);
    } else {
      plane.throttle = clamp(plane.throttle + (ctl.throttle || 0) * PLANE.throttleRate * dt, 0, 1);
    }
    const effectiveThrottle = plane.fuel > 0 ? plane.throttle : 0;

    // Nose and wings answer toward what the pilot asks, then the bank turns the nose.
    const wantPitch = clamp((ctl.pitch || 0) * PLANE.maxPitch, -PLANE.maxPitch, PLANE.maxPitch);
    const wantRoll = clamp((ctl.bank || 0) * PLANE.maxRoll, -PLANE.maxRoll, PLANE.maxRoll);
    plane.pitch += clamp(wantPitch - plane.pitch, -PLANE.pitchRate * dt, PLANE.pitchRate * dt);
    plane.roll += clamp(wantRoll - plane.roll, -PLANE.rollRate * dt, PLANE.rollRate * dt);
    const speedFactor = 0.35 + 0.65 * (plane.speed / PLANE.maxSpeed);
    plane.heading = wrapAngle(plane.heading + plane.roll * PLANE.turnRate * speedFactor * dt);

    // Speed chases the throttle; climbing bleeds speed, diving gains it.
    const targetSpeed = effectiveThrottle * PLANE.maxSpeed;
    plane.speed += (targetSpeed - plane.speed) * 0.45 * dt;
    plane.speed -= Math.sin(plane.pitch) * 26 * dt;
    plane.speed = clamp(plane.speed, 0, PLANE.maxSpeed * 1.08);

    // On the ground the plane rolls, it does not climb, until it is fast enough to lift.
    const onGround = plane.alt <= 0.01;
    const airborne = !onGround && plane.speed > 55;
    const climb = airborne || plane.speed > 70 ? Math.sin(plane.pitch) * plane.speed * 0.92 : 0;
    state.verticalSpeed = climb;
    plane.alt = Math.max(0, plane.alt + climb * dt);
    plane.x += Math.sin(plane.heading) * plane.speed * dt;
    plane.z += Math.cos(plane.heading) * plane.speed * dt;
    // The island ends: nudge a stray pilot back toward the course.
    if (Math.abs(plane.x) > 850) {
      plane.heading = wrapAngle(plane.heading * 0.7);
      plane.x = clamp(plane.x, -850, 850);
      if (!harmless) say('Turn back — open sea ahead', 2);
    }

    if (!harmless) {
      plane.fuel = Math.max(0, plane.fuel - (PLANE.fuelIdle + effectiveThrottle * PLANE.fuelFull) * dt);
      if (plane.fuel < 25 && !state.fuelWarned) {
        state.fuelWarned = true;
        events |= EVENT_FUEL_LOW;
        say('LOW FUEL — land soon', 4);
      }
      if (plane.fuel > 30) state.fuelWarned = false;
    }

    if (harmless) return events;

    // Rings: flown through when the plane comes within the ring, missed when it flies past.
    if (state.phase === 'rings') {
      const ring = rings[state.ringIndex];
      if (ring) {
        const dx = plane.x - ring.x;
        const dy = plane.alt - ring.alt;
        const dz = plane.z - ring.z;
        if (dx * dx + dy * dy + dz * dz < ring.radius * ring.radius) {
          ring.passed = true;
          state.ringsCleared += 1;
          state.score += RING_POINTS;
          events |= EVENT_RING;
          say(`Ring ${state.ringIndex + 1} of ${rings.length} — +${RING_POINTS}`, 2.5);
          state.ringIndex += 1;
          if (state.ringIndex >= rings.length) {
            if (state.mission === 'race') {
              // The last ring is the finish: the race ends here, no landing.
              state.phase = 'finished';
              state.finished = true;
              state.timeBonus = Math.round(state.timeLeft) * RACE_TIME_BONUS;
              state.score += state.timeBonus;
              events |= EVENT_FINISHED;
              say(`RACE COMPLETE — time bonus +${state.timeBonus}`, 5);
            } else {
              state.phase = 'land';
              say(state.mission === 'night' ? 'Mail run done — land on the lit South Strip' : 'All rings clear — land on South Strip', 4);
            }
          }
        } else if (plane.z > ring.z + 90) {
          ring.missed = true;
          events |= EVENT_MISSED;
          say(`Ring ${state.ringIndex + 1} missed — keep flying`, 2.5);
          state.ringIndex += 1;
          if (state.ringIndex >= rings.length) {
            if (state.mission === 'race') {
              // Flown past the finish ring: the race is over either way.
              state.phase = 'finished';
              state.finished = true;
              state.timeBonus = Math.round(state.timeLeft) * RACE_TIME_BONUS;
              state.score += state.timeBonus;
              events |= EVENT_FINISHED;
              say(`RACE COMPLETE — time bonus +${state.timeBonus}`, 5);
            } else {
              state.phase = 'land';
              say('Rings done — land on South Strip', 4);
            }
          }
        }
      }
    }

    // Canyon Race: the countdown runs while the rings are still ahead, and
    // it is checked after the ring logic so a finish on the last step still
    // counts. Out of time with rings left and the sortie is over.
    if (state.mission === 'race' && state.phase === 'rings') {
      state.timeLeft -= dt;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        state.lives = 0;
        events |= EVENT_OVER;
        say("TIME'S UP — the canyon wins", 3);
      }
    }

    // The ground: only a plane that has actually flown can hit it — a
    // take-off roll on the runway is not a crash. A gentle touchdown on
    // South Strip in the landing phase is a landing; anything else at
    // ground level is a crash.
    if (plane.alt > 5) plane.airborne = true;
    const ground = terrainHeight(plane.x, plane.z);
    if (plane.airborne && plane.alt <= ground + 1.5) {
      const strip = RUNWAYS[1];
      const aligned = Math.abs(wrapAngle(plane.heading)) < 0.25;
      const gentle = Math.abs(state.verticalSpeed) < 26 && plane.speed < 170;
      const centred = Math.abs(plane.x - strip.x) <= RUNWAY_HALF_WIDTH + 10;
      if (state.phase === 'land' && onRunway(plane.x, plane.z, strip) && aligned && gentle && centred) {
        plane.alt = 0;
        state.landed = true;
        state.score += LANDING_POINTS + Math.round(plane.fuel) * 5;
        events |= EVENT_LANDED;
        say(state.mission === 'night' ? 'TOUCHDOWN — mail delivered' : 'TOUCHDOWN — sortie complete', 5);
      } else {
        state.crashed = true;
        state.lives -= 1;
        plane.damage = 100;
        events |= EVENT_CRASH;
        if (state.lives <= 0) {
          events |= EVENT_OVER;
        } else {
          say(`Crashed — ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left`, 3);
          respawn();
          state.crashed = false;
        }
      }
    }
    return events;
  }

  reset();
  setMission('day');
  return { state, reset, step, currentTarget, terrainHeight, setMission };
}
