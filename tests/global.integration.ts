import { execFileSync } from 'node:child_process';
import { applyTestServices } from './integration-env';

/** Applies the real migrations through the real command, so a broken migration fails the tests. */
export default function setup(): void {
  applyTestServices();
  execFileSync('npm', ['run', '-s', 'migration:run'], { stdio: 'inherit', env: process.env });
}
