import { useTranslation } from 'react-i18next';
import type { TaskSize } from '@/data/types';

const SIZES: TaskSize[] = ['s', 'm', 'l'];

/** Rough effort, optional: pressing the active one clears it. */
export function SizeSelect({
  value,
  onChange,
  ariaLabel,
}: {
  value: TaskSize | null;
  onChange: (size: TaskSize | null) => void;
  ariaLabel: string;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={ariaLabel} className="flex rounded-xl border border-app bg-surface2 p-1">
      {SIZES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          onClick={() => onChange(value === s ? null : s)}
          className={`h-[34px] min-w-0 flex-1 truncate rounded-lg px-0.5 text-[13px] transition-colors ${
            value === s ? 'bg-surface font-semibold text-text shadow-soft' : 'text-muted hover:text-text'
          }`}
        >
          {t(`size.${s}`)}
        </button>
      ))}
    </div>
  );
}
