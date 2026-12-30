import type { MatchEvent } from '../match/match';

export interface Emote {
  readonly sticker: string;
  readonly label: string;
}

/** The stickers a driver can flash above their vehicle, in key order (1 to 4). */
export const EMOTES: readonly Emote[] = [
  { sticker: '😂', label: 'Laugh' },
  { sticker: '😡', label: 'Angry' },
  { sticker: '👍', label: 'Nice one' },
  { sticker: '💀', label: 'Dead' },
];

export const EMOTE_SECONDS = 2.4;

export interface EmoteReaction {
  readonly contestantId: string;
  readonly emote: Emote;
}

const GLOAT_CHANCE = 0.55;
const GRUDGE_CHANCE = 0.3;
/** A hit has to hurt this much before a bot takes it personally. */
const GRUDGE_DAMAGE = 25;

const [LAUGH, ANGRY, NICE] = EMOTES;

/** How a bot reacts to something that just happened, if it reacts at all. */
export function botReactionTo(
  event: MatchEvent,
  isBot: (contestantId: string) => boolean,
  random: () => number,
): EmoteReaction | null {
  if (event.type === 'destroyed' && event.killerId !== null && isBot(event.killerId)) {
    if (random() >= GLOAT_CHANCE || !LAUGH || !NICE) return null;
    return { contestantId: event.killerId, emote: random() < 0.5 ? LAUGH : NICE };
  }
  if (event.type === 'hit' && event.damage >= GRUDGE_DAMAGE && isBot(event.victimId)) {
    if (random() >= GRUDGE_CHANCE || !ANGRY) return null;
    return { contestantId: event.victimId, emote: ANGRY };
  }
  return null;
}
