const ChannelMessages = {
  NOT_FOUND: 'This channel no longer exists.',
  TARGET_MISSING: 'Enter where the messages go, and the token or password that is needed for it.',
  TOKEN_MISSING: 'Enter the token of the bot first.',
  NO_MAIL_SERVER: 'No mail server is set up on this server. SMTP_URL and MAIL_FROM belong in its settings.',
  KIND_FIXED: 'The kind of a channel cannot be changed. Add another one.',
  FETCHER_AWAY: 'The fetcher does not answer, and it is what calls other services.',
  notSent: (reason: string): string => `The message could not be sent: ${reason}`,
} as const;

/** What the codes of the services mean. */
export const ServiceWarning: { NETGSM: Record<string, string> } = {
  NETGSM: {
    30: 'User or password is wrong, or its API is not allowed for this user or from this address', 40: 'The recording does not exist', 45: 'There is no number to call', 70: 'Something is missing or wrong in the order',
  },
};

export default ChannelMessages;
