import {
  Badge,
  Button,
  Inline,
  Stack,
  Text,
  Textarea,
  TextField,
} from 'braid-design-system';
import { FolderGit2, Plus, Star, Trash2 } from 'lucide-react';

import {
  isPresetRepoColor,
  REPO_COLOR_PALETTE,
  resolveRepoColorMap,
} from '../../../shared/repo-color/repo-color';
import { createRepoId, deriveRepoName } from '../../../shared/repos/repos';
import type { RepoEntry } from '../../../shared/types';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as styles from './RepoListEditor.css';

interface RepoListEditorProps {
  repos: RepoEntry[];
  defaultRepoId: string;
  onChange: (repos: RepoEntry[], defaultRepoId: string) => void;
}

export function RepoListEditor({
  repos,
  defaultRepoId,
  onChange,
}: RepoListEditorProps) {
  function handleUpdateRepo(id: string, patch: Partial<RepoEntry>) {
    const next = repos.map((repo) =>
      repo.id === id ? { ...repo, ...patch } : repo,
    );
    onChange(next, defaultRepoId);
  }

  function handleAddRepo() {
    const newRepo: RepoEntry = {
      id: createRepoId(),
      name: '',
      path: '',
      prompt: '',
    };
    onChange([...repos, newRepo], defaultRepoId || newRepo.id);
  }

  function handleRemoveRepo(id: string) {
    if (repos.length <= 1) return;
    const next = repos.filter((repo) => repo.id !== id);
    const nextDefaultId = defaultRepoId === id ? next[0].id : defaultRepoId;
    onChange(next, nextDefaultId);
  }

  const colorMap = resolveRepoColorMap(repos);

  return (
    <div className={styles.repoEditorList}>
      <div className={styles.repoEditorHeader}>
        <Text size="small" weight="strong">
          Repositories ({repos.length})
        </Text>
        <Button
          type="button"
          size="small"
          variant="soft"
          onClick={handleAddRepo}
        >
          <span className={baseStyles.braidBtnInner}>
            <Plus size={14} />
            Add Repository
          </span>
        </Button>
      </div>

      <Stack space="small">
        {repos.map((repo, index) => {
          const isDefault = repo.id === defaultRepoId;
          const displayLabel =
            repo.name.trim() || deriveRepoName(repo.path, `Repo ${index + 1}`);
          const resolvedTheme = colorMap.get(repo.id) ?? REPO_COLOR_PALETTE[0];
          const isAuto = !repo.color;
          const isCustomOverride =
            Boolean(repo.color) && !isPresetRepoColor(repo.color);
          return (
            <div
              key={repo.id}
              className={styles.repoEditorItem}
              data-repo-id={repo.id}
            >
              <div className={styles.repoEditorItemHeader}>
                <Inline space="xsmall" alignY="center">
                  <span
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
                <Inline space="xsmall" alignY="center">
                  {!isDefault && (
                    <button
                      type="button"
                      className={baseStyles.btn}
                      onClick={() => onChange(repos, repo.id)}
                      title="Set as default repository"
                    >
                      <Star size={12} />
                      Set Default
                    </button>
                  )}
                  {repos.length > 1 && (
                    <button
                      type="button"
                      className={baseStyles.btn}
                      onClick={() => handleRemoveRepo(repo.id)}
                      aria-label={`Remove repository ${displayLabel}`}
                      title="Remove repository"
                    >
                      <Trash2 size={12} />
                      Remove
                    </button>
                  )}
                </Inline>
              </div>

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
                <div className={styles.repoColorPicker}>
                  <span className={styles.repoColorPickerLabel}>Color</span>
                  <div
                    className={styles.repoColorControls}
                    role="group"
                    aria-label={`Color for ${displayLabel}`}
                  >
                    <button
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
                    </button>
                    {REPO_COLOR_PALETTE.map((preset) => {
                      const isSelected = repo.color === preset.id;
                      return (
                        <button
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
                    <label
                      className={cx(
                        styles.repoColorCustomLabel,
                        isCustomOverride && styles.repoColorCustomLabelActive,
                      )}
                      title="Choose custom hex color"
                    >
                      <input
                        type="color"
                        className={styles.repoColorCustomInput}
                        aria-label={`Custom color for ${displayLabel}`}
                        value={resolvedTheme.accent}
                        onChange={(e) =>
                          handleUpdateRepo(repo.id, {
                            color: e.currentTarget.value,
                          })
                        }
                      />
                      Custom
                    </label>
                  </div>
                </div>
                <Textarea
                  id={`settings-repo-prompt-${index}`}
                  label="Repo-Based Prompt (Background Context for LLM)"
                  placeholder="Describe architecture, conventions, test commands, PR guidelines..."
                  value={repo.prompt}
                  onChange={(e) =>
                    handleUpdateRepo(repo.id, { prompt: e.currentTarget.value })
                  }
                  lines={2}
                />
              </Stack>
            </div>
          );
        })}
      </Stack>
    </div>
  );
}

interface CardRepoFieldProps {
  repos: RepoEntry[];
  value: string;
  disabled: boolean;
  onChange: (repoId: string) => void;
}

export function CardRepoField({
  repos,
  value,
  disabled,
  onChange,
}: CardRepoFieldProps) {
  if (repos.length <= 1) return null;
  return (
    <div className={modalStyles.field}>
      <label htmlFor="card-detail-repo" className={modalStyles.fieldLabel}>
        Repository
      </label>
      <select
        id="card-detail-repo"
        className={modalStyles.select}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        title={
          disabled
            ? 'Stop the running agent before changing the repository'
            : undefined
        }
      >
        {repos.map((repo) => (
          <option key={repo.id} value={repo.id}>
            {repo.name}
          </option>
        ))}
      </select>
    </div>
  );
}
