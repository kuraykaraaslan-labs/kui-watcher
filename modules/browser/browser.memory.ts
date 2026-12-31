import { readdir, readFile } from 'node:fs/promises';

const PAGE_BYTES = 4096;

/** The processes that belong to each other, from /proc: a browser is many. */
async function tree(): Promise<Map<number, number[]>> {
  const children = new Map<number, number[]>();
  await Promise.all((await readdir('/proc')).filter((name) => /^\d+$/.test(name)).map(async (name) => {
    const text = await readFile(`/proc/${name}/stat`, 'utf8').catch(() => '');
    // The name of a program may hold spaces and brackets, so the fields are counted after it.
    const parent = Number(text.slice(text.lastIndexOf(')') + 2).split(' ')[1]);
    if (text) children.set(parent, [...(children.get(parent) ?? []), Number(name)]);
  }));
  return children;
}
export async function descendantsOf(pid: number): Promise<number[]> {
  const children = await tree();
  const found: number[] = [];
  for (const queue = [pid]; queue.length > 0;) { const next = queue.pop()!; found.push(next); queue.push(...(children.get(next) ?? [])); }
  return found;
}

/** Of our own children, the one that is the browser. */
export async function browserPid(): Promise<number | null> {
  for (const pid of (await tree()).get(process.pid) ?? []) if ((await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).includes('--remote-debugging-pipe')) return pid;
  return null;
}

/** What they use together. What they share is counted once. */
export async function memoryOf(pids: number[]): Promise<number> {
  const each = await Promise.all(pids.map(async (pid) => (await readFile(`/proc/${pid}/statm`, 'utf8').catch(() => '')).split(' ').map(Number)));
  const own = each.reduce((sum, [, resident = 0, shared = 0]) => sum + Math.max(0, resident - shared), 0);
  return (own + Math.max(0, ...each.map(([, , shared = 0]) => shared))) * PAGE_BYTES;
}

export function killAll(pids: number[]): void {
  for (const pid of pids) try { process.kill(pid, 'SIGKILL'); } catch { /* It has ended already. */ }
}
