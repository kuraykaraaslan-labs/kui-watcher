'use client';

import { SearchBar } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** In the top bar. Looks when Enter is pressed. */
export function SearchBox() {
  const router = useRouter();
  const [words, setWords] = useState('');
  return (
    <form role="search" className="w-36 sm:w-64" onSubmit={(event) => { event.preventDefault(); if (words.trim().length > 1) router.push(`/search?q=${encodeURIComponent(words.trim())}`); }}>
      <SearchBar id="search" label="Search" placeholder="Search" maxLength={100} value={words} onChange={setWords} onClear={() => setWords('')} />
    </form>
  );
}
