import type { Metadata } from 'next';
import { safeNextPath } from '@/libs/utils/safe-next-path';
import { LoginForm } from '@/modules/auth/ui/LoginForm';
import { ThemeToggle } from '@/modules/shell/ui/ThemeToggle';
import { ssoSettings } from '@/modules/sso/sso.client';
import { SsoFailureEnum } from '@/modules/sso/sso.types';

export const metadata: Metadata = { title: 'Sign in' };

type Query = { next?: string | string[]; sso?: string | string[] };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { next, sso: failure } = await searchParams;
  const sso = ssoSettings();
  return (
    <main id="main-content" className="relative flex min-h-dvh items-center justify-center p-4">
      <div className="absolute end-4 top-4"><ThemeToggle /></div>
      <LoginForm
        nextPath={safeNextPath(typeof next === 'string' ? next : null)}
        ssoHost={sso ? new URL(sso.issuer).host : null}
        ssoFailure={SsoFailureEnum.safeParse(failure).data ?? null}
      />
    </main>
  );
}
