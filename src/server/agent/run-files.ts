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

export const getRunsDir = (): string => {
  return (
    process.env.IDEAS_BOARD_RUNS_DIR ||
    path.join(path.dirname(getDataFilePath()), '.ideas-board-runs')
  );
};

export const writeJsonAtomic = (filePath: string, data: unknown): void => {
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
};

export const readJsonSafe = <T>(filePath: string): T | null => {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
};

export const removeRunDirSafe = (runDir: string): void => {
  try {
    fs.rmSync(runDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
};

export const isProcessAlive = (pid: number | null | undefined): boolean => {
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
};

export const signalProcessGroupOrPid = (
  pid: number,
  signal: NodeJS.Signals,
): void => {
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
};

export const createRunId = (cardId: string): string => {
  const safeCardId = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return `run_${safeCardId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
};

export const findPersistedSpecForCard = (
  card: Card,
): { runDir: string; spec: AgentRunSpec } | null => {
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

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return null;
  }

  const best = entries.reduce<{
    runDir: string;
    spec: AgentRunSpec;
    startedMs: number;
  } | null>((currentBest, entry) => {
    if (!entry.isDirectory()) return currentBest;
    const candidateDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(
      path.join(candidateDir, 'spec.json'),
    );
    if (!spec || spec.cardId !== card.id) return currentBest;
    const startedMs = Date.parse(spec.startedAt) || 0;
    if (!currentBest || startedMs > currentBest.startedMs) {
      return { runDir: candidateDir, spec, startedMs };
    }
    return currentBest;
  }, null);

  return best ? { runDir: best.runDir, spec: best.spec } : null;
};

export const cleanupOrphanedRunDirs = (): void => {
  const runsDir = getRunsDir();
  if (!fs.existsSync(runsDir)) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return;
  }

  entries.forEach((entry) => {
    if (!entry.isDirectory()) return;
    const runDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(path.join(runDir, 'spec.json'));
    if (!spec) {
      removeRunDirSafe(runDir);
      return;
    }
    if (activeRuns.get(spec.cardId)?.runId === spec.runId) {
      return;
    }
    const card = store.getCard(spec.cardId);
    if (card && card.agentStatus === 'running') {
      return;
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
  });
};
