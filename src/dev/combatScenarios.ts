import { FIRST_MAP } from '../arena/maps';
import { SPAWN_SHIELD_SECONDS } from '../combat/powerUps';
import { Match } from '../match/match';
import { seededRandom } from '../shared/random';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import { IDLE_CONTROLS } from '../vehicles/driveControls';

export const DEFAULT_COMBAT_SEED = 513;

const ATTACK_START_Z = -10;
const TARGET_START_Z = 2;
const SETTLE_TICKS = Math.ceil(SPAWN_SHIELD_SECONDS / FIXED_TIMESTEP_SECONDS) + 2;
const IMPACT_TICKS = Math.ceil(1 / FIXED_TIMESTEP_SECONDS);

interface Approach {
  readonly ramSpeed: number;
  readonly targetHeading: number;
  readonly targetSpeed: number;
}

/** Identical vehicles on open ground isolate the contact rules from the surrounding match. */
export function measureCombat(seed: number) {
  const random = seededRandom(seed);
  const lane = -10 + (random() - 0.5) * 6;
  const chargeSpeed = 22 + random() * 3;
  const reverseSpeed = 18 + random() * 2;
  const setup = { lane, chargeSpeed, reverseSpeed };

  return {
    seed,
    setup,
    broadside: runApproach(seed, lane, {
      ramSpeed: chargeSpeed,
      targetHeading: Math.PI / 2,
      targetSpeed: 0,
    }),
    headOn: runApproach(seed, lane, {
      ramSpeed: chargeSpeed,
      targetHeading: Math.PI,
      targetSpeed: -chargeSpeed,
    }),
    parkedBumper: runApproach(seed, lane, {
      ramSpeed: 0,
      targetHeading: 0,
      targetSpeed: -reverseSpeed,
    }),
  };
}

function runApproach(seed: number, lane: number, approach: Approach) {
  const match = new Match(FIRST_MAP, seededRandom(seed));
  for (const id of ['ram', 'target']) {
    match.addContestant({ id, name: id, isBot: false, coins: 0 });
    match.spawn(id, 'beetle');
  }
  const ram = match.contestant('ram');
  const target = match.contestant('target');
  const ramRig = ram.rig;
  const targetRig = target.rig;
  if (!ramRig || !targetRig) throw new Error('Expected two deployed vehicles.');

  ramRig.placeAt({ x: lane, z: ATTACK_START_Z }, 0, 0);
  targetRig.placeAt({ x: lane, z: TARGET_START_Z }, 0, approach.targetHeading);
  for (let tick = 0; tick < SETTLE_TICKS; tick++) match.step(() => IDLE_CONTROLS);
  match.drainEvents();

  ramRig.body.velocity.set(0, 0, approach.ramSpeed);
  targetRig.body.velocity.set(0, 0, approach.targetSpeed);
  const ramStartZ = ramRig.position().z;
  const targetStartZ = targetRig.position().z;
  const hits: { attacker: string; victim: string; damage: number; tick: number }[] = [];
  const eliminations: { killer: string | null; victim: string; tick: number }[] = [];
  for (let tick = 1; tick <= IMPACT_TICKS; tick++) {
    match.step(() => IDLE_CONTROLS);
    for (const event of match.drainEvents()) {
      if (event.type === 'hit') {
        hits.push({
          attacker: event.attackerId,
          victim: event.victimId,
          damage: event.damage,
          tick,
        });
      }
      if (event.type === 'destroyed') {
        eliminations.push({ killer: event.killerId, victim: event.victimId, tick });
      }
    }
  }

  return {
    hits,
    eliminations,
    ram: {
      health: ram.health,
      score: ram.score,
      travel: Math.abs(ramRig.position().z - ramStartZ),
    },
    target: {
      health: target.health,
      score: target.score,
      travel: Math.abs(targetRig.position().z - targetStartZ),
    },
  };
}
