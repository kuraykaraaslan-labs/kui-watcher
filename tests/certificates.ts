import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DAY_MS = 86_400_000;
const stamp = (days: number): string => `${new Date(Date.now() + days * DAY_MS).toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;

/** An authority of our own for one test, with openssl. `file` is its certificate, for NODE_EXTRA_CA_CERTS. */
export function authority() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kui-ca-'));
  const at = (name: string): string => path.join(folder, name);
  const run = (...words: string[]): void => { execFileSync('openssl', words, { cwd: folder, stdio: 'ignore' }); };
  const newKey = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
  writeFileSync(at('index.txt'), '');
  writeFileSync(at('ca.cnf'), '[ca]\ndefault_ca=x\n[x]\ndatabase=index.txt\nnew_certs_dir=.\nrand_serial=yes\ndefault_md=sha256\npolicy=p\nunique_subject=no\n[p]\ncommonName=supplied\n');
  run('req', '-x509', ...newKey, '-keyout', 'root.key', '-out', 'root.pem', '-subj', '/CN=Test root', '-days', '30', '-addext', 'basicConstraints=critical,CA:TRUE');
  function issue(name: string, { from = -30, to = 60, by = 'root', extension = 'subjectAltName=IP:127.0.0.1' } = {}) {
    run('req', ...newKey, '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${name}`);
    writeFileSync(at(`${name}.ext`), `${extension}\n`);
    run('ca', '-batch', '-notext', '-config', 'ca.cnf', '-cert', `${by}.pem`, '-keyfile', `${by}.key`, '-in', `${name}.csr`, '-out', `${name}.pem`, '-startdate', stamp(from), '-enddate', stamp(to), '-extfile', `${name}.ext`);
    return { key: readFileSync(at(`${name}.key`)), cert: readFileSync(at(`${name}.pem`)) };
  }
  return { file: at('root.pem'), issue };
}
