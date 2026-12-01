import { describe, expect, it } from 'vitest';
import { buildServer } from './app.ts';

describe('@meo/server Phase 1A scaffold', () => {
  it('initializes embedded SQLite schema and responds to GET /health', async () => {
    const { app } = await buildServer({ logger: false });
    try {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.ok).toBe(true);
      expect(body.dbEngine).toBe('sqlite');
      expect(body.phase).toBe('1C');
    } finally {
      await app.close();
    }
  });
});
