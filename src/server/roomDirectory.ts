import { randomInt, randomUUID } from 'node:crypto';
import type { OutgoingState, RejectionReason, RoomRequest } from '../net/protocol';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../net/protocol';
import { ARENA_CAPACITY, ArenaSession } from '../session/arenaSession';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import type { VehicleKind } from '../vehicles/vehicleCatalog';

/** One connected player, as the room sees them. */
export interface Member {
  readonly id: string;
  /** Sends an already-encoded message to this player. */
  readonly deliver: (payload: string) => void;
  controls: DriveControls;
  stepsSinceControls: number;
  stepsSinceEmote: number;
}

export type Admission =
  | { readonly isAdmitted: true; readonly room: Room; readonly member: Member }
  | { readonly isAdmitted: false; readonly reason: RejectionReason };

export interface DirectoryLimits {
  readonly maxRooms: number;
}

/** A player whose controls have not arrived for this long is treated as having let go. */
const STALE_CONTROLS_STEPS = 60;
const EMOTE_COOLDOWN_STEPS = 30;
const MAX_CODE_ATTEMPTS = 20;

/** One arena on the server and the players connected to it. */
export class Room {
  private readonly members = new Map<string, Member>();
  private readonly session: ArenaSession;

  constructor(
    readonly code: string,
    readonly isPrivate: boolean,
    withBots: boolean,
  ) {
    this.session = new ArenaSession({ withBots, random: Math.random });
  }

  get memberCount(): number {
    return this.members.size;
  }

  get isFull(): boolean {
    return this.members.size >= ARENA_CAPACITY;
  }

  join(name: string, deliver: Member['deliver']): Member {
    const member: Member = {
      // Ids are made here, never taken from the client, so nobody can claim to be someone else.
      id: randomUUID(),
      deliver,
      controls: IDLE_CONTROLS,
      stepsSinceControls: 0,
      stepsSinceEmote: EMOTE_COOLDOWN_STEPS,
    };
    this.members.set(member.id, member);
    this.session.addPlayer({ id: member.id, name });
    return member;
  }

  leave(memberId: string): void {
    this.members.delete(memberId);
    this.session.removePlayer(memberId);
  }

  steer(member: Member, controls: DriveControls): void {
    member.controls = controls;
    member.stepsSinceControls = 0;
  }

  spawn(member: Member, kind: VehicleKind): void {
    this.session.spawn(member.id, kind);
  }

  emote(member: Member, emoteIndex: number): void {
    if (member.stepsSinceEmote < EMOTE_COOLDOWN_STEPS) return;
    member.stepsSinceEmote = 0;
    this.session.emote(member.id, emoteIndex);
  }

  /** Advances the room by one fixed timestep. */
  step(): void {
    for (const member of this.members.values()) {
      member.stepsSinceControls += 1;
      member.stepsSinceEmote += 1;
    }
    this.session.step((id) => {
      const member = this.members.get(id);
      const isStale = !member || member.stepsSinceControls > STALE_CONTROLS_STEPS;
      return isStale ? IDLE_CONTROLS : member.controls;
    });
  }

  /** Sends every member the current state of the world and what has happened since last time. */
  broadcast(): void {
    const message: OutgoingState = {
      type: 'state',
      snapshot: this.session.snapshot(),
      events: this.session.drainEvents(),
    };
    const payload = JSON.stringify(message);
    for (const member of this.members.values()) member.deliver(payload);
  }
}

/** Every room on the server: who may join which, and when rooms come and go. */
export class RoomDirectory {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly limits: DirectoryLimits) {}

  get roomCount(): number {
    return this.rooms.size;
  }

  /** Finds or creates the room a player asked for and seats them in it. */
  admit(request: RoomRequest, name: string, deliver: Member['deliver']): Admission {
    const room = this.roomFor(request);
    if (typeof room === 'string') return { isAdmitted: false, reason: room };
    return { isAdmitted: true, room, member: room.join(name, deliver) };
  }

  /** Removes a player. A room closes the moment its last player leaves. */
  leave(room: Room, memberId: string): void {
    room.leave(memberId);
    if (room.memberCount === 0) this.rooms.delete(room.code);
  }

  stepAll(): void {
    for (const room of this.rooms.values()) room.step();
  }

  broadcastAll(): void {
    for (const room of this.rooms.values()) room.broadcast();
  }

  private roomFor(request: RoomRequest): Room | RejectionReason {
    if (request.kind === 'private') {
      const room = this.rooms.get(request.code);
      // A public room's code does not get anyone in by the private door.
      if (!room?.isPrivate) return 'roomNotFound';
      return room.isFull ? 'roomFull' : room;
    }
    if (request.kind === 'create') return this.open(true, request.withBots);

    const openPublicRoom = [...this.rooms.values()].find((room) => !room.isPrivate && !room.isFull);
    return openPublicRoom ?? this.open(false, true);
  }

  private open(isPrivate: boolean, withBots: boolean): Room | RejectionReason {
    if (this.rooms.size >= this.limits.maxRooms) return 'serverFull';
    const code = this.unusedCode();
    if (code === null) return 'serverFull';
    const room = new Room(code, isPrivate, withBots);
    this.rooms.set(code, room);
    return room;
  }

  private unusedCode(): string | null {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const code = Array.from(
        { length: ROOM_CODE_LENGTH },
        // A cryptographic source: room codes are what keeps strangers out of private rooms.
        () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
      ).join('');
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }
}
