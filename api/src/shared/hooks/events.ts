/**
 * The hook contract's events (spec 067, contract version 1; the two `notes:` events of spec 071 and
 * `content:access:before_read` of spec 073 joined before version 1 shipped). Public API: adding an event is a new contract version's business, and removing or
 * renaming one is a breaking change.
 *
 * Names are `<area>:<resource>:<stage>_<action>`.
 */
export const HOOK_CONTRACT_VERSION = 1;

export const HOOK_KINDS = ['announce', 'transform', 'gate'] as const;
export type HookKind = (typeof HOOK_KINDS)[number];

const CONTENT_RESOURCES = ['page', 'post', 'collection_item'] as const;
const CONTENT_ACTIONS = ['create', 'update', 'publish', 'unpublish', 'delete'] as const;
export type ContentHookResource = (typeof CONTENT_RESOURCES)[number];
export type ContentHookAction = (typeof CONTENT_ACTIONS)[number];
type Stage = 'before' | 'after';

export type HookEvent =
  | `content:${ContentHookResource}:${Stage}_${ContentHookAction}`
  | `forms:submission:${Stage}_create`
  | `forms:review:${Stage}_decide`
  | 'forms:step:before_run'
  | 'notes:note:after_create'
  | 'notes:note:after_resolve'
  | 'content:access:before_read';

export const HOOK_EVENTS: readonly HookEvent[] = [
  ...CONTENT_RESOURCES.flatMap((resource) =>
    CONTENT_ACTIONS.flatMap((action) => (['before', 'after'] as const).map((stage): HookEvent => `content:${resource}:${stage}_${action}`))
  ),
  'forms:submission:before_create',
  'forms:submission:after_create',
  'forms:review:before_decide',
  'forms:review:after_decide',
  'forms:step:before_run',
  // Spec 071, added before contract version 1 shipped
  'notes:note:after_create',
  'notes:note:after_resolve',
  // Spec 073, added before contract version 1 shipped: a visitor's access tags, before a read
  'content:access:before_read',
];

export function isHookEvent(name: unknown): name is HookEvent {
  return typeof name === 'string' && (HOOK_EVENTS as readonly string[]).includes(name);
}

export function hookStage(event: HookEvent): Stage {
  return event.split(':')[2]!.startsWith('before_') ? 'before' : 'after';
}

/** Events with an `input` a transform can change */
const TRANSFORMABLE = /^(content:[a-z_]+:before_(create|update)|content:access:before_read|forms:submission:before_create|forms:review:before_decide)$/;

/** The kinds an event takes: `after` events are announced; `before` events are gated, and transformed where there is something to change. */
export function kindsFor(event: HookEvent): HookKind[] {
  if (hookStage(event) === 'after') return ['announce'];
  return TRANSFORMABLE.test(event) ? ['transform', 'gate'] : ['gate'];
}

export const contentHookEvent = (resource: ContentHookResource, stage: Stage, action: ContentHookAction): HookEvent => `content:${resource}:${stage}_${action}`;
