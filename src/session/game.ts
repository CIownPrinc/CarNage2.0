import type { ArenaMap } from '../arena/arenaMap';
import { buildStaticBoxes, pickupPlacements } from '../arena/arenaMap';
import { mapById } from '../arena/maps';
import type { SoundName, SoundPlacement, Soundscape } from '../audio/soundscape';
import { SHOCKWAVE_RADIUS } from '../combat/powerUps';
import { EMOTE_SECONDS, EMOTES } from '../emotes/emotes';
import type { Hud } from '../hud/hud';
import { POWER_UP_LABELS } from '../hud/powerUpLabels';
import type { KeyboardDriver } from '../input/keyboardDriver';
import { leaderboardRows } from '../match/leaderboard';
import { streakTitle } from '../match/rewards';
import type { ContestantSnapshot, SessionEvent, WorldSnapshot } from '../net/protocol';
import type { GameView } from '../render/gameView';
import type { Vec3Tuple } from '../shared/geometry';
import { clamp } from '../shared/geometry';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import { vehicleSpec } from '../vehicles/vehicleCatalog';
import type { Career } from './career';
import { MotionSmoother, nameplates, pickupSnapshots, statusReadout } from './presenters';
import type { WorldFeed } from './worldFeed';

type EventOf<Type extends SessionEvent['type']> = Extract<SessionEvent, { type: Type }>;

const LEADERBOARD_ROWS = 5;
const STARTER_DEPLOY_GRACE_SECONDS = 0.6;
const FINAL_COUNTDOWN_SECONDS = 30;
const CACHE_WARNING_SECONDS = 8;
/** Hits weaker than this make a dull thud instead of a crunch. */
const CRUNCH_DAMAGE = 20;
/** Beyond this distance from the camera a sound cannot be heard. */
const HEARING_RANGE = 120;
const PLAYER_HIT_SHAKE = 0.5;
const SOMEONE = 'Someone';

/** Puts one world feed on screen: draws it, and turns what happens into sights and sounds. */
export class Game {
  private readonly smoother = new MotionSmoother();
  private readonly stickers = new Map<string, { sticker: string; secondsLeft: number }>();
  private map: ArenaMap | null = null;
  private playerControls: DriveControls = IDLE_CONTROLS;
  private shopHeadline: string | null = null;
  private shownShop: string | null = null;
  private isShowingPodium = false;
  private hasWarnedOfTheEnd = false;
  private hasWarnedOfCache = false;
  private lateCacheId = -1;
  private deployGrace: number;
  private enteredRound = false;
  private damageDealt = 0;
  private knockouts = 0;
  private localRound = 0;

  constructor(
    private readonly view: GameView,
    private readonly hud: Hud,
    private readonly sound: Soundscape,
    private readonly keyboard: KeyboardDriver,
    private readonly feed: WorldFeed,
    automaticStarter = false,
    private readonly career?: Career,
  ) {
    this.deployGrace = automaticStarter ? STARTER_DEPLOY_GRACE_SECONDS : 0;
  }

  /** While only watching, the world is drawn but the HUD stays quiet. */
  private get isWatching(): boolean {
    return this.feed.selfId === null;
  }

  /** Call at the fixed simulation rate. */
  simulate(): void {
    this.playerControls = this.keyboard.controls();
    this.feed.tick(this.playerControls);
    const snapshot = this.feed.latest();
    if (snapshot.roundNumber !== this.localRound) {
      this.localRound = snapshot.roundNumber;
      this.enteredRound = false;
      this.damageDealt = 0;
      this.knockouts = 0;
    }
    this.enteredRound ||= snapshot.contestants.some(
      ({ id, vehicle }) => id === this.feed.selfId && vehicle !== null,
    );
    this.smoother.observe(snapshot);
    for (const event of this.feed.drainEvents()) this.report(event);
  }

