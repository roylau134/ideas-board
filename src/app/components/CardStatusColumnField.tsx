import {
  Box,
  Button,
  Dropdown,
  Inline,
  Stack,
  Strong,
  Text,
} from 'braid-design-system';
import { Ban } from 'lucide-react';

import { COLUMNS, isTerminalColumn, type ColumnId } from '../../shared/types';

interface CardStatusColumnFieldProps {
  column: ColumnId;
  onChangeColumn: (column: ColumnId) => void;
}

export function CardStatusColumnField({
  column,
  onChangeColumn,
}: CardStatusColumnFieldProps) {
  return (
    <Stack space="xsmall">
      <Inline space="small" alignY="bottom">
        <Dropdown
          id="card-status-column"
          label="Status Column"
          value={column}
          onChange={(e) => onChangeColumn(e.currentTarget.value as ColumnId)}
        >
          {COLUMNS.map((c) => (
            <Box component="option" key={c.id} value={c.id}>
              {c.title}
            </Box>
          ))}
        </Dropdown>
        {!isTerminalColumn(column) && (
          <Button
            type="button"
            size="small"
            variant="soft"
            onClick={() => onChangeColumn('cancelled')}
          >
            <Ban size={14} /> Cancel Card
          </Button>
        )}
      </Inline>
      {column === 'cancelled' && (
        <Box className="cancelled-notice" role="status">
          <Inline space="xsmall" alignY="center">
            <Ban size={14} />
            <Text size="small">
              This card is <Strong>Cancelled</Strong> and will not move forward.
              Change its status column above to reopen it.
            </Text>
          </Inline>
        </Box>
      )}
    </Stack>
  );
}
