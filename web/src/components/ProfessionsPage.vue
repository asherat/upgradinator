<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import DataStatusChip from "./DataStatusChip.vue";
import FolderPermissionNotice from "./FolderPermissionNotice.vue";
import MissingDataNotices from "./MissingDataNotices.vue";
import { chooseCharacter, choosePlanPath, chooseProfession, discardGuide, guideForm, makeGuide, openPlanPath, otherPlanPath, professionFormView, remakeFromSkill, skipRecipe, switchRoutes, toggleBought, toggleIgnoredCharacter, togglePrep, togglePreps, toggleSteps, toggleTask, undoNewPlan, unskipRecipe } from "../ui/profession-page.ts";
import { compareProfessions, hideComparison, refreshComparison } from "../ui/profession-comparison.ts";
import { whilePlanning } from "../ui/planning.ts";
import { skipPlanningKey } from "../ui/profession-checklist.ts";
import { otherPlanView, planControlsView, professionPlanView, toggleStageBought } from "../ui/profession-stage-rows.ts";
import type { StageRow } from "../ui/profession-stage-rows.ts";
import type { PlanPath, PrepTick, SavedGuide } from "../types.ts";
import ProfessionComparison from "./ProfessionComparison.vue";
import ProfessionPlanTabs from "./ProfessionPlanTabs.vue";
import ProfessionGuideSidebar from "./ProfessionGuideSidebar.vue";
import ProfessionGuideStage from "./ProfessionGuideStage.vue";
import type { MaterialSource } from "../crafting-plan.ts";

const form = computed(function formView() {
  return professionFormView();
});

const plan = computed(function planView() {
  return professionPlanView();
});

const otherPlan = computed(function otherPlanTotals() {
  return otherPlanView();
});

const controls = computed(function controlsView() {
  return planControlsView(plan.value, otherPlan.value);
});

function savedPlan(): SavedGuide | null {
  const current = plan.value;
  if (current === null) {
    return null;
  }
  return current.saved;
}

function characterToggled(name: string): void {
  const saved = savedPlan();
  if (saved !== null) {
    toggleIgnoredCharacter(saved, name);
  }
}

async function formPlanMade(): Promise<void> {
  const first = openPlanPath();
  const second = otherPlanPath(first);
  await whilePlanning("form", function makeOpenPlan() {
    makeGuide(first);
  });
  await whilePlanning("tab:" + second, function makeOtherPlan() {
    makeGuide(second);
  });
}

function tabChosen(path: PlanPath): void {
  choosePlanPath(path);
  refreshComparison();
}

function missingPlanMade(): void {
  const path = openPlanPath();
  whilePlanning("tab:" + path, function makeMissingPlan() {
    makeGuide(path);
  });
}

function freshPlanMade(): void {
  const current = plan.value;
  if (current === null || current.newPlan === null) {
    return;
  }
  const saved = current.saved;
  const from = current.newPlan.from;
  whilePlanning("hint", function remakeFromHint() {
    remakeFromSkill(saved, from);
  });
}

function characterChosen(event: Event): void {
  chooseCharacter((event.target as HTMLSelectElement).value);
}

function professionChosen(event: Event): void {
  chooseProfession((event.target as HTMLSelectElement).value);
}

function stepToggled(indexes: number[]): void {
  const saved = savedPlan();
  if (saved !== null) {
    toggleSteps(saved, indexes);
  }
}

function prepToggled(tick: PrepTick): void {
  const saved = savedPlan();
  if (saved !== null) {
    togglePrep(saved, tick);
  }
}

function firstCraftToggled(ticks: PrepTick[]): void {
  const saved = savedPlan();
  if (saved !== null) {
    togglePreps(saved, ticks);
  }
}

function materialToggled(key: string): void {
  const saved = savedPlan();
  if (saved !== null) {
    toggleBought(saved, key);
  }
}

function taskToggled(key: string): void {
  const saved = savedPlan();
  if (saved !== null) {
    toggleTask(saved, key);
  }
}

function stageToggled(stage: StageRow): void {
  const saved = savedPlan();
  if (saved !== null) {
    toggleStageBought(saved, stage);
  }
}

function comparedChosen(profession: string): void {
  chooseProfession(profession);
}

function routesSwitched(choices: Record<string, MaterialSource>): void {
  const saved = savedPlan();
  if (saved !== null) {
    switchRoutes(saved, choices);
  }
}

function recipeSkipped(recipeId: number): void {
  const saved = savedPlan();
  if (saved !== null) {
    whilePlanning(skipPlanningKey(recipeId), function remakeWithoutRecipe() {
      skipRecipe(saved, recipeId);
    });
  }
}

function recipeUnskipped(recipeId: number): void {
  const saved = savedPlan();
  if (saved !== null) {
    whilePlanning("undo:" + recipeId, function remakeWithRecipe() {
      unskipRecipe(saved, recipeId);
    });
  }
}

function discard(): void {
  discardGuide(guideForm.profession, openPlanPath());
}
</script>

