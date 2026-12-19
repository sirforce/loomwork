/**
 * Variables (spec 066): one resolver for everywhere a form pipeline takes text. The escape is chosen by where the
 * value goes, never by the author, and nothing a respondent types can break out of the place it lands in.
 */
import { describe, it, expect } from 'vitest';
import {
  resolveText, resolveUrl, resolveUrlPath, resolveJson, resolveHeader, resolveEmails, resolveValue,
  templateVariables, validateTemplate, validateUrlPathTemplate, validateJsonTemplate, validateCapturePath, readPath, captureOutputs,
  CAPTURE_MAX_BYTES, CAPTURE_VALUE_MAX, renderTemplate, maskUrlSecrets, maskJsonSecrets, isSecretName,
  type FormDefinition, type VariableContext, type VariableScope,
} from '../src/index.js';

const def: FormDefinition = {
  fields: [
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'name', type: 'short_text', label: 'Your name' },
    { key: 'topic', type: 'dropdown', label: 'Topic', options: [{ value: 'sales', label: 'Sales team' }, { value: 'help', label: 'Support' }] },
    { key: 'message', type: 'long_text', label: 'Message' },
    { key: 'budget', type: 'number', label: 'Budget' },
    { key: 'agree', type: 'checkbox', label: 'Agree' },
  ] as FormDefinition['fields'],
};

const ctx = (over: Partial<VariableContext> = {}): VariableContext => ({
  def,
  answers: { email: 'ana@example.com', name: 'Ana Ruiz', topic: 'sales', message: 'Line one\nLine two', budget: 1200, agree: true },
  hidden: { campaign: 'spring' },
  score: 7,
  form: { id: 'form_1', key: 'contact', name: 'Contact us' },
  submission: { id: 'sub_9', created_at: '2026-12-18T10:00:00.000Z', status: 'new' },
  outputs: { crm: { id: 'L-42', owner: 'sales@example.com', score: 88, vip: true } },
  reviews: { legal: { decision: 'approve', comment: 'Fine by me', by: 'lee@example.com' } },
  ...over,
});
const withAnswer = (key: string, value: unknown) => ctx({ answers: { ...ctx().answers, [key]: value } });

describe('what a variable is', () => {
  it('reads every namespace', () => {
    const t = '{answers.name} | {name} | {topic} | {name:label} | {score} | {form_name} | {hidden.campaign} | {submission.id} | {submission.created_at} | {submission.status} | {form.name} | {form.key} | {steps.crm.output.id} | {steps.crm.output.score} | {review.legal.decision} | {review.legal.comment} | {review.legal.by}';
    expect(resolveText(t, ctx(), { singleLine: true })).toBe(
      'Ana Ruiz | Ana Ruiz | Sales team | Your name | 7 | Contact us | spring | sub_9 | 2026-12-18T10:00:00.000Z | new | Contact us | contact | L-42 | 88 | approve | Fine by me | lee@example.com'
    );
  });

  it('keeps what the old renderer did, exactly', () => {
    for (const t of ['Hello {name}, about {topic}', '{all_fields}', '[{form_name}] {score}', '{hidden.campaign}{hidden.nope}', 'Braces {like this} and {unknown_thing} stay', '{name:label}: {name}']) {
      expect(resolveText(t, ctx())).toBe(renderTemplate(t, def, { answers: ctx().answers, hidden: ctx().hidden!, score: 7, formName: 'Contact us' }));
    }
  });

  it('lists the variables of a template, and only real ones', () => {
    expect(templateVariables('Hi {name}, {steps.crm.output.id} {review.legal.by} {not a var} {} {a.b.c.d.e.f.g}').map((v) => v.name)).toEqual(['name', 'steps.crm.output.id', 'review.legal.by', 'a.b.c.d.e.f.g']);
  });

  it('never reaches anything that is not in the table', () => {
    const tries = ['{env.DATABASE_URL}', '{process.env.SECRET}', '{secrets.key}', '{settings.notify.to}', '{__proto__}', '{constructor}', '{answers.__proto__}', '{answers.constructor}', '{hidden.__proto__}', '{steps.__proto__.output.x}', '{steps.crm.output.__proto__}', '{steps.crm.output.constructor}', '{review.__proto__.decision}', '{review.legal.constructor}', '{submission.__proto__}', '{form.constructor}'];
    for (const t of tries) {
      const out = resolveText(`[${t}]`, ctx());
      expect(out === `[${t}]` || out === '[]', `${t} -> ${out}`).toBe(true);
      expect(out).not.toMatch(/function|object Object|native code/);
    }
    expect(resolveValue('steps.crm.output.toString', ctx()).value).toBeUndefined();
  });
});

