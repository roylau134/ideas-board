import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Card } from '../../shared/types.js';
import { getDataFilePath, store } from '../store.js';

import { activeRuns } from './state.js';
import type { AgentRunSpec, RunnerMeta } from './types.js';

export const RUNNER_SCRIPT_PATH = fileURLToPath(
  new URL('../agent-runner.mjs', import.meta.url),
);

export function getRunsDir(): string {
  return (
    process.env.IDEAS_BOARD_RUNS_DIR ||
    path.join(path.dirname(getDataFilePath()), '.ideas-board-runs')
  );
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function removeRunDirSafe(runDir: string): void {
  try {
    fs.rmSync(runDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
}

export function isProcessAlive(pid: number | null | undefined): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

export function signalProcessGroupOrPid(
  pid: number,
  signal: NodeJS.Signals,
): void {
  if (process.platform !== 'win32') {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // Fall through to direct pid signal if process group no longer exists.
    }
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Process may have already exited.
  }
}

export function createRunId(cardId: string): string {
  const safeCardId = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return `run_${safeCardId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function findPersistedSpecForCard(
  card: Card,
): { runDir: string; spec: AgentRunSpec } | null {
  const runsDir = getRunsDir();
  if (!fs.existsSync(runsDir)) return null;

  const runId = card.agentProgress?.runId;
  if (runId) {
    const directDir = path.join(runsDir, runId);
    const directSpec = readJsonSafe<AgentRunSpec>(
      path.join(directDir, 'spec.json'),
    );
    if (directSpec && directSpec.cardId === card.id) {
      return { runDir: directDir, spec: directSpec };
    }
  }

  let best: { runDir: string; spec: AgentRunSpec; startedMs: number } | null =
    null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidateDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(
      path.join(candidateDir, 'spec.json'),
    );
    if (!spec || spec.cardId !== card.id) continue;
    const startedMs = Date.parse(spec.startedAt) || 0;
    if (!best || startedMs > best.startedMs) {
      best = { runDir: candidateDir, spec, startedMs };
    }
  }

  return best ? { runDir: best.runDir, spec: best.spec } : null;
}

export function cleanupOrphanedRunDirs(): void {
  const runsDir = getRunsDir();
  if (!fs.existsSync(runsDir)) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const runDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(path.join(runDir, 'spec.json'));
    if (!spec) {
      removeRunDirSafe(runDir);
      continue;
    }
    if (activeRuns.get(spec.cardId)?.runId === spec.runId) {
      continue;
    }
    const card = store.getCard(spec.cardId);
    if (card && card.agentStatus === 'running') {
      continue;
    }
    const runnerMeta = readJsonSafe<RunnerMeta>(
      path.join(runDir, 'runner.json'),
    );
    const alive =
      isProcessAlive(runnerMeta?.runnerPid) ||
      isProcessAlive(runnerMeta?.childPid);
    if (!alive) {
      removeRunDirSafe(runDir);
    }
  }
}
