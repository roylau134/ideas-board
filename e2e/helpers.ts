import { execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from '../src/server/test-helpers.js';

export interface MockGithubPr {
  number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft?: boolean;
  url?: string;
  headRefName?: string;
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus?: 'CLEAN' | 'DIRTY' | 'BLOCKED' | 'UNKNOWN';
  reviewDecision?: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | '';
  mergedAt?: string | null;
}

export interface IsolatedE2eServer {
  baseUrl: string;
  port: number;
  tempDir: string;
  repoDir: string;
  dataFile: string;
  ghStateFile: string;
  setMockPrs: (prs: MockGithubPr[]) => void;
  writeStubAgent: (scriptBody: string, filename?: string) => string;
  restart: (overrideEnv?: NodeJS.ProcessEnv) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Creates a deterministic stub agent script that:
 * - Emits realistic `stream-json` init/tool_use/result events
 * - When prompted to draft a plan (`do NOT modify any files`), outputs `PLAN_START`..`PLAN_END`
 *   with Markdown + Mermaid content
 * - When implementing, emits `stream-json` progress and outputs `PR_URL: <prUrl>`
 */
export const buildDefaultStubAgentScript = (options?: {
  prUrl?: string;
  delayMs?: number;
}): string => {
  const prUrl = options?.prUrl ?? 'https://github.com/acme/demo/pull/42';
  const delayMs = options?.delayMs ?? 250;
  return `const args = process.argv.slice(2);
const prompt = args[args.length - 1] ?? '';
const isPlan = prompt.includes('do NOT modify any files');
console.log(JSON.stringify({ type: 'init', model: 'e2e-stub-model' }));

setTimeout(() => {
  if (isPlan) {
    console.log(JSON.stringify({
      type: 'tool_use',
      tool_name: 'read_file',
      parameters: { Path: 'src/app/App.tsx' },
    }));
    const planText = [
      'PLAN_START',
      '## Approach',
      '1. Inspect board state and components',
      '2. **Implement feature cleanly** with tests',
      '',
      '## Flow',
      '\`\`\`mermaid',
      'flowchart LR',
      '  Triage --> TODO',
      '  TODO --> PlanReview[Plan Review]',
      '  PlanReview --> Done',
      '\`\`\`',
      'PLAN_END',
    ].join('\\n');
    console.log(JSON.stringify({ type: 'result', status: 'success', result: planText }));
  } else {
    console.log(JSON.stringify({
      type: 'tool_use',
      tool_name: 'run_command',
      parameters: { CommandLine: 'pnpm test' },
    }));
    setTimeout(() => {
      console.log(JSON.stringify({
        type: 'result',
        status: 'success',
        result: 'Implemented feature and opened PR.\\nPR_URL: ${prUrl}',
      }));
      process.exit(0);
    }, ${delayMs});
    return;
  }
  process.exit(0);
}, ${delayMs});
`;
};

const createMockGhExecutable = (
  mockBinDir: string,
  ghStateFile: string,
): void => {
  const ghPath = path.join(mockBinDir, 'gh');
  const script = `#!${process.execPath}
import fs from 'node:fs';

const args = process.argv.slice(2);
const stateFile = ${JSON.stringify(ghStateFile)};
const raw = fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : '[]';
const prs = JSON.parse(raw);

if (args[0] === 'pr' && args[1] === 'list') {
  const stateIdx = args.indexOf('--state');
  const stateFilter = stateIdx >= 0 ? args[stateIdx + 1] : 'all';
  const filtered = stateFilter === 'all'
    ? prs
    : prs.filter((p) => String(p.state).toLowerCase() === String(stateFilter).toLowerCase());
  console.log(JSON.stringify(filtered));
  process.exit(0);
}

if (args[0] === 'pr' && args[1] === 'view') {
  const num = Number(args[2]);
  const found = prs.find((p) => p.number === num);
  if (!found) {
    console.error('PR not found');
    process.exit(1);
  }
  console.log(JSON.stringify(found));
  process.exit(0);
}

console.error('Unsupported mock gh command:', args.join(' '));
process.exit(1);
`;
  fs.writeFileSync(ghPath, script, { encoding: 'utf8', mode: 0o755 });
};

const initTempGitRepo = (
  repoDir: string,
  remoteUrl = 'https://github.com/acme/demo.git',
): void => {
  fs.mkdirSync(repoDir, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: repoDir });
  execFileSync('git', ['remote', 'add', 'origin', remoteUrl], { cwd: repoDir });
};

export const startIsolatedE2eServer = async (options?: {
  prefix?: string;
  initialState?: Record<string, unknown>;
  remoteUrl?: string;
  initGitRepo?: boolean;
  mockGh?: boolean;
  syncIntervalMs?: number;
  extraEnv?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<IsolatedE2eServer> => {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), options?.prefix ?? 'ideas-board-e2e-'),
  );
  const repoDir = path.join(tempDir, 'repo');
  const mockBinDir = path.join(tempDir, 'bin');
  const dataFile = path.join(tempDir, 'state.json');
  const ghStateFile = path.join(tempDir, 'gh-prs.json');

  const initGitRepo = options?.initGitRepo ?? true;
  const mockGh = options?.mockGh ?? true;

  if (initGitRepo) {
    initTempGitRepo(repoDir, options?.remoteUrl);
  }
  if (mockGh) {
    fs.mkdirSync(mockBinDir, { recursive: true });
    fs.writeFileSync(ghStateFile, '[]', 'utf8');
    createMockGhExecutable(mockBinDir, ghStateFile);
  }

  if (options?.initialState) {
    fs.writeFileSync(
      dataFile,
      JSON.stringify(options.initialState, null, 2),
      'utf8',
    );
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const buildEnv = (overrideEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
    const merged: NodeJS.ProcessEnv = {
      ...options?.extraEnv,
      ...overrideEnv,
    };
    const pathParts: string[] = [];
    if (merged.PATH) pathParts.push(merged.PATH);
    if (mockGh) pathParts.push(mockBinDir);
    if (process.env.PATH && !merged.PATH?.includes(process.env.PATH)) {
      pathParts.push(process.env.PATH);
    }
    if (pathParts.length > 0) {
      merged.PATH = pathParts.join(path.delimiter);
    }
    return merged;
  };

  let child: ChildProcess;
  try {
    child = await startTestServer({
      port,
      dataFile,
      syncIntervalMs: options?.syncIntervalMs ?? 0,
      env: buildEnv(),
      timeoutMs: options?.timeoutMs,
    });
  } catch (err) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw err;
  }

  return {
    baseUrl,
    port,
    tempDir,
    repoDir,
    dataFile,
    ghStateFile,
    setMockPrs(prs: MockGithubPr[]) {
      const normalized = prs.map((pr) => ({
        isDraft: false,
        url: `https://github.com/acme/demo/pull/${pr.number}`,
        headRefName: `feat/pr-${pr.number}`,
        mergeable: pr.state === 'OPEN' ? 'MERGEABLE' : 'UNKNOWN',
        mergeStateStatus: pr.state === 'OPEN' ? 'CLEAN' : 'UNKNOWN',
        reviewDecision: '',
        mergedAt: pr.state === 'MERGED' ? new Date().toISOString() : null,
        ...pr,
      }));
      fs.writeFileSync(
        ghStateFile,
        JSON.stringify(normalized, null, 2),
        'utf8',
      );
    },
    writeStubAgent(scriptBody: string, filename = 'stub-agent.mjs') {
      const scriptPath = path.join(tempDir, filename);
      fs.writeFileSync(scriptPath, scriptBody, 'utf8');
      return `${process.execPath} ${scriptPath}`;
    },
    async restart(overrideEnv?: NodeJS.ProcessEnv) {
      await stopChildGracefully(child);
      child = await startTestServer({
        port,
        dataFile,
        syncIntervalMs: options?.syncIntervalMs ?? 0,
        env: buildEnv(overrideEnv),
        timeoutMs: options?.timeoutMs,
      });
    },
    async close() {
      await stopChildGracefully(child);
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
};
