import { z } from 'zod';

const STORAGE_KEY = 'carnage.career.v1';
const counts = z.number().int().nonnegative();
const saveSchema = z.object({
  rounds: counts,
  knockouts: counts,
  bestKnockouts: counts,
  bestDamage: counts,
});
const EMPTY_CAREER: CareerSave = { rounds: 0, knockouts: 0, bestKnockouts: 0, bestDamage: 0 };
const TITLES = [
  { knockouts: 25, title: 'Yard Champion' },
  { knockouts: 12, title: 'Steel Driver' },
  { knockouts: 5, title: 'Panel Bender' },
] as const;

type CareerSave = z.infer<typeof saveSchema>;
type CareerStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface RoundPerformance {
  readonly knockouts: number;
  readonly damage: number;
}

export class Career {
  private save: CareerSave;

  constructor(private readonly storage?: CareerStorage) {
    this.save = this.read();
  }

  summary(): CareerSave & { title: string } {
    const title = TITLES.find((entry) => this.save.knockouts >= entry.knockouts)?.title ?? 'Rookie';
    return { ...this.save, title };
  }

  record({ knockouts, damage }: RoundPerformance): CareerSave & { title: string } {
    const previous = this.save;
    this.save = {
      rounds: previous.rounds + 1,
      knockouts: previous.knockouts + knockouts,
      bestKnockouts: Math.max(previous.bestKnockouts, knockouts),
      bestDamage: Math.max(previous.bestDamage, Math.round(damage)),
    };
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.save));
    } catch {
      // A private or restricted browser can still keep this visit's results in memory.
    }
    return this.summary();
  }

  private read(): CareerSave {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return EMPTY_CAREER;
      const parsed = saveSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : EMPTY_CAREER;
    } catch {
      return EMPTY_CAREER;
    }
  }
}
