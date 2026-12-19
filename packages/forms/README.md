# @loomwork-cms/forms

The Loomwork form engine: form definitions, conditional logic, validation, step-by-step flow, scoring,
calculations, endings and merge tags. It has no dependencies and runs in browsers, Node and edge runtimes.

```bash
npm install @loomwork-cms/forms
```

> Version 0.x: early releases. Minor versions may change the API until 1.0; pin a version and read the
> [changelog](https://github.com/sirforce/loomwork/blob/main/CHANGELOG.md) before upgrading.

The Loomwork API validates submissions with it, the Admin UI previews forms with it, and sites render forms with
it, so a form behaves the same everywhere. See `specs/implemented/053-form-builder.md` for the definition format.

```ts
import { stepsFor, nextStep, validateStep, validateAnswers, endingFor } from '@loomwork-cms/forms';

const steps = stepsFor(form);                        // the pages to show
const errors = validateStep(form, 'who', answers);   // check one step before moving on
const next = nextStep(form, 'who', answers);         // { type: 'step', id } or { type: 'end', ending? }
const { ok, answers: clean } = validateAnswers(form, answers, hidden);
const ending = endingFor(form, answers, hidden);     // { id, title, message, redirect_url? }
```

| Function | Purpose |
|---|---|
| `evaluate(condition, ctx)` | `all` and `any` conditions with `eq`, `neq`, `in`, `nin`, `gt`, `gte`, `lt`, `lte`, `contains`, `not_contains`, `empty`, `not_empty` over answers, `$score`, `$hidden.*` and `$meta.*` |
| `stepsFor`, `pathFor`, `nextStep` | Steps, the path a respondent takes, and jump rules |
| `visibleFields`, `cleanAnswers` | What is shown; answers coerced, with hidden and calculated values filled in |
| `validateAnswers`, `validateStep` | Server- and client-side validation with readable messages |
| `score`, `endingFor` | Scoring and the matching ending |
| `calculate`, `parseFormula` | Safe arithmetic for calculation fields (no `eval`) |
| `renderTemplate` | Merge tags for emails and endings |
| `resolveText`, `resolveUrl`, `resolveUrlPath`, `resolveJson`, `resolveHeader`, `resolveEmails` | Variables (`{answers.x}`, `{steps.id.output.name}`, `{review.id.decision}`, …) filled for one destination each; the escape follows the destination |
| `validateTemplate`, `validateUrlPathTemplate`, `validateJsonTemplate`, `validateCapturePath` | The checks made when a pipeline is saved |
| `captureOutputs`, `readPath` | Values taken from a JSON response by path (`data.items[0].id`) |
| `validateDefinition`, `validateCondition` | Structural checks for the builder and the API |

MIT licensed.
