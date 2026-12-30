import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeyboardDriver } from './keyboardDriver';

class TestButton extends EventTarget {}
class TestInput extends EventTarget {}

function setup() {
  vi.stubGlobal('HTMLButtonElement', TestButton);
  vi.stubGlobal('HTMLInputElement', TestInput);
  const target = new EventTarget();
  const driver = new KeyboardDriver(target);

  function press(code: string, focusedElement?: EventTarget): Event {
    const event = new Event('keydown', { cancelable: true });
    Object.defineProperty(event, 'code', { value: code });
    if (focusedElement) Object.defineProperty(event, 'target', { value: focusedElement });
    target.dispatchEvent(event);
    return event;
  }

  return { driver, press, target };
}

afterEach(() => vi.unstubAllGlobals());

describe('keyboard driving', () => {
  it('preserves Space activation for focused buttons without triggering nitro', () => {
    const { driver, press } = setup();
    expect(press('Space', new TestButton()).defaultPrevented).toBe(false);
    expect(driver.controls().boost).toBe(false);
  });

  it('uses Space for nitro during play and clears held keys on blur', () => {
    const { driver, press, target } = setup();
    expect(press('Space').defaultPrevented).toBe(true);
    expect(driver.controls().boost).toBe(true);
    target.dispatchEvent(new Event('blur'));
    expect(driver.controls().boost).toBe(false);
  });

  it('prefers a slide when boost and handbrake are held together', () => {
    const { driver, press, target } = setup();
    press('ShiftLeft');
    press('KeyC');
    expect(driver.controls()).toMatchObject({ handbrake: true, boost: false });
    target.dispatchEvent(new Event('blur'));
    expect(driver.controls()).not.toHaveProperty('handbrake');
  });
});
