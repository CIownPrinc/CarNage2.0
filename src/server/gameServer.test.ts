import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../net/protocol';
import { serverMessage } from '../net/protocol';
import type { GameServer } from './gameServer';
import { startGameServer } from './gameServer';

const ORIGIN = 'http://game.test';
const JOIN_PUBLIC: ClientMessage = { type: 'join', name: 'Ana', room: { kind: 'public' } };

describe('game server', () => {
  let server: GameServer;
  let clients: WebSocket[];

  function connect(origin: string | null = ORIGIN, path = '/ws'): WebSocket {
    const client = new WebSocket(`ws://127.0.0.1:${server.port}${path}`, {
      headers: origin === null ? {} : { origin },
    });
    clients.push(client);
    return client;
  }

  function opened(client: WebSocket): Promise<void> {
    return new Promise((resolve, reject) => {
      client.once('open', () => {
        resolve();
      });
      client.once('error', reject);
    });
  }

  function refused(client: WebSocket): Promise<boolean> {
    return new Promise((resolve) => {
      client.once('open', () => {
        resolve(false);
      });
      client.once('error', () => {
        resolve(true);
      });
    });
  }

  function closed(client: WebSocket): Promise<void> {
    return new Promise((resolve) => {
      client.once('close', () => {
        resolve();
      });
    });
  }

  /** Resolves with the first message of `type` the client receives. */
  function next<Type extends ServerMessage['type']>(client: WebSocket, type: Type) {
    return new Promise<Extract<ServerMessage, { type: Type }>>((resolve) => {
      const listener = (data: Buffer): void => {
        const message = serverMessage.parse(JSON.parse(data.toString()));
        if (message.type !== type) return;
        client.off('message', listener);
        resolve(message as Extract<ServerMessage, { type: Type }>);
      };
      client.on('message', listener);
    });
  }

  async function join(request: ClientMessage = JOIN_PUBLIC) {
    const client = connect();
    await opened(client);
    const welcome = next(client, 'welcome');
    client.send(JSON.stringify(request));
    return { client, welcome: await welcome };
  }

  beforeEach(async () => {
    clients = [];
    server = await startGameServer({
      host: '127.0.0.1',
      port: 0,
      trustProxy: false,
      allowedOrigins: [ORIGIN],
      logger: pino({ level: 'silent' }),
    });
  });

  afterEach(async () => {
    for (const client of clients) client.terminate();
    await server.close();
  });

  describe('who may connect', () => {
    it('accepts a page from an allowed origin', async () => {
      await expect(opened(connect())).resolves.toBeUndefined();
    });

    it('refuses a page from any other origin', async () => {
      expect(await refused(connect('http://evil.test'))).toBe(true);
    });

    it('refuses a connection that names no origin', async () => {
      expect(await refused(connect(null))).toBe(true);
    });

    it('refuses connections to any path but the game socket', async () => {
      expect(await refused(connect(ORIGIN, '/admin'))).toBe(true);
    });
  });

  describe('joining', () => {
    it('welcomes a player into a public room and starts sending the world', async () => {
      const { client, welcome } = await join();
      expect(welcome.isPrivate).toBe(false);

      const state = await next(client, 'state');
      const self = state.snapshot.contestants.find(
        (contestant) => contestant.id === welcome.selfId,
      );
      expect(self).toMatchObject({ name: 'Ana', isBot: false });
    });

    it('lets a friend into a private room by its code, and nobody without it', async () => {
      const host = await join({
        type: 'join',
        name: 'Host',
        room: { kind: 'create', withBots: false },
      });
      expect(host.welcome.isPrivate).toBe(true);

      const friend = await join({
        type: 'join',
        name: 'Friend',
        room: { kind: 'private', code: host.welcome.roomCode },
      });
      expect(friend.welcome.roomCode).toBe(host.welcome.roomCode);

      const stranger = connect();
      await opened(stranger);
      const rejection = next(stranger, 'rejected');
      stranger.send(
        JSON.stringify({
          type: 'join',
          name: 'Stranger',
          room: { kind: 'private', code: 'ZZZZZ' },
        }),
      );
      expect((await rejection).reason).toBe('roomNotFound');
    });

    it('rejects and disconnects a client whose first message is nonsense', async () => {
      const client = connect();
      await opened(client);
      const rejection = next(client, 'rejected');
      client.send('{"type":"join","name":"<script>","room":{"kind":"public"}}');

      expect((await rejection).reason).toBe('badRequest');
      await closed(client);
    });
  });

  describe('guessing room codes', () => {
    async function guessWrongCode(): Promise<void> {
      const client = connect();
      await opened(client);
      const rejection = next(client, 'rejected');
      client.send(
        JSON.stringify({ type: 'join', name: 'Guesser', room: { kind: 'private', code: 'ZZZZZ' } }),
      );
      await rejection;
      await closed(client);
    }

    it('locks an address out after a run of wrong codes', async () => {
      for (let attempt = 0; attempt < 8; attempt++) await guessWrongCode();
      expect(await refused(connect())).toBe(true);
    });

    it('does not lock anyone out for a few honest mistakes', async () => {
      for (let attempt = 0; attempt < 3; attempt++) await guessWrongCode();
      await expect(opened(connect())).resolves.toBeUndefined();
    });
  });

  describe('playing', () => {
    it('spawns a vehicle on request and reports it back', async () => {
      const { client, welcome } = await join({
        type: 'join',
        name: 'Ana',
        room: { kind: 'create', withBots: false },
      });
      client.send(JSON.stringify({ type: 'spawn', vehicle: 'beetle' }));

      let kind: string | undefined;
      while (kind === undefined) {
        const state = await next(client, 'state');
        kind = state.snapshot.contestants.find((contestant) => contestant.id === welcome.selfId)
          ?.vehicle?.kind;
      }
      expect(kind).toBe('beetle');
    });

    it('will not hand out a vehicle the player cannot afford', async () => {
      const { client, welcome } = await join({
        type: 'join',
        name: 'Ana',
        room: { kind: 'create', withBots: false },
      });
      client.send(JSON.stringify({ type: 'spawn', vehicle: 'tank' }));
      await next(client, 'state');
      const state = await next(client, 'state');

      const self = state.snapshot.contestants.find(
        (contestant) => contestant.id === welcome.selfId,
      );
      expect(self?.vehicle).toBeNull();
    });

    it('survives a few malformed messages from a seated player', async () => {
      const { client } = await join();
      client.send('not json');
      client.send(JSON.stringify({ type: 'controls', throttle: 99, steer: 0, boost: false }));
      await expect(next(client, 'state')).resolves.toBeDefined();
    });

    it('disconnects a client that floods it with messages', async () => {
      const { client } = await join();
      const controls = JSON.stringify({ type: 'controls', throttle: 1, steer: 0, boost: false });
      for (let count = 0; count < 400; count++) client.send(controls);
      await expect(closed(client)).resolves.toBeUndefined();
    });
  });
});
