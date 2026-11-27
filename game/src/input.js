// Keyboard and pointer input for Skylark Run. Held keys give pitch, bank and
// throttle; one-shot presses (start, restart, pause, mute) are queued as bit
// flags and taken once by the loop, so a press between two frames is never
// lost and never counted twice.
//
// Controls: Arrow Up/Down pitch, Arrow Left/Right bank and turn, W/S or
// Shift/Ctrl throttle, Space or click to start, P or Esc to pause, M to mute,
// 1/2/3 or ←/→ on the title screen to pick a mission.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;
export const ACTION_MISSION_DAY = 8;
export const ACTION_MISSION_NIGHT = 16;
export const ACTION_MISSION_RACE = 32;
export const ACTION_MISSION_PREV = 64;
export const ACTION_MISSION_NEXT = 128;

const PITCH_UP = new Set(['ArrowUp']);
const PITCH_DOWN = new Set(['ArrowDown']);
const BANK_LEFT = new Set(['ArrowLeft', 'KeyA']);
const BANK_RIGHT = new Set(['ArrowRight', 'KeyD']);
const THROTTLE_UP = new Set(['KeyW', 'ShiftLeft', 'ShiftRight']);
const THROTTLE_DOWN = new Set(['KeyS', 'ControlLeft', 'ControlRight']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUTE = new Set(['KeyM']);
const MISSION_DAY = new Set(['Digit1', 'Numpad1']);
const MISSION_NIGHT = new Set(['Digit2', 'Numpad2']);
const MISSION_RACE = new Set(['Digit3', 'Numpad3']);
/** Arrows step through the three missions on the title screen; they still
 * bank the plane in flight, exactly as 1/2 did before the third mission. */
const MISSION_PREV = new Set(['ArrowLeft']);
const MISSION_NEXT = new Set(['ArrowRight']);

export function createInput(target) {
  let pitchUp = false;
  let pitchDown = false;
  let bankLeft = false;
  let bankRight = false;
  let throttleUp = false;
  let throttleDown = false;
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    // Mission choice (1/2/3 or ←/→) is one-shot and independent of the held
    // flight keys, so it is checked first: an arrow still banks the plane
    // when the game is running, and only the title screen reads the choice.
    if (MISSION_DAY.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MISSION_DAY;
    } else if (MISSION_NIGHT.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MISSION_NIGHT;
    } else if (MISSION_RACE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MISSION_RACE;
    } else if (MISSION_PREV.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MISSION_PREV;
    } else if (MISSION_NEXT.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MISSION_NEXT;
    }
    if (PITCH_UP.has(event.code)) pitchUp = true;
    else if (PITCH_DOWN.has(event.code)) pitchDown = true;
    else if (BANK_LEFT.has(event.code)) bankLeft = true;
    else if (BANK_RIGHT.has(event.code)) bankRight = true;
    else if (THROTTLE_UP.has(event.code)) throttleUp = true;
    else if (THROTTLE_DOWN.has(event.code)) throttleDown = true;
    else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (PITCH_UP.has(event.code)) pitchUp = false;
    else if (PITCH_DOWN.has(event.code)) pitchDown = false;
    else if (BANK_LEFT.has(event.code)) bankLeft = false;
    else if (BANK_RIGHT.has(event.code)) bankRight = false;
    else if (THROTTLE_UP.has(event.code)) throttleUp = false;
    else if (THROTTLE_DOWN.has(event.code)) throttleDown = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    pitchUp = false;
    pitchDown = false;
    bankLeft = false;
    bankRight = false;
    throttleUp = false;
    throttleDown = false;
  });
  target.addEventListener('pointerdown', () => {
    actions |= ACTION_CONFIRM;
  });

  return {
    /** -1 for pitch down, 1 for pitch up, 0 for neither or both. */
    pitch() {
      return (pitchUp ? 1 : 0) - (pitchDown ? 1 : 0);
    },
    /** -1 for bank left, 1 for bank right, 0 for neither or both. */
    bank() {
      return (bankRight ? 1 : 0) - (bankLeft ? 1 : 0);
    },
    /** -1 for throttle down, 1 for throttle up, 0 for neither or both. */
    throttle() {
      return (throttleUp ? 1 : 0) - (throttleDown ? 1 : 0);
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
