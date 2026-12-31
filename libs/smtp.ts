/** With smtp:// the encryption begins after a word of the server, and somebody on the way could leave that word out. Only on this machine it is not needed. */
export function needsTls(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  return protocol === 'smtp:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}
