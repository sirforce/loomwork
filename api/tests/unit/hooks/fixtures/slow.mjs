export const hooks = [
  { name: 'never', event: 'content:page:before_delete', kind: 'gate', timeout_ms: 150, handle: () => new Promise(() => {}) },
  // Does not yield: only ending the thread stops it
  { name: 'spin', event: 'content:post:before_publish', kind: 'gate', timeout_ms: 150, handle: () => { for (;;) { /* busy */ } } },
  { name: 'quick', event: 'content:page:before_publish', kind: 'gate', handle: () => ({ allow: true }) },
  { name: 'throws', event: 'content:page:before_unpublish', kind: 'gate', handle: () => { throw new Error('boom'); } },
  { name: 'odd-answer', event: 'content:post:before_delete', kind: 'gate', handle: () => ({ allow: true, extra: 1 }) },
  { name: 'uncloneable', event: 'content:post:before_unpublish', kind: 'gate', handle: () => ({ allow: true, message: () => 'x' }) },
];
