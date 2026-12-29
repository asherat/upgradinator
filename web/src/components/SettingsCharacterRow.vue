<script setup lang="ts">
import type { CharacterRow } from "../ui/settings.ts";

defineProps<{ row: CharacterRow }>();
</script>

<template>
  <div class="character-row">
    <span class="character-row-text"><span class="character-row-name" :class="row.nameClass">{{ row.name }}</span><span class="muted">{{ row.summary }}</span></span>
    <span class="character-saved" :class="{ 'is-stale': row.isStale }">{{ row.saved }}</span>
    <slot />
  </div>
</template>
