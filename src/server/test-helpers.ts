import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

export function getFreePort(): Promise<number> {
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
}

export async function waitForServer(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/state`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Server failed to start in time');
}

export async function stopChildGracefully(
  proc: ChildProcess | undefined,
): Promise<number | null> {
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
}

export async function startTestServer(options: {
  port: number;
  dataFile: string;
  syncIntervalMs?: number;
}): Promise<ChildProcess> {
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child = spawn(tsxBin, ['src/server/server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(options.port),
      IDEAS_BOARD_DATA_FILE: options.dataFile,
      IDEAS_BOARD_SYNC_INTERVAL_MS: String(options.syncIntervalMs ?? 0),
    },
    stdio: 'pipe',
  });
  await waitForServer(`http://127.0.0.1:${options.port}`);
  return child;
}
