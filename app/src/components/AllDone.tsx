import { useTranslation } from 'react-i18next';

const RAYS = [-80, -60, -40, -20, 0, 20, 40, 60, 80];
const SPARKS: [x: number, y: number, size: number, color: string][] = [
  [42, 50, 7, '#f59e0b'],
  [70, 22, 5, '#14b8a6'],
  [170, 20, 6, '#f472b6'],
  [200, 48, 7, '#f59e0b'],
  [24, 84, 4, '#f472b6'],
  [217, 84, 4, '#14b8a6'],
];

/** The sun comes up over the hills. Its resting state is the finished drawing. */
function Sunrise() {
  return (
    <svg
      viewBox="0 0 240 140"
      className="all-done mx-auto h-auto w-60 max-w-full"
      aria-hidden="true"
    >
      <defs>
        <clipPath id="all-done-sky">
          <path d="M0 0h240v140H0z" />
        </clipPath>
      </defs>
      <g clipPath="url(#all-done-sky)">
        <g className="all-done-sun">
          <g stroke="#fbbf24" strokeWidth="5" strokeLinecap="round" className="all-done-rays">
            {RAYS.map((a) => (
              <path key={a} d="M120 26v-10" transform={`rotate(${a} 120 78)`} />
            ))}
          </g>
          <circle cx="120" cy="78" r="40" fill="#fbbf24" />
          <g fill="none" stroke="#78350f" strokeWidth="3.5" strokeLinecap="round">
            <path d="M101 71q5-6 10 0M129 71q5-6 10 0" />
            <path d="M107 82q13 13 26 0" />
          </g>
          <circle cx="98" cy="82" r="4.5" fill="#fb923c" opacity=".7" />
          <circle cx="142" cy="82" r="4.5" fill="#fb923c" opacity=".7" />
        </g>
        <path d="M12 140q50-52 112-26t104 26z" fill="var(--color-brand)" opacity=".45" />
        <path d="M0 140q70-36 130-20t110 20z" fill="var(--color-brand)" />
        <g className="all-done-flag">
          <path d="M184 122V80" stroke="var(--text-muted)" strokeWidth="3" strokeLinecap="round" />
          <path d="M185 80h32l-7 11 7 11h-32z" fill="#f43f5e" />
          <path
            d="M191 91l4 4 8-8"
            fill="none"
            stroke="#fff"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
      {SPARKS.map(([x, y, r, color], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <path
            className="all-done-spark"
            style={{ animationDelay: `${0.75 + i * 0.09}s` }}
            d={`M0 ${-r}Q0 0 ${r} 0Q0 0 0 ${r}Q0 0 ${-r} 0Q0 0 0 ${-r}`}
            fill={color}
          />
        </g>
      ))}
    </svg>
  );
}

/** Nothing left for today. `done` is how many tasks were finished today. */
export function AllDone({ done }: { done: number }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="mb-7 rounded-2xl border border-app bg-surface px-4 pb-6 pt-5 text-center shadow-soft"
    >
      <Sunrise />
      <p className="mt-4 font-display text-xl font-bold tracking-tight">
        {t('today.allDone.title')}
      </p>
      <p className="mt-1 text-[14px] text-muted">
        {done > 0 ? t('today.allDone.done', { count: done }) : t('today.allDone.free')}
      </p>
    </div>
  );
}
