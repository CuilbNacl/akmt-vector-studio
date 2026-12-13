import React, { useEffect, useState } from 'react';

interface HexColorInputProps {
  value: string;
  onChange: (hexWithHash: string) => void;
  title?: string;
  compact?: boolean;
}

function normalizeToSixHex(raw: string, fallback = '000000'): string {
  const clean = (raw || '').replace(/#/g, '').replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 6) return clean.toLowerCase();
  if (clean.length === 3) {
    return `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toLowerCase();
  }
  return fallback;
}

export const HexColorInput: React.FC<HexColorInputProps> = ({
  value,
  onChange,
  title,
  compact = false,
}) => {
  const safeSix = normalizeToSixHex(value);
  const safeHex = `#${safeSix}`;
  const [draft, setDraft] = useState<string>(safeSix);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(normalizeToSixHex(value));
    }
  }, [value, focused]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Strip any `#` (including pasted `#rrggbb`) and non-hex characters, keeping up to 6 hex digits
    const cleaned = e.target.value
      .replace(/#/g, '')
      .replace(/[^0-9a-fA-F]/g, '')
      .slice(0, 6);
    setDraft(cleaned);
    if (cleaned.length === 6) {
      onChange(`#${cleaned.toLowerCase()}`);
    }
  };

  const commitDraft = () => {
    if (draft.length === 3) {
      const expanded = `${draft[0]}${draft[0]}${draft[1]}${draft[1]}${draft[2]}${draft[2]}`.toLowerCase();
      setDraft(expanded);
      onChange(`#${expanded}`);
    } else if (draft.length === 6) {
      const lower = draft.toLowerCase();
      setDraft(lower);
      onChange(`#${lower}`);
    } else {
      setDraft(safeSix);
    }
  };

  return (
    <div className={`hex-color-control ${compact ? 'compact' : ''}`} title={title}>
      <input
        type="color"
        className="hex-color-swatch"
        value={safeHex}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(normalizeToSixHex(next));
          onChange(next);
        }}
      />
      <span className="hex-color-hash" aria-hidden="true">
        #
      </span>
      <input
        type="text"
        className="hex-color-text"
        spellCheck={false}
        autoComplete="off"
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={handleTextChange}
        onBlur={() => {
          setFocused(false);
          commitDraft();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft();
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
};
