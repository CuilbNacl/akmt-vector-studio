import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { EndfieldBlendMode } from '../engine/types';

export interface BlendModeGroup {
  label: string;
  items: Array<{ value: EndfieldBlendMode; label: string }>;
}

interface BlendModeSelectProps {
  value: EndfieldBlendMode;
  groups: BlendModeGroup[];
  onChange: (mode: EndfieldBlendMode) => void;
  onPreview: (mode: EndfieldBlendMode | null) => void;
}

export const BlendModeSelect: React.FC<BlendModeSelectProps> = ({
  value,
  groups,
  onChange,
  onPreview,
}) => {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<EndfieldBlendMode | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const allItems = groups.flatMap((g) => g.items);
  const activeLabel = allItems.find((i) => i.value === (hovered ?? value))?.label ?? value;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setHovered(null);
        onPreview(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setHovered(null);
        onPreview(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onPreview]);

  return (
    <div ref={rootRef} className="blend-select">
      <button
        type="button"
        className={`blend-select-trigger ${open ? 'open' : ''}`}
        onClick={() => {
          if (open) {
            setOpen(false);
            setHovered(null);
            onPreview(null);
          } else {
            setOpen(true);
          }
        }}
      >
        <span className="blend-select-label">{activeLabel}</span>
        <ChevronDown size={13} className="blend-select-chevron" />
      </button>

      {open && (
        <div
          className="blend-select-menu"
          onMouseLeave={() => {
            setHovered(null);
            onPreview(null);
          }}
        >
          {groups.map((group, gi) => (
            <div key={group.label} className={`blend-select-group ${gi > 0 ? 'has-divider' : ''}`}>
              {group.items.map((item) => {
                const isSelected = item.value === value;
                const isHovered = item.value === hovered;
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={`blend-select-item ${isSelected ? 'selected' : ''} ${isHovered ? 'hovered' : ''}`}
                    onMouseEnter={() => {
                      setHovered(item.value);
                      onPreview(item.value);
                    }}
                    onClick={() => {
                      onChange(item.value);
                      setHovered(null);
                      onPreview(null);
                      setOpen(false);
                    }}
                  >
                    <span>{item.label}</span>
                    {isSelected && <span className="blend-select-check">✓</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
