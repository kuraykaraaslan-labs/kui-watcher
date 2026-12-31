const SsoMessages = {
  LAST_ROLE: 'At least one role must be accepted, or nobody could sign in.',
  OWN_ROLE: 'You are signed in by this role yourself. Accept another role that you have, sign in again, and then refuse this one.',
  STILL_ACCEPTED: 'Refuse this role before you remove it from the list.',
} as const;

export default SsoMessages;
