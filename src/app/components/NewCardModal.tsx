import {
  Box,
  Button,
  Dropdown,
  Heading,
  Inline,
  Stack,
  Textarea,
  TextField,
} from 'braid-design-system';
import { X } from 'lucide-react';
import { useState } from 'react';

import {
  COLUMNS,
  type ColumnId,
  DEFAULT_NEW_CARD_COLUMN,
} from '../../shared/types';
import { useBoard } from '../context/BoardContext/BoardContext';
import { useModals } from '../context/ModalContext/ModalContext';

import * as baseStyles from '../styles/base.css';
import * as modalStyles from '../styles/modal.css';

export const NewCardModal = () => {
  const { repos, defaultRepoId, selectedRepoFilter } = useBoard();
  const { closeNewCard: onClose } = useModals();
  const initialRepoId =
    selectedRepoFilter !== 'all' ? selectedRepoFilter : defaultRepoId;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [column, setColumn] = useState<ColumnId>(DEFAULT_NEW_CARD_COLUMN);
  const [repoId, setRepoId] = useState<string>(initialRepoId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        description,
        column,
        ...(repoId ? { repoId } : {}),
      }),
    });
    onClose();
  };

  return (
    <Box className={modalStyles.modalBackdrop} onClick={onClose}>
      <Box
        component="form"
        background="surface"
        borderRadius="xlarge"
        className={modalStyles.modal}
        data-testid="modal"
        data-modal="new-card"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <Box className={modalStyles.modalHeader}>
          <Heading level="4">New Card</Heading>
          <Box
            component="button"
            type="button"
            className={baseStyles.btn}
            onClick={onClose}
            aria-label="Close new card modal"
          >
            <X size={15} />
          </Box>
        </Box>
        <Box className={modalStyles.modalBody}>
          <Stack space="medium">
            <TextField
              id="new-card-title"
              label="Title"
              autoFocus
              placeholder="e.g. Add dark mode toggle"
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
            />
            <Textarea
              id="new-card-description"
              label="Description"
              placeholder="Details, acceptance criteria..."
              value={description}
              onChange={(e) => setDescription(e.currentTarget.value)}
              lines={3}
            />
            {repos.length > 1 && (
              <Dropdown
                id="new-card-repo"
                label="Repository"
                value={repoId}
                onChange={(e) => setRepoId(e.currentTarget.value)}
              >
                {repos.map((repo) => (
                  <Box component="option" key={repo.id} value={repo.id}>
                    {repo.name}
                  </Box>
                ))}
              </Dropdown>
            )}
            <Dropdown
              id="new-card-column"
              label="Initial Column"
              value={column}
              onChange={(e) => setColumn(e.currentTarget.value as ColumnId)}
            >
              {COLUMNS.map((c) => (
                <Box component="option" key={c.id} value={c.id}>
                  {c.title}
                </Box>
              ))}
            </Dropdown>
          </Stack>
        </Box>
        <Box className={modalStyles.modalFooter}>
          <Box width="full">
            <Inline space="small" align="right">
              <Button
                type="button"
                size="small"
                variant="soft"
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button type="submit" size="small" variant="solid">
                Create Card
              </Button>
            </Inline>
          </Box>
        </Box>
      </Box>
    </Box>
  );
};
