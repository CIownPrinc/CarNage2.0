import { DEFAULT_COMBAT_SEED, measureCombat } from './combatScenarios';

const MAX_SEED = 0xffff_ffff;
const requestedSeed = process.argv[2];
const seed = requestedSeed === undefined ? DEFAULT_COMBAT_SEED : Number(requestedSeed);

if (Number.isInteger(seed) && seed >= 0 && seed <= MAX_SEED) {
  process.stdout.write(`${JSON.stringify(measureCombat(seed), null, 2)}\n`);
} else {
  process.stderr.write(`Enter a whole-number seed from 0 through ${MAX_SEED}.\n`);
  process.exitCode = 1;
}
