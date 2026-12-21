import { spawn } from 'node:child_process';
import type { Card } from '../src/types.js';
import { extractPrUrl, normalizePrUrl } from '../src/pr.js';

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (
  cmd: string,
  args: string[],
  cwd: string,
) => Promise<CommandResult>;

export interface GitSnapshot {
  isGitRepo: boolean;
  branch?: string;
  head?: string;
  defaultBranch?: string;
  baseRef?: string;
}

export type PrResolution =
  | { status: 'ready'; prUrl?: string; created?: boolean; message: string }
  | { status: 'error'; message: string };

const HEADLESS_DENIAL_PATTERN =
  /no output produced.*auto-denied|required the .* permission.*headless mode/i;

export function isHeadlessPermissionFailure(output: string): boolean {
  return HEADLESS_DENIAL_PATTERN.test(output);
}

export function defaultRunCommand(
  cmd: string,
  args: string[],
  cwd: string,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (result: CommandResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn(cmd, args, {
      cwd,
      shell: false,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      finish({ code: -1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      finish({ code: code ?? -1, stdout, stderr });
    });
  });
}

function summarizeError(result: CommandResult, fallback: string): string {
  const detail = (result.stderr || result.stdout).trim();
  if (!detail) return fallback;
  return detail.length > 500 ? `${detail.slice(0, 500)}...` : detail;
}

function buildPrBody(card: Card): string {
  return card.description.trim() || `Implements: ${card.title}`;
}

export async function getGitSnapshot(
  repoPath: string,
  runCmd: CommandRunner = defaultRunCommand,
): Promise<GitSnapshot> {
  const inside = await runCmd('git', ['rev-parse', '--is-inside-work-tree'], repoPath);
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') {
    return { isGitRepo: false };
  }

  const branchRes = await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoPath);
  const headRes = await runCmd('git', ['rev-parse', 'HEAD'], repoPath);

  const branch = branchRes.code === 0 ? branchRes.stdout.trim() : undefined;
  const head = headRes.code === 0 ? headRes.stdout.trim() : undefined;

  let defaultBranch: string | undefined;
  let baseRef: string | undefined;

  const originHead = await runCmd(
    'git',
    ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
    repoPath,
  );
  if (originHead.code === 0 && originHead.stdout.trim()) {
    const ref = originHead.stdout.trim();
    baseRef = ref;
    defaultBranch = ref.replace(/^origin\//, '');
  } else {
    for (const candidate of ['main', 'master']) {
      const check = await runCmd(
        'git',
        ['rev-parse', '--verify', `refs/heads/${candidate}`],
        repoPath,
      );
      if (check.code === 0) {
        defaultBranch = candidate;
        baseRef = candidate;
        break;
      }
    }
  }

  return { isGitRepo: true, branch, head, defaultBranch, baseRef };
}

async function findExistingPrUrl(
  repoPath: string,
  branch: string,
  runCmd: CommandRunner,
): Promise<string | undefined> {
  const res = await runCmd('gh', ['pr', 'view', branch, '--json', 'url', '-q', '.url'], repoPath);
  if (res.code !== 0) return undefined;
  return normalizePrUrl(res.stdout) ?? extractPrUrl(res.stdout);
}

async function isWorkingTreeDirty(
  repoPath: string,
  runCmd: CommandRunner,
): Promise<boolean> {
  const status = await runCmd('git', ['status', '--porcelain'], repoPath);
  return status.code === 0 && status.stdout.trim().length > 0;
}

