import Fastify, { type FastifyInstance } from 'fastify';
import { SqliteServerDb, type ServerDbAdapter } from './db/adapter.ts';

export interface BuildServerOptions {
  db?: ServerDbAdapter;
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<{
  app: FastifyInstance;
  db: ServerDbAdapter;
}> {
  const db = options.db ?? new SqliteServerDb(process.env.SQLITE_PATH || ':memory:');
  await db.init();

  const app = Fastify({ logger: options.logger ?? false });

  app.get('/health', async () => {
    const dbOk = await db.ping();
    return {
      ok: dbOk,
      service: 'meo-cafe-pos-server',
      phase: '1A',
      dbEngine: db.engine,
      timestamp: new Date().toISOString(),
    };
  });

  app.addHook('onClose', async () => {
    await db.close();
  });

  return { app, db };
}
