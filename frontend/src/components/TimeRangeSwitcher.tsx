import type { TimeRangeKey } from '../types/api';
import { cn } from '../utils/format';

const OPTIONS: ReadonlyArray<{ value: TimeRangeKey; label: string }> = [
  { value: '1h', label: '1h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
];

interface TimeRangeSwitcherProps {
  value: TimeRangeKey;
  onChange: (value: TimeRangeKey) => void;
}

export function TimeRangeSwitcher({ value, onChange }: TimeRangeSwitcherProps) {
  return (
    <div
      className="inline-flex items-center rounded-lg border border-[#232B36] bg-[#11161D] p-0.5"
      role="group"
      aria-label="Analytics time range"
    >
      {OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition',
              active
                ? 'bg-[#1F2733] text-[#E6EDF3] shadow-xs'
                : 'text-[#8B949E] hover:text-[#E6EDF3]',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
