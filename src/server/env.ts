import { z } from 'zod';

const DEV_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

const schema = z.object({
  /**
   * The network address to listen on. The default accepts connections from this machine only;
   * set it to 0.0.0.0 to accept them from the network when deploying.
   */
  HOST: z.string().min(1).default('127.0.0.1'),
  /**
   * Set to "true" only when the server sits behind a reverse proxy you run, so that players are
   * told apart by the address the proxy reports rather than by the proxy's own.
   */
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** The port the game server listens on. */
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /**
   * Comma-separated web origins allowed to open game connections, for example
   * "https://carnage.example.com". Browsers on any other origin are refused.
   */
  ALLOWED_ORIGINS: z
    .string()
    .default(DEV_ORIGINS)
    .transform((list) =>
      list
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1)),
  /** A folder of built game files to serve alongside the game connections. Optional. */
  STATIC_DIR: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
});

export type ServerEnv = z.infer<typeof schema>;

/** Reads and checks the server's configuration once, at startup. Throws a readable error. */
export function loadEnv(source: NodeJS.ProcessEnv): ServerEnv {
  const parsed = schema.safeParse(source);
  if (parsed.success) return parsed.data;

  const problems = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`The game server's environment variables are not valid. ${problems}`);
}
