'use client';

export function Time({ value }: { value: string }) {
  return <time dateTime={value} className="whitespace-nowrap">{new Date(value).toLocaleString('en-GB')}</time>;
}