describe('text', () => {
  it('removes control characters, keeps line breaks in a body and not in a subject', () => {
    const c = withAnswer('name', 'A\u0000na\u0007\u001b[31m \u202eevil\r\nBcc: x@y.test');
    expect(resolveText('Hi {name}', c)).toBe('Hi Ana[31m \u202eevil\nBcc: x@y.test'.replace('\u202e', ''));
    expect(resolveText('Hi {name}', c, { singleLine: true })).toBe('Hi Ana[31m evil Bcc: x@y.test');
  });

  it('a missing value leaves no gap', () => {
    const c = ctx({ answers: { name: 'Ana' }, outputs: {} });
    expect(resolveText('Dear {name} {message}, thanks', c)).toBe('Dear Ana, thanks');
    expect(resolveText('Ref: {steps.crm.output.id}\n{message}\nBye', ctx({ answers: {}, outputs: { crm: { id: 'L-1' } } }))).toBe('Ref: L-1\nBye');
    expect(resolveText('{message}', c)).toBe('');
  });

  it('keeps unicode, right-to-left text and emoji as written', () => {
    const c = withAnswer('name', 'Zoë 🌿 مرحبا 日本語');
    expect(resolveText('{name}!', c)).toBe('Zoë 🌿 مرحبا 日本語!');
  });

  it('does not resolve what a respondent typed as a variable', () => {
    expect(resolveText('{name}', withAnswer('name', '{steps.crm.output.owner} {email} {all_fields}'))).toBe('{steps.crm.output.owner} {email} {all_fields}');
  });
});

describe('url', () => {
  it('encodes every value', () => {
    const c = withAnswer('name', 'a&b=c d/e?f#g');
    expect(resolveUrl('https://example.com/thanks?n={name}&t={topic}', c)).toBe('https://example.com/thanks?n=a%26b%3Dc%20d%2Fe%3Ff%23g&t=Sales%20team');
  });

  it('stays http(s), whatever is typed', () => {
    expect(resolveUrl('{name}', withAnswer('name', 'javascript:alert(1)'))).toBe('');
    expect(resolveUrl('{name}://x', withAnswer('name', 'javascript'))).toBe('://x');
    expect(resolveUrl('https://example.com/{name}', withAnswer('name', '//evil.test/@'))).toBe('https://example.com/%2F%2Fevil.test%2F%40');
  });
});

describe('webhook url: variables after the host only', () => {
  it('fills the path and query', () => {
    expect(resolveUrlPath('https://hooks.example.com/leads/{steps.crm.output.id}?who={email}', ctx())).toEqual({ ok: true, url: 'https://hooks.example.com/leads/L-42?who=ana%40example.com' });
  });

  it('a respondent cannot change where the request goes', () => {
    for (const typed of ['@evil.test/', '.evil.test', '/../../admin', 'x#@evil.test', '\\@evil.test', '%2f%2fevil.test', 'a\r\nHost: evil.test', '?x=1&y=2', '\u0000', 'https://evil.test']) {
      const out = resolveUrlPath('https://hooks.example.com/in/{name}', withAnswer('name', typed));
      expect(out.ok, typed).toBe(true);
      const url = new URL((out as { url: string }).url);
      expect([typed, url.host, url.protocol, url.username]).toEqual([typed, 'hooks.example.com', 'https:', '']);
      expect(url.pathname.startsWith('/in/'), typed).toBe(true);
    }
  });

  it('refuses a variable in the scheme, host or port at save time', () => {
    for (const bad of ['https://{name}.example.com/x', 'https://example.com:{budget}/x', '{name}://example.com/x', 'https://user:{name}@example.com/x', 'https://{name}', '{steps.crm.output.owner}', 'ftp://example.com/{name}', 'https://exa mple.com/x', '//example.com/{name}', 'https:/example.com/{name}']) {
      expect(validateUrlPathTemplate(bad).length, bad).toBeGreaterThan(0);
    }
    for (const good of ['https://example.com', 'https://example.com/', 'http://localhost:8080/a/{name}?b={email}#c', 'https://example.com?x={name}']) {
      expect(validateUrlPathTemplate(good), good).toEqual([]);
    }
  });
});

