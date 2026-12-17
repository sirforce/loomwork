<script lang="ts">
  /** Waveform bars as SVG; bars before `progress` (0-1) are highlighted. Decorative: the controls carry the meaning. */
  let { levels, progress = 0, class: className = '' }: { levels: number[]; progress?: number; class?: string } = $props();
  const w = $derived(levels.length * 4);
</script>

{#if levels.length}
  <svg class="waveform {className}" viewBox="0 0 {w} 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    {#each levels as v, i (i)}
      <rect x={i * 4 + 0.5} y={20 - v * 19} width="3" height={Math.max(1, v * 38)} rx="1.5" class:played={(i + 0.5) / levels.length <= progress} />
    {/each}
  </svg>
{/if}
