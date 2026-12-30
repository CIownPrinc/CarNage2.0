import type { EffectKind } from '../combat/powerUps';
import type { Emote } from '../emotes/emotes';
import { EMOTES } from '../emotes/emotes';
import type { LeaderboardRow } from '../match/leaderboard';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import { canAfford, VEHICLE_KINDS, vehicleSpec } from '../vehicles/vehicleCatalog';
import { POWER_UP_LABELS } from './powerUpLabels';

export interface StatusReadout {
  readonly name: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly segments: number;
  /** Nitro tank level, from 0 to 1. */
  readonly nitro: number;
  readonly effects: readonly { readonly kind: EffectKind; readonly secondsLeft: number }[];
}

export interface Nameplate {
  readonly id: string;
  readonly name: string;
  readonly healthFraction: number;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  /** The player's own plate shows only their sticker. */
  readonly isSelf: boolean;
  readonly isLeader: boolean;
  readonly hasBounty: boolean;
  readonly sticker: string | null;
}

export interface ShopOffer {
  readonly headline: string;
  readonly coins: number;
  readonly onChoose: (kind: VehicleKind) => void;
}

export interface PodiumRow {
  readonly rank: number;
  readonly name: string;
  readonly prize: number;
  readonly isSelf: boolean;
}

export interface HudActions {
  /** `emoteIndex` is the sticker's position in the emote list. */
  readonly onEmote: (emoteIndex: number) => void;
  readonly onMuteToggle: () => void;
  readonly onLeave: () => void;
}

export type Tone = 'good' | 'bad' | 'neutral';

const TONE_CLASSES: Readonly<Record<Tone, string>> = {
  good: 'text-amber-300',
  bad: 'text-red-400',
  neutral: 'text-white',
};

const KILL_FEED_LINES = 4;
const KILL_FEED_SECONDS = 6;
const POPUP_SECONDS = 1.1;
const NAMEPLATE_MAX_DISTANCE = 120;
const NAMEPLATE_NEAR_DISTANCE = 20;
const LOW_NITRO = 0.2;

/** The heads-up display and menus: plain DOM laid over the game canvas. */
export class Hud {
  private readonly root = element('hud');
  private readonly roomLabel = element('room-label');
  private readonly coins = element('coins');
  private readonly clock = element('clock');
  private readonly mapName = element('map-name');
  private readonly leaderboard = element('leaderboard');
  private readonly health = element('health');
  private readonly nitro = element('nitro');
  private readonly nitroLevel = element('nitro-level');
  private readonly effects = element('effects');
  private readonly playerName = element('player-name');
  private readonly killFeed = element('killfeed');
  private readonly bannerLine = element('banner');
  private readonly damageFlash = element('damage-flash');
  private readonly popups = element('popups');
  private readonly nameplates = element('nameplates');
  private readonly shop = element('shop');
  private readonly shopHeadline = element('shop-headline');
  private readonly shopHint = element('shop-hint');
  private readonly shopTiles = element('shop-tiles');
  private readonly podium = element('podium');
  private readonly podiumPlaces = element('podium-places');
  private readonly podiumPerformance = element('podium-performance');
  private readonly podiumNext = element('podium-next');
  private readonly muteButton = element('mute');
  private readonly plateElements = new Map<string, HTMLElement>();
  private readonly rendered = new Map<string, string>();

  constructor(
    private readonly thumbnails: () => Readonly<Record<VehicleKind, string>>,
    actions: HudActions,
  ) {
    this.muteButton.addEventListener('click', actions.onMuteToggle);
    element('leave').addEventListener('click', actions.onLeave);
    element('emote-bar').replaceChildren(
      ...EMOTES.map((emote, index) => emoteButton(emote, index, actions.onEmote)),
    );
  }

  /** Shows or hides the whole in-game display, for swapping with the main page. */
  setVisible(isVisible: boolean): void {
    this.root.classList.toggle('hidden', !isVisible);
    if (isVisible) return;
    this.killFeed.replaceChildren();
    this.popups.replaceChildren();
  }

  /** Says where the player is, such as "Solo" or a private room's code. */
  showRoom(label: string): void {
    this.roomLabel.textContent = label;
  }

  showCoins(coins: number): void {
    const text = String(Math.floor(coins));
    if (this.coins.textContent !== text) this.coins.textContent = text;
  }

