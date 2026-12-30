import { z } from 'zod';
import { EMOTES } from '../emotes/emotes';
import type { MatchEvent } from '../match/match';
import { VEHICLE_KINDS } from '../vehicles/vehicleCatalog';

/**
 * The wire format between the game server and its clients. Every message is validated against
 * these schemas on arrival, on both sides, and all the types are derived from them.
 */

export const MAX_NAME_LENGTH = 16;
export const ROOM_CODE_LENGTH = 5;
/** No vowels and no look-alikes, so codes are easy to read out and never spell a word. */
export const ROOM_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ2456789';

const vehicleKind = z.enum(VEHICLE_KINDS);
const effectKind = z.enum(['shield', 'fury', 'overdrive', 'magnet']);
const powerUpKind = effectKind.or(z.enum(['shockwave', 'jackpot']));
const pickupKind = z.enum(['coin', 'heal', 'crate']);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const quat = z.tuple([z.number(), z.number(), z.number(), z.number()]);

/** Letters, digits, spaces and a little punctuation. Keeps names printable and short. */
export const playerName = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NAME_LENGTH)
  .regex(/^[\p{L}\p{N} _.'-]+$/u);

export const roomCode = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH)
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]+$`));

const roomRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('public') }),
  z.object({ kind: z.literal('create'), withBots: z.boolean() }),
  z.object({ kind: z.literal('private'), code: roomCode }),
]);
export type RoomRequest = z.infer<typeof roomRequest>;

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), name: playerName, room: roomRequest }),
  z.object({
    type: z.literal('controls'),
    throttle: z.number().min(-1).max(1),
    steer: z.number().min(-1).max(1),
    boost: z.boolean(),
    handbrake: z.boolean().optional(),
  }),
  z.object({ type: z.literal('spawn'), vehicle: vehicleKind }),
  z.object({
    type: z.literal('emote'),
    emoteIndex: z
      .number()
      .int()
      .min(0)
      .max(EMOTES.length - 1),
  }),
]);
export type ClientMessage = z.infer<typeof clientMessage>;

const vehicleSnapshot = z.object({
  kind: vehicleKind,
  position: vec3,
  quaternion: quat,
  forwardSpeed: z.number(),
  motion: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  health: z.number(),
});

const contestantSnapshot = z.object({
  id: z.string(),
  name: z.string(),
  isBot: z.boolean(),
  coins: z.number(),
  score: z.number(),
  streak: z.number(),
  nitro: z.number(),
  isBoosting: z.boolean(),
  effects: z.array(z.object({ kind: effectKind, secondsLeft: z.number() })),
  /** Null while the contestant is waiting to respawn. */
  vehicle: vehicleSnapshot.nullable(),
});
export type ContestantSnapshot = z.infer<typeof contestantSnapshot>;

const podiumPlace = z.object({ contestantId: z.string(), rank: z.number(), prize: z.number() });
const standing = podiumPlace.extend({ name: z.string() });

/** Everything a viewer needs to draw one moment of a session. */
export const worldSnapshot = z.object({
  mapId: z.string(),
  roundNumber: z.number(),
  secondsRemaining: z.number(),
  /** Set between rounds, while the podium is showing. */
  intermission: z
    .object({
      secondsLeft: z.number(),
      nextMapId: z.string(),
      podium: z.array(standing).optional(),
    })
    .nullable(),
  contestants: z.array(contestantSnapshot),
  /** Whether each pickup is there to collect, in the map's fixed pickup order. */
  pickupsAvailable: z.array(z.boolean()),
});
export type WorldSnapshot = z.infer<typeof worldSnapshot>;

const matchEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hit'),
    attackerId: z.string(),
    victimId: z.string(),
    victimKind: vehicleKind,
    damage: z.number(),
    isBlocked: z.boolean(),
    position: vec3,
  }),
  z.object({
    type: z.literal('destroyed'),
    victimId: z.string(),
    victimKind: vehicleKind,
    killerId: z.string().nullable(),
    killerStreak: z.number(),
    payout: z.object({ reward: z.number(), bounty: z.number() }).nullable(),
    position: vec3,
  }),
  z.object({
    type: z.literal('pickup'),
    contestantId: z.string(),
    kind: pickupKind,
    powerUp: powerUpKind.nullable(),
    position: vec3,
  }),
  z.object({ type: z.literal('shockwave'), contestantId: z.string(), position: vec3 }),
  z.object({
    type: z.literal('roundOver'),
    podium: z.array(podiumPlace),
  }),
]);

/** Things that happen in a session beyond what a single match reports. */
const lifecycleEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('roundStarted'),
    number: z.number(),
    mapId: z.string(),
    boss: z.object({ id: z.string(), name: z.string(), vehicle: vehicleKind }).nullable(),
  }),
  z.object({ type: z.literal('emote'), contestantId: z.string(), emoteIndex: z.number() }),
  z.object({ type: z.literal('joined'), name: z.string() }),
  z.object({ type: z.literal('left'), name: z.string() }),
]);

export type LifecycleEvent = z.infer<typeof lifecycleEvent>;

export const sessionEvent = matchEvent.or(lifecycleEvent);
/** Everything a session reports: what happened in the match, plus rounds, emotes, and arrivals. */
export type SessionEvent = MatchEvent | LifecycleEvent;

/** These fail to compile if the wire schema and the simulation's event type ever drift apart. */
type WireMatchEvent = z.infer<typeof matchEvent>;
type Assert<Condition extends true> = Condition;
export type WireEventsAreMatchEvents = Assert<WireMatchEvent extends MatchEvent ? true : false>;
export type EveryMatchEventHasASchema = Assert<
  MatchEvent['type'] extends WireMatchEvent['type'] ? true : false
>;

export const REJECTIONS = {
  roomNotFound: 'No room has that code. Check it with whoever invited you.',
  roomFull: 'That room is full.',
  serverFull: 'The server is full right now. Try again in a minute.',
  badRequest: 'The server did not understand that request. Reloading the page may help.',
} as const;
export type RejectionReason = keyof typeof REJECTIONS;

export const serverMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    selfId: z.string(),
    roomCode: z.string(),
    isPrivate: z.boolean(),
  }),
  z.object({
    type: z.literal('rejected'),
    reason: z.enum(Object.keys(REJECTIONS) as [RejectionReason, ...RejectionReason[]]),
  }),
  z.object({
    type: z.literal('state'),
    snapshot: worldSnapshot,
    events: z.array(sessionEvent),
  }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;

/** A state message as the server builds it, before it is encoded for the wire. */
export interface OutgoingState {
  readonly type: 'state';
  readonly snapshot: WorldSnapshot;
  readonly events: readonly SessionEvent[];
}
