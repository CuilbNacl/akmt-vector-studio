import React, { useEffect, useState } from 'react';

interface EditableNumberProps {
  /** Current value in display units (e.g., 100 for 100%, or 1.00 for gamma). */
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  suffix?: string;
  width?: number;
  /** Called with the committed value in display units (already clamped to [min, max]). */
  onChange: (nextDisplayValue: number) => void;
}

/**
 * Compact inline editable numeric readout for slider rows.
 * Users can click and type any number directly; Enter / blur commits & clamps,
 * Escape cancels, and ArrowUp/ArrowDown nudges by step.
 */
export const EditableNumber: React.FC<EditableNumberProps> = React.memo(({
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  suffix = '',
  width = 48,
  onChange,
}) => {
  const formatVal = (v: number) =>
    decimals > 0 ? v.toFixed(decimals) : String(Math.round(v));

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatVal(value));

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused, decimals]);

  const commit = (raw: string) => {
    const cleaned = raw.trim().replace(/[^\d.+-]/g, '');
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || cleaned === '' || cleaned === '-' || cleaned === '.') {
      setDraft(formatVal(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    const rounded = decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
    setDraft(formatVal(rounded));
    if (rounded !== value) {
      onChange(rounded);
    }
  };

  return (
    <span className="editable-num-wrap">
      <input
        type="text"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        className="editable-num-input"
        style={{ width }}
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(formatVal(value));
            setFocused(false);
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const dir = e.key === 'ArrowUp' ? 1 : -1;
            const delta = step * (e.shiftKey ? 5 : 1) * dir;
            const next = Math.max(min, Math.min(max, value + delta));
            const rounded = decimals > 0 ? Number(next.toFixed(decimals)) : Math.round(next);
            setDraft(formatVal(rounded));
            onChange(rounded);
          }
        }}
        title="点击可直接输入数值，回车确认"
      />
      {suffix && <span className="editable-num-suffix">{suffix}</span>}
    </span>
  );
});
