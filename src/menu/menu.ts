import type { RoomRequest } from '../net/protocol';
import { MAX_NAME_LENGTH, playerName, ROOM_CODE_LENGTH, roomCode } from '../net/protocol';

export type MenuChoice =
  | { readonly kind: 'solo' }
  | { readonly kind: 'practice' }
  | { readonly kind: 'online'; readonly room: RoomRequest };

type Action = 'solo' | 'practice' | 'quick' | 'create' | 'join';

const NAME_STORAGE_KEY = 'carnage.playerName';
const NAME_PROBLEM = `Pick a name of 1 to ${MAX_NAME_LENGTH} letters, numbers, or spaces.`;
const CODE_PROBLEM = `Room codes are ${ROOM_CODE_LENGTH} characters. Check it with whoever invited you.`;

/** The main page: choose a name, then play solo, jump into a public room, or use a private one. */
export class Menu {
  private readonly root = element('menu');
  private readonly nameInput = input('name-input');
  private readonly codeInput = input('code-input');
  private readonly withBots = input('with-bots');
  private readonly status = element('menu-status');
  private readonly career = element('career-summary');
  private readonly buttons: readonly HTMLButtonElement[];
  private isBusy = false;

  constructor(
    private readonly onChoose: (name: string, choice: MenuChoice) => void,
    private readonly careerSummary: () => string | null,
  ) {
    this.nameInput.value = rememberedName() ?? guestName();
    this.buttons = [...this.root.querySelectorAll<HTMLButtonElement>('button[data-action]')];
    for (const button of this.buttons) {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        this.choose(button.dataset.action as Action);
      });
    }
    element('menu-form').addEventListener('submit', (event) => {
      event.preventDefault();
    });
    this.codeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.choose('join');
    });
    this.showCareer();
  }

  /** Brings the menu back, optionally explaining why the player has ended up here. */
  show(problem?: string): void {
    this.setBusy(null);
    this.root.classList.replace('hidden', 'flex');
    this.say(problem ?? '', problem ? 'problem' : 'progress');
    this.showCareer();
    this.nameInput.focus();
  }

  private showCareer(): void {
    const summary = this.careerSummary();
    this.career.textContent = summary ?? '';
    this.career.hidden = summary === null;
  }

  hide(): void {
    this.root.classList.replace('flex', 'hidden');
  }

  /** Locks the buttons and shows `progress` while something is under way. Null unlocks them. */
  setBusy(progress: string | null): void {
    this.isBusy = progress !== null;
    for (const button of this.buttons) button.disabled = this.isBusy;
    this.say(progress ?? '', 'progress');
  }

  private choose(action: Action): void {
    if (this.isBusy) return;
    const name = playerName.safeParse(this.nameInput.value);
    if (!name.success) {
      this.say(NAME_PROBLEM, 'problem');
      this.nameInput.focus();
      return;
    }
    const choice = this.choiceFor(action);
    if (!choice) return;

    rememberName(name.data);
    this.onChoose(name.data, choice);
  }

  private choiceFor(action: Action): MenuChoice | null {
    if (action === 'solo') return { kind: 'solo' };
    if (action === 'practice') return { kind: 'practice' };
    if (action === 'quick') return { kind: 'online', room: { kind: 'public' } };
    if (action === 'create') {
      return { kind: 'online', room: { kind: 'create', withBots: this.withBots.checked } };
    }

    const code = roomCode.safeParse(this.codeInput.value);
    if (code.success) return { kind: 'online', room: { kind: 'private', code: code.data } };
    this.say(CODE_PROBLEM, 'problem');
    this.codeInput.focus();
    return null;
  }

  private say(message: string, kind: 'problem' | 'progress'): void {
    this.status.textContent = message;
    this.status.classList.toggle('text-red-300', kind === 'problem');
    this.status.classList.toggle('text-neutral-200', kind === 'progress');
  }
}

function guestName(): string {
  return `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
}

/** The name used last time, if this browser kept one and it is still acceptable. */
function rememberedName(): string | null {
  try {
    const stored = playerName.safeParse(window.localStorage.getItem(NAME_STORAGE_KEY));
    return stored.success ? stored.data : null;
  } catch {
    // Storage can be switched off entirely; the game works without it.
    return null;
  }
}

function rememberName(name: string): void {
  try {
    window.localStorage.setItem(NAME_STORAGE_KEY, name);
  } catch {
    // Not being able to remember a name is no reason to stop someone playing.
  }
}

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`index.html is missing the #${id} element the menu needs.`);
  return found;
}

function input(id: string): HTMLInputElement {
  const found = element(id);
  if (!(found instanceof HTMLInputElement)) throw new Error(`#${id} should be an input.`);
  return found;
}
