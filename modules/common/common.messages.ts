const CommonMessages = {
  NOT_FOUND: 'Not found.',
  INVALID_JSON: 'The request body is not valid JSON.',
  TOO_LARGE: 'This is too much at once.',
  TOO_MANY_REQUESTS: 'Too many requests. Wait a minute and try again.',
  UNAVAILABLE: 'The service is not available right now. Try again shortly.',
  FOREIGN_REQUEST: 'Changes are accepted from the panel itself only.',
  INTERNAL_ERROR: 'Something went wrong.',
} as const;

export default CommonMessages;
