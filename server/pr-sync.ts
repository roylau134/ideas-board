import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Card } from '../src/types.js';
import { store as defaultStore } from './store.js';

const execFileAsync = promisify(execFile);

const GITHUB_PR_URL_RE = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i;
const EXPLICIT_PR_URL_RE = /PR_URL:\s*(https?:\/\/github\.com\/[^\s)\]>'"]+)/gi;

export interface ParsedGithubPr {
  owner: string;
  repo: string;
  number: number;
  canonicalUrl: string;
}

export interface SyncResult {
  checkedRepos: number;
  mergedCardIds: string[];
  updatedPrUrlCardIds: string[];
  errors: Array<{ repo: string; message: string }>;
}

export interface SyncOptions {
  store?: typeof defaultStore;
  fetchMerged?: (ownerRepo: string) => Promise<Set<number>>;
  onBeforeMarkDone?: (cardId: string, pr: ParsedGithubPr) => void;
}

export function parseGithubPrUrl(rawUrl: string): ParsedGithubPr | null {
  const match = rawUrl.match(GITHUB_PR_URL_RE);
  if (!match) return null;
  const [, owner, repo, numStr] = match;
  const number = Number(numStr);
  if (!Number.isInteger(number) || number <= 0) return null;
  return {
    owner,
    repo,
    number,
    canonicalUrl: `https://github.com/${owner}/${repo}/pull/${number}`,
  };
}

export function extractPrUrl(card: Card): string | undefined {
  if (card.prUrl) {
    const parsed = parseGithubPrUrl(card.prUrl);
    if (parsed) return parsed.canonicalUrl;
  }

  for (let i = card.comments.length - 1; i >= 0; i--) {
    const matches = Array.from(card.comments[i].text.matchAll(EXPLICIT_PR_URL_RE));
    for (let j = matches.length - 1; j >= 0; j--) {
      const parsed = parseGithubPrUrl(matches[j][1]);
      if (parsed) return parsed.canonicalUrl;
    }
  }

  for (let i = card.comments.length - 1; i >= 0; i--) {
    if (card.comments[i].author !== 'agent') continue;
    const parsed = parseGithubPrUrl(card.comments[i].text);
    if (parsed) return parsed.canonicalUrl;
  }

  return undefined;
}

export async function fetchMergedPrNumbers(ownerRepo: string): Promise<Set<number>> {
  const { stdout } = await execFileAsync(
    'gh',
    ['pr', 'list', '--repo', ownerRepo, '--state', 'merged', '--limit', '100', '--json', 'number'],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as Array<{ number?: unknown }>;
  const numbers = new Set<number>();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (typeof item?.number === 'number' && Number.isInteger(item.number)) {
        numbers.add(item.number);
      }
    }
  }
  return numbers;
}

let syncInFlight: Promise<SyncResult> | null = null;

async function runSyncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  const targetStore = options?.store ?? defaultStore;
  const fetchMerged = options?.fetchMerged ?? fetchMergedPrNumbers;
  const result: SyncResult = {
    checkedRepos: 0,
    mergedCardIds: [],
    updatedPrUrlCardIds: [],
    errors: [],
  };

  const byRepo = new Map<string, Array<{ cardId: string; pr: ParsedGithubPr }>>();

  for (const card of targetStore.getState().cards) {
    if (card.column === 'done') continue;
    const url = extractPrUrl(card);
    if (!url) continue;
    const pr = parseGithubPrUrl(url);
    if (!pr) continue;

    if (card.prUrl !== pr.canonicalUrl) {
      targetStore.updateCard(card.id, { prUrl: pr.canonicalUrl });
      result.updatedPrUrlCardIds.push(card.id);
    }

    const ownerRepo = `${pr.owner}/${pr.repo}`;
    const list = byRepo.get(ownerRepo) ?? [];
    list.push({ cardId: card.id, pr });
    byRepo.set(ownerRepo, list);
  }

  for (const [ownerRepo, entries] of byRepo) {
    result.checkedRepos += 1;
    let mergedNumbers: Set<number>;
    try {
      mergedNumbers = await fetchMerged(ownerRepo);
    } catch (err) {
      result.errors.push({
        repo: ownerRepo,
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    for (const { cardId, pr } of entries) {
      if (!mergedNumbers.has(pr.number)) continue;
      const latest = targetStore.getCard(cardId);
      if (!latest || latest.column === 'done') continue;

      options?.onBeforeMarkDone?.(cardId, pr);
      targetStore.updateCard(cardId, {
        column: 'done',
        agentStatus: 'idle',
        prUrl: pr.canonicalUrl,
      });
      targetStore.addComment(
        cardId,
        'agent',
        `✅ PR #${pr.number} is merged (${pr.canonicalUrl}). Auto-moved to **Done**.`,
      );
      result.mergedCardIds.push(cardId);
    }
  }

  return result;
}

export function syncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  const run = runSyncMergedPrs(options).finally(() => {
    if (syncInFlight === run) {
      syncInFlight = null;
    }
  });
  syncInFlight = run;
  return run;
}
