import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

import {
  extractMergedPrNumbersFromGitLog,
  parseGithubRemoteUrl,
  parseRemotePrItem,
} from './parsers/parsers.js';
import type { RemotePrInfo } from './types.js';

const execFileAsync = promisify(execFile);

const PR_JSON_FIELDS =
  'number,state,isDraft,url,headRefName,mergeable,mergeStateStatus,reviewDecision,mergedAt';

export const detectLocalGithubRepo = async (
  repoPath: string,
): Promise<string | null> => {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) return null;
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', trimmed, 'remote', 'get-url', 'origin'],
      {
        timeout: 3000,
      },
    );
    return parseGithubRemoteUrl(stdout);
  } catch {
    return null;
  }
};

export const detectLocalGithubRepoSync = (repoPath: string): string | null => {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) return null;
  try {
    const stdout = execFileSync(
      'git',
      ['-C', trimmed, 'remote', 'get-url', 'origin'],
      {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return parseGithubRemoteUrl(stdout);
  } catch {
    return null;
  }
};

export const fetchLocalMergedPrNumbers = async (
  repoPath: string,
): Promise<Set<number>> => {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) return new Set();

  const candidateRefs = [
    'origin/main',
    'main',
    'origin/master',
    'master',
    'HEAD',
  ];
  const found = await candidateRefs.reduce<Promise<Set<number> | null>>(
    async (prevPromise, ref) => {
      const prev = await prevPromise;
      if (prev) return prev;
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['-C', trimmed, 'log', ref, '-n', '300', '--format=%s%n%b'],
          { timeout: 4000 },
        );
        return extractMergedPrNumbersFromGitLog(stdout);
      } catch {
        // Try next candidate ref.
        return null;
      }
    },
    Promise.resolve(null),
  );
  return found ?? new Set();
};

export const fetchMergedPrNumbers = async (
  ownerRepo: string,
): Promise<Set<number>> => {
  const { stdout } = await execFileAsync(
    'gh',
    [
      'pr',
      'list',
      '--repo',
      ownerRepo,
      '--state',
      'merged',
      '--limit',
      '100',
      '--json',
      'number',
    ],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as Array<{ number?: unknown }>;
  const numbers = new Set<number>();
  if (Array.isArray(items)) {
    items.forEach((item) => {
      if (typeof item?.number === 'number' && Number.isInteger(item.number)) {
        numbers.add(item.number);
      }
    });
  }
  return numbers;
};

export const fetchRepoPrStates = async (
  ownerRepo: string,
  trackedNumbers: number[] = [],
): Promise<Map<number, RemotePrInfo>> => {
  const { stdout } = await execFileAsync(
    'gh',
    [
      'pr',
      'list',
      '--repo',
      ownerRepo,
      '--state',
      'all',
      '--limit',
      '100',
      '--json',
      PR_JSON_FIELDS,
    ],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as unknown;
  const map = new Map<number, RemotePrInfo>();
  if (Array.isArray(items)) {
    items.forEach((item) => {
      const parsed = parseRemotePrItem(item);
      if (parsed) {
        map.set(parsed.number, parsed);
      }
    });
  }

  // Fetch tracked PRs directly via `gh pr view` when absent from the latest 100 list
  // or when GitHub returned unknown mergeability for an active (open/draft) PR.
  const numbersToInspect = Array.from(new Set(trackedNumbers)).filter((num) => {
    const existing = map.get(num);
    if (!existing) return true;
    return (
      (existing.state === 'open' || existing.state === 'draft') &&
      (!existing.mergeable || existing.mergeable === 'unknown')
    );
  });
  await numbersToInspect.reduce<Promise<void>>(async (prev, num) => {
    await prev;
    try {
      const { stdout: viewStdout } = await execFileAsync(
        'gh',
        [
          'pr',
          'view',
          String(num),
          '--repo',
          ownerRepo,
          '--json',
          PR_JSON_FIELDS,
        ],
        { timeout: 10000 },
      );
      const parsed = parseRemotePrItem(JSON.parse(viewStdout));
      if (parsed) {
        map.set(parsed.number, parsed);
      }
    } catch {
      // Ignore individual lookup errors for non-existent/inaccessible PR numbers.
    }
  }, Promise.resolve());

  return map;
};
