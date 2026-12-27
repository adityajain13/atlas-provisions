import type { ReactNode } from 'react';
import { ProduceDrift } from './ProduceDrift';

// Content column. The bottom padding keeps content clear of the fixed TabBar.
// On desktop the app shell supplies the width and gutters; `centered` is the narrow sign-in card.
// `drift` puts the faint produce drawings behind the content. Only the main screens ask for it, never a dialog.
export function Page({ children, centered = false, drift = false }: { children: ReactNode; centered?: boolean; drift?: boolean }) {
  const base = centered
    ? 'mx-auto max-w-[480px] px-6 pb-28 lg:w-full lg:max-w-[420px] lg:pb-0'
    : 'mx-auto max-w-[480px] px-6 pb-28 lg:max-w-none lg:px-0 lg:pb-16';
  return (
    <main className={drift ? `${base} relative isolate` : base}>
      {drift && <ProduceDrift />}
      {children}
    </main>
  );
}
