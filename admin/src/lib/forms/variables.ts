/**
 * Variables in the pipeline designer (spec 066): what a step may refer to, for the picker and for the checks the
 * designer shows before saving. The rules themselves are the shared ones in `@loomwork-cms/forms`; the API runs
 * the same checks on save.
 */
import {
  isSecretName, templateVariables, validateTemplate, validateUrlPathTemplate, validateJsonValue, validateCapturePath, isValidEmail,
  stepsBefore as sharedStepsBefore, variableScopeAt, variablesAt as sharedVariablesAt,
  type FormDefinition, type VariableScope,
} from '@loomwork-cms/forms';
import type { MergeTag, PipelineProblem } from './pipeline';
import type { BranchPath, Pipeline, PipelineStep } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
const NAME = /^[a-z][a-z0-9_]{0,39}$/i;
const HEADER_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const BLOCKED_HEADERS = new Set(['host', 'content-length', 'content-type', 'transfer-encoding', 'connection', 'cookie', 'te', 'upgrade', 'keep-alive', 'proxy-authorization', 'proxy-connection', 'trailer', 'expect', 'user-agent']);
/** Header names whose value is a credential (the shared list): shown as a password field, hidden below Admin. */
export const isSecretHeader = (name: string): boolean => isSecretName(name);
export const REDACTED = '[redacted]';

/** Steps that can have run before this one (the shared graph rules). */
export function stepsBefore(pipeline: Pipeline, stepId: string): PipelineStep[] {
  return sharedStepsBefore(pipeline.steps ?? [], stepId);
}

/** What the templates of a step may refer to. */
export function variableScope(pipeline: Pipeline, def: FormDefinition, stepId: string): VariableScope {
  return variableScopeAt(pipeline.steps ?? [], def, stepId);
}

/** Everything the picker offers at a step: the same list the API returns from `…/pipeline/variables/`. */
export function variablesAt(pipeline: Pipeline, def: FormDefinition, stepId: string): MergeTag[] {
  return sharedVariablesAt(pipeline.steps ?? [], def, stepId).map((o) => ({ tag: o.variable, label: o.label, group: o.group }));
}

/** An address field entry: fixed addresses (commas allowed), or text with variables. */
export function isAddressOrVariable(value: string): boolean {
  if (templateVariables(value).length) return true;
  const parts = value.split(/[,;]/).map((p) => p.trim());
  return parts.length > 0 && parts.every((p) => isValidEmail(p));
}

/** Problems with the variables, webhook address, headers, body and captures of every step. */
export function variableProblems(pipeline: Pipeline, def: FormDefinition): PipelineProblem[] {
  const problems: PipelineProblem[] = [];
  for (const s of pipeline.steps ?? []) {
    const c = s.config ?? {};
    const scope = variableScope(pipeline, def, s.id);
    const add = (what: string, messages: string[]) => messages.forEach((message) => problems.push({ step: s.id, message: `${what}: ${message}` }));
    const text = (what: string, v: unknown, prose = false) => typeof v === 'string' && add(what, validateTemplate(v, scope, { prose }));
    const condition = (what: string, when: unknown) => {
      const walk = (x: unknown, depth: number) => {
        if (!isObj(x) || depth > 12) return;
        const items = Array.isArray(x.all) ? x.all : Array.isArray(x.any) ? x.any : null;
        if (items) return items.forEach((y) => walk(y, depth + 1));
        if (typeof x.field === 'string' && /^\$(steps|review)\./.test(x.field)) add(what, validateTemplate(`{${x.field.slice(1)}}`, scope));
      };
      walk(when, 1);
    };
    condition('Run only when', s.when);
    switch (s.type) {
      case 'notify':
        for (const r of [...list(c.to), ...list(c.cc)]) text('Recipients', r);
        text('Subject', c.subject, true);
        text('Body', c.body, true);
        break;
      case 'review':
        for (const r of list(c.reviewers)) text('Reviewers', r);
        text('Instructions', c.instructions, true);
        break;
      case 'assign':
        text('Assign to', c.to);
        break;
      case 'update':
        text('Status', c.status);
        text('Disposition', c.disposition);
        for (const t of [...list(c.tags_add), ...list(c.tags_remove)]) text('Tag', t);
        break;
      case 'branch':
        for (const p of (c.paths as BranchPath[] | undefined) ?? []) condition(`Path "${p.name || 'unnamed'}"`, p.when);
        break;
      case 'hook':
      case 'webhook': {
        const url = String(c.url ?? '');
        if (s.type === 'webhook' && /^https?:\/\//i.test(url)) add('URL', [...validateUrlPathTemplate(url), ...validateTemplate(url, scope)]);
        if (s.type === 'hook' && isObj(c.capture)) for (const name of Object.keys(c.capture)) if (name === 'allow' || name === 'message') add('Capture', [`a hook step always gives "${name}"; choose another name`]);
        if (s.type === 'webhook' && c.headers !== undefined) {
          if (!isObj(c.headers)) add('Headers', ['must be a list of name and value']);
          else {
            if (Object.keys(c.headers).length > 20) add('Headers', ['at most 20 headers']);
            for (const [name, value] of Object.entries(c.headers)) {
              if (!HEADER_NAME.test(name)) add('Headers', [`"${name}" is not a header name (letters, digits and hyphens)`]);
              else if (BLOCKED_HEADERS.has(name.toLowerCase()) || /^x-loomwork-/i.test(name)) add('Headers', [`${name} is set by Loomwork and cannot be changed`]);
              if (typeof value !== 'string' || value.length > 1000) add(`Header ${name}`, ['the value must be text of at most 1,000 characters']);
              else if (/[\r\n]/.test(value)) add(`Header ${name}`, ['a header value cannot contain a line break']);
              else text(`Header ${name}`, value);
            }
          }
        }
        if (c.body !== undefined && c.body !== null) {
          const errors = validateJsonValue(c.body);
          add('Body', errors);
          if (!errors.length) {
            const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : isObj(v) ? Object.values(v).flatMap(strings) : []);
            for (const t of strings(c.body)) text('Body', t);
          }
        }
        if (c.capture !== undefined) {
          if (!isObj(c.capture)) add('Capture', ['must be a list of name and path']);
          else {
            if (Object.keys(c.capture).length > 10) add('Capture', ['a step can capture at most 10 values']);
            for (const [name, path] of Object.entries(c.capture)) {
              if (!NAME.test(name)) add('Capture', [`"${name}" is not a name (a letter, then letters, digits or _)`]);
              add(`Capture ${name}`, validateCapturePath(String(path)));
            }
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return problems;
}
