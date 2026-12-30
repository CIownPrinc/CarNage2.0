import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST_MAP, mapAfter } from '../arena/maps';
import { BOT_ROSTER } from '../bots/botSquad';
import { ROUND_SECONDS } from '../match/match';
import type { SessionEvent } from '../net/protocol';
import { worldSnapshot } from '../net/protocol';
import { seededRandom } from '../shared/random';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import { ARENA_CAPACITY, ArenaSession, INTERMISSION_SECONDS } from './arenaSession';

const ANA = { id: 'ana', name: 'Ana' };
const BEN = { id: 'ben', name: 'Ben' };

describe('ArenaSession', () => {
  let session: ArenaSession;
  let events: SessionEvent[];

  function create(withBots: boolean): void {
    session = new ArenaSession({ withBots, random: seededRandom(5) });
    events = [];
  }

  function run(seconds: number): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += FIXED_TIMESTEP_SECONDS) {
      session.step(() => IDLE_CONTROLS);
      events.push(...session.drainEvents());
    }
  }

  function contestant(id: string) {
    return session.snapshot().contestants.find((candidate) => candidate.id === id);
  }

  describe('with bots', () => {
    beforeEach(() => {
      create(true);
    });

    it('fills an empty arena with bots that are already driving', () => {
      const { contestants } = session.snapshot();
      expect(contestants).toHaveLength(BOT_ROSTER.length);
      expect(contestants.every((bot) => bot.isBot && bot.vehicle !== null)).toBe(true);
    });

    it('announces the first round, with a boss', () => {
      const started = session.drainEvents().find((event) => event.type === 'roundStarted');
      expect(started).toMatchObject({ number: 1, mapId: FIRST_MAP.id });
      expect(started?.type === 'roundStarted' && started.boss).toBeTruthy();
    });

    it('produces snapshots that satisfy the network schema', () => {
      session.addPlayer(ANA);
      session.spawn(ANA.id, 'beetle');
      run(1);
      expect(worldSnapshot.safeParse(session.snapshot()).success).toBe(true);
    });

    it('reclaims a bot seat as soon as a player joins a full round', () => {
      session.addPlayer(ANA);
      session.spawn(ANA.id, 'beetle');
      session.addPlayer(BEN);

      expect(session.snapshot().contestants).toHaveLength(ARENA_CAPACITY);
      expect(
        session
          .snapshot()
          .contestants.filter((entry) => entry.isBot)
          .map((entry) => entry.id),
      ).toEqual(BOT_ROSTER.slice(0, -1).map((bot) => bot.id));
      expect(session.spawn(BEN.id, 'beetle')).toBe(true);
      run(0.5);
      expect(session.snapshot().contestants.filter((entry) => entry.vehicle)).toHaveLength(
        ARENA_CAPACITY,
      );
    });

    it('admits a full human lineup without leaving any bot drivers behind', () => {
      for (let index = 0; index < ARENA_CAPACITY; index++) {
        const id = `driver-${index}`;
        session.addPlayer({ id, name: id });
        expect(session.spawn(id, 'beetle')).toBe(true);
      }

      run(0.5);
      const { contestants } = session.snapshot();
      expect(contestants).toHaveLength(ARENA_CAPACITY);
      expect(contestants.every((entry) => !entry.isBot && entry.vehicle !== null)).toBe(true);
    });

    it('fills vacated human seats when the next round starts', () => {
      session.addPlayer(ANA);
      session.addPlayer(BEN);
      session.removePlayer(BEN.id);

      expect(session.snapshot().contestants).toHaveLength(ARENA_CAPACITY - 1);
      run(ROUND_SECONDS + INTERMISSION_SECONDS + 1);
      expect(session.snapshot().contestants).toHaveLength(ARENA_CAPACITY);
      expect(contestant(ANA.id)?.isBot).toBe(false);

      const event = events.filter((entry) => entry.type === 'roundStarted').at(-1);
      if (!event?.boss) throw new Error('Expected a round boss');
      for (let index = 1; index < ARENA_CAPACITY - 1; index++) {
        const id = `driver-${index}`;
        session.addPlayer({ id, name: id });
      }
      expect(
        session
          .snapshot()
          .contestants.filter((entry) => entry.isBot)
          .map((entry) => entry.id),
      ).toEqual([event.boss.id]);
    }, 15_000);

    it('does not reset an existing seat when the same player is added twice', () => {
      session.addPlayer(ANA);
      session.spawn(ANA.id, 'beetle');
      session.addPlayer(ANA);

      expect(contestant(ANA.id)?.vehicle?.kind).toBe('beetle');
      expect(session.drainEvents().filter((event) => event.type === 'joined')).toHaveLength(1);
    });
  });

  describe('without bots', () => {
    beforeEach(() => {
      create(false);
    });

    it('starts empty', () => {
      expect(session.snapshot().contestants).toHaveLength(0);
    });

    it('seats a player without a vehicle until they buy one', () => {
      session.addPlayer(ANA);
      expect(contestant(ANA.id)).toMatchObject({ name: 'Ana', isBot: false, vehicle: null });

      expect(session.spawn(ANA.id, 'beetle')).toBe(true);
      expect(contestant(ANA.id)?.vehicle?.kind).toBe('beetle');
    });

    it('refuses to spawn someone who never joined', () => {
      expect(session.spawn('stranger', 'beetle')).toBe(false);
    });

    it('refuses a vehicle the player cannot afford', () => {
      session.addPlayer(ANA);
      expect(session.spawn(ANA.id, 'tank')).toBe(false);
    });

    it('announces arrivals and departures', () => {
      session.addPlayer(ANA);
      session.removePlayer(ANA.id);
      const kinds = session.drainEvents().map((event) => event.type);
      expect(kinds).toEqual(expect.arrayContaining(['joined', 'left']));
    });

    it('removes a departing player and their vehicle from the arena', () => {
      session.addPlayer(ANA);
      session.spawn(ANA.id, 'beetle');
      session.removePlayer(ANA.id);
      run(0.5);

      expect(contestant(ANA.id)).toBeUndefined();
      expect(session.playerCount).toBe(0);
    });

    it('shows a sticker only for a player who is driving', () => {
      session.addPlayer(ANA);
      session.emote(ANA.id, 0);
      session.spawn(ANA.id, 'beetle');
      session.emote(ANA.id, 2);
      session.emote(ANA.id, 99);

      const emotes = session.drainEvents().filter((event) => event.type === 'emote');
      expect(emotes).toEqual([{ type: 'emote', contestantId: ANA.id, emoteIndex: 2 }]);
    });

    it('moves to the next map after the round and its intermission', () => {
      session.addPlayer(ANA);
      run(ROUND_SECONDS + 1);
      session.addPlayer(BEN);
      expect(session.snapshot().intermission).toMatchObject({
        nextMapId: mapAfter(FIRST_MAP).id,
        podium: [],
      });
      expect(worldSnapshot.safeParse(session.snapshot()).success).toBe(true);

      run(INTERMISSION_SECONDS);
      const snapshot = session.snapshot();
      expect(snapshot.intermission).toBeNull();
      expect(snapshot.roundNumber).toBe(2);
      expect(snapshot.mapId).toBe(mapAfter(FIRST_MAP).id);
      const roundsStarted = events.flatMap((event) =>
        event.type === 'roundStarted' ? [event.number] : [],
      );
      expect(roundsStarted).toEqual([1, 2]);
    });

    it('keeps a player seated across rounds, back in the shop for a new vehicle', () => {
      session.addPlayer(ANA);
      session.spawn(ANA.id, 'beetle');
      run(ROUND_SECONDS + INTERMISSION_SECONDS + 1);

      expect(contestant(ANA.id)).toMatchObject({ name: 'Ana', vehicle: null });
    });
  });
});
