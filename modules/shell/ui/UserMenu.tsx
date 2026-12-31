'use client';

import { faRightFromBracket } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Button } from '@kuraykaraaslan/kui-react/ui';
import { useEffect, useState } from 'react';
import { axiosInstance } from '@/libs/axios';
import type { SafeUser } from '@/modules/user/user.types';

export function UserMenu() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    axiosInstance.get<{ user: SafeUser }>('/system/auth/me').then(({ data }) => setUser(data.user), () => undefined);
  }, []);

  async function signOut() {
    setFailed(false);
    try {
      await axiosInstance.post('/system/auth/logout');
      // A full page load on purpose: it drops everything the signed-out page still holds in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login');
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      {failed && <span role="alert" className="text-sm text-error">Sign-out failed</span>}
      <span className="hidden max-w-64 truncate text-sm text-text-secondary sm:block">{user?.name}</span>
      <Button variant="ghost" size="sm" iconOnly aria-label="Sign out" onClick={() => void signOut()}>
        <FontAwesomeIcon icon={faRightFromBracket} className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
