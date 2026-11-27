// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens: title, play, paused and game over.
//
// ?seed=N fixes the island layout. ?shot=start|play|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, GAME_NAME, LIVES, MISSIONS, PLANE, STEP } from './config.js';
import { createWorld, createRandom, EVENT_CRASH, EVENT_FINISHED, EVENT_FUEL_LOW, EVENT_LANDED, EVENT_MISSED, EVENT_OVER, EVENT_RING } from './world.js';
import { ACTION_CONFIRM, ACTION_MISSION_DAY, ACTION_MISSION_NIGHT, ACTION_MISSION_NEXT, ACTION_MISSION_PREV, ACTION_MISSION_RACE, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createSound } from './sound.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createScene3d } from './scene3d.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const glCanvas = document.getElementById('gl');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
let scene3d = null;
try {
  scene3d = createScene3d(glCanvas);
} catch (error) {
  // Without WebGL there is no 3D scene; the HUD still draws and the game
  // still runs, so the failure is visible instead of silent.
  window.__webglError = String(error && error.message ? error.message : error);
  status.textContent = '3D unavailable in this browser.';
}
const sound = createSound();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  window.__shotState = {
    screen: scene.screen, score: world.state.score, lives: world.state.lives,
    landed: world.state.landed, phase: world.state.phase,
    ringIndex: world.state.ringIndex, ringsCleared: world.state.ringsCleared,
    alt: world.state.plane.alt, speed: world.state.plane.speed,
    x: world.state.plane.x, z: world.state.plane.z, fuel: world.state.plane.fuel,
    mission: world.state.mission, ringsTotal: world.state.rings.length,
    timeLeft: world.state.timeLeft, finished: world.state.finished,
    timeBonus: world.state.timeBonus, elapsed: world.state.elapsed,
  };
  let painted = 0;
  function paint() {
    if (scene3d) scene3d.draw(world.state, scene.screen);
    renderer.draw(world.state, scene.screen, scene.best, scene3d);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let selectedMission = 'day';

  // Screen readers (and anyone watching the page's text) hear the screen changes and each event.
  function announce(message) {
    status.textContent = message;
  }

  function pickMission(missionId) {
    if (MISSIONS[missionId] && missionId !== selectedMission) {
      selectedMission = missionId;
      world.setMission(missionId);
      announce(`${MISSIONS[missionId].name} selected. ${MISSIONS[missionId].goal}`);
    }
  }

  function startGame() {
    sound.unlock();
    world.setMission(selectedMission);
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce(`Playing ${GAME_NAME}, ${MISSIONS[selectedMission].name}. ${LIVES} lives.`);
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    const done = world.state.finished
      ? 'Race complete.'
      : world.state.landed
        ? (world.state.mission === 'night' ? 'Mail delivered.' : 'Sortie complete.')
        : 'Game over.';
    announce(`${done} Score ${world.state.score}. Best ${best}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = sound.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_MISSION_DAY) pickMission('day');
      else if (actions & ACTION_MISSION_NIGHT) pickMission('night');
      else if (actions & ACTION_MISSION_RACE) pickMission('race');
      else if (actions & ACTION_MISSION_PREV) {
        const order = ['day', 'night', 'race'];
        pickMission(order[(order.indexOf(selectedMission) + order.length - 1) % order.length]);
      } else if (actions & ACTION_MISSION_NEXT) {
        const order = ['day', 'night', 'race'];
        pickMission(order[(order.indexOf(selectedMission) + 1) % order.length]);
      }
    }
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { pitch: 0, bank: 0, throttle: 0 }, true);
      return;
    }
    const ctl = { pitch: input.pitch(), bank: input.bank(), throttle: input.throttle() };
    const events = world.step(STEP, ctl, false);
    sound.engine(world.state.plane.throttle, world.state.plane.speed / PLANE.maxSpeed);
    if (events & EVENT_RING) {
      sound.ring();
      announce(`Ring cleared. Score ${world.state.score}.`);
    } else if (events & EVENT_MISSED) {
      sound.missed();
    }
    if (events & EVENT_FUEL_LOW) sound.fuelLow();
    if (events & EVENT_LANDED) {
      sound.landed();
      endGame();
    } else if (events & EVENT_FINISHED) {
      sound.landed();
      endGame();
    } else if (events & EVENT_CRASH) {
      sound.crash();
      if (events & EVENT_OVER) endGame();
      else announce(world.state.lives === 1 ? 'Crashed. 1 life left.' : `Crashed. ${world.state.lives} lives left.`);
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    if (scene3d) scene3d.draw(world.state, screen);
    renderer.draw(world.state, screen, best, scene3d);
  }

  // Leaving the tab pauses a running game rather than letting the plane fly on unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce(`${GAME_NAME}. Three missions: Day Sortie, Night Mail and Canyon Race. Pick one with 1, 2, 3 or the arrow keys, then press Space or click to start.`);
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
