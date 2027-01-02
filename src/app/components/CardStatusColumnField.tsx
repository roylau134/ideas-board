import { Box, Strong } from 'braid-design-system';
import { Ban } from 'lucide-react';

import { COLUMNS, isTerminalColumn, type ColumnId } from '../../shared/types';

interface CardStatusColumnFieldProps {
  column: ColumnId;
  onChangeColumn: (column: ColumnId) => void;
}

export const CardStatusColumnField = ({
  column,
  onChangeColumn,
}: CardStatusColumnFieldProps) => {
  return (
    <Box className="field">
      <Box component="label">Status Column</Box>
      <Box className="status-select-row">
        <Box
          component="select"
          className="select"
          value={column}
          onChange={(e) =>
            onChangeColumn(
              (e.currentTarget as HTMLSelectElement).value as ColumnId,
            )
          }
        >
          {COLUMNS.map((c) => (
            <Box component="option" key={c.id} value={c.id}>
              {c.title}
            </Box>
          ))}
        </Box>
        {!isTerminalColumn(column) && (
          <Box
            component="button"
            type="button"
            className="btn btn-muted"
            onClick={() => onChangeColumn('cancelled')}
            title="Mark this card as Cancelled so it will not move forward"
          >
            <Ban size={14} />
            Cancel Card
          </Box>
        )}
      </Box>
      {column === 'cancelled' && (
        <Box className="cancelled-notice" role="status">
          <Ban size={14} />
          <Box component="span">
            This card is <Strong>Cancelled</Strong> and will not move forward.
            Change its status column above to reopen it.
          </Box>
        </Box>
      )}
    </Box>
  );
};
