import type { WorldFeed } from '../session/worldFeed';
import { clamp } from '../shared/geometry';
import type { DriveControls } from '../vehicles/driveControls';
import type { VehicleKind } from '../vehicles/vehicleCatalog';
import type { ClientMessage, RoomRequest, SessionEvent, WorldSnapshot } from './protocol';
import { REJECTIONS, serverMessage } from './protocol';

export interface RoomInfo {
  readonly code: string;
  readonly isPrivate: boolean;
}

export interface RemoteConnection {
  readonly feed: WorldFeed;
  readonly room: RoomInfo;
}

const CONNECT_TIMEOUT_MILLISECONDS = 8000;
/** Controls are resent at least this often even when unchanged, so the server never goes stale. */
const CONTROLS_REFRESH_MILLISECONDS = 100;
const MIN_CONTROLS_INTERVAL_MILLISECONDS = 30;
const EXPECTED_SNAPSHOT_INTERVAL_MILLISECONDS = 50;
const STEER_RESEND_THRESHOLD = 0.04;

const UNREACHABLE =
  'Could not reach the game server. Check your connection, or try again in a moment.';
const TIMED_OUT = 'The game server took too long to answer. Try again in a moment.';
const DROPPED = 'The connection to the game server was lost.';
const GARBLED = 'The game server sent something this version of the game does not understand.';

/**
 * Joins a room on the game server. Resolves once the server has let us in and sent the first
 * picture of the world; rejects with a message fit to show the player. After that,
 * `onDisconnect` reports any loss of the connection that was not asked for.
 */
export function connectToRoom(
  name: string,
  room: RoomRequest,
  onDisconnect: (message: string) => void,
): Promise<RemoteConnection> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(serverUrl());
    let info: RoomInfo | null = null;
    let selfId: string | null = null;
    let feed: RemoteFeed | null = null;

    const fail = (message: string): void => {
      window.clearTimeout(timeout);
      socket.close();
      if (!feed) {
        reject(new Error(message));
        return;
      }
      if (!feed.isOpen) return;
      feed.isOpen = false;
      onDisconnect(message);
    };
    const timeout = window.setTimeout(() => {
      if (!feed) fail(TIMED_OUT);
    }, CONNECT_TIMEOUT_MILLISECONDS);

    socket.addEventListener('open', () => {
      send(socket, { type: 'join', name, room });
    });
    socket.addEventListener('error', () => {
      if (!feed) fail(UNREACHABLE);
    });
    socket.addEventListener('close', () => {
      if (feed?.isOpen) fail(DROPPED);
      else if (!feed) fail(UNREACHABLE);
    });
    socket.addEventListener('message', (event) => {
      const message = parse(event.data);
      if (!message) {
        fail(GARBLED);
        return;
      }
      if (message.type === 'rejected') fail(REJECTIONS[message.reason]);
      if (message.type === 'welcome') {
        selfId = message.selfId;
        info = { code: message.roomCode, isPrivate: message.isPrivate };
      }
      if (message.type !== 'state') return;

      if (feed) {
        feed.receive(message.snapshot, message.events);
      } else if (info && selfId !== null) {
        window.clearTimeout(timeout);
        feed = new RemoteFeed(socket, selfId, message.snapshot, message.events);
        resolve({ feed, room: info });
      }
    });
  });
}

/** The game server shares this page's address, so no server address is ever configured. */
function serverUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${window.location.host}/ws`;
}

function send(socket: WebSocket, message: ClientMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function parse(data: unknown) {
  if (typeof data !== 'string') return null;
  try {
    const parsed = serverMessage.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A session running on the server. Draws a short moment behind it, between two snapshots. */
class RemoteFeed implements WorldFeed {
  isOpen = true;
  private events: SessionEvent[];
  private arrivedAt = performance.now();
  private interval = EXPECTED_SNAPSHOT_INTERVAL_MILLISECONDS;
  private lastSent: DriveControls | null = null;
  private lastSentAt = 0;

  constructor(
    private readonly socket: WebSocket,
    readonly selfId: string,
    private snapshot: WorldSnapshot,
    events: readonly SessionEvent[],
  ) {
    this.events = [...events];
  }

  receive(snapshot: WorldSnapshot, events: readonly SessionEvent[]): void {
    const now = performance.now();
    // Smoothed, so one late packet does not make the whole world stutter.
    this.interval = this.interval * 0.8 + clamp(now - this.arrivedAt, 10, 250) * 0.2;
    this.arrivedAt = now;
    this.snapshot = snapshot;
    this.events.push(...events);
  }

  tick(controls: DriveControls): void {
    const now = performance.now();
    const sinceLastSend = now - this.lastSentAt;
    if (sinceLastSend < MIN_CONTROLS_INTERVAL_MILLISECONDS) return;
    if (!this.hasChanged(controls) && sinceLastSend < CONTROLS_REFRESH_MILLISECONDS) return;

    this.lastSent = controls;
    this.lastSentAt = now;
    send(this.socket, { type: 'controls', ...controls });
  }

  latest(): WorldSnapshot {
    return this.snapshot;
  }

  displayBlend(): number {
    return clamp((performance.now() - this.arrivedAt) / this.interval, 0, 1);
  }

  drainEvents(): SessionEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  requestSpawn(kind: VehicleKind): void {
    send(this.socket, { type: 'spawn', vehicle: kind });
  }

  sendEmote(emoteIndex: number): void {
    send(this.socket, { type: 'emote', emoteIndex });
  }

  close(): void {
    this.isOpen = false;
    this.socket.close();
  }

  private hasChanged(controls: DriveControls): boolean {
    const last = this.lastSent;
    return (
      !last ||
      last.throttle !== controls.throttle ||
      last.boost !== controls.boost ||
      last.handbrake !== controls.handbrake ||
      Math.abs(last.steer - controls.steer) > STEER_RESEND_THRESHOLD
    );
  }
}
