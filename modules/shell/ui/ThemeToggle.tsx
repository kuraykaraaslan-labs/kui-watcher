'use client';

import { faMoon, faSun } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Button } from '@kuraykaraaslan/kui-react/ui';
import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/** Built on next-themes: kui-react's ThemeSwitcher sets the class after the first paint, so a dark page would flash white. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  // The server cannot know the stored theme, so the icon is chosen after hydration.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const dark = mounted && resolvedTheme === 'dark';
  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <FontAwesomeIcon icon={dark ? faSun : faMoon} className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}
