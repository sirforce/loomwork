---
paths:
  - "packages/forms/src/{seo-variables,variables}.ts"
  - "api/src/modules/seo/**"
  - "admin/src/lib/seo.ts"
---

# SEO variables (spec 072)

- The table and the resolver are in the MIT forms package (`packages/forms/src/seo-variables.ts`,
  `resolveTextWith` in `variables.ts`), used by the API (`resolve-seo.ts`) and by the Admin UI's previews. One
  implementation: do not resolve variables anywhere else.
- A value is inserted as text and never scanned again. Text without variables is returned byte for byte, which
  is what keeps existing sites unchanged (`api/tests/unit/seo/variables.test.ts` checks every sample package).
- Templates are stored as written; `seo` in responses is resolved, `seo_fields` is not.
- **Stored content must not change.** An item's text is filled only for the fields listed in `seo.variables`,
  which `seoData()` (`seo-write.ts`) keeps at each save; never fill a stored value that is not on it. A type's
  `title_template` resolves through `fromTitleTemplate` (old names first, inserted raw).
- Unknown variables are refused when that text is saved: item values at parse (`template(...)` in
  `seo.schemas.ts`), type and site templates only when changed (`changedTemplateProblems` in the routes). The
  schemas for types and site settings take any text, because imports use them. A new SEO text field that reaches
  visitors must use `template(...)`, be in `SEO_TEMPLATE_FIELDS`, and be read with `filled(...)`.
- Tidying after an empty variable works on the template only; values are slotted in afterwards and never altered.