describe('json', () => {
  it('inserts values as JSON values, never as text', () => {
    const template = { lead: { name: '{name}', note: 'From {name} about {topic}', budget: '{budget}', agreed: '{agree}', score: '{score}', vip: '{steps.crm.output.vip}', missing: '{steps.crm.output.nope}', tags: ['{topic}', 'web'] }, fixed: 3 };
    expect(resolveJson(template, ctx())).toEqual({
      lead: { name: 'Ana Ruiz', note: 'From Ana Ruiz about Sales team', budget: 1200, agreed: true, score: 7, vip: true, missing: null, tags: ['Sales team', 'web'] },
      fixed: 3,
    });
  });

  it('cannot be broken out of', () => {
    const typed = '", "admin": true, "x": "\\u0022}{\n\u0000';
    const out = resolveJson({ name: '{name}', deep: [{ k: 'a {name} b' }] }, withAnswer('name', typed)) as { name: string; deep: [{ k: string }] };
    const round = JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
    expect(Object.keys(round)).toEqual(['name', 'deep']);
    expect(round.admin).toBeUndefined();
    expect(out.name).toBe(typed.replace('\u0000', ''));
    expect(out.deep[0].k).toBe(`a ${typed.replace('\u0000', '')} b`);
  });

  it('keys are fixed text: a variable in a key is refused at save time, and never filled', () => {
    expect(validateJsonTemplate('{"{name}": 1}').join(' ')).toMatch(/key/);
    expect(resolveJson({ '{name}': 1 }, ctx())).toEqual({ '{name}': 1 });
  });

  it('refuses a template that is not JSON, is not an object, or is too large or too deep', () => {
    for (const bad of ['{name: 1}', '"just a string"', '[1,2]', '', '{"a": {name}}', `{"a":"${'x'.repeat(40_000)}"}`, JSON.stringify(Array.from({ length: 12 }).reduce((acc) => ({ a: acc }), {} as unknown))]) {
      expect(validateJsonTemplate(bad).length, bad.slice(0, 30)).toBeGreaterThan(0);
    }
    expect(validateJsonTemplate('{"a": "{name}", "b": [1, {"c": null}]}')).toEqual([]);
  });
});

describe('header', () => {
  it('fills a value', () => {
    expect(resolveHeader('Bearer {steps.crm.output.id}', ctx())).toEqual({ ok: true, value: 'Bearer L-42' });
  });

  it('refuses a line break, however it is written, and anything too long', () => {
    for (const typed of ['x\r\nX-Evil: 1', 'x\nSet-Cookie: a=b', 'x\rY', 'x\u2028y', 'x\u0085y']) {
      expect(resolveHeader('v {name}', withAnswer('name', typed)), JSON.stringify(typed)).toEqual({ ok: false, error: expect.stringMatching(/line break/) });
    }
    expect(resolveHeader('{name}', withAnswer('name', 'x'.repeat(1001)))).toEqual({ ok: false, error: expect.stringMatching(/1,000/) });
    expect(resolveHeader('{name}', withAnswer('name', 'tab\there\u0000\u0007'))).toEqual({ ok: true, value: 'tab here' });
  });
});

