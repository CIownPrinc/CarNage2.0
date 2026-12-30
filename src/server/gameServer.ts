import type { IncomingMessage, Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { Logger } from 'pino';
import type { RawData, WebSocket } from 'ws';
import { WebSocketServer } from 'ws';
import type { ClientMessage, RejectionReason, ServerMessage } from '../net/protocol';
import { clientMessage } from '../net/protocol';
import { FIXED_TIMESTEP_SECONDS } from '../shared/simulationClock';
import { AttemptLimiter } from './attemptLimiter';
import type { Member, Room } from './roomDirectory';
import { RoomDirectory } from './roomDirectory';
import { serveStaticFiles } from './staticFiles';

export interface GameServerOptions {
  /** The network address to listen on, such as 127.0.0.1 or 0.0.0.0. */
  readonly host: string;
  /** Pass 0 to let the operating system choose a free port. */
  readonly port: number;
  /** Whether to believe a reverse proxy's report of each visitor's address. */
  readonly trustProxy: boolean;
  /** Web origins whose pages may connect. Browsers on any other origin are refused. */
  readonly allowedOrigins: readonly string[];
  /** A folder of built game files to serve over plain HTTP, if any. */
  readonly staticDir?: string | undefined;
  readonly logger: Logger;
}

export interface GameServer {
  readonly port: number;
  close(): Promise<void>;
}

/** Limits that bound what any one visitor, or all of them together, can cost the server. */
const MAX_ROOMS = 40;
const MAX_CONNECTIONS = 400;
const MAX_CONNECTIONS_PER_ADDRESS = 8;
const MAX_MESSAGE_BYTES = 512;
const MESSAGES_PER_SECOND = 60;
const MESSAGE_BURST = 120;
/** A connection that sends this many malformed messages is closed. */
const MAX_BAD_MESSAGES = 5;
const JOIN_DEADLINE_MILLISECONDS = 5000;
/** Wrong room codes allowed per address before it has to wait. Slows down code guessing. */
const MAX_WRONG_CODES = 8;
const WRONG_CODE_WINDOW_MILLISECONDS = 60_000;
const HEARTBEAT_MILLISECONDS = 15000;

const STEP_MILLISECONDS = FIXED_TIMESTEP_SECONDS * 1000;
/** After a stall the server skips ahead instead of simulating a long backlog. */
const MAX_STEPS_PER_TICK = 4;
/** One snapshot every third step: 20 a second. */
const STEPS_PER_BROADCAST = 3;

const POLICY_VIOLATION = 1008;
const WEB_SOCKET_PATH = '/ws';

interface Seat {
  readonly room: Room;
  readonly member: Member;
}

interface Connection {
  readonly socket: WebSocket;
  readonly address: string;
  seat: Seat | null;
  isAlive: boolean;
  messageAllowance: number;
  allowanceRefilledAt: number;
  badMessages: number;
}

/** Starts the authoritative game server: rooms, their simulation, and the players' connections. */
export function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const { logger } = options;
  const directory = new RoomDirectory({ maxRooms: MAX_ROOMS });
  const connections = new Set<Connection>();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const wrongCodes = new AttemptLimiter(MAX_WRONG_CODES, WRONG_CODE_WINDOW_MILLISECONDS);
  const addressOf = (request: IncomingMessage): string =>
    visitorAddress(request, options.trustProxy);

  const serveFile = options.staticDir ? serveStaticFiles(options.staticDir) : null;
  const http = createServer((request, response) => {
    if (serveFile) void serveFile(request, response);
    else response.writeHead(404).end();
  });

  http.on('upgrade', (request, socket, head) => {
    const refusal =
      refusalFor(request, options.allowedOrigins, connections, addressOf(request)) ??
      (wrongCodes.isBlocked(addressOf(request)) ? 'too many wrong room codes' : null);
    if (refusal) {
      logger.warn({ refusal, origin: request.headers.origin }, 'connection refused');
      refuse(socket, refusal);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      accept(webSocket, addressOf(request));
    });
  });

  function accept(socket: WebSocket, address: string): void {
    const connection: Connection = {
      socket,
      address,
      seat: null,
      isAlive: true,
      messageAllowance: MESSAGE_BURST,
      allowanceRefilledAt: Date.now(),
      badMessages: 0,
    };
    connections.add(connection);

    const joinDeadline = setTimeout(() => {
      if (!connection.seat) socket.close(POLICY_VIOLATION, 'No join request arrived in time.');
    }, JOIN_DEADLINE_MILLISECONDS);

    socket.on('pong', () => {
      connection.isAlive = true;
    });
    socket.on('message', (data) => {
      receive(connection, data);
    });
    socket.on('error', (error) => {
      logger.debug({ error: error.message }, 'socket error');
    });
    socket.on('close', () => {
      clearTimeout(joinDeadline);
      connections.delete(connection);
      if (!connection.seat) return;
      directory.leave(connection.seat.room, connection.seat.member.id);
      logger.info({ room: connection.seat.room.code, rooms: directory.roomCount }, 'player left');
    });
  }

  function receive(connection: Connection, data: RawData): void {
    if (!spendMessageAllowance(connection)) {
      logger.warn({ address: connection.address }, 'closed a connection for flooding');
      connection.socket.close(POLICY_VIOLATION, 'Too many messages.');
      return;
    }

    const message = parseClientMessage(data);
    if (!message) {
      connection.badMessages += 1;
      if (connection.seat && connection.badMessages < MAX_BAD_MESSAGES) return;
      reject(connection, 'badRequest');
      return;
    }
    if (connection.seat) act(connection.seat, message);
    else if (message.type === 'join') join(connection, message);
    // Anything other than a join from someone not yet in a room is ignored.
  }

  function join(connection: Connection, request: Extract<ClientMessage, { type: 'join' }>): void {
    const admission = directory.admit(request.room, request.name, (payload) => {
      if (connection.socket.readyState === connection.socket.OPEN) connection.socket.send(payload);
    });
    if (!admission.isAdmitted) {
      reject(connection, admission.reason);
      return;
    }

    connection.seat = { room: admission.room, member: admission.member };
    send(connection.socket, {
      type: 'welcome',
      selfId: admission.member.id,
      roomCode: admission.room.code,
      isPrivate: admission.room.isPrivate,
    });
    logger.info(
      { room: admission.room.code, players: admission.room.memberCount },
      'player joined',
    );
  }

  function reject(connection: Connection, reason: RejectionReason): void {
    logger.info({ reason }, 'request rejected');
    if (reason === 'roomNotFound') wrongCodes.recordFailure(connection.address);
    send(connection.socket, { type: 'rejected', reason });
    connection.socket.close(POLICY_VIOLATION, reason);
  }

  let stepsUntilBroadcast = STEPS_PER_BROADCAST;
  let lastTickAt = performance.now();
  let owedMilliseconds = 0;
  const ticker = setInterval(() => {
    const now = performance.now();
    owedMilliseconds = Math.min(
      owedMilliseconds + now - lastTickAt,
      STEP_MILLISECONDS * MAX_STEPS_PER_TICK,
    );
    lastTickAt = now;

    while (owedMilliseconds >= STEP_MILLISECONDS) {
      owedMilliseconds -= STEP_MILLISECONDS;
      directory.stepAll();
      stepsUntilBroadcast -= 1;
      if (stepsUntilBroadcast > 0) continue;
      stepsUntilBroadcast = STEPS_PER_BROADCAST;
      directory.broadcastAll();
    }
  }, STEP_MILLISECONDS);

  /** Drops connections whose other end has silently gone away. */
  const heartbeat = setInterval(() => {
    for (const connection of connections) {
      if (!connection.isAlive) {
        connection.socket.terminate();
        continue;
      }
      connection.isAlive = false;
      connection.socket.ping();
    }
    wrongCodes.prune();
  }, HEARTBEAT_MILLISECONDS);

  return new Promise((resolve) => {
    http.listen(options.port, options.host, () => {
      const { port } = http.address() as AddressInfo;
      logger.info({ port, origins: options.allowedOrigins }, 'game server listening');
      resolve({
        port,
        close: () => shutDown(http, sockets, [ticker, heartbeat]),
      });
    });
  });
}

