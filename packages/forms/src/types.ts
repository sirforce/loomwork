/** Loomwork form definitions (spec 053). */

export const INPUT_TYPES = [
  'short_text',
  'long_text',
  'email',
  'phone',
  'url',
  'number',
  'date',
  'time',
  'single_choice',
  'multi_choice',
  'dropdown',
  'yes_no',
  'rating',
  'nps',
  'scale',
  'consent',
  'file',
  'name',
  'address',
  'calculation',
  'hidden',
] as const;

export const DISPLAY_TYPES = ['statement', 'heading', 'section'] as const;

export type InputType = (typeof INPUT_TYPES)[number];
export type DisplayType = (typeof DISPLAY_TYPES)[number];
export type FieldType = InputType | DisplayType;

export const OPERATORS = [
  'eq',
  'neq',
  'in',
  'nin',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'not_contains',
  'empty',
  'not_empty',
] as const;
export type Operator = (typeof OPERATORS)[number];

export interface ConditionLeaf {
  /** A field key, `$score`, `$hidden.<key>` or (pipeline conditions) `$meta.<key>`, `$steps.<id>.output.<name>`, `$review.<id>.decision`, `$submission.status`. */
  field: string;
  op: Operator;
  value?: unknown;
}
export type Condition = { all: Condition[] } | { any: Condition[] } | ConditionLeaf;

export interface Option {
  value: string;
  label: string;
  score?: number;
}

export interface Validation {
  min?: number;
  max?: number;
  min_length?: number;
  max_length?: number;
  pattern?: string;
  min_choices?: number;
  max_choices?: number;
}

/** Column width in the builder's 12-column grid (layout only). */
export type FieldWidth = 'full' | 'half' | 'third' | 'two_thirds' | 'quarter' | 'three_quarters';

export interface Field {
  key: string;
  type: FieldType;
  label?: string;
  help?: string;
  placeholder?: string;
  required?: boolean;
  default?: unknown;
  options?: Option[];
  validation?: Validation;
  show_if?: Condition;
  /** Scales: lowest and highest value; rating uses 1..max (default 5). */
  min?: number;
  max?: number;
  labels?: { min?: string; max?: string };
  /** File: accepted MIME types. */
  accept?: string[];
  /** Hidden: where the value comes from. */
  source?: 'query';
  /** Any input field: take the initial value from the query string parameter named like the key. */
  prefill?: boolean;
  /** Numeric fields: add the answer to the score. */
  score?: 'value';
  /** Calculation: arithmetic over other fields, e.g. "{guests} * 45 + {extras}". */
  formula?: string;
  /** Calculation: decimal places in the result (default 2). */
  decimals?: number;
  /** Address: which parts to ask for. */
  parts?: string[];
  width?: FieldWidth;
  /** Shown to editors in the Admin UI only; never rendered on sites. */
  admin_only?: boolean;
  /** Text shown inside statements, headings and sections. */
  text?: string;
}

export interface JumpRule {
  when: Condition;
  /** A step id or an ending id. */
  goto: string;
}

export interface Step {
  id: string;
  title?: string;
  description?: string;
  fields: string[];
  next?: JumpRule[];
}

export interface Ending {
  id: string;
  title?: string;
  /** Plain text. Shown where rich content cannot be: emails, and sites that do not know `body`. */
  message?: string;
  /**
   * Rich content (spec 080), shown instead of `message` by a site that knows it. Only the tags of
   * `ENDING_BODY_TAGS`; checked by `endingBodyProblems`. Merge variables are filled in HTML-escaped.
   */
  body?: string;
  /** One button under the content (spec 080); checked by `endingButtonProblems`. */
  button?: { label: string; url: string };
  /**
   * Go to a page of the site after sending (spec 080, step 2): `/v2/pages/<page type>/<slug>/`, as a reference
   * field in content names a page. The site shows the title, content and button on that page, once. Not together
   * with `redirect_url`.
   */
  page?: string;
  /** With one, the respondent leaves the site and sees neither the content nor the button. */
  redirect_url?: string;
  when?: Condition;
}

export interface FormDefinition {
  version?: 1;
  /** `steps`: one step at a time (each field its own step unless `steps` is given). `single`: one page. */
  layout?: 'single' | 'steps';
  fields: Field[];
  steps?: Step[];
  endings?: Ending[];
}

export type Answers = Record<string, unknown>;
export type Hidden = Record<string, string>;

export interface EvalContext {
  answers: Answers;
  hidden?: Hidden;
  score?: number;
  /** Submission metadata for pipeline conditions: utm_source, referrer, page_url, ... */
  meta?: Record<string, string>;
  /**
   * Pipeline conditions (spec 066): looks up `steps.<id>.output.<name>`, `review.<id>.decision|comment|by` and
   * `submission.status`, written in a condition as `$steps.…`, `$review.…`, `$submission.status`.
   */
  vars?: (name: string) => unknown;
}

export type StepResult = { type: 'step'; id: string } | { type: 'end'; ending?: string };

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  answers: Answers;
}
