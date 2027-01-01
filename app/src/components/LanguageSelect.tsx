import { useEffect, useRef, useState } from 'react'
import { Check, Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { LANGUAGES, type Language, type LanguageCode } from '@/i18n/languages'

// Banderas SVG inline: los emojis de bandera no se renderizan de forma fiable
// dentro de un <select> nativo (LibreWolf/Firefox + GTK dibujan el desplegable
// el sistema operativo), así que el selector es propio y las banderas son
// vectores propios, idénticos en todos los navegadores.

function FlagES() {
  return (
    <svg viewBox="0 0 20 14" className="h-3.5 w-5 shrink-0 rounded-[2px] ring-1 ring-black/10" aria-hidden="true">
      <rect width="20" height="14" fill="#AA151B" />
      <rect y="3.5" width="20" height="7" fill="#F1BF00" />
      <rect x="5.5" y="5.2" width="3.4" height="3.6" rx="0.4" fill="#AD1519" stroke="#8a8a8a" strokeWidth="0.25" />
    </svg>
  )
}

function FlagUS() {
  const stripes = Array.from({ length: 6 }, (_, i) => (
    <rect key={i} y={14 / 13 + i * (28 / 13)} width="20" height={14 / 13} fill="#FFFFFF" />
  ))
  const stars = []
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      stars.push(<circle key={`${row}-${col}`} cx={1.1 + col * 1.7 + (row % 2 ? 0.85 : 0)} cy={1 + row * 1.9} r="0.5" fill="#FFFFFF" />)
    }
  }
  return (
    <svg viewBox="0 0 20 14" className="h-3.5 w-5 shrink-0 rounded-[2px] ring-1 ring-black/10" aria-hidden="true">
      <rect width="20" height="14" fill="#B22234" />
      {stripes}
      <rect width="9.6" height="7.6" fill="#3C3B6E" />
      {stars}
    </svg>
  )
}

type Shape = React.ReactNode

/** Marco común 20x14 del resto de banderas: fondo + formas. */
function Flag({ bg, children }: { bg: string; children?: Shape }) {
  return (
    <svg viewBox="0 0 20 14" className="h-3.5 w-5 shrink-0 rounded-[2px] ring-1 ring-black/10" aria-hidden="true">
      <rect width="20" height="14" fill={bg} />
      {children}
    </svg>
  )
}

const band = (y: number, height: number, fill: string) => <rect y={y} width="20" height={height} fill={fill} />
const pale = (x: number, width: number, fill: string) => <rect x={x} width={width} height="14" fill={fill} />