  showClock(secondsRemaining: number, mapName: string): void {
    const whole = Math.ceil(secondsRemaining);
    const text = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
    if (this.clock.textContent !== text) this.clock.textContent = text;
    if (this.mapName.textContent !== mapName) this.mapName.textContent = mapName;
  }

  showLeaderboard(rows: readonly LeaderboardRow[]): void {
    const signature = JSON.stringify(
      rows.map((row) => [row.id, row.rank, row.name, row.score, row.isSelf]),
    );
    if (!this.hasChanged('leaderboard', signature)) return;
    this.leaderboard.replaceChildren(...rows.map(leaderboardRow));
  }

  /** Health, nitro, and running power-ups. Pass null while the player has no vehicle. */
  showStatus(readout: StatusReadout | null): void {
    this.nitro.classList.toggle('invisible', readout === null);
    this.showHealth(readout);
    this.showEffects(readout?.effects ?? []);
    if (!readout) return;

    this.nitroLevel.style.transform = `scaleX(${readout.nitro})`;
    this.nitroLevel.classList.toggle('bg-sky-400', readout.nitro >= LOW_NITRO);
    this.nitroLevel.classList.toggle('bg-neutral-400', readout.nitro < LOW_NITRO);
  }

  /** Adds a line to the kill feed. */
  announce(message: string): void {
    const line = document.createElement('li');
    line.textContent = message;
    this.killFeed.append(line);
    while (this.killFeed.childElementCount > KILL_FEED_LINES) {
      this.killFeed.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      line.remove();
    }, KILL_FEED_SECONDS * 1000);
  }

  /** Splashes a big message across the middle of the screen. */
  banner(message: string, tone: Tone = 'neutral'): void {
    this.bannerLine.textContent = message;
    this.bannerLine.classList.remove(...Object.values(TONE_CLASSES));
    this.bannerLine.classList.add(TONE_CLASSES[tone]);
    restartAnimation(this.bannerLine, 'animate-banner');
  }

  /** Floats a short piece of text up from a point on screen, such as "+60". */
  pop(text: string, x: number, y: number, tone: Tone): void {
    const popup = document.createElement('span');
    popup.textContent = text;
    popup.className = `absolute animate-float-up text-xl font-black text-shadow-md ${TONE_CLASSES[tone]}`;
    popup.style.left = `${x}px`;
    popup.style.top = `${y}px`;
    this.popups.append(popup);
    window.setTimeout(() => {
      popup.remove();
    }, POPUP_SECONDS * 1000);
  }

  flashDamage(): void {
    restartAnimation(this.damageFlash, 'animate-flash');
  }

  showNameplates(plates: readonly Nameplate[]): void {
    const visible = plates.filter((plate) => plate.distance < NAMEPLATE_MAX_DISTANCE);
    const visibleIds = new Set(visible.map((plate) => plate.id));
    for (const [id, plateElement] of this.plateElements) {
      if (visibleIds.has(id)) continue;
      plateElement.remove();
      this.plateElements.delete(id);
    }
    for (const plate of visible) this.placeNameplate(plate);
  }

  showShop(offer: ShopOffer): void {
    this.shopHeadline.textContent = offer.headline;
    this.shopHint.textContent = `You have ${Math.floor(offer.coins)} coins. Each vehicle is paid for every time you deploy it.`;
    const pictures = this.thumbnails();
    this.shopTiles.replaceChildren(
      ...VEHICLE_KINDS.map((kind) => this.shopTile(kind, offer, pictures[kind])),
    );
    this.shop.classList.replace('hidden', 'flex');
    this.shopTiles.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  hideShop(): void {
    this.shop.classList.replace('flex', 'hidden');
  }

  showPodium(rows: readonly PodiumRow[], performance: string | null): void {
    this.hideShop();
    this.podiumPlaces.replaceChildren(...rows.map(podiumRow));
    if (rows.length === 0) this.podiumPlaces.textContent = 'Nobody scored this round.';
    this.podiumPerformance.textContent = performance ?? '';
    this.podiumPerformance.hidden = performance === null;
    this.podium.classList.replace('hidden', 'flex');
  }

  showNextRound(mapName: string, secondsUntilStart: number): void {
    const text = `Next up: ${mapName} in ${Math.ceil(secondsUntilStart)}`;
    if (this.podiumNext.textContent !== text) this.podiumNext.textContent = text;
  }

  hidePodium(): void {
    this.podium.classList.replace('flex', 'hidden');
  }

  showMuted(isMuted: boolean): void {
    this.muteButton.textContent = isMuted ? '🔇' : '🔊';
    this.muteButton.setAttribute('aria-pressed', String(isMuted));
    this.muteButton.setAttribute('aria-label', isMuted ? 'Unmute sound' : 'Mute sound');
  }

  private hasChanged(key: string, signature: string): boolean {
    if (this.rendered.get(key) === signature) return false;
    this.rendered.set(key, signature);
    return true;
  }

  private showHealth(readout: StatusReadout | null): void {
    const signature = JSON.stringify(
      readout && [readout.name, Math.ceil(readout.health), readout.maxHealth, readout.segments],
    );
    if (!this.hasChanged('health', signature)) return;

    this.playerName.textContent = readout?.name ?? '';
    this.health.replaceChildren();
    if (!readout) return;

    const litSegments = Math.ceil((readout.health / readout.maxHealth) * readout.segments);
    const isCritical = readout.health / readout.maxHealth < 0.25;
    this.health.setAttribute(
      'aria-label',
      `Health ${Math.ceil(readout.health)} of ${readout.maxHealth}`,
    );
    for (let index = 0; index < readout.segments; index++) {
      const segment = document.createElement('span');
      const litColor = isCritical ? 'bg-red-500' : 'bg-lime-400';
      segment.className = `h-4 w-1.5 rounded-xs ${index < litSegments ? litColor : 'bg-white/20'}`;
      this.health.append(segment);
    }
  }

  private showEffects(effects: StatusReadout['effects']): void {
    const signature = JSON.stringify(
      effects.map((effect) => [effect.kind, Math.ceil(effect.secondsLeft)]),
    );
    if (!this.hasChanged('effects', signature)) return;

    this.effects.replaceChildren(
      ...effects.map((effect) => {
        const label = POWER_UP_LABELS[effect.kind];
        const chip = document.createElement('li');
        chip.className = 'rounded-full bg-black/55 px-2.5 py-0.5 tabular-nums';
        chip.textContent = `${label.icon} ${label.name} ${Math.ceil(effect.secondsLeft)}`;
        return chip;
      }),
    );
  }

  private shopTile(kind: VehicleKind, offer: ShopOffer, thumbnail: string): HTMLButtonElement {
    const spec = vehicleSpec(kind);
    const isAffordable = canAfford(offer.coins, kind);
    const price = spec.cost === 0 ? 'FREE' : String(spec.cost);

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.disabled = !isAffordable;
    tile.className =
      'group flex cursor-pointer flex-col overflow-hidden rounded-lg border-2 border-transparent bg-neutral-900 p-0 text-left text-white outline-none hover:border-amber-400 focus-visible:border-amber-400 disabled:cursor-not-allowed disabled:opacity-45';

    const picture = document.createElement('img');
    picture.src = thumbnail;
    picture.alt = '';
    picture.className = 'aspect-video w-full object-cover';

    const label = document.createElement('span');
    label.className = `flex items-baseline gap-2 px-3 py-2 font-extrabold uppercase ${
      isAffordable
        ? 'bg-teal-700 group-hover:bg-amber-500 group-focus-visible:bg-amber-500'
        : 'bg-neutral-700'
    }`;
    label.textContent = `${price} · ${spec.displayName}`;

    const stats = document.createElement('span');
    stats.className = 'px-3 py-1.5 text-xs text-neutral-300';
    stats.textContent = isAffordable
      ? `Health ${spec.health} · Speed ${spec.maxSpeed} · Damage ${spec.bumperDamage}`
      : `Need ${spec.cost - Math.floor(offer.coins)} more coins`;

    tile.append(picture, label, stats);
    tile.addEventListener('click', () => {
      offer.onChoose(kind);
    });
    return tile;
  }

  private placeNameplate(plate: Nameplate): void {
    const plateElement = this.plateElements.get(plate.id) ?? this.addNameplate(plate);
    const scale = Math.min(1, NAMEPLATE_NEAR_DISTANCE / plate.distance + 0.35);
    plateElement.style.transform = `translate(${plate.x}px, ${plate.y}px) translate(-50%, -100%) scale(${scale})`;

    const [sticker, name, track] = plateElement.children;
    if (!(sticker instanceof HTMLElement) || !(name instanceof HTMLElement)) return;
    sticker.textContent = plate.sticker ?? '';
    sticker.classList.toggle('hidden', plate.sticker === null);

    const badges = `${plate.isLeader ? '👑 ' : ''}${plate.hasBounty ? '💰 ' : ''}`;
    const title = `${badges}${plate.name}`;
    if (name.textContent !== title) name.textContent = title;
    const bar = track?.firstElementChild;
    if (bar instanceof HTMLElement) bar.style.width = `${Math.max(0, plate.healthFraction) * 100}%`;
  }

  private addNameplate(plate: Nameplate): HTMLElement {
    const plateElement = document.createElement('div');
    plateElement.className =
      'absolute top-0 left-0 flex flex-col items-center gap-0.5 text-sm font-bold whitespace-nowrap text-shadow-md will-change-transform';

    const sticker = document.createElement('span');
    sticker.className =
      'hidden rounded-2xl rounded-bl-none bg-white px-2 py-0.5 text-3xl shadow-lg text-shadow-none';
    const name = document.createElement('span');
    const track = document.createElement('span');
    track.className = 'block h-1.5 w-12 overflow-hidden rounded-full bg-black/50';
    const bar = document.createElement('span');
    bar.className = 'block h-full bg-lime-400';
    track.append(bar);
    if (plate.isSelf) {
      name.classList.add('hidden');
      track.classList.add('hidden');
    }

    plateElement.append(sticker, name, track);
    this.nameplates.append(plateElement);
    this.plateElements.set(plate.id, plateElement);
    return plateElement;
  }
}

