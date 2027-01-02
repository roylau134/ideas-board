import type { CliArgsResponse } from '../../shared/cli-args/cli-args';
import type {
  BoardState,
  Card,
  ColumnId,
  LocalModelsState,
  PickupToggleResponse,
  RepoConfig,
  SyncStatus,
} from '../../shared/types';

export const fetchBoardStateApi = async (): Promise<
  { ok: true; data: BoardState } | { ok: false; error: string }
> => {
  const res = await fetch('/api/state');
  if (!res.ok) {
    return { ok: false, error: `Server responded with ${res.status}` };
  }
  return { ok: true, data: (await res.json()) as BoardState };
};

export const syncBoardNowApi = async (): Promise<
  | { ok: true; state?: BoardState; syncStatus?: SyncStatus }
  | { ok: false; error: string }
> => {
  const res = await fetch('/api/sync', { method: 'POST' });
  if (!res.ok) {
    return { ok: false, error: `Sync failed (${res.status})` };
  }
  const payload = (await res.json()) as {
    state?: BoardState;
    syncStatus?: SyncStatus;
  };
  return { ok: true, ...payload };
};

export const setAutoPickupApi = async (
  paused: boolean,
): Promise<
  { ok: true; data: PickupToggleResponse } | { ok: false; error: string }
> => {
  const res = await fetch('/api/pickup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paused }),
  });
  if (!res.ok) {
    return {
      ok: false,
      error: `Failed to update LLM pickup state (${res.status})`,
    };
  }
  return { ok: true, data: (await res.json()) as PickupToggleResponse };
};

export const moveCardApi = async (
  cardId: string,
  column: ColumnId,
): Promise<Card | null> => {
  const res = await fetch(`/api/cards/${cardId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ column }),
  });
  return res.ok ? ((await res.json()) as Card) : null;
};

export const stopCardAgentApi = async (cardId: string): Promise<void> => {
  await fetch(`/api/cards/${cardId}/stop`, { method: 'POST' });
};

export const triggerCardAgentApi = async (
  cardId: string,
  endpoint: 'run' | 'continue' | 'approve-plan',
): Promise<{ ok: boolean; error?: string; card?: Card }> => {
  const res = await fetch(`/api/cards/${cardId}/${endpoint}`, {
    method: 'POST',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    card?: Card;
  };
  const fallback =
    endpoint === 'continue'
      ? `Failed to continue agent (${res.status}).`
      : endpoint === 'approve-plan'
        ? `Failed to approve plan (${res.status}).`
        : `Failed to start agent (${res.status}).`;
  return {
    ok: res.ok,
    card: data.card,
    error: res.ok ? undefined : (data.error ?? fallback),
  };
};

export const resolveCardConflictApi = async (
  cardId: string,
): Promise<{ ok: boolean; error?: string; card?: Card }> => {
  const res = await fetch(`/api/cards/${cardId}/resolve-conflict`, {
    method: 'POST',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    card?: Card;
  };
  return {
    ok: res.ok,
    card: data.card,
    error: res.ok
      ? undefined
      : (data.error ?? `Failed to start conflict resolution (${res.status}).`),
  };
};

export const draftCardPlanApi = async (
  cardId: string,
): Promise<{ ok: boolean; error?: string; card?: Card }> => {
  const res = await fetch(`/api/cards/${cardId}/plan`, { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    card?: Card;
  };
  return {
    ok: res.ok,
    card: data.card,
    error: res.ok
      ? undefined
      : (data.error ?? `Failed to draft plan (${res.status}).`),
  };
};

export const approveCardPlanApi = async (
  cardId: string,
): Promise<{ ok: boolean; error?: string; card?: Card }> => {
  const res = await fetch(`/api/cards/${cardId}/approve-plan`, {
    method: 'POST',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    card?: Card;
  };
  return {
    ok: res.ok,
    card: data.card,
    error: res.ok
      ? undefined
      : (data.error ?? `Failed to approve plan (${res.status}).`),
  };
};

export const updateCardPlanApi = async (
  cardId: string,
  content: string,
): Promise<{ ok: boolean; error?: string; card?: Card }> => {
  const res = await fetch(`/api/cards/${cardId}/plan`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    card?: Card;
  };
  return {
    ok: res.ok,
    card: data.card,
    error: res.ok
      ? undefined
      : (data.error ?? `Failed to save plan (${res.status}).`),
  };
};

export const uploadCardAttachmentApi = async (
  cardId: string,
  file: File,
): Promise<{
  ok: boolean;
  url?: string;
  markdown?: string;
  error?: string;
}> => {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const res = await fetch(`/api/cards/${cardId}/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: file.name || 'screenshot.png', dataUrl }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    markdown?: string;
    error?: string;
  };
  return {
    ok: res.ok,
    url: data.url,
    markdown: data.markdown,
    error: res.ok
      ? undefined
      : (data.error ?? `Failed to upload screenshot (${res.status}).`),
  };
};

export const updateConfigApi = async (
  patch: Partial<RepoConfig>,
): Promise<{ ok: true; config: RepoConfig } | { ok: false; error: string }> => {
  const res = await fetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    return { ok: false, error: `Failed to save settings (${res.status})` };
  }
  return { ok: true, config: (await res.json()) as RepoConfig };
};

export const scanLocalModelsApi = async (
  agentCommand?: string,
): Promise<
  | { ok: true; localModels: LocalModelsState; state?: BoardState }
  | { ok: false; error: string }
> => {
  const res = await fetch('/api/models/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(agentCommand !== undefined ? { agentCommand } : {}),
  });
  if (!res.ok) {
    return { ok: false, error: `Failed to scan local models (${res.status})` };
  }
  const data = (await res.json()) as {
    localModels: LocalModelsState;
    state?: BoardState;
  };
  return { ok: true, localModels: data.localModels, state: data.state };
};

export const fetchCliArgsApi = async (
  agentCommand: string,
  options?: { refresh?: boolean; signal?: AbortSignal },
): Promise<
  { ok: true; data: CliArgsResponse } | { ok: false; error: string }
> => {
  const params = new URLSearchParams({ agentCommand });
  if (options?.refresh) {
    params.set('refresh', '1');
  }
  const res = await fetch(`/api/cli-args?${params.toString()}`, {
    signal: options?.signal,
  });
  if (!res.ok) {
    return {
      ok: false,
      error: `Failed to fetch CLI arguments (${res.status})`,
    };
  }
  return { ok: true, data: (await res.json()) as CliArgsResponse };
};
