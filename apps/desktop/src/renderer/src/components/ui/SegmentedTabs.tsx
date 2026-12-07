import { useCallback, useId } from 'react';
import { useTabKeys } from '../../hooks/useTabKeys';

type Tab<T extends string> = { id: T; label: string };

type Props<T extends string> = {
  label: string;
  tabs: readonly Tab<T>[];
  value: T;
  onChange: (id: T) => void;
};

/** Horizontal tablist with roving tabindex; arrows, Home and End move and select. */
export function SegmentedTabs<T extends string>({ label, tabs, value, onChange }: Props<T>) {
  const base = useId();
  const domId = useCallback((id: T) => `${base}-${id}`, [base]);
  const ids = tabs.map((t) => t.id);
  const onKeyDown = useTabKeys(ids, value, onChange, domId);
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="glass inline-flex gap-1 rounded-full p-1"
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            id={domId(tab.id)}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap short:px-3 short:py-1 ${
              selected ? 'gold-glass text-accent-ink' : 'text-muted hover:text-fg'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