  /** Draws one display frame. `tickFraction` is how far the caller is into its current step. */
  draw(deltaSeconds: number, tickFraction: number): void {
    const snapshot = this.feed.latest();
    const map = this.showMap(snapshot.mapId);
    if (!map) return;

    this.smoother.observe(snapshot);
    const vehicles = this.smoother.vehicles(this.feed.displayBlend(tickFraction));
    const self = snapshot.contestants.find((contestant) => contestant.id === this.feed.selfId);
    this.deployGrace = self?.vehicle ? 0 : Math.max(0, this.deployGrace - deltaSeconds);
    this.view.render(
      {
        vehicles,
        pickups: pickupSnapshots(map, snapshot),
        focusId: this.feed.selfId,
        canFocusHeal: !isAtFullHealth(self),
      },
      deltaSeconds,
    );
    this.ageStickers(deltaSeconds);

    this.sound.update(drivingSound(self, this.playerControls), this.view.darkness);
    if (this.isWatching) return;

    this.hud.showCoins(self?.coins ?? 0);
    this.hud.showClock(snapshot.secondsRemaining, map.name);
    this.hud.showLeaderboard(
      leaderboardRows(snapshot.contestants, this.feed.selfId ?? '', LEADERBOARD_ROWS),
    );
    this.hud.showStatus(statusReadout(self));
    this.hud.showNameplates(
      nameplates({
        snapshot,
        view: this.view,
        vehicles,
        selfId: this.feed.selfId,
        stickerOf: (id) => this.stickers.get(id)?.sticker ?? null,
      }),
    );
    this.syncShop(snapshot, map, self);
    this.syncPodium(snapshot);
    this.warnOfTheEnd(snapshot);
  }

  /** Flashes one of the player's stickers above their vehicle. */
  emote(emoteIndex: number): void {
    this.feed.sendEmote(emoteIndex);
  }

  /** Disconnects from the world and clears everything this game put on the HUD. */
  dispose(): void {
    this.feed.close();
    this.hud.hideShop();
    this.hud.hidePodium();
    this.hud.showNameplates([]);
    this.hud.showStatus(null);
    this.sound.update(null, this.view.darkness);
  }

  /** Loads the arena for `mapId` if it is not already showing. */
  private showMap(mapId: string): ArenaMap | null {
    if (this.map?.id === mapId) return this.map;
    const map = mapById(mapId);
    if (!map) return null;

    this.map = map;
    this.lateCacheId = pickupPlacements(map).findIndex(
      ({ spot }) => spot.opensWithSecondsRemaining === FINAL_COUNTDOWN_SECONDS,
    );
    this.view.loadArena(map, buildStaticBoxes(map));
    this.smoother.reset();
    this.stickers.clear();
    this.shopHeadline = null;
    return map;
  }

  private syncShop(
    snapshot: WorldSnapshot,
    map: ArenaMap,
    self: ContestantSnapshot | undefined,
  ): void {
    const isShopping =
      self !== undefined &&
      self.vehicle === null &&
      snapshot.intermission === null &&
      this.deployGrace === 0;
    if (!isShopping) {
      if (this.shownShop !== null) this.hud.hideShop();
      this.shownShop = null;
      return;
    }

    const headline = this.shopHeadline ?? `${map.name}: ${map.tagline}`;
    const signature = `${headline}|${Math.floor(self.coins)}`;
    if (signature === this.shownShop) return;
    this.shownShop = signature;
    this.hud.showShop({
      headline,
      coins: self.coins,
      onChoose: (kind) => {
        this.feed.requestSpawn(kind);
        this.sound.play('click');
      },
    });
  }

  private syncPodium(snapshot: WorldSnapshot): void {
    if (snapshot.intermission) {
      if (!this.isShowingPodium) {
        this.hud.showPodium(
          (snapshot.intermission.podium ?? []).map(({ contestantId, rank, name, prize }) => ({
            rank,
            name,
            prize,
            isSelf: contestantId === this.feed.selfId,
          })),
          null,
        );
        this.isShowingPodium = true;
      }
      const nextMap = mapById(snapshot.intermission.nextMapId);
      this.hud.showNextRound(nextMap?.name ?? 'the next map', snapshot.intermission.secondsLeft);
    } else if (this.isShowingPodium) {
      this.hud.hidePodium();
      this.isShowingPodium = false;
    }
  }

