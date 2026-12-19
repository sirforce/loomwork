// A gate: a page cannot be published without its legal line.
//
// A publish gate is told what it is deciding about: `current` is the page as it is stored now, and `input` is
// what the write that publishes it sends (when there is one). What goes live is `current` with `input` on top.
export const hooks = [
  {
    name: 'legal-line',
    event: 'content:page:before_publish',
    kind: 'gate',
    priority: 10,
    handle(payload) {
      const fields = { ...payload.current?.fields, ...payload.input?.fields };
      // Page types without a legal field are not this gate's business
      if (!('legal' in fields)) return { allow: true };
      if (!String(fields.legal ?? '').trim()) return { allow: false, message: 'Add the legal line before publishing this page.' };
      return { allow: true };
    },
  },
];
