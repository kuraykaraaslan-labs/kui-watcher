const AuthMessages = {
  UNAUTHORIZED: 'Sign in to continue.',
  FORBIDDEN: 'Your account is not allowed to do this.',
  SESSION_ENDED: 'Your session has ended. Sign in again.',
  SSO_OFF: 'Single sign-on is not set up on this server, so nobody can sign in.',
  SSO_LOGOUT_REFUSED: 'This is not a valid sign-out.',
  SSO: {
    EXPIRED: 'This sign-in has expired or was opened twice. Try again.',
    DENIED: 'This account may not use the panel.',
    ROLE: 'Your role there may not use the panel. An administrator can accept it under Settings, Who may sign in.',
    FAILED: 'The other site did not complete the sign-in. Try again in a moment.',
  },
  SIGNED_OUT: 'Signed out.',
} as const;

export default AuthMessages;
