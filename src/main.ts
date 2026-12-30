import './net/browserValidation';
import { Soundscape } from './audio/soundscape';
import { Hud, showFatalError } from './hud/hud';
import { KeyboardDriver } from './input/keyboardDriver';
import type { MenuChoice } from './menu/menu';
import { Menu } from './menu/menu';
import type { RoomInfo } from './net/remoteFeed';
import { connectToRoom } from './net/remoteFeed';
import { GameView, renderVehicleThumbnails } from './render/gameView';
import { VehicleAssets } from './render/vehicleAssets';
import { Career } from './session/career';
import { Game } from './session/game';
import { PracticeFeed } from './session/practiceFeed';
import type { WorldFeed } from './session/worldFeed';
import { LocalFeed } from './session/worldFeed';
import { FIXED_TIMESTEP_SECONDS } from './shared/simulationClock';
import { handlingPreset } from './vehicles/handlingPreset';
import { STARTER_VEHICLE } from './vehicles/vehicleCatalog';

/** Longer frames than this (a background tab, a debugger pause) are not simulated in full. */
const MAX_FRAME_SECONDS = 0.1;
const MUTE_KEY = 'KeyM';
const LEAVE_KEY = 'Escape';
const EMOTE_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];

function startApp(canvas: HTMLCanvasElement): void {
  const launchSettings = new URLSearchParams(window.location.search);
  const sound = new Soundscape();
  const assets = new VehicleAssets();
  const view = new GameView(canvas, assets, launchSettings.get('graphics') === 'low');
  const keyboard = new KeyboardDriver(window);
  const career = loadCareer();
  const watchBots = (): Game => new Game(view, hud, sound, keyboard, new LocalFeed(null));

  const toggleMute = (): void => {
    hud.showMuted(sound.toggleMute());
  };
  /** Back to the main page, with bots fighting behind it. */
  const openMenu = (problem?: string): void => {
    isPlaying = false;
    practiceName = null;
    game.dispose();
    game = watchBots();
    hud.setVisible(false);
    menu.show(problem);
  };
  const play = (feed: WorldFeed, roomLabel: string, starter = false): void => {
    game.dispose();
    if (starter) feed.requestSpawn(STARTER_VEHICLE);
    game = new Game(
      view,
      hud,
      sound,
      keyboard,
      feed,
      starter,
      practiceName === null ? career : undefined,
    );
    isPlaying = true;
    hud.showRoom(roomLabel);
    hud.setVisible(true);
    menu.hide();
  };
  const choose = (name: string, choice: MenuChoice): void => {
    sound.unlock();
    if (choice.kind === 'practice') {
      enterPractice(name);
      return;
    }
    if (choice.kind === 'solo') {
      play(new LocalFeed(name), 'Solo', true);
      return;
    }
    menu.setBusy('Connecting…');
    connectToRoom(name, choice.room, openMenu)
      .then(({ feed, room }) => {
        play(feed, roomLabel(room), choice.room.kind === 'public');
      })
      .catch((error: unknown) => {
        menu.show(error instanceof Error ? error.message : 'Could not join the room.');
      });
  };
  const enterPractice = (name: string): void => {
    practiceName = name;
    const preset = launchSettings.get('handling');
    const withTarget = launchSettings.get('target') === '1';
    const requested = launchSettings.get('vehicle');
    const vehicle =
      requested === 'pickup' || requested === 'sportsCar' ? requested : STARTER_VEHICLE;
    const label = preset === 'classic' ? 'Classic' : 'Arcade';
    play(
      new PracticeFeed(name, handlingPreset(preset), withTarget, vehicle),
      `Practice · ${label} · R reset`,
    );
  };

  let thumbnails: ReturnType<typeof renderVehicleThumbnails> | null = null;
  let thumbnailAssetCount = -1;
  const hud: Hud = new Hud(
    () => {
      if (thumbnails === null || thumbnailAssetCount !== assets.count) {
        thumbnails = renderVehicleThumbnails(assets);
        thumbnailAssetCount = assets.count;
      }
      return thumbnails;
    },
    {
      onEmote: (emoteIndex) => {
        game.emote(emoteIndex);
      },
      onMuteToggle: toggleMute,
      onLeave: () => {
        openMenu();
      },
    },
  );
  const menu = new Menu(choose, () => {
    const { rounds, bestKnockouts, title } = career.summary();
    return rounds > 0 ? `${title} · Best round ${bestKnockouts} wrecks` : null;
  });
  let game = watchBots();
  let isPlaying = false;
  let practiceName: string | null = null;
  void assets.load();

  window.addEventListener('resize', () => {
    view.resize();
  });
  // Browsers keep audio silent until the first click or key press.
  window.addEventListener('pointerdown', () => {
    sound.unlock();
  });
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.target instanceof HTMLInputElement || !isPlaying) return;
    if (event.code === MUTE_KEY) toggleMute();
    if (event.code === LEAVE_KEY) openMenu();
    if (event.code === 'KeyR' && practiceName !== null) enterPractice(practiceName);
    const emoteIndex = EMOTE_KEYS.indexOf(event.code);
    if (emoteIndex >= 0) game.emote(emoteIndex);
  });

  runLoop(
    () => {
      game.simulate();
    },
    (deltaSeconds, tickFraction) => {
      game.draw(deltaSeconds, tickFraction);
    },
  );
}

function loadCareer(): Career {
  try {
    return new Career(window.localStorage);
  } catch {
    return new Career();
  }
}

function roomLabel(room: RoomInfo): string {
  return room.isPrivate ? `Private room · code ${room.code}` : 'Public room';
}

/** Runs the simulation at a fixed rate and draws once per display frame. */
function runLoop(
  simulate: () => void,
  draw: (deltaSeconds: number, tickFraction: number) => void,
): void {
  let previousMilliseconds = performance.now();
  let unsimulatedSeconds = 0;

  const onFrame = (nowMilliseconds: number): void => {
    const deltaSeconds = Math.min(
      (nowMilliseconds - previousMilliseconds) / 1000,
      MAX_FRAME_SECONDS,
    );
    previousMilliseconds = nowMilliseconds;

    unsimulatedSeconds += deltaSeconds;
    while (unsimulatedSeconds >= FIXED_TIMESTEP_SECONDS) {
      simulate();
      unsimulatedSeconds -= FIXED_TIMESTEP_SECONDS;
    }
    draw(deltaSeconds, unsimulatedSeconds / FIXED_TIMESTEP_SECONDS);
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
}

function browserSupportsWebGl(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#arena');
  if (!canvas) {
    showFatalError(
      'CarNage could not start: its page is missing the game canvas. This is a bug in the game.',
    );
    return;
  }
  if (!browserSupportsWebGl()) {
    showFatalError(
      'CarNage needs WebGL 2, which this browser or graphics driver is not providing. Try a current version of Chrome, Edge, or Firefox with hardware acceleration turned on.',
    );
    return;
  }
  try {
    startApp(canvas);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    showFatalError(`CarNage hit a bug while starting and cannot continue: ${detail}`);
    throw error;
  }
}

boot();
