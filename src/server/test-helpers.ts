import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

export const getFreePort = (): Promise<number> => {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr !== 'string') {
        const { port } = addr;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Failed to obtain free port')));
      }
    });
    srv.on('error', reject);
  });
};

export const waitForCondition = async (
  predicate: () => boolean | Promise<boolean>,
  options?: {
    timeoutMs?: number;
    intervalMs?: number;
    description?: string;
  },
): Promise<void> => {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const intervalMs = options?.intervalMs ?? 50;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    options?.description
      ? `Timed out waiting for condition: ${options.description}`
      : 'Timed out waiting for condition',
  );
};

export const waitForServer = async (
  baseUrl: string,
  timeoutMs = 5000,
): Promise<void> => {
  await waitForCondition(
    async () => {
      try {
        const res = await fetch(`${baseUrl}/api/state`);
        return res.ok;
      } catch {
        return false;
      }
    },
    {
      timeoutMs,
      intervalMs: 50,
      description: `server at ${baseUrl} to become ready`,
    },
  );
};

export const stopChildGracefully = async (
  proc: ChildProcess | undefined,
): Promise<number | null> => {
  if (!proc) return null;
  if (proc.exitCode !== null) return proc.exitCode;
  return await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 3000);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    proc.kill('SIGTERM');
  });
};

export const startTestServer = async (options: {
  port: number;
  dataFile: string;
  syncIntervalMs?: number;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<ChildProcess> => {
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child = spawn(tsxBin, ['src/server/server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ...options.env,
      PORT: String(options.port),
      IDEAS_BOARD_DATA_FILE: options.dataFile,
      IDEAS_BOARD_SYNC_INTERVAL_MS: String(options.syncIntervalMs ?? 0),
    },
    stdio: 'pipe',
  });
  try {
    await waitForServer(`http://127.0.0.1:${options.port}`, options.timeoutMs);
  } catch (err) {
    await stopChildGracefully(child);
    throw err;
  }
  return child;
};
