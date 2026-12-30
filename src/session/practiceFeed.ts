import { PRACTICE_YARD } from '../arena/practiceYard';
import { Match } from '../match/match';
import type { SessionEvent, WorldSnapshot } from '../net/protocol';
import { seededRandom } from '../shared/random';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import type { HandlingPreset } from '../vehicles/handlingPreset';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { STARTER_VEHICLE, vehicleSpec } from '../vehicles/vehicleCatalog';
import { contestantSnapshot } from './arenaSession';
import type { WorldFeed } from './worldFeed';

const PLAYER_ID = 'practice-player';
const TARGET_ID = 'practice-target';
const DRIVER_START = { x: 0, z: -34 };
const TARGET_START = { x: 0, z: 15 };
const YARD_SEED = 23;

/** Runs the same match, vehicles and damage rules as online, with repeatable local starting positions. */
export class PracticeFeed implements WorldFeed {
  readonly selfId = PLAYER_ID;
  private match: Match;
  private snapshot: WorldSnapshot;
  private events: SessionEvent[] = [];

  constructor(
    private readonly name: string,
    private readonly handling: HandlingPreset,
    private readonly withTarget: boolean,
    private readonly vehicle: VehicleKind = STARTER_VEHICLE,
  ) {
    this.match = this.start();
    this.snapshot = this.capture();
  }

  restart(): void {
    this.match = this.start();
    this.events = [];
    this.snapshot = this.capture();
  }

  tick(controls: DriveControls): void {
    this.match.step((id) => (id === PLAYER_ID ? controls : IDLE_CONTROLS));
    this.events.push(...this.match.drainEvents().filter((event) => event.type !== 'roundOver'));
    if (this.match.isOver) {
      this.restart();
    } else {
      this.snapshot = this.capture();
    }
  }

  latest(): WorldSnapshot {
    return this.snapshot;
  }

  displayBlend(tickFraction: number): number {
    return tickFraction;
  }

  drainEvents(): SessionEvent[] {
    return this.events.splice(0);
  }

  requestSpawn(kind: VehicleKind): void {
    this.deploy(this.match, kind);
    this.snapshot = this.capture();
  }

  sendEmote(emoteIndex: number): void {
    this.events.push({ type: 'emote', contestantId: PLAYER_ID, emoteIndex });
  }

  close(): void {
    // The yard lives in this browser and has no network connection to close.
  }

  private start(): Match {
    const match = new Match(PRACTICE_YARD, seededRandom(YARD_SEED), this.handling);
    match.addContestant({
      id: PLAYER_ID,
      name: this.name,
      isBot: false,
      coins: vehicleSpec(this.vehicle).cost,
    });
    this.deploy(match, this.vehicle);
    if (this.withTarget) {
      match.addContestant({ id: TARGET_ID, name: 'Ram Target', isBot: true, coins: 0 });
      match.spawn(TARGET_ID, STARTER_VEHICLE);
      match.contestant(TARGET_ID).rig?.placeAt(TARGET_START, 0, Math.PI / 2);
    }
    return match;
  }

  private deploy(match: Match, kind: VehicleKind): void {
    if (match.spawn(PLAYER_ID, kind)) {
      match.contestant(PLAYER_ID).rig?.placeAt(DRIVER_START, 0, 0);
    }
  }

  private capture(): WorldSnapshot {
    return {
      mapId: PRACTICE_YARD.id,
      roundNumber: 1,
      secondsRemaining: this.match.secondsRemaining,
      intermission: null,
      contestants: this.match.contestants.map(contestantSnapshot),
      pickupsAvailable: this.match.pickups.map((pickup) => pickup.isAvailable),
    };
  }
}
