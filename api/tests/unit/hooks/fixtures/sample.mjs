// A module with one hook of each kind
export const hooks = [
  {
    name: 'legal-line',
    event: 'content:page:before_publish',
    kind: 'gate',
    priority: 10,
    handle(payload) {
      return payload.target.slug === 'no-legal' ? { allow: false, message: 'Add the legal line before publishing.' } : { allow: true };
    },
  },
  {
    name: 'trim-headline',
    events: ['content:page:before_create', 'content:page:before_update'],
    kind: 'transform',
    handle(payload) {
      const fields = { ...payload.input.fields };
      if (typeof fields.headline === 'string') fields.headline = fields.headline.trim();
      return { ...payload.input, fields };
    },
  },
  {
    name: 'told',
    event: 'content:page:after_publish',
    kind: 'announce',
    timeout_ms: 500,
    handle() {},
  },
];
