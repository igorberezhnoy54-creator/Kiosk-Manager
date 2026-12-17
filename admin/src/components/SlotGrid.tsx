import type { ReactNode } from 'react';
import type { Slot } from '../types';
import { SLOT_TYPE_LABEL, slotSummary } from '../utils/format';

interface SlotGridProps {
  rows: number;
  cols: number;
  slots: Slot[];
  selected: { row: number; col: number } | null;
  onSelect: (row: number, col: number) => void;
}

export default function SlotGrid({
  rows,
  cols,
  slots,
  selected,
  onSelect,
}: SlotGridProps) {
  const cells: ReactNode[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const slot = slots.find((s) => s.row === row && s.col === col) ?? null;
      const isSelected =
        selected !== null && selected.row === row && selected.col === col;
      const classes = ['slot-cell'];
      if (isSelected) classes.push('slot-cell-selected');

      cells.push(
        <div
          key={`${row}-${col}`}
          className={classes.join(' ')}
          onClick={() => onSelect(row, col)}
        >
          <div className="slot-cell-type">
            {slot ? SLOT_TYPE_LABEL[slot.type] : 'Пусто'}
          </div>
          <div className="slot-cell-text">
            {slot ? slotSummary(slot) : 'Нажмите, чтобы настроить'}
          </div>
        </div>,
      );
    }
  }

  return (
    <div
      className="slot-grid"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {cells}
    </div>
  );
}