/** Replaces the whole page with an explanation when the game cannot start. */
export function showFatalError(message: string): void {
  const fatal = element('fatal');
  fatal.textContent = message;
  fatal.classList.replace('hidden', 'grid');
}

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`index.html is missing the #${id} element the HUD needs.`);
  return found;
}

function restartAnimation(target: HTMLElement, animationClass: string): void {
  target.classList.remove(animationClass);
  // Measuring forces a layout, so the browser registers the class as gone before it returns.
  target.getBoundingClientRect();
  target.classList.add(animationClass);
}

function emoteButton(emote: Emote, index: number, onEmote: (index: number) => void): HTMLElement {
  const key = index + 1;
  const button = document.createElement('button');
  button.type = 'button';
  button.className =
    'relative grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-black/45 text-xl hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-amber-400';
  button.setAttribute('aria-label', `${emote.label} emote (key ${key})`);
  button.textContent = emote.sticker;

  const hint = document.createElement('span');
  hint.className =
    'absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-white text-[0.625rem] font-bold text-black';
  hint.textContent = String(key);
  hint.setAttribute('aria-hidden', 'true');
  button.append(hint);
  button.addEventListener('click', () => {
    onEmote(index);
    button.blur();
  });
  return button;
}

function leaderboardRow(row: LeaderboardRow): HTMLLIElement {
  const item = document.createElement('li');
  item.className = `flex items-center gap-2 rounded-sm bg-black/35 px-2 py-0.5 ${
    row.isSelf ? 'text-amber-300' : 'text-white'
  }`;

  const rank = document.createElement('span');
  rank.className = 'w-5 text-center tabular-nums';
  rank.textContent = String(row.rank);
  const name = document.createElement('span');
  name.className = 'flex-1 truncate';
  name.textContent = row.isSelf ? `${row.name} (you)` : row.name;
  const score = document.createElement('span');
  score.className = 'tabular-nums';
  score.textContent = String(row.score);

  item.append(rank, name, score);
  return item;
}

function podiumRow(row: PodiumRow): HTMLLIElement {
  const item = document.createElement('li');
  item.className = `flex items-center gap-3 rounded-lg px-4 py-2 ${
    row.isSelf ? 'bg-amber-500 text-amber-950' : 'bg-white/10'
  }`;
  const place = document.createElement('span');
  place.className = 'w-8 text-2xl font-black tabular-nums';
  place.textContent = `${row.rank}.`;
  const name = document.createElement('span');
  name.className = 'flex-1 truncate';
  name.textContent = row.isSelf ? `${row.name} (you)` : row.name;
  const prize = document.createElement('span');
  prize.className = 'tabular-nums';
  prize.textContent = `+${row.prize} coins`;
  item.append(place, name, prize);
  return item;
}
