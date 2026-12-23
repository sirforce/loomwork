<script lang="ts">
  /**
   * A comparison table: one column per product (`columns`, the first is the site's own and is marked), one row per
   * capability (`rows` of `capability`, `values` in column order, and an optional `note`), then a `footnote`.
   */
  import type { SectionView } from '#lib/loomwork/types';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const strings = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : ''));
  const columns = $derived(strings(f.columns));
  const rows = $derived(
    ((Array.isArray(f.rows) ? f.rows : []) as Array<Record<string, unknown>>)
      .filter((r) => r && typeof r === 'object')
      .map((r) => ({ capability: typeof r.capability === 'string' ? r.capability : '', values: strings(r.values), note: typeof r.note === 'string' ? r.note : '' }))
  );
  const width = $derived(Math.max(columns.length, ...rows.map((r) => r.values.length)));
</script>

<section class="container comparison">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  {#if rows.length}
    <div class="comparison-scroll">
      <table class="comparison-table">
        {#if columns.length}
          <thead>
            <tr>
              <td></td>
              {#each Array(width) as _, c (c)}<th scope="col" class={c === 0 ? 'comparison-us' : undefined}>{columns[c] ?? ''}</th>{/each}
            </tr>
          </thead>
        {/if}
        <tbody>
          {#each rows as r, i (i)}
            <tr>
              <th scope="row">{r.capability}{#if r.note}<span class="comparison-note muted">{r.note}</span>{/if}</th>
              {#each Array(width) as _, c (c)}<td class={c === 0 ? 'comparison-us' : undefined}>{r.values[c] ?? ''}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
  {#if f.footnote}<p class="muted comparison-footnote">{f.footnote}</p>{/if}
</section>