<template>
  <header class="page-heading">
    <h1>Professions</h1>
    <p class="muted">The cheapest way to level a profession at today's prices.</p>
    <details class="page-help">
      <summary>How the plan works</summary>
      <p class="muted">Every plan comes in two kinds, side by side in the tabs. "Sell to vendors" keeps what you spend low and only counts what a vendor pays for what you make. "Use the auction house" also counts selling it there: it can cost less in the end, but only if those sales happen.</p>
      <p class="muted">Orange recipes always give a skill point; yellow and green ones give one less often, so the plan counts the extra crafts. The Working Overtime Legacy perk raises that chance by 4% a rank, and the plan counts the rank the addon read. Crafting a recipe's own components gives skill too. Each trainer rank has its own recipes to learn and materials to buy, and steps below your skill tick themselves.</p>
    </details>
    <DataStatusChip />
  </header>
  <FolderPermissionNotice />
  <MissingDataNotices />

  <section class="panel guide-form">
    <label>Character
      <select :value="form.selectedSlug" @change="characterChosen">
        <option v-for="character in form.characters" :key="character.slug" :value="character.slug">{{ character.name }}</option>
      </select>
    </label>
    <label>Profession
      <select :value="guideForm.profession" @change="professionChosen">
        <option v-for="profession in form.professions" :key="profession.name" :value="profession.name">{{ profession.label }}</option>
      </select>
    </label>
    <label>Skill
      <span class="guide-skill-range"><input v-model.number="guideForm.from" type="number" min="1" :max="form.maxFrom" aria-label="From skill">→<input v-model.number="guideForm.to" type="number" min="2" :max="form.maxTo" aria-label="To skill"></span>
    </label>
    <button type="button" class="primary" :disabled="form.makeDisabled" @click="formPlanMade">{{ form.makeLabel }}</button>
    <button type="button" class="link" :disabled="form.hasNoPrices" @click="compareProfessions">Compare professions</button>
    <p class="guide-options"><label class="checkbox-line"><input v-model="guideForm.usesCooldowns" type="checkbox"> Use crafts with a cooldown</label><span v-if="form.perksLine" class="muted">{{ form.perksLine }}</span></p>
  </section>

  <ProfessionPlanTabs v-if="controls.showsTabs" :tabs="controls.tabs" @choose="tabChosen" />

  <ProfessionComparison v-if="controls.hasComparison" :rows="controls.comparedRows" :place="controls.comparedPlace" :note="controls.comparedNote" @choose="comparedChosen" @hide="hideComparison" />

  <section v-if="controls.isMissingPlan" class="panel guide-missing-plan">
    <p class="muted">{{ controls.missingPlanText }}</p>
    <button type="button" class="primary" :disabled="form.makeDisabled" @click="missingPlanMade">{{ controls.missingPlanLabel }}</button>
  </section>

  <section v-if="plan" class="crafting-layout">
    <div class="crafting-list-column">
      <h2>{{ plan.summary.title }}</h2>
      <p class="muted">{{ plan.made }}</p>
      <p v-if="plan.undoesNewPlan" class="undo-notice" role="status">Made a new plan. <button type="button" class="link" @click="undoNewPlan">Undo</button></p>
      <p v-if="plan.routeSaving" class="verdict-good guide-route-saving">{{ plan.routeSaving.text }} <button type="button" class="link" @click="routesSwitched(plan.routeSaving.choices)">Switch</button></p>
      <p v-if="plan.newPlan" class="verdict-good guide-new-plan">{{ plan.newPlan.text }} <button type="button" class="link" :disabled="controls.busy" @click="freshPlanMade">{{ controls.freshPlanLabel }}</button></p>
      <p v-if="plan.summary.stuck" class="verdict-bad">{{ plan.summary.stuck }}</p>
      <p v-if="controls.hasSkippedRecipes" class="muted">{{ "Skipped: " }}<template v-for="skipped in controls.skippedRecipes" :key="skipped.recipeId">{{ skipped.separator }}{{ skipped.name }} <button type="button" class="link" :disabled="controls.busy" @click="recipeUnskipped(skipped.recipeId)">{{ skipped.undoLabel }}</button></template></p>
      <ProfessionGuideStage v-for="stage in plan.stages" :key="stage.key" :stage="stage" :shows-totals="plan.showsStageTotals" @toggle-step="stepToggled" @toggle-prep="prepToggled" @toggle-preps="firstCraftToggled" @toggle-bought="materialToggled" @toggle-task="taskToggled" @toggle-all="stageToggled(stage)" @skip-recipe="recipeSkipped" />
      <div><button type="button" class="link" @click="discard">Remove this plan</button></div>
    </div>
    <ProfessionGuideSidebar :title="plan.summary.title" :total="plan.summary.total" :money-back="plan.summary.moneyBack" :still-to-buy="plan.stillToBuy" :crafter-money="plan.crafterMoney" :shopping="plan.shopping" :other-characters="plan.otherCharacters" :bank="plan.bank" @toggle-character="characterToggled" />
  </section>
</template>
