import { describe, expect, it } from 'vitest';
import { DEFAULTS, UsageError, parseFlags, resolveAnswers } from '../src/args.js';

describe('parseFlags', () => {
  it('reads every flag', () => {
    expect(parseFlags(['--framework', 'nuxt', '--sample', 'relay', '--dir', 'site', '--yes', '--force'])).toEqual({
      framework: 'nuxt',
      sample: 'relay',
      dir: 'site',
      yes: true,
      force: true,
      help: false,
      version: false,
    });
  });

  it('takes the folder as the first argument and supports = and short forms', () => {
    expect(parseFlags(['my-site', '--framework=astro', '-y'])).toMatchObject({ dir: 'my-site', framework: 'astro', yes: true });
  });

  it('rejects unknown frameworks, samples and flags', () => {
    expect(() => parseFlags(['--framework', 'rails'])).toThrow(UsageError);
    expect(() => parseFlags(['--sample', 'nope'])).toThrow(/Unknown sample set/);
    expect(() => parseFlags(['--nope'])).toThrow(UsageError);
    expect(() => parseFlags(['a', 'b'])).toThrow(/Unexpected/);
    expect(() => parseFlags(['a', '--dir', 'b'])).toThrow(/once/);
  });
});

describe('resolveAnswers', () => {
  const base = { yes: false, force: false, help: false, version: false };

  it('uses defaults with --yes or without a terminal', async () => {
    expect(await resolveAnswers({ ...base, yes: true }, null)).toEqual(DEFAULTS);
    expect(await resolveAnswers({ ...base, framework: 'aspnetcore' }, null)).toEqual({ ...DEFAULTS, framework: 'aspnetcore' });
  });

  it('asks only for what the flags leave out, by number or name', async () => {
    const questions: string[] = [];
    const replies = ['9', 'sveltekit', '', 'site-x'];
    const answers = await resolveAnswers({ ...base }, async (q) => {
      questions.push(q);
      return replies.shift()!;
    });
    expect(answers).toEqual({ framework: 'sveltekit', sample: DEFAULTS.sample, dir: 'site-x' });
    expect(questions).toHaveLength(4); // "9" is out of range, so the framework is asked again
    expect(questions[0]).toContain('1. nextjs');

    const numbered = await resolveAnswers({ ...base, dir: 'd' }, async (q) => (q.startsWith('Which framework') ? '2' : '4'));
    expect(numbered).toEqual({ framework: 'astro', sample: 'relay', dir: 'd' });
  });
});
