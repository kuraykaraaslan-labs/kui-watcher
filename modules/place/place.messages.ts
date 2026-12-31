import type { Message } from '@/modules/channel/channel.types';

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const PlaceMessages = {
  NOT_FOUND: 'This place no longer exists.',
  EXISTS: 'There is a place with this name already.',
  WRONG_TOKEN: 'This token is not known.',
} as const;
export default PlaceMessages;

const plain = (subject: string, name: string, isAway: boolean, line: string, link: string): Message => ({ kind: 'PLACE', subject, text: `${line}\n\nPlaces: ${link}\n`, data: { place: { name, isAway, panel: link } } });
export const awayMessage = (name: string, link: string): Message => plain(`The place "${oneLine(name)}" is silent`, name, true, 'It has not called for 10 minutes. Until it is back, failures are not confirmed from there: the watcher decides alone.', link);
export const backMessage = (name: string, link: string): Message => plain(`The place "${oneLine(name)}" is back`, name, false, 'Failures are confirmed from there again.', link);
export const onlyHereMessage = ({ siteName, watchName, url, detail }: { siteName: string; watchName: string; url: string; detail: string | null }, link: string): Message => ({
  kind: 'ONE_PLACE', subject: `${oneLine(siteName)} is down from one place only`,
  text: [`${oneLine(watchName)} cannot be reached from the watcher${detail ? ` (${oneLine(detail).slice(0, 200)})` : ''}, but from another place it works. Perhaps the site blocks the watcher, or the way there is disturbed.`, url, `Watch: ${link}`].join('\n\n') + '\n',
  data: { watch: { site: siteName, watch: watchName, url, panel: link } },
});
