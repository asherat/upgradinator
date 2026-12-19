<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { routeEditor } from "../state.ts";
import { toggleAllZones } from "../ui/route-actions.ts";
import { routePanelView, zoneChoicesView } from "../ui/route-views.ts";
import EmptyLevels from "./EmptyLevels.vue";
import GapResolver from "./GapResolver.vue";
import RouteLegView from "./RouteLeg.vue";
import ZoneChoice from "./ZoneChoice.vue";

const view = computed(function panelView() {
  return routePanelView();
});

const zones = computed(function zoneChoices() {
  return zoneChoicesView(view.value, routeEditor.showAllZones);
});
</script>

<template>
  <template v-if="view">
    <ol v-if="view.rows.length" class="route-legs">
      <template v-for="row in view.rows" :key="row.key">
        <EmptyLevels v-if="row.isEmpty" :leg="row.leg" :index="row.index" :next-zone="row.nextZone" :snapshot="view.snapshot" :dungeons="view.dungeons" />
        <RouteLegView v-else :leg="row.leg" :index="row.index" :snapshot="view.snapshot" />
      </template>
    </ol>
    <GapResolver v-if="view.pendingGap" :gap="view.pendingGap" :legs="view.legs" :snapshot="view.snapshot" :dungeons="view.dungeons" />
    <p v-else-if="view.hasEmptyLevels" class="route-warning">Your path has empty levels. Choose where to level for them above.</p>
    <p v-else-if="view.isDone" class="route-done">Your path reaches level 60.</p>
    <template v-else>
      <h3 class="route-question">{{ view.question }}</h3>
      <div class="zone-choices">
        <ZoneChoice v-for="choice in zones.ready" :key="choice.zone.name" :zone="choice.zone" :label="choice.label" :upgrades="choice.upgrades" />
        <div v-if="zones.later.length" class="zone-separator">{{ zones.separatorText }}</div>
        <ZoneChoice v-for="choice in zones.later" :key="choice.zone.name" :zone="choice.zone" :label="choice.label" :upgrades="choice.upgrades" />
      </div>
      <button v-if="zones.showsToggle" type="button" class="link" @click="toggleAllZones">{{ zones.toggleText }}</button>
    </template>
  </template>
</template>
