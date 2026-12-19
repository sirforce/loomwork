// A transform: tidy the `phone` answer of a form response before it is stored.
// The changed answers are validated again by the form, exactly as a visitor's are.
export const hooks = [
  {
    name: 'tidy-phone',
    event: 'forms:submission:before_create',
    kind: 'transform',
    handle(payload) {
      const { answers, hidden } = payload.input;
      if (typeof answers.phone !== 'string') return payload.input;
      const digits = answers.phone.replace(/[^\d+]/g, '');
      return { answers: { ...answers, phone: digits }, hidden };
    },
  },
];