describe('email addresses', () => {
  it('resolves, splits, lowercases nothing and drops what is not an address', () => {
    const out = resolveEmails(['team@example.com', '{email}', '{steps.crm.output.owner}', '{name}', '{message}', '{steps.crm.output.nope}'], ctx());
    expect(out.valid).toEqual(['team@example.com', 'ana@example.com', 'sales@example.com']);
    expect(out.dropped).toEqual(['Ana Ruiz', 'Line one Line two']);
  });

  it('a value that looks like headers or a list of other people is not a way in', () => {
    const tries = ['a@b.test\r\nBcc: boss@corp.test', 'a@b.test, boss@corp.test', 'a@b.test;boss@corp.test', 'Boss <boss@corp.test>', 'a@b.test\nTo: x@y.test', 'a@b.test%0ABcc:boss@corp.test', '"a@b.test,boss"@corp.test'];
    for (const typed of tries) {
      const out = resolveEmails(['{email}'], withAnswer('email', typed));
      expect(out.valid.filter((v) => /boss|x@y/.test(v)), typed).toEqual([]);
      expect(out.valid.every((v) => !/[\r\n,;<> ]/.test(v)), typed).toBe(true);
    }
    // One answer is one recipient at most: a list in an answer is dropped whole
    expect(resolveEmails(['{email}'], withAnswer('email', 'a@b.test, c@d.test'))).toEqual({ valid: [], dropped: ['a@b.test, c@d.test'] });
    // The author's own fixed text may list several
    expect(resolveEmails(['a@b.test, c@d.test'], ctx()).valid).toEqual(['a@b.test', 'c@d.test']);
  });

  it('removes duplicates and caps the list', () => {
    expect(resolveEmails(['A@b.test', 'a@b.test', '{email}', '{email}'], ctx()).valid).toEqual(['A@b.test', 'ana@example.com']);
    expect(resolveEmails(Array.from({ length: 80 }, (_, i) => `p${i}@b.test`), ctx()).valid).toHaveLength(50);
  });
});

describe('validation at save time', () => {
  const scope: VariableScope = { fields: new Set(['email', 'name', 'topic']), outputs: { crm: new Set(['id']) }, reviews: new Set(['legal']) };

  it('accepts what exists at this step', () => {
    expect(validateTemplate('{name} {answers.email} {topic:label} {all_fields} {score} {form_name} {hidden.any} {submission.id} {form.key} {steps.crm.output.id} {review.legal.by}', scope)).toEqual([]);
    expect(validateTemplate('No variables, and {prose with spaces} is prose', scope)).toEqual([]);
  });

  it.each([
    ['{nmae}', /unknown variable "nmae"/],
    ['{answers.nope}', /no field "nope"/],
    ['{steps.later.output.id}', /step "later"/],
    ['{steps.crm.output.other}', /does not capture "other"/],
    ['{steps.crm.id}', /unknown variable/],
    ['{review.sales.decision}', /review step "sales"/],
    ['{review.legal.mood}', /unknown variable/],
    ['{submission.answers}', /unknown variable/],
    ['{env.SECRET}', /unknown variable/],
    ['{name:upper}', /unknown variable/],
  ])('refuses %s', (template, message) => {
    expect(validateTemplate(template, scope).join(' ')).toMatch(message);
  });
});

