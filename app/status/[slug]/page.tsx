import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isTooMuch } from '@/libs/rate-limit';
import CommonMessages from '@/modules/common/common.messages';
import StatusPageService from '@/modules/status_page/status_page.service';
import { PublicStatus } from '@/modules/status_page/ui/PublicStatus';

type Props = { params: Promise<{ slug: string }> };
const SLUG = /^[a-z0-9-]{1,60}$/;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = SLUG.test(slug) ? await StatusPageService.open(slug) : null;
  // Without the name of this program: visitors know only the owner.
  return { title: { absolute: page?.title ?? 'Not found' } };
}

export default async function StatusPageRoute({ params }: Props) {
  // Made for each visitor, from what is kept for some seconds.
  const isRefused = isTooMuch(await headers(), 'page');
  const { slug } = await params;
  if (isRefused) return <p className="p-8 text-center">{CommonMessages.TOO_MANY_REQUESTS}</p>;
  const page = SLUG.test(slug) ? await StatusPageService.open(slug) : null;
  if (!page) notFound();
  return <PublicStatus page={page} />;
}
