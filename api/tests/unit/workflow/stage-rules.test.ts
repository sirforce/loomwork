/** Who may act at a workflow stage (spec 051), and what a definition may look like. Pure rules, no database. */
import { describe, it, expect } from 'vitest';
import { refusalFor } from '../../../src/modules/workflow/workflow.service.js';
import { actionSchema, createWorkflowSchema, reassignSchema, type WorkflowStage } from '../../../src/modules/workflow/workflow.types.js';
import type { Actor, ActorRole } from '../../../src/shared/actor/index.js';

const stage = (over: Partial<WorkflowStage> = {}): WorkflowStage => ({
  id: 'review', name: 'Review', order: 1, assignableRoles: ['EDITOR'], actions: [{ action: 'APPROVE' }], canSkip: true, skipRoles: ['ADMIN'],
  requireComment: false, notifyOnEntry: false, notifyAssignees: false, isFinal: false, ...over,
});
const person = (role: ActorRole, id = `usr_${role.toLowerCase()}`): Actor => ({ type: 'admin_user', id, email: `${id}@a.test`, role });
const open = { assignedToId: null };

describe('who may act at a stage', () => {
  it.each([
    ['an Owner', person('OWNER'), null],
    ['an Admin', person('ADMIN'), null],
    ['an Editor, when the stage accepts Editors', person('EDITOR'), null],
    ['a Viewer', person('VIEWER'), 'Viewers cannot act on a workflow'],
    ['a write key', { type: 'api_key', id: 'tok' } as Actor, null],
    ['the system', { type: 'system', id: 'bulk' } as Actor, null],
    ['a site visitor', { type: 'visitor', id: 'v1' } as Actor, 'Sign in to act on a workflow'],
  ])('%s', (_who, actor, expected) => {
    expect(refusalFor(actor, stage(), open, 'APPROVE')).toBe(expected);
  });

  it('an Editor needs the stage to accept their role, name them, or the item to be theirs', () => {
    const admins = stage({ assignableRoles: ['ADMIN'] });
    expect(refusalFor(person('EDITOR'), admins, open, 'APPROVE')).toBe('Your role cannot act at this stage');
    expect(refusalFor(person('EDITOR', 'usr_named'), stage({ assignableRoles: ['ADMIN'], specificAssignees: ['usr_named'] }), open, 'APPROVE')).toBeNull();
    expect(refusalFor(person('EDITOR', 'usr_mine'), admins, { assignedToId: 'usr_mine' }, 'APPROVE')).toBeNull();
  });

  it('an item assigned to one person is closed to other Editors, never to Admins', () => {
    const theirs = { assignedToId: 'usr_someone' };
    expect(refusalFor(person('EDITOR'), stage(), theirs, 'APPROVE')).toBe('This item is assigned to someone else');
    expect(refusalFor(person('ADMIN'), stage(), theirs, 'APPROVE')).toBeNull();
    expect(refusalFor({ type: 'api_key', id: 'tok' }, stage(), theirs, 'APPROVE')).toBeNull();
  });

  it('skipping needs a role the stage lists; no list means Admins only', () => {
    expect(refusalFor(person('EDITOR'), stage(), open, 'SKIP')).toBe('Your role cannot skip this stage');
    expect(refusalFor(person('EDITOR'), stage({ skipRoles: ['EDITOR'] }), open, 'SKIP')).toBeNull();
    expect(refusalFor(person('EDITOR'), stage({ skipRoles: undefined }), open, 'SKIP')).toBe('Your role cannot skip this stage');
    expect(refusalFor(person('ADMIN'), stage({ skipRoles: undefined }), open, 'SKIP')).toBeNull();
    // Being assigned the item does not grant a skip
    expect(refusalFor(person('EDITOR', 'usr_mine'), stage(), { assignedToId: 'usr_mine' }, 'SKIP')).toBe('Your role cannot skip this stage');
  });
});

describe('what a definition and an action may be', () => {
  const base = { name: 'Review', content_types: ['page'], stages: [{ id: 'one', name: 'One', order: 1, assignable_roles: ['EDITOR'], actions: [{ action: 'approve' }] }] };
  const ok = (v: unknown) => createWorkflowSchema.safeParse(v).success;

  it('accepts a minimal definition, and action names in either case', () => {
    expect(ok(base)).toBe(true);
    const parsed = createWorkflowSchema.parse({ ...base, stages: [{ ...base.stages[0], actions: [{ action: 'REQUEST_CHANGES' }] }] });
    expect(parsed.stages[0]!.actions[0]!.action).toBe('request_changes');
  });

  it.each([
    ['no name', { ...base, name: '  ' }],
    ['no content types', { ...base, content_types: [] }],
    ['21 stages', { ...base, stages: Array.from({ length: 21 }, (_, i) => ({ ...base.stages[0], id: `s${i}`, order: i })) }],
    ['a stage id with spaces', { ...base, stages: [{ ...base.stages[0], id: 'Stage One' }] }],
    ['a stage with no actions', { ...base, stages: [{ ...base.stages[0], actions: [] }] }],
    ['the same action twice', { ...base, stages: [{ ...base.stages[0], actions: [{ action: 'approve' }, { action: 'APPROVE' }] }] }],
    ['cancel as a stage action', { ...base, stages: [{ ...base.stages[0], actions: [{ action: 'cancel' }] }] }],
    ['a person id that is not an id', { ...base, stages: [{ ...base.stages[0], specific_assignees: ['ana@a.test'] }] }],
    ['two stages with the same order', { ...base, stages: [base.stages[0], { ...base.stages[0], id: 'two' }] }],
    ['a field nobody defined', { ...base, organization_id: 'org_other' }],
  ])('refuses %s', (_what, value) => {
    expect(ok(value)).toBe(false);
  });

  it('an action is one of five, with an optional stage and a bounded comment', () => {
    expect(actionSchema.safeParse({ action: 'approve', stage_id: 'one', comment: 'ok' }).success).toBe(true);
    for (const bad of [{ action: 'cancel' }, { action: 'approve', comment: 'x'.repeat(2001) }, { action: 'approve', stage_id: 'Not An Id' }, { action: 'approve', as: 'usr_other' }, {}]) {
      expect(actionSchema.safeParse(bad).success).toBe(false);
    }
    expect(reassignSchema.safeParse({ assign_to_user_id: 'usr_1', assign_to_email: 'not-an-email' }).success).toBe(false);
  });
});
