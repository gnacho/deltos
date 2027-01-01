import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Renders a dialog at the top level. Pages live inside <main>, whose
 *  view-transition-name makes a stacking context below the header and the
 *  bottom bar, so a dialog rendered there ends up covered by both. */
export function Overlay({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
