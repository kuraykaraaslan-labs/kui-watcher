import type { CheckReason } from './watch.types';

export const WATCHER_AWAY_DETAIL = 'The watcher was not running, or was far behind. Missed checks are not made up for.';

export const NO_NETWORK_DETAIL = 'The sites that are always there did not answer either, so the fault was on our side.';

const WatchMessages = {
  NOT_FOUND: 'This watch no longer exists.',
  IS_PAUSED: 'This watch is paused. Let it go on first.',
  FETCHER_AWAY: 'The fetcher does not answer, so nothing can be tried.',
  WRONG_KIND: 'This watch is of another kind.',
  IS_LINKED: 'A status page links this address. Sign in to the panel to change it.',
  RING: 'A watch cannot depend on itself, also not through others.',
  VALUE_MISSING: 'A header without a value was not stored before. Enter its value.',
  OTHER_HOST: 'The address leads to another server now. Enter the values of the headers again, so that they are not sent there by mistake.',
} as const;

/** For the panel and for messages. */
export const REASONS: Record<CheckReason, string> = {
  ADDRESS_REFUSED: 'Address refused',
  NAME_NOT_FOUND: 'Name not found',
  NAME_FAILED: 'Name server failed',
  CONNECTION_REFUSED: 'Connection refused',
  UNREACHABLE: 'Server not reachable',
  CONNECTION_LOST: 'Connection lost',
  TIMEOUT: 'No answer in time',
  CERTIFICATE: 'Certificate not valid',
  CERT_EXPIRED: 'Certificate has ended',
  CERT_NAME: 'Certificate for another name',
  CERT_INCOMPLETE: 'Certificate chain incomplete',
  TOO_MANY_REDIRECTS: 'Too many redirects',
  BAD_REDIRECT: 'Redirect not usable',
  BAD_ANSWER: 'Answer not readable',
  STATUS: 'Wrong status',
  TEXT_MISSING: 'Text missing',
  TEXT_PRESENT: 'Unwanted text',
  WATCHER_AWAY: 'Watcher was away',
  FETCHER_AWAY: 'Fetcher was away',
  NO_NETWORK: 'Own network was away',
  BLOCKED: 'Not let in',
  NEEDS_LOGIN: 'Needs a sign-in',
  ALMOST_EMPTY: 'Almost no text',
  PART_MISSING: 'Chosen part missing',
  NOT_A_PAGE: 'Not what was expected',
  ROBOTS: 'robots.txt says no',
  PATTERN: 'Pattern to ignore not usable',
  GREETING: 'Another greeting',
  RECORD: 'Record not as expected',
  NAME_ENDED: 'Registration has ended',
  NO_END: 'End not known',
  JOB_MISSING: 'Job did not call',
  JOB_FAILED: 'Job failed',
  JOB_STUCK: 'Job did not end',
  NO_BEAT: 'Waiting for the first call',
  MAIL: 'Mail may be refused',
  NO_ANSWER: 'Nobody answered',
  SILENT: 'Server does not report',
  NO_REPORT: 'No report',
  HOST: 'Hardware is failing',
  SERVICE: 'Service does not work',
  LIMIT: 'Over its limit',
  NOT_AGREED: 'Not as agreed',
};

export default WatchMessages;
