import { getEnv, resetEnvCacheForTests, shouldRunWorkerInProcess } from './env';

const BASE: Record<string, string> = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/lingora',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

function withEnv(extra: Record<string, string>): void {
  for (const key of Object.keys(process.env)) {
    if (key in BASE || key in extra || key === 'REDIS_URL' || key === 'RUN_WORKER_IN_PROCESS' || key === 'DIRECT_URL') {
      delete process.env[key];
    }
  }
  Object.assign(process.env, BASE, extra);
  resetEnvCacheForTests();
}

describe('RUN_WORKER_IN_PROCESS flag', () => {
  afterEach(() => resetEnvCacheForTests());

  it('defaults off (paid/VPS split deployment)', () => {
    withEnv({ REDIS_URL: 'redis://localhost:6379' });
    expect(getEnv().RUN_WORKER_IN_PROCESS).toBe(false);
    expect(shouldRunWorkerInProcess()).toBe(false);
  });

  it('parses "true" and runs when Redis is present (free single-service)', () => {
    withEnv({ RUN_WORKER_IN_PROCESS: 'true', REDIS_URL: 'rediss://example.upstash.io:6379' });
    expect(getEnv().RUN_WORKER_IN_PROCESS).toBe(true);
    expect(shouldRunWorkerInProcess()).toBe(true);
  });

  it('guards gracefully: flag on but no Redis = do not start', () => {
    withEnv({ RUN_WORKER_IN_PROCESS: 'true' });
    expect(getEnv().RUN_WORKER_IN_PROCESS).toBe(true);
    expect(shouldRunWorkerInProcess()).toBe(false);
  });

  it('parses "false" and empty as off', () => {
    withEnv({ RUN_WORKER_IN_PROCESS: 'false', REDIS_URL: 'redis://localhost:6379' });
    expect(shouldRunWorkerInProcess()).toBe(false);
    withEnv({ RUN_WORKER_IN_PROCESS: '', REDIS_URL: 'redis://localhost:6379' });
    expect(shouldRunWorkerInProcess()).toBe(false);
  });

  it('DIRECT_URL is optional and defaults empty', () => {
    withEnv({});
    expect(getEnv().DIRECT_URL).toBe('');
    withEnv({ DIRECT_URL: 'postgresql://user:pass@direct.example/lingora' });
    expect(getEnv().DIRECT_URL).toContain('direct.example');
  });
});
