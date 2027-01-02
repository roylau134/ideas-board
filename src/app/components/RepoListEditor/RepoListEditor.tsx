import {
  Badge,
  Box,
  Button,
  Dropdown,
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

import {
  isPresetRepoColor,
  REPO_COLOR_PALETTE,
  resolveRepoColorMap,
} from '../../../shared/repo-color/repo-color';
import { createRepoId, deriveRepoName } from '../../../shared/repos/repos';
import type { RepoEntry } from '../../../shared/types';
import {
  getInitialExpandedRepoIds,
  isRepoExpanded,
  reconcileExpandedRepoIds,
  toggleRepoExpanded,
} from '../../settings-tabs/settings-tabs';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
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

  const colorMap = resolveRepoColorMap(repos);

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
          const resolvedTheme = colorMap.get(repo.id) ?? REPO_COLOR_PALETTE[0];
          const isAuto = !repo.color;
          const isCustomOverride =
            Boolean(repo.color) && !isPresetRepoColor(repo.color);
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
                    <Box
                      component="span"
                      className={styles.repoColorDot}
                      style={{ backgroundColor: resolvedTheme.accent }}
                      aria-hidden="true"
                    />
                    <FolderGit2 size={14} />
                    <Text size="small" weight="medium">
                      {displayLabel}
                    </Text>
                    {isDefault && <Badge tone="promote">Default</Badge>}
                  </Box>
                ) : (
                  <Inline space="xsmall" alignY="center">
                    <Box
                      component="span"
                      className={styles.repoColorDot}
                      style={{ backgroundColor: resolvedTheme.accent }}
                      aria-hidden="true"
                    />
                    <FolderGit2 size={14} />
                    <Text size="small" weight="medium">
                      {displayLabel}
                    </Text>
                    {isDefault && <Badge tone="promote">Default</Badge>}
                  </Inline>
                )}
                <Inline space="xsmall" alignY="center">
                  {!isDefault && (
                    <Button
                      type="button"
                      size="small"
                      variant="soft"
                      onClick={() => onChange(repos, repo.id)}
                    >
                      <Box
                        component="span"
                        className={baseStyles.braidBtnInner}
                      >
                        <Star size={12} />
                        Set Default
                      </Box>
                    </Button>
                  )}
                  {repos.length > 1 && (
                    <Button
                      type="button"
                      size="small"
                      variant="soft"
                      tone="critical"
                      onClick={() => handleRemoveRepo(repo.id)}
                      aria-label={`Remove repository ${displayLabel}`}
                    >
                      <Box
                        component="span"
                        className={baseStyles.braidBtnInner}
                      >
                        <Trash2 size={12} />
                        Remove
                      </Box>
                    </Button>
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
                  <Box className={styles.repoColorPicker}>
                    <Box
                      component="span"
                      className={styles.repoColorPickerLabel}
                    >
                      Color
                    </Box>
                    <Box
                      className={styles.repoColorControls}
                      role="group"
                      aria-label={`Color for ${displayLabel}`}
                    >
                      <Box
                        component="button"
                        type="button"
                        className={cx(
                          styles.repoColorAutoBtn,
                          isAuto && styles.repoColorAutoBtnActive,
                        )}
                        aria-pressed={isAuto}
                        onClick={() =>
                          handleUpdateRepo(repo.id, { color: undefined })
                        }
                        title="Use automatic deterministic color"
                      >
                        Auto
                      </Box>
                      {REPO_COLOR_PALETTE.map((preset) => {
                        const isSelected = repo.color === preset.id;
                        return (
                          <Box
                            component="button"
                            key={preset.id}
                            type="button"
                            className={cx(
                              styles.repoColorSwatch,
                              isSelected && styles.repoColorSwatchActive,
                            )}
                            style={{ backgroundColor: preset.accent }}
                            aria-label={`Color ${preset.label}`}
                            aria-pressed={isSelected}
                            data-color-preset={preset.id}
                            title={preset.label}
                            onClick={() =>
                              handleUpdateRepo(repo.id, { color: preset.id })
                            }
                          />
                        );
                      })}
                      <Box
                        component="label"
                        className={cx(
                          styles.repoColorCustomLabel,
                          isCustomOverride && styles.repoColorCustomLabelActive,
                        )}
                        title="Choose custom hex color"
                      >
                        <Box
                          component="input"
                          type="color"
                          className={styles.repoColorCustomInput}
                          aria-label={`Custom color for ${displayLabel}`}
                          value={resolvedTheme.accent}
                          onChange={(e) =>
                            handleUpdateRepo(repo.id, {
                              color: (e.currentTarget as HTMLInputElement)
                                .value,
                            })
                          }
                        />
                        Custom
                      </Box>
                    </Box>
                  </Box>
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
    <Dropdown
      id="card-detail-repo"
      label="Repository"
      value={value}
      disabled={disabled}
      description={
        disabled
          ? 'Stop the running agent before changing the repository'
          : undefined
      }
      onChange={(e) => onChange(e.currentTarget.value)}
    >
      {repos.map((repo) => (
        <Box component="option" key={repo.id} value={repo.id}>
          {repo.name}
        </Box>
      ))}
    </Dropdown>
  );
};
