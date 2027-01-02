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
    <div className="field">
      <label>Status Column</label>
      <div className="status-select-row">
        <select
          className="select"
          value={column}
          onChange={(e) => onChangeColumn(e.target.value as ColumnId)}
        >
          {COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        {!isTerminalColumn(column) && (
          <button
            type="button"
            className="btn btn-muted"
            onClick={() => onChangeColumn('cancelled')}
            title="Mark this card as Cancelled so it will not move forward"
          >
            <Ban size={14} />
            Cancel Card
          </button>
        )}
      </div>
      {column === 'cancelled' && (
        <div className="cancelled-notice" role="status">
          <Ban size={14} />
          <span>
            This card is <strong>Cancelled</strong> and will not move forward.
            Change its status column above to reopen it.
          </span>
        </div>
      )}
    </div>
  );
}
