export const hooks = [{ name: 'legal-line', event: 'content:post:before_publish', kind: 'gate', handle() { return { allow: true }; } }];
