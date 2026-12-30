import type { SessionEvent, WorldSnapshot } from '../net/protocol';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { ArenaSession } from './arenaSession';
import type { PlayerSeat } from './round';

/**
 * Where the game on screen gets its world from. The same display code plays a session running
 * in this browser and one running on a server, without knowing which it has.
 */
export interface WorldFeed {
  /** The player's own contestant id, or null when only watching. */
  readonly selfId: string | null;
  /** Call at the fixed simulation rate with the player's current controls. */
  tick(controls: DriveControls): void;
  /** The most recent state of the world. A new object each time the world changes. */
  latest(): WorldSnapshot;
  /**
   * How far the display is between the previous snapshot and the latest, from 0 to 1.
   * `tickFraction` is how far the caller is into its current simulation step.
   */
  displayBlend(tickFraction: number): number;
  drainEvents(): SessionEvent[];
  requestSpawn(kind: VehicleKind): void;
  sendEmote(emoteIndex: number): void;
  close(): void;
}

const LOCAL_PLAYER_ID = 'player';

/** A session simulated in this browser: solo play against bots, or bots alone to watch. */
export class LocalFeed implements WorldFeed {
  readonly selfId: string | null;
  private readonly session = new ArenaSession({ withBots: true, random: Math.random });
  private snapshot: WorldSnapshot;

  /** Pass null for `playerName` to watch the bots without taking part. */
  constructor(playerName: string | null) {
    const seat: PlayerSeat | null =
      playerName === null ? null : { id: LOCAL_PLAYER_ID, name: playerName };
    if (seat) this.session.addPlayer(seat);
    this.selfId = seat?.id ?? null;
    this.snapshot = this.session.snapshot();
  }

  tick(controls: DriveControls): void {
    this.session.step((id) => (id === this.selfId ? controls : IDLE_CONTROLS));
    this.snapshot = this.session.snapshot();
  }

  latest(): WorldSnapshot {
    return this.snapshot;
  }

  displayBlend(tickFraction: number): number {
    return tickFraction;
  }

  drainEvents(): SessionEvent[] {
    return this.session.drainEvents();
  }

  requestSpawn(kind: VehicleKind): void {
    if (this.selfId !== null) this.session.spawn(this.selfId, kind);
    this.snapshot = this.session.snapshot();
  }

  sendEmote(emoteIndex: number): void {
    if (this.selfId !== null) this.session.emote(this.selfId, emoteIndex);
  }

  close(): void {
    // Nothing to release: the session lives and dies with this object.
  }
}
