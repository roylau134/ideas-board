import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const runDir = process.argv[2];
if (!runDir) {
  process.exit(1);
}

// Detached runner must survive parent server reloads / terminal hangups.
process.on('SIGHUP', () => {});
process.on('SIGINT', () => {});

const specFile = path.join(runDir, 'spec.json');
const runnerFile = path.join(runDir, 'runner.json');
const outputFile = path.join(runDir, 'output.ndjson');
const stopFile = path.join(runDir, 'stop.json');
const exitFile = path.join(runDir, 'exit.json');

const writeJsonAtomic = (filePath, data) => {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

const readJsonSafe = (filePath) => {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

const spec = readJsonSafe(specFile);
if (!spec || typeof spec.cmd !== 'string' || !Array.isArray(spec.args)) {
  writeJsonAtomic(exitFile, {
    code: null,
    signal: null,
    spawnError: 'Invalid agent runner specification',
    finishedAt: new Date().toISOString(),
  });
  process.exit(0);
}

let outputFd = fs.openSync(outputFile, 'a');

const closeOutputFd = () => {
  if (outputFd !== null) {
    try {
      fs.closeSync(outputFd);
    } catch {
      // Ignore already-closed fd.
    }
    outputFd = null;
  }
}

const appendOutput = (source, chunk) => {
  if (outputFd === null || !chunk || chunk.length === 0) return;
  const line = `${JSON.stringify({ s: source, t: Date.now(), d: chunk.toString('base64') })}\n`;
  try {
    fs.writeSync(outputFd, line);
  } catch {
    // Ignore write errors if runDir was cleaned up.
  }
}

const finalizeAndExit = (payload) => {
  closeOutputFd();
  try {
    writeJsonAtomic(exitFile, {
      ...payload,
      finishedAt: new Date().toISOString(),
    });
  } catch {
    // Run directory may have been deleted if card was removed.
  }
  process.exit(0);
}

// Check if a stop was already requested before spawning the agent CLI.
if (fs.existsSync(stopFile)) {
  finalizeAndExit({
    code: null,
    signal: 'SIGTERM',
    spawnError: null,
    stoppedBeforeSpawn: true,
  });
}

writeJsonAtomic(runnerFile, {
  runId: spec.runId,
  runnerPid: process.pid,
  childPid: null,
  startedAt: spec.startedAt,
});

let child;
try {
  child = spawn(spec.cmd, spec.args, {
    cwd: spec.cwd,
    shell: false,
    env: process.env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  finalizeAndExit({
    code: null,
    signal: null,
    spawnError: err instanceof Error ? err.message : String(err),
  });
}

writeJsonAtomic(runnerFile, {
  runId: spec.runId,
  runnerPid: process.pid,
  childPid: child.pid ?? null,
  startedAt: spec.startedAt,
});

const signalChild = (signal) => {
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall through to direct child.kill if process group no longer exists.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Child may have already exited.
  }
}

let finished = false;
let stopInitiated = false;
let forceKillTimer = null;
let stopPollTimer = null;

const handleStopFileIfPresent = () => {
  if (finished || stopInitiated) return;
  if (!fs.existsSync(stopFile)) return;
  stopInitiated = true;
  const stopSpec = readJsonSafe(stopFile);
  const forceKillAfterMs =
    typeof stopSpec?.forceKillAfterMs === 'number' && stopSpec.forceKillAfterMs >= 0
      ? stopSpec.forceKillAfterMs
      : 2000;

  signalChild('SIGTERM');
  forceKillTimer = setTimeout(() => {
    forceKillTimer = null;
    if (!finished) {
      signalChild('SIGKILL');
    }
  }, forceKillAfterMs);
  forceKillTimer.unref();
}

// Allow stopAgentForCard to nudge us immediately when stop.json is written.
if (process.platform !== 'win32') {
  process.on('SIGUSR2', () => {
    handleStopFileIfPresent();
  });
}

// Check immediately in case stop.json arrived during spawn, then poll lightly.
handleStopFileIfPresent();
stopPollTimer = setInterval(handleStopFileIfPresent, 40);
stopPollTimer.unref();

child.stdout?.on('data', (chunk) => appendOutput('o', chunk));
child.stderr?.on('data', (chunk) => appendOutput('e', chunk));

const cleanupTimers = () => {
  if (stopPollTimer) {
    clearInterval(stopPollTimer);
    stopPollTimer = null;
  }
  if (forceKillTimer) {
    clearTimeout(forceKillTimer);
    forceKillTimer = null;
  }
}

child.on('error', (err) => {
  if (finished) return;
  finished = true;
  cleanupTimers();
  finalizeAndExit({
    code: null,
    signal: null,
    spawnError: err instanceof Error ? err.message : String(err),
  });
});

child.on('close', (code, signal) => {
  if (finished) return;
  finished = true;
  cleanupTimers();
  finalizeAndExit({
    code: typeof code === 'number' ? code : null,
    signal: typeof signal === 'string' ? signal : null,
    spawnError: null,
  });
});
