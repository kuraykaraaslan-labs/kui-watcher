import { createServer, type Server } from 'node:net';
import { testAddress } from './integration-env';
import { closing } from './world';

export type Received = { subject: string; to: string[]; text: string; at: number };

/** Just enough SMTP to receive a message. */
export async function startMailServer(): Promise<Received[]> {
  const received: Received[] = [];
  const server: Server = createServer((socket) => {
    let to: string[] = [];
    let data: string | null = null;
    socket.on('error', () => undefined).setEncoding('utf8').write('220 test\r\n');
    socket.on('data', (chunk: string) => {
      if (data !== null) data += chunk;
      else for (const line of chunk.split('\r\n').filter(Boolean)) {
        if (/^DATA/i.test(line)) { data = ''; socket.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else { if (/^RCPT/i.test(line)) to.push(/<(.*)>/.exec(line)![1]!); socket.write('250 ok\r\n'); }
      }
      if (data?.endsWith('\r\n.\r\n')) {
        const [head, ...body] = data.replaceAll('=\r\n', '').split('\r\n\r\n');
        received.push({ subject: /^Subject: (.*(?:\r\n .*)*)/m.exec(head!)![1]!.replace(/\r\n /g, ' '), to, text: body.join('\n\n'), at: Date.now() });
        [to, data] = [[], null];
        socket.write('250 ok\r\n');
      }
    });
  });
  const [host, port] = testAddress('25').split(':') as [string, string];
  await new Promise<void>((resolve) => server.listen(Number(port), host, resolve));
  closing.push(() => server.close());
  return received;
}
