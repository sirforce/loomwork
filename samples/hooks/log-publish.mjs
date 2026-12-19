// An announce hook: told after a page or post is published. What it returns is ignored, and an error here is
// logged and never fails the publish.
export const hooks = [
  {
    name: 'log-publish',
    events: ['content:page:after_publish', 'content:post:after_publish'],
    kind: 'announce',
    handle(payload, context) {
      console.log(`[hooks] ${context.event}: ${payload.target.slug} in ${context.environment.name} by ${context.actor.type}`);
    },
  },
];
