import { beforeEach, describe, expect, it } from 'vitest';
import { BOT_ROSTER } from '../bots/botSquad';
import type { RoomRequest } from '../net/protocol';
import { roomCode, serverMessage } from '../net/protocol';
import { ARENA_CAPACITY } from '../session/arenaSession';
import type { Admission, Room } from './roomDirectory';
import { RoomDirectory } from './roomDirectory';

const PUBLIC: RoomRequest = { kind: 'public' };
const ignore = (): void => undefined;

describe('RoomDirectory', () => {
  let directory: RoomDirectory;

  function admit(request: RoomRequest, deliver: (payload: string) => void = ignore): Admission {
    return directory.admit(request, 'Ana', deliver);
  }

  function roomOf(admission: Admission): Room {
    if (!admission.isAdmitted) throw new Error(`rejected: ${admission.reason}`);
    return admission.room;
  }

  /** Opens a room with `request`, then fills its remaining seats through `door`. */
  function fill(request: RoomRequest, door: (room: Room) => RoomRequest): Room {
    const room = roomOf(admit(request));
    for (let seat = 1; seat < ARENA_CAPACITY; seat++) admit(door(room));
    return room;
  }

  beforeEach(() => {
    directory = new RoomDirectory({ maxRooms: 3 });
  });

  describe('public rooms', () => {
    it('puts quick-play players together', () => {
      expect(roomOf(admit(PUBLIC))).toBe(roomOf(admit(PUBLIC)));
      expect(directory.roomCount).toBe(1);
    });

    it('opens another room once the first is full', () => {
      const first = fill(PUBLIC, () => PUBLIC);
      expect(first.memberCount).toBe(ARENA_CAPACITY);
      expect(roomOf(admit(PUBLIC))).not.toBe(first);
    });

    it('cannot be entered with their code as if they were private', () => {
      const room = roomOf(admit(PUBLIC));
      expect(admit({ kind: 'private', code: room.code })).toEqual({
        isAdmitted: false,
        reason: 'roomNotFound',
      });
    });
  });

  describe('private rooms', () => {
    it('get a well-formed code that lets a friend in', () => {
      const room = roomOf(admit({ kind: 'create', withBots: false }));
      expect(roomCode.safeParse(room.code).success).toBe(true);
      expect(roomOf(admit({ kind: 'private', code: room.code }))).toBe(room);
    });

    it('are never handed to quick-play players', () => {
      const privateRoom = roomOf(admit({ kind: 'create', withBots: true }));
      expect(roomOf(admit(PUBLIC))).not.toBe(privateRoom);
    });

    it('turn away a wrong code', () => {
      admit({ kind: 'create', withBots: false });
      expect(admit({ kind: 'private', code: 'ZZZZZ' })).toEqual({
        isAdmitted: false,
        reason: 'roomNotFound',
      });
    });

    it('turn away players once full', () => {
      const room = fill({ kind: 'create', withBots: false }, (opened) => ({
        kind: 'private',
        code: opened.code,
      }));
      expect(admit({ kind: 'private', code: room.code })).toEqual({
        isAdmitted: false,
        reason: 'roomFull',
      });
    });
  });

  describe('limits', () => {
    it('refuse to open more rooms than the server allows', () => {
      for (let count = 0; count < 3; count++) admit({ kind: 'create', withBots: false });
      expect(admit({ kind: 'create', withBots: false })).toEqual({
        isAdmitted: false,
        reason: 'serverFull',
      });
    });

    it('free a room as soon as its last player leaves', () => {
      const admission = admit({ kind: 'create', withBots: false });
      if (!admission.isAdmitted) throw new Error('expected to be admitted');
      directory.leave(admission.room, admission.member.id);

      expect(directory.roomCount).toBe(0);
      expect(admit({ kind: 'private', code: admission.room.code }).isAdmitted).toBe(false);
    });
  });

  describe('a running room', () => {
    function latestState(withBots: boolean) {
      const received: string[] = [];
      const admission = admit({ kind: 'create', withBots }, (payload) => received.push(payload));
      if (!admission.isAdmitted) throw new Error('expected to be admitted');
      directory.stepAll();
      directory.broadcastAll();

      const message = serverMessage.parse(JSON.parse(received.at(-1) ?? 'null'));
      if (message.type !== 'state') throw new Error('expected a state message');
      return { ...admission, state: message };
    }

    it('sends each member a valid picture of the world, including themselves', () => {
      const { member, state } = latestState(false);
      expect(state.snapshot.contestants.map((contestant) => contestant.id)).toEqual([member.id]);
    });

    it('fills the remaining seats with bots only when asked to', () => {
      expect(latestState(true).state.snapshot.contestants).toHaveLength(1 + BOT_ROSTER.length);
      expect(latestState(false).state.snapshot.contestants).toHaveLength(1);
    });

    it('broadcasts two newly deployed friends within the initial room capacity', () => {
      const { room, member } = latestState(true);
      const received: string[] = [];
      const friend = admit({ kind: 'private', code: room.code }, (payload) =>
        received.push(payload),
      );
      if (!friend.isAdmitted) throw new Error('expected the second player to be admitted');
      room.spawn(member, 'beetle');
      room.spawn(friend.member, 'beetle');
      room.broadcast();

      const message = serverMessage.parse(JSON.parse(received.at(-1) ?? 'null'));
      if (message.type !== 'state') throw new Error('expected a state message');
      const { contestants } = message.snapshot;
      expect(contestants).toHaveLength(ARENA_CAPACITY);
      expect(contestants.filter((entry) => entry.vehicle)).toHaveLength(ARENA_CAPACITY);
      expect(contestants.filter((entry) => !entry.isBot).map((entry) => entry.id)).toEqual([
        member.id,
        friend.member.id,
      ]);
    });

    it('acts on a spawn request and reports the vehicle', () => {
      const { room, member } = latestState(false);
      const received: string[] = [];
      admit({ kind: 'private', code: room.code }, (payload) => received.push(payload));
      room.spawn(member, 'beetle');
      room.broadcast();

      const message = serverMessage.parse(JSON.parse(received.at(-1) ?? 'null'));
      const self =
        message.type === 'state' &&
        message.snapshot.contestants.find((contestant) => contestant.id === member.id);
      expect(self && self.vehicle?.kind).toBe('beetle');
    });

    it('ignores a spawn request the player cannot pay for', () => {
      const { room, member } = latestState(false);
      const received: string[] = [];
      admit({ kind: 'private', code: room.code }, (payload) => received.push(payload));
      room.spawn(member, 'tank');
      room.broadcast();

      const message = serverMessage.parse(JSON.parse(received.at(-1) ?? 'null'));
      const self =
        message.type === 'state' &&
        message.snapshot.contestants.find((contestant) => contestant.id === member.id);
      expect(self && self.vehicle).toBeNull();
    });

    it('limits how often a player can emote', () => {
      const { room, member } = latestState(false);
      const received: string[] = [];
      admit({ kind: 'private', code: room.code }, (payload) => received.push(payload));
      room.spawn(member, 'beetle');
      room.emote(member, 0);
      room.emote(member, 1);
      room.broadcast();

      const message = serverMessage.parse(JSON.parse(received.at(-1) ?? 'null'));
      const emotes =
        message.type === 'state' ? message.events.filter((event) => event.type === 'emote') : [];
      expect(emotes).toHaveLength(1);
    });
  });
});
