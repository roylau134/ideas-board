import {
  Badge,
  Box,
  Button,
  Inline,
  Stack,
  Text,
  Textarea,
  TextField,
} from 'braid-design-system';
import {
  ChevronDown,
  ChevronRight,
  FolderGit2,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';

import { createRepoId, deriveRepoName } from '../../../shared/repos/repos';
import type { RepoEntry } from '../../../shared/types';
import {
  getInitialExpandedRepoIds,
  isRepoExpanded,
  reconcileExpandedRepoIds,
  toggleRepoExpanded,
} from '../../settings-tabs/settings-tabs';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as styles from './RepoListEditor.css';

interface RepoListEditorProps {
  repos: RepoEntry[];
  defaultRepoId: string;
  onChange: (repos: RepoEntry[], defaultRepoId: string) => void;
}

export const RepoListEditor = ({
  repos,
  defaultRepoId,
  onChange,
}: RepoListEditorProps) => {
  const [expandedRepoIds, setExpandedRepoIds] = useState<string[]>(() =>
    getInitialExpandedRepoIds(repos, defaultRepoId),
  );

  const handleUpdateRepo = (id: string, patch: Partial<RepoEntry>) => {
    const next = repos.map((repo) =>
      repo.id === id ? { ...repo, ...patch } : repo,
    );
    onChange(next, defaultRepoId);
  };

  const handleAddRepo = () => {
    const newRepo: RepoEntry = {
      id: createRepoId(),
      name: '',
      path: '',
      prompt: '',
    };
    const nextRepos = [...repos, newRepo];
    setExpandedRepoIds((prev) =>
      reconcileExpandedRepoIds(prev, nextRepos, newRepo.id),
    );
    onChange(nextRepos, defaultRepoId || newRepo.id);
  };

  const handleRemoveRepo = (id: string) => {
    if (repos.length <= 1) return;
    const next = repos.filter((repo) => repo.id !== id);
    const nextDefaultId = defaultRepoId === id ? next[0].id : defaultRepoId;
    setExpandedRepoIds((prev) => reconcileExpandedRepoIds(prev, next));
    onChange(next, nextDefaultId);
  };

  const handleToggleExpand = (id: string) => {
    if (repos.length <= 1) return;
    setExpandedRepoIds((prev) => toggleRepoExpanded(prev, id));
  };

  const canCollapse = repos.length > 1;

  return (
    <Box className={styles.repoEditorList}>
      <Box className={styles.repoEditorHeader}>
        <Text size="small" weight="strong">
          Repositories ({repos.length})
        </Text>
        <Button
          type="button"
          size="small"
          variant="soft"
          onClick={handleAddRepo}
        >
          <Box component="span" className={baseStyles.braidBtnInner}>
            <Plus size={14} />
            Add Repository
          </Box>
        </Button>
      </Box>

      <Stack space="small">
        {repos.map((repo, index) => {
          const isDefault = repo.id === defaultRepoId;
          const displayLabel =
            repo.name.trim() || deriveRepoName(repo.path, `Repo ${index + 1}`);
          const expanded = isRepoExpanded(
            repo.id,
            expandedRepoIds,
            repos.length,
          );
          return (
            <Box
              key={repo.id}
              className={styles.repoEditorItem}
              data-repo-id={repo.id}
              data-expanded={expanded ? 'true' : 'false'}
            >
              <Box className={styles.repoEditorItemHeader}>
                {canCollapse ? (
                  <Box
                    component="button"
                    type="button"
                    className={styles.repoEditorToggle}
                    aria-expanded={expanded}
                    aria-label={`${expanded ? 'Collapse' : 'Expand'} repository ${displayLabel}`}
                    onClick={() => handleToggleExpand(repo.id)}
                  >
                    {expanded ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                    <FolderGit2 size={14} />
                    <Text size="small" weight="medium">
                      {displayLabel}
                    </Text>
                    {isDefault && <Badge tone="promote">Default</Badge>}
                  </Box>
                ) : (
                  <Inline space="xsmall" alignY="center">
                    <FolderGit2 size={14} />
                    <Text size="small" weight="medium">
                      {displayLabel}
                    </Text>
                    {isDefault && <Badge tone="promote">Default</Badge>}
                  </Inline>
                )}
                <Inline space="xsmall" alignY="center">
                  {!isDefault && (
                    <Box
                      component="button"
                      type="button"
                      className={baseStyles.btn}
                      onClick={() => onChange(repos, repo.id)}
                      title="Set as default repository"
                    >
                      <Star size={12} />
                      Set Default
                    </Box>
                  )}
                  {repos.length > 1 && (
                    <Box
                      component="button"
                      type="button"
                      className={baseStyles.btn}
                      onClick={() => handleRemoveRepo(repo.id)}
                      aria-label={`Remove repository ${displayLabel}`}
                      title="Remove repository"
                    >
                      <Trash2 size={12} />
                      Remove
                    </Box>
                  )}
                </Inline>
              </Box>

              {expanded && (
                <Stack space="small">
                  <TextField
                    id={`settings-repo-name-${index}`}
                    label="Repository Name"
                    placeholder={deriveRepoName(repo.path, `Repo ${index + 1}`)}
                    value={repo.name}
                    onChange={(e) =>
                      handleUpdateRepo(repo.id, { name: e.currentTarget.value })
                    }
                  />
                  <TextField
                    id={`settings-repo-path-${index}`}
                    label="Local Cloned Repo Path"
                    placeholder="/Users/roy/git/my-project"
                    value={repo.path}
                    onChange={(e) =>
                      handleUpdateRepo(repo.id, { path: e.currentTarget.value })
                    }
                  />
                  <Textarea
                    id={`settings-repo-prompt-${index}`}
                    label="Repo-Based Prompt (Background Context for LLM)"
                    placeholder="Describe architecture, conventions, test commands, PR guidelines..."
                    value={repo.prompt}
                    onChange={(e) =>
                      handleUpdateRepo(repo.id, {
                        prompt: e.currentTarget.value,
                      })
                    }
                    lines={2}
                  />
                </Stack>
              )}
            </Box>
          );
        })}
      </Stack>
    </Box>
  );
};

interface CardRepoFieldProps {
  repos: RepoEntry[];
  value: string;
  disabled: boolean;
  onChange: (repoId: string) => void;
}

export const CardRepoField = ({
  repos,
  value,
  disabled,
  onChange,
}: CardRepoFieldProps) => {
  if (repos.length <= 1) return null;
  return (
    <Box className={modalStyles.field}>
      <Box
        component="label"
        htmlFor="card-detail-repo"
        className={modalStyles.fieldLabel}
      >
        Repository
      </Box>
      <Box
        component="select"
        id="card-detail-repo"
        className={modalStyles.select}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value)}
        title={
          disabled
            ? 'Stop the running agent before changing the repository'
            : undefined
        }
      >
        {repos.map((repo) => (
          <Box component="option" key={repo.id} value={repo.id}>
            {repo.name}
          </Box>
        ))}
      </Box>
    </Box>
  );
};
