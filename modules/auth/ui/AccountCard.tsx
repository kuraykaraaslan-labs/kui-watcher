'use client';

import { AlertBanner, Card, Spinner } from '@kuraykaraaslan/kui-react/ui';
import { useEffect, useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import type { SafeUser } from '@/modules/user/user.types';

export function AccountCard() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    axiosInstance.get<{ user: SafeUser }>('/system/auth/me')
      .then(({ data }) => setUser(data.user), (failure) => setError(errorMessage(failure)));
  }, []);

  if (error) return <AlertBanner variant="error" message={error} />;
  if (!user) return <Spinner />;
  return (
    <Card>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-text-secondary">Name</dt>
        <dd className="break-all text-text-primary">{user.name}</dd>
        <dt className="text-text-secondary">Role</dt>
        <dd className="text-text-primary">{user.userRole}</dd>
      </dl>
    </Card>
  );
}
