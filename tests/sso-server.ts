import { createHash, generateKeyPairSync, randomUUID, type KeyObject } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import jwt from 'jsonwebtoken';

const newKey = () => ({ kid: randomUUID(), ...generateKeyPairSync('rsa', { modulusLength: 2048 }) });
type Key = { kid: string; publicKey: KeyObject; privateKey: KeyObject };

/** Behaves like a single sign-on by OpenID Connect: checks what a real one checks, and signs with a real key. */
export class SsoServer {
  key: Key = newKey();
  keyRequests = 0;
  /** What the next person is and how they signed in. */
  person: Record<string, unknown> = {};
  /** Changes the ID token before it is signed. */
  forge: (claims: Record<string, unknown>) => { claims?: Record<string, unknown>; key?: Key; header?: object } = () => ({});
  private readonly codes = new Map<string, URLSearchParams>();
  private readonly server: Server;

  constructor(private readonly address: string, readonly clientId: string, private readonly secret: string) {
    this.server = createServer((request, response) => {
      const json = (status: number, body: object): void => { response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)); };
      if (request.url === '/sso/jwks') { this.keyRequests++; return json(200, { keys: [{ ...this.key.publicKey.export({ format: 'jwk' }), kid: this.key.kid, alg: 'RS256', use: 'sig' }] }); }
      let text = '';
      request.on('data', (chunk) => { text += chunk; }).on('end', () => {
        if (request.url !== '/sso/token' || request.method !== 'POST') return json(404, {});
        if (request.headers.authorization !== `Basic ${Buffer.from(`${this.clientId}:${this.secret}`).toString('base64')}`) return json(401, { error: 'invalid_client' });
        const form = new URLSearchParams(text);
        const asked = this.codes.get(form.get('code') ?? '');
        this.codes.delete(form.get('code') ?? '');
        const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
        if (!asked || asked.get('redirect_uri') !== form.get('redirect_uri') || asked.get('code_challenge') !== challenge) return json(400, { error: 'invalid_grant' });
        const claims = { nonce: asked.get('nonce'), auth_time: Math.floor(Date.now() / 1000), ...this.person };
        const { claims: changed = claims, key = this.key, header = {} } = this.forge(claims);
        json(200, { access_token: 'x', token_type: 'Bearer', expires_in: 600, id_token: this.sign(changed, key, header) });
      });
    });
  }
  get issuer(): string { return `http://${this.address}`; }

  sign(claims: object, key = this.key, header: object = {}): string {
    return jwt.sign({ iss: this.issuer, aud: this.clientId, exp: Math.floor(Date.now() / 1000) + 300, ...claims }, key.privateKey, { algorithm: 'RS256', keyid: key.kid, header: { alg: 'RS256', ...header } });
  }
  /** The person says yes; returns what the browser brings back. */
  agree(url: string): URLSearchParams {
    const asked = new URL(url).searchParams;
    const code = randomUUID();
    this.codes.set(code, asked);
    return new URLSearchParams({ code, state: asked.get('state')!, iss: this.issuer });
  }
  static newKey = newKey;
  async start(): Promise<void> { const [host, port] = this.address.split(':'); await new Promise<void>((resolve) => { this.server.listen(Number(port), host, resolve); }); }
  async stop(): Promise<void> { this.server.closeAllConnections(); await new Promise((resolve) => { this.server.close(resolve); }); }
}
