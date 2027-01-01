import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button that opens a small menu. Closes outside, with Escape or on pick. */
export function Popover({
  content,
  label,
  title,
  buttonClassName,
  className,
  children,
}: {
  content: (close: () => void) => ReactNode;
  label?: string;
  title?: string;
  buttonClassName: string;
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={`relative ${className}`} ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={title}
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1.5 w-max min-w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-app bg-surface py-1 shadow-2xl"
        >
          {content(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
