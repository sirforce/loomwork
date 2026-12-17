# Showcase end-to-end: run comparison

Generated 2026-12-17T17:23:10.682Z by `e2e/showcase/scripts/compare.mjs`.

| | Run 1 (`2026-12-17-17-05-1`) | Run 2 (`2026-12-17-17-05-2`) |
|---|---|---|
| Started / finished | 2026-12-17T17:05:32.842Z → 2026-12-17T17:11:03.056Z | 2026-12-17T17:17:31.731Z → 2026-12-17T17:22:51.859Z |
| Checks | 8915 | 8920 |
| Pass / fail / skip | 8908 / 0 / 7 | 8913 / 0 / 7 |

**Consistent failures:** 0. **Flaky (differ between runs):** 0. **Checks present in one run only:** 11.

## Pass / fail / skip per site and category

Each cell: run 1 · run 2 as pass/fail/skip.

| Site | crawl | demo-marking | forms | commerce | features | banners | admin | api | a11y |
|---|---|---|---|---|---|---|---|---|---|
| api |  |  |  |  |  |  |  | 12/0/0 · 12/0/0 |  |
| www | 468/0/6 · 468/0/6 | 60/0/0 · 60/0/0 | 16/0/0 · 16/0/0 |  |  | 1/0/0 · 1/0/0 |  |  | 55/0/0 · 55/0/0 |
| coffee | 975/0/0 · 974/0/0 | 262/0/0 · 262/0/0 | 13/0/0 · 13/0/0 | 24/0/0 · 24/0/0 | 6/0/0 · 6/0/0 | 13/0/0 · 13/0/0 |  |  | 124/0/0 · 124/0/0 |
| travel | 936/0/0 · 937/0/0 | 253/0/0 · 253/0/0 | 13/0/0 · 13/0/0 | 24/0/0 · 24/0/0 | 2/0/1 · 2/0/1 |  |  |  | 113/0/0 · 113/0/0 |
| restaurant | 1006/0/0 · 1010/0/0 | 272/0/0 · 272/0/0 | 19/0/0 · 19/0/0 | 24/0/0 · 24/0/0 |  | 15/0/0 · 15/0/0 |  |  | 129/0/0 · 129/0/0 |
| saas | 946/0/0 · 948/0/0 | 257/0/0 · 257/0/0 | 13/0/0 · 13/0/0 | 24/0/0 · 24/0/0 | 3/0/0 · 3/0/0 | 8/0/0 · 8/0/0 |  |  | 122/0/0 · 122/0/0 |
| agency | 821/0/0 · 820/0/0 | 226/0/0 · 226/0/0 | 16/0/0 · 16/0/0 | 24/0/0 · 24/0/0 |  |  |  |  | 106/0/0 · 106/0/0 |
| dj | 407/0/0 · 407/0/0 | 138/0/0 · 138/0/0 | 19/0/0 · 19/0/0 | 24/0/0 · 24/0/0 | 23/0/0 · 23/0/0 |  |  |  | 62/0/0 · 62/0/0 |
| launch | 496/0/0 · 496/0/0 | 160/0/0 · 160/0/0 | 18/0/0 · 18/0/0 | 24/0/0 · 24/0/0 | 18/0/0 · 18/0/0 |  |  |  | 73/0/0 · 73/0/0 |
| super-admin |  |  |  |  |  |  | 28/0/0 · 28/0/0 |  |  |
| visitor |  |  |  |  |  |  | 17/0/0 · 17/0/0 |  |  |

## Consistent failures (both runs)

None.

## Flaky: different outcome between runs

None.

## Checks present in only one run

- crawl · coffee · run 1 only: 1 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- crawl · travel · run 2 only: 1 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- crawl · restaurant · run 2 only: 4 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- crawl · saas · run 2 only: 2 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- crawl · agency · run 1 only: 1 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- admin · visitor · run 1 only: 1 checks (usually pages or links the crawler found in one run only, or steps that ended early)
- admin · visitor · run 2 only: 1 checks (usually pages or links the crawler found in one run only, or steps that ended early)

## Skipped checks

| Category | Site | Check | Reason |
|---|---|---|---|
| crawl | www | localhost link outside the stack (docs example, not fetched) | on https://loomwork-www.ngrok.app/start/nextjs |
| features | travel | map loads | no map element on the destination page (none in this sample?) |
