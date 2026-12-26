export interface GamepadSample {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  dashPressed: boolean;
  shootPressed: boolean;
  restartPressed: boolean;
  connected: boolean;
}

const STICK_DEADZONE = 0.28;
const TRIGGER_THRESHOLD = 0.4;

function emptySample(): GamepadSample {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpHeld: false,
    jumpPressed: false,
    dashPressed: false,
    shootPressed: false,
    restartPressed: false,
    connected: false,
  };
}

function isButtonPressed(pad: Gamepad, index: number): boolean {
  const btn = pad.buttons?.[index];
  return Boolean(btn && btn.pressed);
}

function isShoulderOrTriggerActive(pad: Gamepad, index: number): boolean {
  const btn = pad.buttons?.[index];
  return Boolean(btn && (btn.value > TRIGGER_THRESHOLD || btn.pressed));
}

export class GamepadPoller {
  static readonly DEADZONE = STICK_DEADZONE;

  private prevJump = false;
  private prevShoot = false;
  private prevDash = false;
  private prevRestart = false;

  reset(): void {
    this.prevJump = false;
    this.prevShoot = false;
    this.prevDash = false;
    this.prevRestart = false;
  }

  poll(): GamepadSample {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.getGamepads !== "function"
    ) {
      this.reset();
      return emptySample();
    }

    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        const candidate = pads[i];
        if (candidate && candidate.connected) {
          pad = candidate;
          break;
        }
      }
    }

    if (!pad) {
      this.reset();
      return emptySample();
    }

    const axisX = pad.axes?.[0] ?? 0;
    const axisY = pad.axes?.[1] ?? 0;

    const up = isButtonPressed(pad, 12) || axisY < -STICK_DEADZONE;
    const down = isButtonPressed(pad, 13) || axisY > STICK_DEADZONE;
    const left = isButtonPressed(pad, 14) || axisX < -STICK_DEADZONE;
    const right = isButtonPressed(pad, 15) || axisX > STICK_DEADZONE;

    const jumpHeld = isButtonPressed(pad, 0);
    const shootHeld = isButtonPressed(pad, 1) || isButtonPressed(pad, 2);
    const dashHeld =
      isShoulderOrTriggerActive(pad, 4) ||
      isShoulderOrTriggerActive(pad, 5) ||
      isShoulderOrTriggerActive(pad, 6) ||
      isShoulderOrTriggerActive(pad, 7);
    const restartHeld = isButtonPressed(pad, 8);

    const jumpPressed = jumpHeld && !this.prevJump;
    const shootPressed = shootHeld && !this.prevShoot;
    const dashPressed = dashHeld && !this.prevDash;
    const restartPressed = restartHeld && !this.prevRestart;

    this.prevJump = jumpHeld;
    this.prevShoot = shootHeld;
    this.prevDash = dashHeld;
    this.prevRestart = restartHeld;

    return {
      left,
      right,
      up,
      down,
      jumpHeld,
      jumpPressed,
      dashPressed,
      shootPressed,
      restartPressed,
      connected: true,
    };
  }
}
