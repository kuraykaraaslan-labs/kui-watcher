import Link from 'next/link';
import { EmptyState } from '@kuraykaraaslan/kui-react/ui';

export default function NotFound() {
  return (
    <main id="main-content">
      <EmptyState title="Page not found" action={<Link href="/" className="text-sm text-primary hover:underline">Go to the overview</Link>} />
    </main>
  );
}
