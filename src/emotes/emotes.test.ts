import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../match/match';
import { botReactionTo } from './emotes';

const isBot = (id: string): boolean => id.startsWith('bot');
const always = (): number => 0;
const never = (): number => 0.99;

function kill(killerId: string | null): MatchEvent {
  return {
    type: 'destroyed',
    victimId: 'player',
    victimKind: 'beetle',
    killerId,
    killerStreak: 1,
    payout: null,
    position: [0, 0, 0],
  };
}

function hit(victimId: string, damage: number): MatchEvent {
  return {
    type: 'hit',
    attackerId: 'player',
    victimId,
    victimKind: 'beetle',
    damage,
    isBlocked: false,
    position: [0, 0, 0],
  };
}

describe('botReactionTo', () => {
  it('lets a bot gloat over a kill', () => {
    expect(botReactionTo(kill('bot-1'), isBot, always)?.contestantId).toBe('bot-1');
  });

  it('does not gloat every time', () => {
    expect(botReactionTo(kill('bot-1'), isBot, never)).toBeNull();
  });

  it('never speaks for a human killer', () => {
    expect(botReactionTo(kill('player'), isBot, always)).toBeNull();
  });

  it('stays quiet when nobody made the kill', () => {
    expect(botReactionTo(kill(null), isBot, always)).toBeNull();
  });

  it('makes a bot angry about a heavy hit', () => {
    const reaction = botReactionTo(hit('bot-2', 40), isBot, always);
    expect(reaction).toMatchObject({ contestantId: 'bot-2', emote: { label: 'Angry' } });
  });

  it('shrugs off a light hit', () => {
    expect(botReactionTo(hit('bot-2', 5), isBot, always)).toBeNull();
  });

  it('never speaks for a human victim', () => {
    expect(botReactionTo(hit('player', 40), isBot, always)).toBeNull();
  });
});
