import { serverEnv } from '@/libs/env.server';

const HostMessages = {
  NOT_FOUND: 'This server no longer exists.',
  EXISTS: 'Another server has this name already.',
  WRONG_TOKEN: 'This token is not valid.',
  TOO_LARGE: 'This report is too large.',
  UNKNOWN_TOPIC: 'The server does not report one of these any more. Load the page again.',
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
