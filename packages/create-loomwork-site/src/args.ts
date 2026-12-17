/** Command-line flags and the interactive questions for whatever the flags leave out. */
import { parseArgs } from 'node:util';
import { FRAMEWORK_INFO, FRAMEWORKS, SAMPLE_INFO, SAMPLES, isFramework, isSample, type Framework, type Sample } from './frameworks.js';

export interface Flags {
  framework?: Framework;
  sample?: Sample;
  dir?: string;
  yes: boolean;
  force: boolean;
  help: boolean;
  version: boolean;
}

export const DEFAULTS = { framework: 'nextjs' as Framework, sample: 'ember-and-oak' as Sample, dir: 'my-loomwork-site' };

export const USAGE = `Usage: create-loomwork-site [dir] [options]

Create a website on Loomwork from a starter kit.

Options
  --framework <name>  ${FRAMEWORKS.join(' | ')}
  --sample <set>      ${SAMPLES.join(' | ')}
  --dir <path>        Folder to create (or pass it as the first argument)
  --yes, -y           Don't ask; use defaults for anything not given
                      (${DEFAULTS.framework}, ${DEFAULTS.sample}, ./${DEFAULTS.dir})
  --force             Write into a folder that is not empty
  --help, -h          Show this help
  --version, -v       Show the version

Examples
  npx create-loomwork-site
  npx create-loomwork-site my-site --framework astro --sample harbor-table --yes
`;

export class UsageError extends Error {}

export function parseFlags(argv: string[]): Flags {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        framework: { type: 'string', short: 'f' },
        sample: { type: 'string', short: 's' },
        dir: { type: 'string', short: 'd' },
        yes: { type: 'boolean', short: 'y', default: false },
        force: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new UsageError(`Unexpected arguments: ${positionals.slice(1).join(' ')}`);
  if (values.dir && positionals[0] && values.dir !== positionals[0]) {
    throw new UsageError('Give the folder once: as the first argument or with --dir');
  }
  if (values.framework !== undefined && !isFramework(values.framework)) {
    throw new UsageError(`Unknown framework "${values.framework}". Choose one of: ${FRAMEWORKS.join(', ')}`);
  }
  if (values.sample !== undefined && !isSample(values.sample)) {
    throw new UsageError(`Unknown sample set "${values.sample}". Choose one of: ${SAMPLES.join(', ')}`);
  }
  const dir = values.dir ?? positionals[0];
  return {
    ...(values.framework ? { framework: values.framework as Framework } : {}),
    ...(values.sample ? { sample: values.sample as Sample } : {}),
    ...(dir ? { dir } : {}),
    yes: values.yes,
    force: values.force,
    help: values.help,
    version: values.version,
  };
}

export type Ask = (question: string) => Promise<string>;

/** Pick from a numbered list: accepts the number or the name; empty means the default. */
async function choose<T extends string>(ask: Ask, title: string, choices: readonly T[], describe: (c: T) => string, fallback: T): Promise<T> {
  const list = choices.map((c, i) => `  ${i + 1}. ${c.padEnd(18)} ${describe(c)}`).join('\n');
  for (let attempt = 0; attempt < 5; attempt++) {
    const answer = (await ask(`${title}\n${list}\nChoose 1-${choices.length} [${fallback}]: `)).trim();
    if (answer === '') return fallback;
    const byNumber = choices[Number(answer) - 1];
    if (/^\d+$/.test(answer) && byNumber) return byNumber;
    const byName = choices.find((c) => c === answer.toLowerCase());
    if (byName) return byName;
  }
  throw new UsageError(`No valid choice for "${title}"`);
}

export interface Answers {
  framework: Framework;
  sample: Sample;
  dir: string;
}

/** Fill in missing answers: defaults with --yes (or when there is no terminal), else ask. */
export async function resolveAnswers(flags: Flags, ask: Ask | null): Promise<Answers> {
  if (flags.yes || !ask) {
    return {
      framework: flags.framework ?? DEFAULTS.framework,
      sample: flags.sample ?? DEFAULTS.sample,
      dir: flags.dir ?? DEFAULTS.dir,
    };
  }
  const framework =
    flags.framework ?? (await choose(ask, 'Which framework?', FRAMEWORKS, (c) => FRAMEWORK_INFO[c].label, DEFAULTS.framework));
  const sample = flags.sample ?? (await choose(ask, 'Which sample content?', SAMPLES, (c) => SAMPLE_INFO[c], DEFAULTS.sample));
  const dir = flags.dir ?? ((await ask(`Folder to create [${DEFAULTS.dir}]: `)).trim() || DEFAULTS.dir);
  return { framework, sample, dir };
}
