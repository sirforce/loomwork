/** create-loomwork-site: parse flags, ask for the rest, scaffold, print the next steps. */
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { USAGE, UsageError, parseFlags, resolveAnswers, type Ask } from './args.js';
import { detectPackageManager, nextSteps, scaffold } from './scaffold.js';
import { packageRoot } from './source.js';

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** null: never ask (no terminal). */
  ask: Ask | null;
  cwd: string;
}

function terminalIo(): Io & { close: () => void } {
  const interactive = !!process.stdin.isTTY && !!process.stdout.isTTY;
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  return {
    stdout: (t) => process.stdout.write(t + '\n'),
    stderr: (t) => process.stderr.write(t + '\n'),
    ask: rl ? (q) => rl.question(q) : null,
    cwd: process.cwd(),
    close: () => rl?.close(),
  };
}

export async function main(argv: string[], io?: Io): Promise<number> {
  const owned = io ? null : terminalIo();
  const out = io ?? owned!;
  try {
    const flags = parseFlags(argv);
    if (flags.help) {
      out.stdout(USAGE);
      return 0;
    }
    if (flags.version) {
      out.stdout((JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8')) as { version: string }).version);
      return 0;
    }
    const answers = await resolveAnswers(flags, out.ask);
    owned?.close();
    const result = scaffold({ ...answers, dir: resolve(out.cwd, answers.dir), force: flags.force, cwd: out.cwd });
    out.stdout(
      '\n' +
        nextSteps({
          framework: answers.framework,
          sample: answers.sample,
          dir: result.dir,
          relativeDir: relative(out.cwd, result.dir) || '.',
          keysFromDemo: result.keysFromDemo,
          pm: detectPackageManager(),
        })
    );
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      out.stderr(`${e.message}\n\n${USAGE}`);
      return 2;
    }
    out.stderr(e instanceof Error ? e.message : String(e));
    return 1;
  } finally {
    owned?.close();
  }
}
