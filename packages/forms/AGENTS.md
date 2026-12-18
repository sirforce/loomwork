# AGENTS.md: @loomwork-cms/forms

The form engine (MIT, no dependencies) shared by the API (validating submissions), the Admin UI (builder
preview) and sites (rendering). The definition format is in `specs/implemented/053-form-builder.md`.

- `src/types.ts`: `FormDefinition`, field types, conditions. `src/engine.ts`: steps, visibility, validation,
  scoring, endings. `src/formula.ts`: safe arithmetic for calculation fields (no `eval`).
  `src/template.ts`: merge tags. `src/definition.ts`: `validateDefinition`, `validateCondition`, `LIMITS`.

## Commands

```bash
pnpm --filter @loomwork-cms/forms test && pnpm --filter @loomwork-cms/forms typecheck && pnpm --filter @loomwork-cms/forms build
```

## Compatibility rules

- The API and every site must agree, so behaviour changes are breaking: a stored definition must validate and
  evaluate the same way after an upgrade. Add field types, operators and options; don't change existing ones.
- The exports of `src/index.ts` are the public surface. Keep it dependency-free and runtime-neutral (no Node APIs).
- TDD: `tests/` covers every operator, field type and limit. Never name other form products.
