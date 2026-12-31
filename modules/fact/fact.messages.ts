import type { Message } from '@/modules/channel/channel.types';

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const inDays = (days: number): string => (days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

const FactMessages = {
  NO_BEAT: 'There is no such address for a job.',
  ending: ({ siteName, host, isName, at, days }: { siteName: string; host: string; isName: boolean; at: Date; days: number }, link: string): Message => {
    const what = isName ? `the registration of ${host}` : `the certificate of ${host}`;
    return {
      kind: 'ENDING', subject: `${oneLine(siteName)}: ${what} ends ${inDays(days)}`,
      text: [`It ends on ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC.`, isName ? 'Renew it at the registrar, or somebody else can take the name.' : 'Usually it is replaced by itself before this. Look why that did not happen.', `Watch: ${link}`].join('\n\n') + '\n',
      data: { ending: { site: siteName, host, what: isName ? 'DOMAIN' : 'CERTIFICATE', endsAt: at, days, panel: link } },
    };
  },
} as const;

export default FactMessages;
