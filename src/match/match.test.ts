import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST_MAP } from '../arena/maps';
import type { PowerUpKind } from '../combat/powerUps';
import {
  JACKPOT_COINS,
  POWER_UP_KINDS,
  SHOCKWAVE_RADIUS,
  SPAWN_SHIELD_SECONDS,
} from '../combat/powerUps';
import type { PlanarPoint } from '../shared/geometry';
import { headingToward, rectCenter } from '../shared/geometry';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import type { DriveControls } from '../vehicles/driveControls';
import { IDLE_CONTROLS } from '../vehicles/driveControls';
import { vehicleSpec } from '../vehicles/vehicleCatalog';
import type { MatchEvent, PickupKind } from './match';
import { Match, ROUND_SECONDS } from './match';
import { podiumPrize } from './rewards';

const FULL_THROTTLE: DriveControls = { throttle: 1, steer: 0, boost: false };
const NITRO: DriveControls = { throttle: 1, steer: 0, boost: true };
const BEETLE = vehicleSpec('beetle');
/** Open ground on the first map, clear of pickups and obstacles. */
const RAM_START: PlanarPoint = { x: -10, z: -20 };
const RAM_TARGET: PlanarPoint = { x: -10, z: 10 };

describe('Match', () => {
  let match: Match;
  let events: MatchEvent[];
  let randomValue: number;

  function tick(controlsFor: (id: string) => DriveControls = () => IDLE_CONTROLS): void {
    match.step(controlsFor);
    events.push(...match.drainEvents());
  }

  function run(seconds: number, controlsFor: (id: string) => DriveControls): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += FIXED_TIMESTEP_SECONDS) {
      tick(controlsFor);
    }
  }

  function rigOf(id: string) {
    const rig = match.contestant(id).rig;
    if (!rig) throw new Error(`${id} has no vehicle`);
    return rig;
  }

  function waitOutSpawnShields(): void {
    run(SPAWN_SHIELD_SECONDS + 0.1, () => IDLE_CONTROLS);
  }

  /** Lines the rammer up on the flank of a parked target and charges. */
  function ramTargetBroadside(attackerId = 'ram'): void {
    rigOf(attackerId).placeAt(RAM_START, 0, 0);
    rigOf('target').placeAt(RAM_TARGET, 0, Math.PI / 2);
    run(3, (id) => (id === attackerId ? FULL_THROTTLE : IDLE_CONTROLS));
  }

  function spotOf(kind: PickupKind) {
    const pickup = match.pickups.find(
      (candidate) => candidate.kind === kind && candidate.spot.groundY === 0,
    );
    if (!pickup) throw new Error(`the first map has no ground-level ${kind}`);
    return pickup.spot.position;
  }

  /** Parks `id` on a crate that is rigged to contain `powerUp`. */
  function openCrate(id: string, powerUp: PowerUpKind): void {
    randomValue = (POWER_UP_KINDS.indexOf(powerUp) + 0.5) / POWER_UP_KINDS.length;
    rigOf(id).placeAt(spotOf('crate'), 0, 0);
    run(0.5, () => IDLE_CONTROLS);
  }

  function eventsOf<Type extends MatchEvent['type']>(type: Type) {
    return events.filter(
      (event): event is Extract<MatchEvent, { type: Type }> => event.type === type,
    );
  }

  beforeEach(() => {
    randomValue = 0;
    match = new Match(FIRST_MAP, () => randomValue);
    events = [];
    match.addContestant({ id: 'ram', name: 'Ram', isBot: false, coins: 0 });
    match.addContestant({ id: 'target', name: 'Target', isBot: true, coins: 0 });
  });

  describe('spawning', () => {
    it('gives the contestant a vehicle at full health with a full nitro tank', () => {
      expect(match.spawn('ram', 'beetle')).toBe(true);
      expect(match.contestant('ram').health).toBe(BEETLE.health);
      expect(match.contestant('ram').nitro).toBe(1);
    });

    it('refuses a vehicle the contestant cannot afford', () => {
      expect(match.spawn('ram', 'tank')).toBe(false);
      expect(match.contestant('ram').rig).toBeNull();
    });

    it('charges the price of the vehicle', () => {
      match.addContestant({ id: 'rich', name: 'Rich', isBot: true, coins: 600 });
      match.spawn('rich', 'sportsCar');
      expect(match.contestant('rich').coins).toBe(100);
    });

    it('refuses a second vehicle while the first is alive', () => {
      match.spawn('ram', 'beetle');
      expect(match.spawn('ram', 'beetle')).toBe(false);
    });

    it('lets the vehicle settle upright on the arena floor', () => {
      match.spawn('ram', 'beetle');
      run(1.5, () => IDLE_CONTROLS);
      expect(rigOf('ram').uprightness()).toBeGreaterThan(0.98);
      expect(rigOf('ram').height()).toBeGreaterThan(0);
    });

    it('never drops two vehicles onto the same spot, whatever the dice say', () => {
      const ids = Array.from({ length: 8 }, (_, index) => `crowd-${index}`);
      for (const id of ids) {
        match.addContestant({ id, name: id, isBot: true, coins: 0 });
        randomValue = 0.99;
        match.spawn(id, 'beetle');
      }

      const positions = ids.map((id) => rigOf(id).position());
      for (const [index, position] of positions.entries()) {
        for (const other of positions.slice(index + 1)) {
          expect(Math.hypot(position.x - other.x, position.z - other.z)).toBeGreaterThan(8);
        }
      }
    });

    it('shields a fresh vehicle from damage for a moment', () => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      ramTargetBroadside();

      expect(match.contestant('target').health).toBe(BEETLE.health);
      expect(eventsOf('hit')[0]).toMatchObject({ victimId: 'target', isBlocked: true });
    });
  });

  describe('ramming', () => {
    beforeEach(() => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
      ramTargetBroadside();
    });

    it('damages the vehicle that was hit by the bumper', () => {
      expect(match.contestant('target').health).toBeLessThan(BEETLE.health);
    });

    it('leaves a side-on victim unable to hurt the attacker', () => {
      expect(match.contestant('ram').health).toBe(BEETLE.health);
    });

    it('scores the damage dealt', () => {
      const dealt = BEETLE.health - match.contestant('target').health;
      expect(match.contestant('ram').score).toBeCloseTo(dealt);
    });

    it('reports the hit near where the bumper landed', () => {
      const hit = eventsOf('hit')[0];
      expect(hit).toMatchObject({ attackerId: 'ram', victimId: 'target', isBlocked: false });
      expect(hit?.position[2]).toBeGreaterThan(RAM_TARGET.z - 4);
      expect(hit?.position[2]).toBeLessThan(RAM_TARGET.z + 4);
    });
  });

  describe('controlled impacts', () => {
    function setUpContact(targetHeading: number, attackerSpeed: number, targetSpeed: number): void {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      rigOf('ram').placeAt({ x: -10, z: -10 }, 0, 0);
      rigOf('target').placeAt({ x: -10, z: 2 }, 0, targetHeading);
      waitOutSpawnShields();
      rigOf('ram').body.velocity.set(0, 0, attackerSpeed);
      rigOf('target').body.velocity.set(0, 0, targetSpeed);
    }

    it('counts both attacks when two vehicles charge at high speed', () => {
      setUpContact(Math.PI, 22, -22);
      run(0.5, () => IDLE_CONTROLS);

      const hits = eventsOf('hit');
      expect(hits.map((hit) => hit.attackerId).sort()).toEqual(['ram', 'target']);
      expect(hits.every((hit) => !hit.isBlocked && hit.damage > 0)).toBe(true);
      expect(match.contestant('ram').score).toBeCloseTo(match.contestant('target').score);
    });

    it('does not award damage to a parked bumper struck by a reversing opponent', () => {
      setUpContact(0, 0, -18);
      run(0.85, () => IDLE_CONTROLS);

      expect(rigOf('ram').body.velocity.z).toBeLessThan(-1);
      expect(eventsOf('hit')).toHaveLength(0);
      expect(match.contestant('ram').score).toBe(0);
    });
  });

  describe('destroying a vehicle', () => {
    beforeEach(() => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
      for (let attempt = 0; attempt < 4 && match.contestant('target').rig; attempt++) {
        ramTargetBroadside();
      }
    });

    it('removes the victim from the arena', () => {
      expect(match.contestant('target').rig).toBeNull();
    });

    it('pays the killer the kill reward of the victim', () => {
      expect(match.contestant('ram').coins).toBe(BEETLE.killReward);
    });

    it('starts a streak for the killer', () => {
      expect(match.contestant('ram').streak).toBe(1);
    });

    it('names the killer and the wreck in the event', () => {
      expect(eventsOf('destroyed')[0]).toMatchObject({
        victimId: 'target',
        victimKind: 'beetle',
        killerId: 'ram',
        killerStreak: 1,
      });
    });

    it('reports the final hit before the destruction it caused', () => {
      const kinds = events.map((event) => event.type);
      expect(kinds.lastIndexOf('hit')).toBeLessThan(kinds.indexOf('destroyed'));
    });

    it('lets the victim buy a new vehicle', () => {
      expect(match.spawn('target', 'beetle')).toBe(true);
    });
  });

  describe('crushing', () => {
    it('destroys a vehicle that a heavier one sits on, without disturbing the rest of the match', () => {
      match.addContestant({ id: 'heavy', name: 'Heavy', isBot: true, coins: 5000 });
      match.addContestant({ id: 'bystander', name: 'Bystander', isBot: true, coins: 0 });
      match.spawn('heavy', 'tank');
      match.spawn('target', 'beetle');
      match.spawn('ram', 'beetle');
      match.spawn('bystander', 'beetle');
      waitOutSpawnShields();
      rigOf('target').placeAt(RAM_TARGET, 0, 0);
      rigOf('heavy').placeAt(RAM_TARGET, 2, 0);

      expect(() => {
        run(3, () => IDLE_CONTROLS);
      }).not.toThrow();
      expect(match.contestant('target').rig).toBeNull();
      expect(eventsOf('destroyed')[0]).toMatchObject({ victimId: 'target', killerId: 'heavy' });
    });
  });

  describe('death pits', () => {
    it.each(FIRST_MAP.pits.map((pit, index) => [index + 1, pit] as const))(
      'pit %i destroys a vehicle dropped into it, with no killer',
      (_number, pit) => {
        match.spawn('ram', 'beetle');
        rigOf('ram').placeAt(rectCenter(pit), 0, 0);
        run(3, () => IDLE_CONTROLS);

        expect(match.contestant('ram').rig).toBeNull();
        expect(eventsOf('destroyed')[0]).toMatchObject({ victimId: 'ram', killerId: null });
      },
    );

    it('swallows a vehicle that drives in', () => {
      const pit = FIRST_MAP.pits[0];
      if (!pit) throw new Error('the first map has no pits');
      const center = rectCenter(pit);
      const start = { x: center.x - 4, z: center.z + 30 };
      match.spawn('ram', 'beetle');
      rigOf('ram').placeAt(start, 0, headingToward(start, center));
      run(8, () => FULL_THROTTLE);

      expect(match.contestant('ram').rig).toBeNull();
    });

    it('credits a recent damaging ram when its victim falls into a pit', () => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
      ramTargetBroadside();
      expect(eventsOf('hit')[0]?.damage).toBeGreaterThan(0);

      const pit = FIRST_MAP.pits[0];
      if (!pit) throw new Error('the first map has no pits');
      rigOf('target').placeAt(rectCenter(pit), 0, 0);
      run(2, () => IDLE_CONTROLS);

      expect(eventsOf('destroyed')[0]).toMatchObject({ victimId: 'target', killerId: 'ram' });
    });

    it('does not credit blocked contact as damage when the shielded vehicle later falls', () => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
      openCrate('target', 'shield');
      ramTargetBroadside();
      expect(eventsOf('hit')[0]).toMatchObject({ damage: 0, isBlocked: true });

      const pit = FIRST_MAP.pits[0];
      if (!pit) throw new Error('the first map has no pits');
      rigOf('target').placeAt(rectCenter(pit), 0, 0);
      run(2, () => IDLE_CONTROLS);

      expect(eventsOf('destroyed')[0]).toMatchObject({ victimId: 'target', killerId: null });
      expect(match.contestant('ram').coins).toBe(0);
    });
  });

  describe('nitro', () => {
    beforeEach(() => {
      match.spawn('ram', 'beetle');
      rigOf('ram').placeAt({ x: -80, z: -84 }, 0, Math.PI / 2);
    });

    it('drains the tank and pushes the vehicle past its top speed', () => {
      run(2, () => NITRO);
      expect(match.contestant('ram').isBoosting).toBe(true);
      expect(match.contestant('ram').nitro).toBeLessThan(0.5);
      expect(rigOf('ram').forwardSpeed()).toBeGreaterThan(BEETLE.maxSpeed);
    });

    it('cuts out when the tank runs dry', () => {
      run(4, () => NITRO);
      expect(match.contestant('ram').isBoosting).toBe(false);
    });

    it('refills when left alone', () => {
      run(2, () => NITRO);
      const drained = match.contestant('ram').nitro;
      run(2, () => IDLE_CONTROLS);
      expect(match.contestant('ram').nitro).toBeGreaterThan(drained);
    });

    it('does not spend nitro with the handbrake held', () => {
      run(0.5, () => NITRO);
      const reserve = match.contestant('ram').nitro;

      run(0.5, () => ({ ...NITRO, handbrake: true }));

      expect(match.contestant('ram').isBoosting).toBe(false);
      expect(match.contestant('ram').nitro).toBeGreaterThan(reserve);
    });
  });

  describe('pickups', () => {
    beforeEach(() => {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
    });

    it('pays out a coin pickup that a vehicle drives over, then takes it away', () => {
      rigOf('ram').placeAt(spotOf('coin'), 0, 0);
      run(0.5, () => IDLE_CONTROLS);

      expect(match.contestant('ram').coins).toBeGreaterThan(0);
      expect(eventsOf('pickup')[0]).toMatchObject({ contestantId: 'ram', kind: 'coin' });
    });

    it('collects a pickup that any part of a long vehicle drives over', () => {
      match.addContestant({ id: 'heavy', name: 'Heavy', isBot: true, coins: 5000 });
      match.spawn('heavy', 'tank');
      const coin = spotOf('coin');
      // The coin sits under the tank's tail, three metres behind its centre.
      rigOf('heavy').placeAt({ x: coin.x, z: coin.z + 3 }, 0, 0);
      run(0.5, () => IDLE_CONTROLS);

      expect(eventsOf('pickup')[0]).toMatchObject({ contestantId: 'heavy', kind: 'coin' });
    });

    it('does not collect a pickup the vehicle merely passes near', () => {
      const coin = spotOf('coin');
      rigOf('ram').placeAt({ x: coin.x + 4, z: coin.z }, 0, 0);
      run(0.5, () => IDLE_CONTROLS);

      expect(eventsOf('pickup')).toHaveLength(0);
    });

    it('leaves a heal pickup for someone who needs it', () => {
      rigOf('ram').placeAt(spotOf('heal'), 0, 0);
      run(0.5, () => IDLE_CONTROLS);
      expect(eventsOf('pickup')).toHaveLength(0);
    });

    it('gives a lasting power-up from a crate, which then wears off', () => {
      openCrate('ram', 'fury');
      expect(match.contestant('ram').effects.has('fury')).toBe(true);
      expect(eventsOf('pickup')[0]).toMatchObject({ kind: 'crate', powerUp: 'fury' });

      run(11, () => IDLE_CONTROLS);
      expect(match.contestant('ram').effects.has('fury')).toBe(false);
    });

    it('pays out a jackpot crate at once', () => {
      openCrate('ram', 'jackpot');
      expect(match.contestant('ram').coins).toBe(JACKPOT_COINS);
    });

    it('doubles ram damage under fury', () => {
      ramTargetBroadside();
      const plainDamage = eventsOf('hit')[0]?.damage ?? 0;
      match.spawn('target', 'tank');

      openCrate('ram', 'fury');
      events = [];
      match.addContestant({ id: 'wall', name: 'Wall', isBot: true, coins: 5000 });
      match.spawn('wall', 'tank');
      waitOutSpawnShields();
      rigOf('ram').placeAt(RAM_START, 0, 0);
      rigOf('wall').placeAt(RAM_TARGET, 0, Math.PI / 2);
      run(3, (id) => (id === 'ram' ? FULL_THROTTLE : IDLE_CONTROLS));

      expect(plainDamage).toBeGreaterThan(0);
      expect(eventsOf('hit')[0]?.damage).toBeGreaterThan(plainDamage * 1.5);
    });

    it('blocks a ram with a shield', () => {
      openCrate('target', 'shield');
      events = [];
      ramTargetBroadside();

      expect(match.contestant('target').health).toBe(BEETLE.health);
      expect(eventsOf('hit')[0]).toMatchObject({ isBlocked: true, damage: 0 });
    });

    it('lets overdrive burn nitro without draining the tank', () => {
      openCrate('ram', 'overdrive');
      rigOf('ram').placeAt({ x: -80, z: -84 }, 0, Math.PI / 2);
      run(3, () => NITRO);

      expect(match.contestant('ram').isBoosting).toBe(true);
      expect(match.contestant('ram').nitro).toBe(1);
    });

    it('pulls in coins from a distance under a magnet', () => {
      openCrate('ram', 'magnet');
      const coin = spotOf('coin');
      rigOf('ram').placeAt({ x: coin.x + 10, z: coin.z }, 0, 0);
      run(0.5, () => IDLE_CONTROLS);

      expect(eventsOf('pickup').some((event) => event.kind === 'coin')).toBe(true);
    });

    it('damages and throws back nearby rivals with a shockwave, but not the user', () => {
      const crate = spotOf('crate');
      rigOf('target').placeAt({ x: crate.x + 6, z: crate.z }, 0, 0);
      run(1, () => IDLE_CONTROLS);
      openCrate('ram', 'shockwave');

      expect(eventsOf('shockwave')).toHaveLength(1);
      expect(match.contestant('target').health).toBeLessThan(BEETLE.health);
      expect(rigOf('target').position().x).toBeGreaterThan(crate.x + 6.5);
      expect(match.contestant('ram').health).toBe(BEETLE.health);
    });

    it('leaves rivals outside the shockwave alone', () => {
      const crate = spotOf('crate');
      rigOf('target').placeAt({ x: crate.x + SHOCKWAVE_RADIUS + 6, z: crate.z }, 0, 0);
      run(1, () => IDLE_CONTROLS);
      openCrate('ram', 'shockwave');

      expect(match.contestant('target').health).toBe(BEETLE.health);
    });
  });

  describe('the end of the round', () => {
    function playOutRound(): void {
      match.spawn('ram', 'beetle');
      match.spawn('target', 'beetle');
      waitOutSpawnShields();
      ramTargetBroadside();
      run(ROUND_SECONDS, () => IDLE_CONTROLS);
    }

    it('counts down', () => {
      match.spawn('ram', 'beetle');
      run(10, () => IDLE_CONTROLS);
      expect(match.secondsRemaining).toBeCloseTo(ROUND_SECONDS - 10, 0);
      expect(match.isOver).toBe(false);
    });

    it('makes the late cache available at 0:30 and ends after exactly 180 simulated seconds', () => {
      const cache = match.pickups.find(({ spot }) => spot.opensWithSecondsRemaining !== undefined);
      if (!cache) throw new Error('Expected a timed cache');
      expect(cache.isAvailable).toBe(false);
      expect(match.pickups.some(({ kind, isAvailable }) => kind === 'crate' && isAvailable)).toBe(
        true,
      );

      const ticksToUnlock = Math.round((ROUND_SECONDS - 30) / FIXED_TIMESTEP_SECONDS);
      for (let index = 1; index < ticksToUnlock; index++) tick();
      expect(cache.isAvailable).toBe(false);
      expect(match.secondsRemaining).toBeGreaterThan(30);
      tick();
      expect(cache.isAvailable).toBe(true);
      expect(match.secondsRemaining).toBe(30);

      const ticksToFinish = Math.round(30 / FIXED_TIMESTEP_SECONDS);
      for (let index = 1; index < ticksToFinish; index++) tick();
      expect(match.isOver).toBe(false);
      tick();
      expect(match.secondsRemaining).toBe(0);
      expect(match.isOver).toBe(true);
      expect(eventsOf('roundOver')).toHaveLength(1);
    });

    it('awards the timed crate only once, even to a car waiting on the spot', () => {
      const cache = match.pickups.find(({ spot }) => spot.opensWithSecondsRemaining !== undefined);
      if (!cache) throw new Error('Expected a timed cache');
      const ticksToUnlock = Math.round((ROUND_SECONDS - 30) / FIXED_TIMESTEP_SECONDS);
      const setupTicks = 60;
      for (let index = 0; index < ticksToUnlock - setupTicks; index++) tick();

      match.spawn('ram', 'beetle');
      rigOf('ram').placeAt(cache.spot.position, cache.spot.groundY, 0);
      randomValue = (POWER_UP_KINDS.indexOf('jackpot') + 0.5) / POWER_UP_KINDS.length;
      for (let index = 1; index < setupTicks; index++) tick();
      expect(eventsOf('pickup')).toHaveLength(0);
      expect(match.contestant('ram').coins).toBe(0);

      tick();
      expect(eventsOf('pickup')).toMatchObject([{ kind: 'crate', powerUp: 'jackpot' }]);
      expect(match.contestant('ram').coins).toBe(JACKPOT_COINS);
      run(25, () => IDLE_CONTROLS);
      expect(cache.isAvailable).toBe(false);
      expect(eventsOf('pickup')).toHaveLength(1);
    });

    it('stops the match and announces a podium of everyone who scored', () => {
      playOutRound();
      expect(match.isOver).toBe(true);
      expect(eventsOf('roundOver')[0]?.podium).toEqual([
        { contestantId: 'ram', rank: 1, prize: podiumPrize(1) },
      ]);
    });

    it('pays the podium prize', () => {
      playOutRound();
      expect(match.contestant('ram').coins).toBe(podiumPrize(1));
    });

    it('gives equally scoring drivers equal ranks and a share of the occupied prizes', () => {
      match.addContestant({ id: 'rival', name: 'Rival', isBot: false, coins: 0 });
      for (const [attacker, parkingX] of [
        ['ram', -80],
        ['rival', 80],
      ] as const) {
        match.spawn(attacker, 'beetle');
        match.spawn('target', 'beetle');
        waitOutSpawnShields();
        for (let attempt = 0; attempt < 4 && match.contestant('target').rig; attempt++) {
          ramTargetBroadside(attacker);
        }
        expect(match.contestant('target').rig).toBeNull();
        rigOf(attacker).placeAt({ x: parkingX, z: -84 }, 0, Math.PI / 2);
      }
      expect(match.contestant('ram').score).toBeCloseTo(match.contestant('rival').score);
      run(ROUND_SECONDS, () => IDLE_CONTROLS);

      expect(eventsOf('roundOver')[0]?.podium).toEqual([
        { contestantId: 'ram', rank: 1, prize: 225 },
        { contestantId: 'rival', rank: 1, prize: 225 },
      ]);
      expect(match.contestant('ram').coins).toBe(BEETLE.killReward + 225);
      expect(match.contestant('rival').coins).toBe(BEETLE.killReward + 225);
    });

    it('announces the result only once and refuses new vehicles', () => {
      playOutRound();
      run(2, () => IDLE_CONTROLS);
      expect(eventsOf('roundOver')).toHaveLength(1);
      match.addContestant({ id: 'late', name: 'Late', isBot: true, coins: 0 });
      expect(match.spawn('late', 'beetle')).toBe(false);
    });
  });
});