export async function resolvePullRequest(options: {
  repoPath: string;
  card: Card;
  agentOutput: string;
  detectedPrUrl?: string;
  startSnapshot?: GitSnapshot;
  runCmd?: CommandRunner;
}): Promise<PrResolution> {
  const {
    repoPath,
    card,
    agentOutput,
    detectedPrUrl,
    startSnapshot,
    runCmd = defaultRunCommand,
  } = options;

  const prUrlFromOutput = normalizePrUrl(detectedPrUrl) ?? extractPrUrl(agentOutput);
  const endSnapshot = await getGitSnapshot(repoPath, runCmd);

  if (!endSnapshot.isGitRepo) {
    if (prUrlFromOutput) {
      return {
        status: 'ready',
        prUrl: prUrlFromOutput,
        message: `✅ Agent finished (exit 0). PR ready for review: ${prUrlFromOutput}`,
      };
    }
    if (isHeadlessPermissionFailure(agentOutput)) {
      return {
        status: 'error',
        message:
          '⚠️ Agent exited with code 0 without producing output or creating a PR (tool permission auto-denied in headless mode). Configure permissions and retry.',
      };
    }
    return {
      status: 'ready',
      prUrl: normalizePrUrl(card.prUrl),
      message: '✅ Agent finished (exit 0). Moved to **PR Review** for your review.',
    };
  }

  if (prUrlFromOutput) {
    return {
      status: 'ready',
      prUrl: prUrlFromOutput,
      message: `✅ Agent finished (exit 0). PR ready for review: ${prUrlFromOutput}`,
    };
  }

  const branch = endSnapshot.branch;
  const isFeatureBranch =
    Boolean(branch) && branch !== 'HEAD' && branch !== endSnapshot.defaultBranch;

  if (isFeatureBranch && branch) {
    const existingUrl = await findExistingPrUrl(repoPath, branch, runCmd);
    if (existingUrl) {
      return {
        status: 'ready',
        prUrl: existingUrl,
        message: `✅ Agent finished (exit 0). PR ready for review: ${existingUrl}`,
      };
    }
  }

  if (isHeadlessPermissionFailure(agentOutput)) {
    return {
      status: 'error',
      message:
        '⚠️ Agent exited with code 0 without producing output or creating a PR (tool permission auto-denied in headless mode). Configure permissions and retry.',
    };
  }

  const existingCardPr = normalizePrUrl(card.prUrl);
  if (existingCardPr) {
    return {
      status: 'ready',
      prUrl: existingCardPr,
      message: `✅ Agent finished (exit 0). Updated PR ready for review: ${existingCardPr}`,
    };
  }

  if (isFeatureBranch && branch) {
    const compareRef = endSnapshot.baseRef ?? startSnapshot?.head;
    let commitsAhead = 0;

    if (compareRef) {
      const aheadRes = await runCmd(
        'git',
        ['rev-list', '--count', `${compareRef}..HEAD`],
        repoPath,
      );
      if (aheadRes.code === 0) {
        commitsAhead = Number.parseInt(aheadRes.stdout.trim(), 10) || 0;
      }
    }

    if (commitsAhead > 0) {
      const pushRes = await runCmd('git', ['push', '-u', 'origin', branch], repoPath);
      if (pushRes.code !== 0) {
        return {
          status: 'error',
          message: `⚠️ Agent committed changes on \`${branch}\`, but failed to push to origin: ${summarizeError(pushRes, `git push exited with code ${pushRes.code}`)}`,
        };
      }

      const prArgs = [
        'pr',
        'create',
        '--title',
        card.title,
        '--body',
        buildPrBody(card),
        '--head',
        branch,
      ];
      if (endSnapshot.defaultBranch) {
        prArgs.push('--base', endSnapshot.defaultBranch);
      }

      const createRes = await runCmd('gh', prArgs, repoPath);
      const createdUrl =
        extractPrUrl(`${createRes.stdout}\n${createRes.stderr}`) ??
        (createRes.code === 0 ? await findExistingPrUrl(repoPath, branch, runCmd) : undefined);

      if (createdUrl) {
        return {
          status: 'ready',
          prUrl: createdUrl,
          created: true,
          message: `✅ Agent finished (exit 0). Automatically opened PR: ${createdUrl}`,
        };
      }

      return {
        status: 'error',
        message: `⚠️ Agent pushed branch \`${branch}\`, but failed to create a PR: ${summarizeError(createRes, `gh pr create exited with code ${createRes.code}`)}`,
      };
    }

    if (await isWorkingTreeDirty(repoPath, runCmd)) {
      return {
        status: 'error',
        message: `⚠️ Agent left uncommitted changes on \`${branch}\` without opening a PR.`,
      };
    }
  }

  if (
    startSnapshot?.isGitRepo &&
    branch &&
    branch === endSnapshot.defaultBranch &&
    startSnapshot.head &&
    endSnapshot.head &&
    startSnapshot.head !== endSnapshot.head
  ) {
    return {
      status: 'error',
      message: `⚠️ Agent committed directly on \`${branch}\` instead of a feature branch, so no PR could be created.`,
    };
  }

  if (await isWorkingTreeDirty(repoPath, runCmd)) {
    return {
      status: 'error',
      message: '⚠️ Agent left uncommitted changes without creating a branch or PR.',
    };
  }

  return {
    status: 'error',
    message: '⚠️ Agent exited with code 0, but no PR was created or found.',
  };
}
