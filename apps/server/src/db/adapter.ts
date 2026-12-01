import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ServerDbAdapter {
  readonly engine: 'sqlite' | 'postgres';
  init(): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Embedded SQLite adapter powered by Node 24's built-in `node:sqlite`.
 * Enables zero-config local development and deterministic unit tests without
 * requiring a running PostgreSQL service.
 */
export class SqliteServerDb implements ServerDbAdapter {
  readonly engine = 'sqlite' as const;
  readonly sqlite: DatabaseSync;

  constructor(filename = ':memory:') {
    this.sqlite = new DatabaseSync(filename);
  }

  async init(): Promise<void> {
    const ddl = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    this.sqlite.exec(ddl);
  }

  async ping(): Promise<boolean> {
    const row = this.sqlite.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  async close(): Promise<void> {
    this.sqlite.close();
  }
}