  private warnOfTheEnd(snapshot: WorldSnapshot): void {
    if (snapshot.intermission !== null) return;
    const remaining = snapshot.secondsRemaining;
    const cache = this.lateCacheId;
    if (
      cache >= 0 &&
      !this.hasWarnedOfCache &&
      remaining > FINAL_COUNTDOWN_SECONDS &&
      remaining <= FINAL_COUNTDOWN_SECONDS + CACHE_WARNING_SECONDS
    ) {
      this.hud.banner('Central cache opens at 0:30', 'good');
      this.hasWarnedOfCache = true;
    }
    const isNearTheEnd = remaining <= FINAL_COUNTDOWN_SECONDS;
    if (this.hasWarnedOfTheEnd || !isNearTheEnd) return;
    this.hasWarnedOfTheEnd = true;
    this.hud.banner(
      cache >= 0 && snapshot.pickupsAvailable[cache]
        ? '30 seconds · central cache open'
        : `${FINAL_COUNTDOWN_SECONDS} seconds left`,
      'bad',
    );
  }

  private report(event: SessionEvent): void {
    if (event.type === 'emote') this.showSticker(event);
    if (event.type === 'hit') this.reportHit(event);
    if (event.type === 'destroyed') this.reportDestruction(event);
    if (event.type === 'pickup') this.reportPickup(event);
    if (event.type === 'shockwave') {
      this.view.shockwave(event.position, SHOCKWAVE_RADIUS);
      this.playAt('shockwave', event.position);
    }
    if (this.isWatching) return;

    if (event.type === 'roundStarted') this.reportRoundStart(event);
    if (event.type === 'roundOver') this.reportRoundOver(event);
    if (event.type === 'joined') this.hud.announce(`${event.name} joined`);
    if (event.type === 'left') this.hud.announce(`${event.name} left`);
  }

  private reportHit(event: EventOf<'hit'>): void {
    this.view.impact(event.position, event.damage, event.victimKind, event.isBlocked);
    this.playAt(hitSound(event), event.position);
    if (this.isWatching) return;

    if (event.victimId === this.feed.selfId && !event.isBlocked) {
      this.hud.flashDamage();
      this.view.shake(event.position, PLAYER_HIT_SHAKE);
    }
    if (event.attackerId === this.feed.selfId && event.damage >= 1) {
      this.damageDealt += event.damage;
      this.popAt(`-${Math.round(event.damage)}`, event.position, 'neutral');
    }
  }

  private reportDestruction(event: EventOf<'destroyed'>): void {
    this.view.explode(event.position, event.victimKind);
    this.playAt('explosion', event.position);
    if (this.isWatching) return;

    const victim = this.nameOf(event.victimId);
    const killer = event.killerId === null ? null : this.nameOf(event.killerId);
    this.hud.announce(
      killer === null ? `${victim} fell into a pit` : `${killer} wrecked ${victim}`,
    );

    const title = streakTitle(event.killerStreak);
    if (event.killerId !== null && event.killerId === this.feed.selfId) {
      this.knockouts += 1;
      this.celebrateKill(event, title);
    } else if (killer !== null && title) this.hud.announce(`${killer}: ${title}!`);

    if (event.victimId !== this.feed.selfId) return;
    this.sound.play(killer === null ? 'fall' : 'death');
    this.shopHeadline = killer === null ? 'You fell into a pit' : `You were wiped out by ${killer}`;
  }

  private celebrateKill(event: EventOf<'destroyed'>, title: string | null): void {
    const payout = event.payout;
    if (payout) this.popAt(`+${payout.reward + payout.bounty}`, event.position, 'good');
    if (payout && payout.bounty > 0) this.hud.banner(`Bounty claimed +${payout.bounty}`, 'good');
    else if (title) this.hud.banner(title, 'good');
    if (title) this.sound.play('streak');
  }

  private reportPickup(event: EventOf<'pickup'>): void {
    this.view.sparkle(event.position, event.kind);
    if (event.contestantId !== this.feed.selfId) return;

    this.sound.play(event.kind);
    if (!event.powerUp) return;
    const label = POWER_UP_LABELS[event.powerUp];
    this.hud.banner(`${label.icon} ${label.name}: ${label.summary}`, 'good');
  }

