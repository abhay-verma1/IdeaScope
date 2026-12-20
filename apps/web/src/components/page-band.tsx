import type { ReactNode } from 'react';

export function PageBand({ children }: { children?: ReactNode }) {
  return <div className="hero-band">{children}</div>;
}
