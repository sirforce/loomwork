// Reports what the module can see, and tries to change what it was given
let calls = 0;
export const hooks = [
  {
    name: 'inspect',
    event: 'forms:step:before_run',
    kind: 'gate',
    handle(payload, context) {
      calls += 1;
      const seen = { env: Object.keys(process.env), calls, frozen: false };
      payload.target.changed = true;
      context.environment.id = 'another-environment';
      return { allow: true, message: JSON.stringify(seen) };
    },
  },
];