/** Estrella de cinco puntas centrada en (cx, cy). */
function Star({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 ? r * 0.382 : r
    const angle = (Math.PI / 5) * i - Math.PI / 2
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`
  }).join(' ')
  return <polygon points={points} fill={fill} />
}

const FLAGS: Record<LanguageCode, () => Shape> = {
  es: FlagES,
  en: FlagUS,
  de: () => <Flag bg="#000000">{band(4.67, 4.67, '#DD0000')}{band(9.33, 4.67, '#FFCE00')}</Flag>,
  fr: () => <Flag bg="#FFFFFF">{pale(0, 6.67, '#000091')}{pale(13.33, 6.67, '#E1000F')}</Flag>,
  it: () => <Flag bg="#FFFFFF">{pale(0, 6.67, '#008C45')}{pale(13.33, 6.67, '#CD212A')}</Flag>,
  pt: () => (
    <Flag bg="#DA291C">
      {pale(0, 8, '#046A38')}
      <circle cx="8" cy="7" r="2.8" fill="#FFE900" />
      <rect x="6.8" y="5.6" width="2.4" height="2.8" rx="0.5" fill="#FFFFFF" stroke="#DA291C" strokeWidth="0.6" />
    </Flag>
  ),
  tr: () => (
    <Flag bg="#E30A17">
      <circle cx="7" cy="7" r="3.5" fill="#FFFFFF" />
      <circle cx="7.9" cy="7" r="2.8" fill="#E30A17" />
      <Star cx={12} cy={7} r={1.7} fill="#FFFFFF" />
    </Flag>
  ),
  ru: () => <Flag bg="#FFFFFF">{band(4.67, 4.67, '#0039A6')}{band(9.33, 4.67, '#D52B1E')}</Flag>,
  id: () => <Flag bg="#FFFFFF">{band(0, 7, '#CE1126')}</Flag>,
  vi: () => <Flag bg="#DA251D"><Star cx={10} cy={7.2} r={4} fill="#FFFF00" /></Flag>,
  zh: () => (
    <Flag bg="#EE1C25">
      <Star cx={4} cy={4.4} r={2.3} fill="#FFFF00" />
      <Star cx={7.8} cy={1.7} r={0.9} fill="#FFFF00" />
      <Star cx={9.2} cy={3.3} r={0.9} fill="#FFFF00" />
      <Star cx={9.2} cy={5.5} r={0.9} fill="#FFFF00" />
      <Star cx={7.8} cy={7.2} r={0.9} fill="#FFFF00" />
    </Flag>
  ),
  ja: () => <Flag bg="#FFFFFF"><circle cx="10" cy="7" r="4.2" fill="#BC002D" /></Flag>,
  ko: () => (
    <Flag bg="#FFFFFF">
      <g transform="rotate(33 10 7)">
        <path d="M6.5 7a3.5 3.5 0 0 1 7 0z" fill="#CD2E3A" />
        <path d="M6.5 7a3.5 3.5 0 0 0 7 0z" fill="#0047A0" />
        <circle cx="8.25" cy="7" r="1.75" fill="#CD2E3A" />
        <circle cx="11.75" cy="7" r="1.75" fill="#0047A0" />
      </g>
      <g stroke="#000000" strokeWidth="1.5" strokeDasharray="0.4 0.25">
        <path d="M3 4.6 4.6 2.2M15.4 2.2 17 4.6M3 9.4 4.6 11.8M15.4 11.8 17 9.4" />
      </g>
    </Flag>
  ),
  hi: () => (
    <Flag bg="#FFFFFF">
      {band(0, 4.67, '#FF9933')}
      {band(9.33, 4.67, '#138808')}
      <circle cx="10" cy="7" r="1.7" fill="none" stroke="#000080" strokeWidth="0.5" />
      <circle cx="10" cy="7" r="0.4" fill="#000080" />
    </Flag>
  ),
  bn: () => <Flag bg="#006A4E"><circle cx="9" cy="7" r="4" fill="#F42A41" /></Flag>,
}

function FlagAuto() {
  return (
    <span className="flex w-5 shrink-0 justify-center text-faint" aria-hidden="true">
      <Languages className="h-4 w-4" />
    </span>
  )
}

const OPTIONS: Array<{ value: Language; label: string; flag: () => Shape }> = [
  { value: 'auto', label: 'Auto', flag: FlagAuto },
  ...LANGUAGES.map((l) => ({ value: l.code, label: l.name, flag: FLAGS[l.code] })),
]

export function LanguageSelect({
  value,
  onChange,
  ariaLabel,
  buttonClassName = '',
  align = 'left',
}: {
  value: Language
  onChange: (lang: Language) => void
  ariaLabel?: string
  buttonClassName?: string
  align?: 'left' | 'right'
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = OPTIONS.find((o) => o.value === value) ?? OPTIONS[0]

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-9 items-center gap-2 rounded-lg border border-app bg-elevated px-2.5 text-[13px] text-text-primary outline-none hover:bg-surface focus:border-brand ${buttonClassName}`}
      >
        {current.flag()}
        <span>{current.value === 'auto' ? t('settings.langAuto') : current.label}</span>
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-[80] mt-1 max-h-[min(60vh,420px)] min-w-[190px] overflow-y-auto nice-scroll rounded-lg border border-app bg-elevated py-1 shadow-lg ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              lang={o.value === 'auto' ? undefined : o.value}
              aria-selected={o.value === value}
              onClick={() => {
                onChange(o.value)
                setOpen(false)
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-surface ${
                o.value === value ? 'text-text-primary' : 'text-text-muted'
              }`}
            >
              {o.flag()}
              <span className="flex-1">
                {o.value === 'auto' ? t('settings.langAuto') : o.label}
              </span>
              {o.value === value && <Check className="h-4 w-4 text-brand" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