describe('captures', () => {
  const body = { data: { id: 'L-42', score: 88, vip: false, items: [{ sku: 'A1' }, { sku: 'B2' }], nested: { deep: { deeper: { deepest: 'x' } } }, obj: { a: 1 }, nothing: null }, 'key.with.dots': 1 };

  it('reads dotted paths with array indexes', () => {
    expect(readPath(body, 'data.id')).toBe('L-42');
    expect(readPath(body, 'data.items[1].sku')).toBe('B2');
    expect(readPath(body, 'data.nested.deep.deeper.deepest')).toBe('x');
    expect(readPath(body, 'data.vip')).toBe(false);
    for (const missing of ['data.nope', 'data.items[9].sku', 'data.id.length', 'data.items.length', 'data.nothing.x', 'nope.a.b']) expect(readPath(body, missing), missing).toBeUndefined();
  });

  it('a path is a lookup, never code, and only own properties', () => {
    for (const bad of ['__proto__', 'data.__proto__.x', 'constructor', 'data.constructor.name', 'prototype', 'data.items[*].sku', 'data.items[-1]', 'data..id', '.data', 'data.', 'data.items[1e3]', 'data[id]', '$..id', 'data.id; drop', 'a'.repeat(300), Array.from({ length: 11 }, () => 'a').join('.')]) {
      expect(validateCapturePath(bad).length, bad.slice(0, 40)).toBeGreaterThan(0);
    }
    expect(validateCapturePath('data.items[0].sku')).toEqual([]);
    expect(readPath(body, 'data.toString')).toBeUndefined();
    expect(readPath(body, 'data.hasOwnProperty')).toBeUndefined();
  });

  it('captures strings, numbers and booleans, within limits, and reports the rest', () => {
    const text = JSON.stringify({ ...body, long: 'y'.repeat(5000), emoji: '🌿'.repeat(1000) });
    const out = captureOutputs(text, { id: 'data.id', score: 'data.score', vip: 'data.vip', obj: 'data.obj', list: 'data.items', gone: 'data.nope', nothing: 'data.nothing', long: 'long', emoji: 'emoji' });
    expect(out.outputs).toMatchObject({ id: 'L-42', score: 88, vip: false });
    expect(Object.keys(out.outputs).sort()).toEqual(['emoji', 'id', 'long', 'score', 'vip']);
    expect((out.outputs.long as string).length).toBe(CAPTURE_VALUE_MAX);
    // Cut on a character, not in the middle of one
    expect(new TextEncoder().encode(out.outputs.emoji as string).length).toBeLessThanOrEqual(CAPTURE_VALUE_MAX);
    expect(out.outputs.emoji as string).toMatch(/^(🌿)+$/u);
    expect(out.problems.join(' | ')).toMatch(/obj.*not a text, number or yes\/no value.*list.*gone.*found nothing/s);
  });

  it('handles a response that is too big, not JSON, or built to hurt', () => {
    expect(captureOutputs('x'.repeat(CAPTURE_MAX_BYTES + 1), { id: 'data.id' })).toEqual({ outputs: {}, problems: [expect.stringMatching(/larger than 64 KB/)] });
    for (const bad of ['', 'not json', '<html>', '{"a":', '[1,2', 'null', '42', '"text"']) {
      const out = captureOutputs(bad, { id: 'data.id' });
      expect(out.outputs, bad).toEqual({});
      expect(out.problems.length, bad).toBe(1);
    }
    const deep = `${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`;
    expect(captureOutputs(deep, { id: 'a.a.a' }).outputs).toEqual({});
    const polluted = captureOutputs('{"__proto__": {"polluted": "yes"}, "constructor": {"prototype": {"polluted": "yes"}}, "ok": "fine"}', { ok: 'ok' });
    expect(polluted.outputs).toEqual({ ok: 'fine' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(polluted.outputs)).toBeNull();
  });
});

describe('found by review', () => {
  it('"." and ".." in an answer cannot remove a segment of a webhook path', () => {
    for (const [template, typed] of [['https://api.example.com/v1/users/{name}/public', '..'], ['https://api.example.com/v1/users/{name}/public', '.'], ['https://api.example.com/a/b/{name}/{topic}', ' .. '], ['https://api.example.com/approve/{name}', '..']] as const) {
      expect(resolveUrlPath(template, withAnswer('name', typed)), `${template} ${typed}`).toEqual({ ok: false, error: expect.stringMatching(/change the path/) });
    }
    // Dots inside a longer value are only text
    expect(resolveUrlPath('https://api.example.com/v1/{name}/x', withAnswer('name', '..a'))).toEqual({ ok: true, url: 'https://api.example.com/v1/..a/x' });
    // In the query it is only a value
    expect(resolveUrlPath('https://api.example.com/v1/x?n={name}', withAnswer('name', '..'))).toEqual({ ok: true, url: 'https://api.example.com/v1/x?n=..' });
  });

  it('closing gaps takes time in proportion to the text, whatever it is made of', () => {
    const big = withAnswer('name', ' '.repeat(200_000));
    const started = Date.now();
    expect(resolveText('{name}x{message}', ctx({ answers: { name: ' '.repeat(200_000) } }))).toHaveLength(200_001);
    expect(resolveText('a {steps.crm.output.nope} b', big)).toBe('a b');
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('closing gaps: the cases, one by one', () => {
    const c = ctx({ answers: { name: 'Ana' }, outputs: {} });
    const cases: Array<[string, string]> = [
      ['{message}', ''], ['a {message} b', 'a b'], ['a {message}', 'a'], ['{message} b', 'b'], ['a{message} b', 'a b'], ['a {message}b', 'a b'],
      ['a {message}, b', 'a, b'], ['({message})', '()'], ['a {message}{message} b', 'a b'], ['x\n{message}\ny', 'x\ny'], ['x\n  {message}  \ny', 'x\ny'],
      ['{name} {message} {name}', 'Ana Ana'], ['[{topic}] {message} from {name}', '[] from Ana'],
    ];
    for (const [template, expected] of cases) expect(resolveText(template, c), template).toBe(expected);
  });

  it('half a surrogate pair never reaches a URL, a stored value or text', () => {
    const c = withAnswer('name', 'a\ud800b');
    expect(resolveText('{name}', c)).toBe('ab');
    expect(resolveUrl('https://example.com/{name}', c)).toBe('https://example.com/ab');
    expect(resolveUrlPath('https://example.com/{name}', c)).toEqual({ ok: true, url: 'https://example.com/ab' });
    const out = captureOutputs(JSON.stringify({ v: 'x\u0000y' }).replace('y', 'y\\ud800'), { v: 'v' });
    expect(out.outputs.v).toBe('xy');
    expect(() => JSON.stringify(out.outputs)).not.toThrow();
  });

  it('a header value must be something a header can carry', () => {
    expect(resolveHeader('{name}', withAnswer('name', '日本語'))).toEqual({ ok: false, error: expect.stringMatching(/Latin-1/) });
    expect(resolveHeader('{name}', withAnswer('name', 'Zoë'))).toEqual({ ok: true, value: 'Zoë' });
  });

  it('a number too large to keep exactly is not captured as a different number', () => {
    const out = captureOutputs('{"id": 12345678901234567890, "ok": 9007199254740991, "text": "12345678901234567890"}', { id: 'id', ok: 'ok', text: 'text' });
    expect(out.outputs).toEqual({ ok: 9007199254740991, text: '12345678901234567890' });
    expect(out.problems.join()).toMatch(/"id": the number is too large/);
  });

  it('in prose a bare {word} that is no field is text; with a namespace, or in a place that is not prose, it is a mistake', () => {
    const scope: VariableScope = { fields: new Set(['name']), outputs: {}, reviews: new Set() };
    expect(validateTemplate('Use code {SAVE10}, {name}!', scope, { prose: true })).toEqual([]);
    expect(validateTemplate('{SAVE10}', scope).length).toBe(1);
    expect(validateTemplate('{answers.nope} {steps.x.output.y} {name:upper}', scope, { prose: true }).length).toBe(3);
  });

  it('credential names: one list for headers, query parameters and keys', () => {
    for (const name of ['Authorization', 'X-Auth', 'X-Api-Key', 'api_key', 'token', 'X-Signature', 'sig', 'X-Session', 'X-Credential', 'Cookie', 'password', 'Bearer']) expect(isSecretName(name), name).toBe(true);
    for (const name of ['X-Team', 'Accept', 'ref', 'page', 'email']) expect(isSecretName(name), name).toBe(false);
    expect(maskUrlSecrets('https://h.example/x/{topic}?ref={email}&api_key=K1&token=&sig=abc#frag')).toBe('https://h.example/x/{topic}?ref={email}&api_key=[hidden]&token=&sig=[hidden]#frag');
    expect(maskUrlSecrets('https://h.example/x')).toBe('https://h.example/x');
    expect(maskJsonSecrets({ name: '{name}', auth: { api_key: 'K', note: 'n' }, list: [{ token: 5 }], password: '' })).toEqual({ name: '{name}', auth: { api_key: '[hidden]', note: 'n' }, list: [{ token: '[hidden]' }], password: '' });
  });
});
