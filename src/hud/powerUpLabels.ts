import type { PowerUpKind } from '../combat/powerUps';
import { JACKPOT_COINS } from '../combat/powerUps';

export interface PowerUpLabel {
  readonly icon: string;
  readonly name: string;
  readonly summary: string;
}

export const POWER_UP_LABELS: Readonly<Record<PowerUpKind, PowerUpLabel>> = {
  shield: { icon: '🛡️', name: 'Shield', summary: 'Nothing can hurt you' },
  fury: { icon: '🔥', name: 'Fury', summary: 'Double damage' },
  overdrive: { icon: '⚡', name: 'Overdrive', summary: 'Unlimited nitro' },
  magnet: { icon: '🧲', name: 'Magnet', summary: 'Coins fly to you' },
  shockwave: { icon: '💥', name: 'Shockwave', summary: 'Blasts rivals away' },
  jackpot: { icon: '💰', name: 'Jackpot', summary: `+${JACKPOT_COINS} coins` },
};
