import { describe, expect, it } from 'vitest';
import { HANDLING_PRESETS } from '../vehicles/handlingPreset';
import { measureHandling } from './handlingScenarios';

describe('starter handling on the test pad', () => {
  it('brakes earlier than classic before beginning to reverse', () => {
    const classic = measureHandling(HANDLING_PRESETS.classic);
    const arcade = measureHandling(HANDLING_PRESETS.arcade);

    expect(arcade.speedBeforeBraking).toBeGreaterThan(20);
    expect(arcade.stoppingDistance).toBeLessThan(classic.stoppingDistance * 0.9);
  });

  it('adds deliberate rotation and regains grip after releasing the handbrake', () => {
    const arcade = measureHandling(HANDLING_PRESETS.arcade);

    expect(arcade.slideHeading).toBeGreaterThan(arcade.normalTurnHeading);
    expect(arcade.slideExitSpeed).toBeGreaterThan(3);
    expect(arcade.slideExitSlip).toBeGreaterThan(arcade.recoverySlip);
    expect(arcade.recoverySlip).toBeLessThan(0.15);
    expect(arcade.recoveryUprightness).toBeGreaterThan(0.95);
  });
});
