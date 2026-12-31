import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SkipLink } from '@kuraykaraaslan/kui-react/ui';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'kui-watcher', template: '%s | kui-watcher' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // next-themes sets the class before React starts, so the attribute differs from the server's on purpose.
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <SkipLink />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