  private reportRoundStart(event: EventOf<'roundStarted'>): void {
    this.hasWarnedOfTheEnd = false;
    this.hasWarnedOfCache = false;
    this.shopHeadline = null;
    this.hud.banner(
      event.number === 1
        ? 'Ram rivals to score'
        : `Round ${event.number} · ${mapById(event.mapId)?.name ?? ''}`,
    );
    this.sound.play('roundStart');
    if (!event.boss) return;
    const vehicle = vehicleSpec(event.boss.vehicle).displayName;
    this.hud.announce(`${event.boss.name} rolls out in a ${vehicle}. Big payout for the kill!`);
  }

  private reportRoundOver(event: EventOf<'roundOver'>): void {
    const career =
      this.enteredRound && this.career
        ? this.career.record({ knockouts: this.knockouts, damage: this.damageDealt })
        : null;
    this.hud.showPodium(
      event.podium.map((place) => ({
        rank: place.rank,
        name: this.nameOf(place.contestantId),
        prize: place.prize,
        isSelf: place.contestantId === this.feed.selfId,
      })),
      career
        ? `${this.knockouts} wrecks · ${Math.round(this.damageDealt)} damage · ${career.title} · best ${career.bestKnockouts} wrecks`
        : null,
    );
    this.isShowingPodium = true;
    this.shownShop = null;
    this.sound.play('roundEnd');
  }

  private nameOf(contestantId: string): string {
    const contestant = this.feed
      .latest()
      .contestants.find((candidate) => candidate.id === contestantId);
    return contestant?.name ?? SOMEONE;
  }

  private showSticker(event: EventOf<'emote'>): void {
    const emote = EMOTES[event.emoteIndex];
    if (!emote) return;
    this.stickers.set(event.contestantId, {
      sticker: emote.sticker,
      secondsLeft: EMOTE_SECONDS,
    });
    if (event.contestantId === this.feed.selfId) this.sound.play('emote');
  }

  private ageStickers(deltaSeconds: number): void {
    for (const [id, sticker] of this.stickers) {
      sticker.secondsLeft -= deltaSeconds;
      if (sticker.secondsLeft <= 0) this.stickers.delete(id);
    }
  }

  private popAt(text: string, position: Vec3Tuple, tone: 'good' | 'neutral'): void {
    const point = this.view.toScreen(position);
    if (point.isInFront) this.hud.pop(text, point.x, point.y, tone);
  }

  /** Plays a sound as heard from the camera: quieter with distance, panned to its side. */
  private playAt(name: SoundName, position: Vec3Tuple): void {
    this.sound.play(name, this.placementOf(position));
  }

  private placementOf(position: Vec3Tuple): SoundPlacement {
    const point = this.view.toScreen(position);
    const nearness = clamp(1 - point.distance / HEARING_RANGE, 0, 1);
    const side = (point.x / window.innerWidth - 0.5) * 2;
    // Cubed, so the fights across the arena stay a murmur and only nearby ones are loud.
    return {
      volume: nearness * nearness * nearness,
      pan: clamp(point.isInFront ? side : -side, -1, 1),
    };
  }
}

function isAtFullHealth(self: ContestantSnapshot | undefined): boolean {
  const vehicle = self?.vehicle;
  return (
    vehicle !== null && vehicle !== undefined && vehicle.health >= vehicleSpec(vehicle.kind).health
  );
}

function drivingSound(self: ContestantSnapshot | undefined, controls: DriveControls) {
  const vehicle = self?.vehicle;
  if (!self || !vehicle) return null;
  const spec = vehicleSpec(vehicle.kind);
  return {
    speedFraction: Math.abs(vehicle.forwardSpeed) / spec.maxSpeed,
    throttle: controls.throttle,
    isBoosting: self.isBoosting,
    mass: spec.handling.mass,
    tyreSlip: vehicle.motion?.[3] ?? 0,
  };
}

function hitSound(event: EventOf<'hit'>): SoundName {
  if (event.isBlocked) return 'shieldPing';
  return event.damage >= CRUNCH_DAMAGE ? 'crunch' : 'thud';
}
