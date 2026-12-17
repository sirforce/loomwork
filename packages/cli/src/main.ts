/** The `loomwork` command line. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generateCSharp } from './csharp.js';
import { fetchModel } from './fetch.js';
import { normalizeModel } from './model.js';
import { generateTypeScript } from './typescript.js';

export const USAGE = `Usage: loomwork <command> [options]

Commands
  codegen   Generate types for your content model (page types, collections) and forms

loomwork codegen [options]
  --out <path>         Output file (default: loomwork.d.ts, or LoomworkContent.cs with --lang csharp; "-" for stdout)
  --lang <ts|csharp>   TypeScript declarations (default) or C# records for System.Text.Json
  --namespace <name>   C# namespace (default: Loomwork.Content)
  --form <key>         Include a published form's answer type (repeat for more; or LOOMWORK_FORMS=a,b)
  --check              Don't write; exit 1 when the file is missing or out of date (for CI)
  --api-url <url>      Loomwork API (default: LOOMWORK_API_URL)
  --token <key>        A read key (default: LOOMWORK_READ_TOKEN)
  --input <file>       Read the model from a JSON file instead of the API
                       ({ "page_types": [...], "collections": [...], "forms": [...] }, e.g. a sample's schema.json)

LOOMWORK_* settings are read from the environment, then from .env.local and .env in the current folder.

Examples
  loomwork codegen
  loomwork codegen --out src/loomwork.d.ts --form contact --form newsletter
  loomwork codegen --lang csharp --namespace MySite.Content --out Content/Loomwork.cs
  loomwork codegen --check
`;

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

/** LOOMWORK_* values from .env files in a folder (.env.local wins over .env). */
export function readDotEnv(cwd: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of ['.env', '.env.local']) {
    const file = join(cwd, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?(LOOMWORK_[A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (m) out[m[1]!] = m[2]!.trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return out;
}

const NAMESPACE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

class UsageError extends Error {}

const version = () => {
  const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  return (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version;
};

export async function main(argv: string[], io: CliIo): Promise<number> {
  try {
    const [command, ...rest] = argv;
    if (!command || command === '--help' || command === '-h' || command === 'help') {
      io.stdout(USAGE);
      return command ? 0 : 2;
    }
    if (command === '--version' || command === '-v') {
      io.stdout(version());
      return 0;
    }
    if (command !== 'codegen') throw new UsageError(`Unknown command "${command}"`);
    return await codegen(rest, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`${e.message}\n\n${USAGE}`);
      return 2;
    }
    io.stderr(`loomwork: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

async function codegen(argv: string[], io: CliIo): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      options: {
        out: { type: 'string', short: 'o' },
        lang: { type: 'string', default: 'ts' },
        namespace: { type: 'string', default: 'Loomwork.Content' },
        form: { type: 'string', multiple: true, default: [] },
        check: { type: 'boolean', default: false },
        'api-url': { type: 'string' },
        token: { type: 'string' },
        input: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }));
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  if (values.help) {
    io.stdout(USAGE);
    return 0;
  }
  const lang = values.lang === 'typescript' ? 'ts' : values.lang === 'cs' || values.lang === 'c#' ? 'csharp' : values.lang;
  if (lang !== 'ts' && lang !== 'csharp') throw new UsageError(`--lang must be ts or csharp, not "${values.lang}"`);
  if (!NAMESPACE.test(values.namespace)) throw new UsageError(`Not a valid C# namespace: "${values.namespace}"`);

  const fileEnv = readDotEnv(io.cwd);
  const setting = (name: string) => io.env[name] || fileEnv[name] || undefined;
  const forms = [
    ...values.form,
    ...(setting('LOOMWORK_FORMS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ];

  let model;
  if (values.input) {
    model = normalizeModel(JSON.parse(readFileSync(resolve(io.cwd, values.input), 'utf8')));
  } else {
    const apiUrl = values['api-url'] ?? setting('LOOMWORK_API_URL');
    const token = values.token ?? setting('LOOMWORK_READ_TOKEN');
    if (!apiUrl || !token) {
      throw new UsageError('Set LOOMWORK_API_URL and LOOMWORK_READ_TOKEN (environment or .env), pass --api-url and --token, or use --input');
    }
    model = await fetchModel({ apiUrl, token, forms, ...(io.fetch ? { fetch: io.fetch } : {}) });
  }

  const output = lang === 'csharp' ? generateCSharp(model, values.namespace) : generateTypeScript(model);
  const out = values.out ?? (lang === 'csharp' ? 'LoomworkContent.cs' : 'loomwork.d.ts');
  const summary = `${model.pageTypes.length} page types, ${model.collections.length} collections, ${model.forms.length} forms`;

  if (out === '-') {
    if (values.check) throw new UsageError('--check needs a file (--out <path>)');
    io.stdout(output);
    return 0;
  }
  const target = resolve(io.cwd, out);
  const shown = relative(io.cwd, target) || out;
  if (values.check) {
    const current = existsSync(target) ? readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : null;
    if (current === output) {
      io.stdout(`${shown} is up to date (${summary}).`);
      return 0;
    }
    io.stderr(`${shown} is ${current === null ? 'missing' : 'out of date'}. Run: loomwork codegen${lang === 'csharp' ? ' --lang csharp' : ''}${values.out ? ` --out ${values.out}` : ''}${values.form.map((f) => ` --form ${f}`).join('')}`);
    return 1;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, output);
  io.stdout(`Wrote ${shown} (${summary}).`);
  return 0;
}
