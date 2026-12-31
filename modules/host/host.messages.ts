import { serverEnv } from '@/libs/env.server';

const HostMessages = {
  NOT_FOUND: 'This server no longer exists.',
  EXISTS: 'Another server has this name already.',
  WRONG_TOKEN: 'This token is not valid.',
  TOO_LARGE: 'This report is too large.',
  UNKNOWN_TOPIC: 'The server does not report one of these any more. Load the page again.',
  NOT_THIS_STATE: 'This changed since the page was loaded. Look at it again.',
  NOT_ITS_ADDRESS: (address: string): string => `${address} does not belong to this server, as far as its agent knows.`,
  NOT_READ: 'The agent does not tell this at the moment: look at kui-watcher-agent-root.timer.',
  NOT_TRIED: 'Its ports have not all been tried yet. The first time takes about half an hour for each address.',
  NOT_ASKED: 'The provider did not answer for more than 3 hours: look under Settings, Providers.',
  NO_WAY: 'There is no way to this address from here',
  ALL_OPEN: 'It seems to answer on every port, so nothing can be said',
  GONE_ADDRESS: 'This address does not belong to the server any more',
  NEVER: 'Its agent has not reported yet.',
  NOTHING_NEW: 'The server does not report, so nothing is known about this.',
  WE_WERE_AWAY: 'The watcher was away when the server should have reported.',
  SILENT: 'No report for more than 3 minutes: it is off, has no network, or its agent does not run.',
  ALL_SILENT: 'No report for more than 3 minutes. All servers are silent, so perhaps the panel cannot be reached from outside.',
  WAS_OFF: (since: Date): string => `It was off or started again; it is up since ${since.toLocaleString('en-GB', { timeZone: serverEnv().TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}.`,
  NO_NETWORK: 'It ran all the time and only had no way to the watcher. Its values of that time are here now.',
  AGENT_STOOD: 'It ran all the time, but its agent did not.',
} as const;

export default HostMessages;
