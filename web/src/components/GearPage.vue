<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import BuyList from "./BuyList.vue";
import ChoiceGroup from "./ChoiceGroup.vue";
import GearPlan from "./GearPlan.vue";
import DataStatusChip from "./DataStatusChip.vue";
import MissingDataNotices from "./MissingDataNotices.vue";
import FolderPermissionNotice from "./FolderPermissionNotice.vue";
import NotInterested from "./NotInterested.vue";
import PlayControls from "./PlayControls.vue";
import PriorityList from "./PriorityList.vue";
import RoutePanel from "./RoutePanel.vue";
import SetupSteps from "./SetupSteps.vue";
import SlotColumn from "./SlotColumn.vue";
import UndoNotice from "./UndoNotice.vue";
import { MAX_LOOKAHEAD_LEVELS } from "../state.ts";
import { changeLookahead } from "../ui/play-controls.ts";
import { portraitFailed } from "../ui/portrait.ts";
import { gearPageView } from "../ui/character-header.ts";
import { chooseGearList, gearListView, useOtherEnchanters } from "../ui/gear-view.ts";

const view = computed(function pageView() {
  return gearPageView();
});

const list = computed(function listView() {
  return gearListView();
});

function portraitMissing(): void {
  const header = view.value.header;
  if (header !== null && header.portrait.checkUrl !== null) {
    portraitFailed(header.portrait.checkUrl);
  }
}

function lookaheadChanged(event: Event): void {
  changeLookahead((event.target as HTMLInputElement).value);
}

function otherEnchantersToggled(event: Event): void {
  useOtherEnchanters((event.target as HTMLInputElement).checked);
}
</script>

<template>
  <section id="welcome" class="panel" :hidden="view.isLoaded">
    <h1>Set up</h1>
    <SetupSteps />
  </section>

  <div class="planner-layout">
    <div class="planner-main">
      <section id="armory" class="armory character-pane" :hidden="view.isWaiting">
        <template v-if="view.header">
          <header class="pane-title">
            <img v-if="view.header.classIcon" class="pane-portrait" :style="view.header.classRingStyle" :src="view.header.classIcon" alt="">
            <div class="pane-name">
              <h1 id="character-name">{{ view.header.name }}</h1>
              <p id="character-meta">{{ view.header.meta }}</p>
            </div>
            <p v-if="view.header.saved" class="pane-saved">{{ view.header.saved }}</p>
          </header>
          <div id="paperdoll" class="paperdoll" :data-faction="view.header.faction">
            <div id="slots-left" class="slot-column slot-column-left"><SlotColumn column="left" /></div>
            <div id="character-render" :class="view.header.portrait.renderClass" :style="view.header.portrait.renderStyle" role="img" :aria-label="view.header.name">
              <img v-if="view.header.portrait.checkUrl" class="render-check" :src="view.header.portrait.checkUrl" alt="" @error="portraitMissing">
              <img v-if="view.header.portrait.classIcon" class="render-class-icon" :style="view.header.portrait.ringStyle" :src="view.header.portrait.classIcon" alt="">
            </div>
            <div id="slots-right" class="slot-column slot-column-right"><SlotColumn column="right" /></div>
            <div id="slots-bottom" class="slot-row"><SlotColumn column="bottom" /></div>
          </div>
          <div id="play-controls" class="pane-boxes"><PlayControls /></div>
        </template>
      </section>

      <section id="priorities" :hidden="view.isWaiting">
        <h2>What to get next</h2>
        <div id="gear-list-choices" class="choices" role="group" aria-label="Upgrades to show"><ChoiceGroup name="gear-list" :group="list.choices" @choose="chooseGearList" /></div>
        <p v-if="list.showsBuys" class="buy-hint"><span class="muted">{{ list.hint }}</span><label class="checkbox-line"><input id="other-enchanters" type="checkbox" :checked="list.usesOtherEnchanters" @change="otherEnchantersToggled"> Use other players' enchanters</label></p>
        <p v-else class="muted">Biggest gain first, within <input id="lookahead-input" class="inline-number" type="number" min="0" :max="MAX_LOOKAHEAD_LEVELS" step="1" inputmode="numeric" aria-label="Levels above you" :value="view.lookahead" @change="lookaheadChanged"> levels of you. {{ list.hint }}</p>
        <DataStatusChip chip-only />
        <FolderPermissionNotice />
        <MissingDataNotices />
        <BuyList v-if="list.showsBuys" />
        <ol v-else id="priority-list" class="priority-list"><PriorityList /></ol>
        <div id="undo-notice"><UndoNotice /></div>
        <div id="not-interested"><NotInterested /></div>
      </section>
    </div>

    <aside id="planner-sidebar" class="planner-sidebar" :hidden="view.isWaiting">
      <section id="route-panel" class="route-panel panel" aria-labelledby="route-title">
        <h2 id="route-title">Leveling path</h2>
        <div id="route-content"><RoutePanel /></div>
      </section>
      <section id="gear-plan-panel" class="gear-plan-panel panel" aria-labelledby="gear-plan-title">
        <h2 id="gear-plan-title">Your gear plan</h2>
        <div id="gear-plan"><GearPlan /></div>
      </section>
    </aside>
  </div>
</template>
