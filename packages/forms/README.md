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
const ending = endingFor(form, answers, hidden);     // { id, title, message, body?, button?, redirect_url? }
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
| `endingBodyProblems`, `sanitizeEndingBody` | The allowlist for an ending's rich content (`body`): what must be fixed before it is saved, and the content with everything else removed |
| `endingButtonProblems`, `isEndingHref`, `isEndingButtonUrl` | The rules for an ending's button and for the addresses a link or a button may go to |
| `resolveText`, `resolveUrl`, `resolveUrlPath`, `resolveJson`, `resolveHeader`, `resolveEmails` | Variables (`{answers.x}`, `{steps.id.output.name}`, `{review.id.decision}`, …) filled for one destination each; the escape follows the destination |
| `validateTemplate`, `validateUrlPathTemplate`, `validateJsonTemplate`, `validateCapturePath` | The checks made when a pipeline is saved |
| `captureOutputs`, `readPath` | Values taken from a JSON response by path (`data.items[0].id`) |
| `validateDefinition`, `validateCondition` | Structural checks for the builder and the API |

## Endings with content

An ending can carry rich content (`body`) and one button (`button`). The content may hold only the tags of
`ENDING_BODY_TAGS` (`p`, `br`, `strong`, `b`, `em`, `i`, `u`, `a` with `href`, `ul`, `ol`, `li`, `h3`, `h4`,
`blockquote`), at most `ENDING_BODY_MAX` (10,000) characters, and a link goes to an `http(s)`, `mailto` or `tel`
address or to a path that starts with one `/`.

```ts
import { endingBodyProblems, sanitizeEndingBody } from '@loomwork-cms/forms';

endingBodyProblems('<p onclick="x()">Hi</p><script>x()</script>');
// ['attribute "onclick" on <p> is not allowed', '<script> is not allowed']
sanitizeEndingBody('<p onclick="x()">Hi <a href="https://example.com">there</a></p><script>x()</script>');
// '<p>Hi <a href="https://example.com" rel="noopener noreferrer">there</a></p>'
```

`endingBodyProblems` is the check made when a form is saved: its messages name a tag or an attribute, never a
value. `sanitizeEndingBody` writes the allowed tags itself and escapes everything else, so its result holds nothing
but the allowlist whatever the input was; applying it twice changes nothing more. Both read the markup in one pass
without a DOM, so they run anywhere and stay quick on hostile input. The API fills merge tags in HTML-escaped and
answers the result as `ending.body_html`; a site still passes that through its own sanitizer.

An ending can also send the respondent to a page of the site (`page`, a reference such as
`/v2/pages/landing-page/thank-you/`). The API answers that page's address as `ending.page.path`; before a site goes
there it checks the path with `isEndingPagePath(path)` (one leading `/`, not `//` or `/\\`, no whitespace or control
characters, at most 2,000 characters) and shows the ending in place when the check fails. `parseEndingPage(page)`
reads the reference; `EndingPage` is the type of `{ path, title }`.

## Checking content against its type

The same package holds the rules the API uses to check a page or collection item against its page type or
collection (required fields, numbers and their limits, choices, the shape of lists, components and references), so
a site or a script can check content before sending it:

```ts
import { checkContent, contentReferences } from '@loomwork-cms/forms';

const problems = checkContent(fields, pageType.schema, { builtIn: ['title'] });
// [{ path: 'days[1].place', code: 'required', message: 'Place is required' }]
const targets = contentReferences(fields, pageType.schema);   // what the reference fields point at
```

Codes: `unknown_field`, `required`, `not_a_number`, `below_min`, `above_max`, `not_a_choice`, `wrong_shape`,
`unknown_component`, `missing_target`, `wrong_target`. Messages never repeat a value. Whether a reference's target
exists is not checked here (`contentReferences` lists them; the API looks them up). `builtIn` names fields every
item has whatever its type lists: a page's `title`.

MIT licensed.