/** Carries out a request from a player who is already in a room. */
function act(seat: Seat, message: ClientMessage): void {
  const { room, member } = seat;
  if (message.type === 'controls') {
    room.steer(member, {
      throttle: message.throttle,
      steer: message.steer,
      boost: message.boost,
      handbrake: message.handbrake,
    });
  }
  if (message.type === 'spawn') room.spawn(member, message.vehicle);
  if (message.type === 'emote') room.emote(member, message.emoteIndex);
  // A second join from someone already seated is ignored.
}

/** Why a connection attempt should be turned away, or null if it may proceed. */
function refusalFor(
  request: IncomingMessage,
  allowedOrigins: readonly string[],
  connections: ReadonlySet<Connection>,
  address: string,
): string | null {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path !== WEB_SOCKET_PATH) return 'unknown path';
  // Stops other websites from opening game connections out of their visitors' browsers.
  if (!allowedOrigins.includes(request.headers.origin ?? '')) return 'origin not allowed';
  if (connections.size >= MAX_CONNECTIONS) return 'server at capacity';

  const fromSameAddress = [...connections].filter(
    (connection) => connection.address === address,
  ).length;
  return fromSameAddress >= MAX_CONNECTIONS_PER_ADDRESS ? 'too many connections' : null;
}

function refuse(socket: Duplex, reason: string): void {
  socket.end(`HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n${reason}`);
}

/**
 * Who a connection is from. Behind a trusted reverse proxy that is the last address in the
 * X-Forwarded-For header, which the proxy itself appended; earlier entries are whatever the
 * visitor chose to send and are not believed.
 */
function visitorAddress(request: IncomingMessage, trustProxy: boolean): string {
  const forwarded = request.headers['x-forwarded-for'];
  const chain = (Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? '')).split(',');
  const reported = chain.at(-1)?.trim();
  if (trustProxy && reported) return reported;
  return request.socket.remoteAddress ?? 'unknown';
}

/** A token bucket: a steady allowance per second with room for a short burst. */
function spendMessageAllowance(connection: Connection): boolean {
  const now = Date.now();
  const refill = ((now - connection.allowanceRefilledAt) / 1000) * MESSAGES_PER_SECOND;
  connection.messageAllowance = Math.min(MESSAGE_BURST, connection.messageAllowance + refill);
  connection.allowanceRefilledAt = now;
  if (connection.messageAllowance < 1) return false;
  connection.messageAllowance -= 1;
  return true;
}

function parseClientMessage(data: RawData): ClientMessage | null {
  try {
    const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
    const text = bytes.toString('utf8');
    const parsed = clientMessage.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function shutDown(
  http: Server,
  sockets: WebSocketServer,
  timers: readonly NodeJS.Timeout[],
): Promise<void> {
  for (const timer of timers) clearInterval(timer);
  for (const socket of sockets.clients) socket.terminate();
  return new Promise((resolve) => {
    sockets.close(() => {
      http.close(() => {
        resolve();
      });
    });
  });
}
