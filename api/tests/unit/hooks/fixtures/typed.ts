// TypeScript is loaded as it is when the Node that runs the API can strip types
interface Payload {
  target: { slug?: string };
}
export const hooks = [
  {
    name: 'typed-gate',
    event: 'content:post:before_delete',
    kind: 'gate',
    environments: ['env_only_here'],
    handle(payload: Payload): { allow: boolean; message?: string } {
      const slug: string = payload.target.slug ?? '';
      return slug === 'keep' ? { allow: false, message: 'This post is kept.' } : { allow: true };
    },
  },
];
