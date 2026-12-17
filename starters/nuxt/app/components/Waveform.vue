<script setup lang="ts">
/** Waveform bars as SVG; bars before `progress` (0-1) are highlighted. Decorative: the controls carry the meaning. */
const props = withDefaults(defineProps<{ levels: number[]; progress?: number }>(), { progress: 0 });
</script>

<template>
  <svg v-if="levels.length" class="waveform" :viewBox="`0 0 ${levels.length * 4} 40`" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <rect
      v-for="(v, i) in levels"
      :key="i"
      :x="i * 4 + 0.5"
      :y="20 - v * 19"
      width="3"
      :height="Math.max(1, v * 38)"
      rx="1.5"
      :class="{ played: (i + 0.5) / levels.length <= props.progress }"
    />
  </svg>
</template>
