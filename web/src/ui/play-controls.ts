import "../legacy.ts";
import { activeSpec, characterPlaystyle, characterSpecs, chosenTalentSpec, hasFeralSpec, isPvpRuleset, specLabel, talentSpecsOf } from "../scoring.ts";
import { specIconUrl } from "../prices.ts";
import type { Character, FeralForm, Snapshot } from "../types.ts";
import { saveSettings, selectedCharacter, selectedPlayer, state } from "../state.ts";
import { clampedLookahead } from "../settings.ts";
import { redrawPage } from "./page-redraw.ts";
import { characterHeader } from "./character-header.ts";

interface Choice {
  value: string;
  label: string;
  iconUrl?: string;
}

export interface ChoiceGroupView {
  choices: Choice[];
  selected: string;
}

function playstyleGroup(character: Character, snapshot: Snapshot): ChoiceGroupView {
  const choices: Choice[] = [];
  for (const playstyleKey of Object.keys(window.GAME_RULES.playstyles)) {
    const playstyle = window.GAME_RULES.playstyles[playstyleKey];
    let label = playstyle.label;
    if (playstyle.pvpRulesetLabel && isPvpRuleset(snapshot)) {
      label = playstyle.pvpRulesetLabel;
    }
    choices.push({ value: playstyleKey, label: label });
  }
  return { choices: choices, selected: characterPlaystyle(character) };
}

function talentGroupPrefix(snapshot: Snapshot, talentSpec: string): string {
  const offSpecs = snapshot.offTalentSpecs || [];
  if (offSpecs.length === 0) {
    return "";
  }
  if (offSpecs.indexOf(talentSpec) !== -1) {
    return "Off: ";
  }
  return "Main: ";
}

function gearForGroup(character: Character, snapshot: Snapshot): ChoiceGroupView | null {
  const talentSpecs = talentSpecsOf(snapshot);
  const specs = characterSpecs(character, snapshot);
  if (specs.length < 2) {
    return null;
  }
  const choices = talentSpecs.map(function specChoice(talentSpec, index): Choice {
    return { value: talentSpec, label: talentGroupPrefix(snapshot, talentSpec) + specLabel(specs[index]), iconUrl: specIconUrl(specs[index]) };
  });
  return { choices: choices, selected: chosenTalentSpec(character, snapshot) };
}

function feralFormGroup(character: Character, snapshot: Snapshot): ChoiceGroupView | null {
  if (!hasFeralSpec(snapshot)) {
    return null;
  }
  let selected = "cat";
  if (character.feralForm === "bear") {
    selected = "bear";
  }
  return { choices: [{ value: "cat", label: "Cat", iconUrl: specIconUrl(window.GAME_RULES.feralSpecs.cat) }, { value: "bear", label: "Bear", iconUrl: specIconUrl(window.GAME_RULES.feralSpecs.bear) }], selected: selected };
}

interface SpecView {
  label: string;
  iconUrl: string;
}

function activeSpecView(character: Character, snapshot: Snapshot): SpecView {
  const specKey = activeSpec(character, snapshot);
  return { label: specLabel(specKey), iconUrl: specIconUrl(specKey) };
}

interface PlayControlsView {
  playstyle: ChoiceGroupView;
  goldLimit: string;
  money: number | null;
  spec: SpecView;
  gearFor: ChoiceGroupView | null;
  feralForm: ChoiceGroupView | null;
}

export function playControlsView(): PlayControlsView | null {
  const player = selectedPlayer();
  if (player === null) {
    return null;
  }
  const character = player.character;
  const snapshot = player.snapshot;
  const header = characterHeader(character, snapshot);
  return {
    playstyle: playstyleGroup(character, snapshot),
    goldLimit: goldLimitText(character),
    money: header.money,
    spec: activeSpecView(character, snapshot),
    gearFor: gearForGroup(character, snapshot),
    feralForm: feralFormGroup(character, snapshot)
  };
}

function goldLimitText(character: Character): string {
  if (character.maxGoldPerUpgrade === undefined || character.maxGoldPerUpgrade === null) {
    return "";
  }
  return String(character.maxGoldPerUpgrade);
}

function goldLimitFromInput(value: string): number | null {
  const gold = Number(value);
  if (value.trim() === "" || !Number.isFinite(gold) || gold < 0) {
    return null;
  }
  return gold;
}

function applyChoice(change: (character: Character) => void): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  change(character);
  saveSettings();
  redrawPage();
}

export function choosePlaystyle(value: string): void {
  applyChoice(function setPlaystyle(character) {
    character.playstyle = value;
  });
}

function feralFormOf(value: string): FeralForm {
  if (value === "bear") {
    return "bear";
  }
  return "cat";
}

export function chooseGearFor(value: string): void {
  applyChoice(function setGearFor(character) {
    character.spec = value;
    delete character.gearFor;
  });
}

export function chooseFeralForm(value: string): void {
  applyChoice(function setFeralForm(character) {
    character.feralForm = feralFormOf(value);
  });
}

export function changeLookahead(value: string): void {
  state.settings.lookaheadLevels = clampedLookahead(value);
  saveSettings();
  redrawPage();
}

export function changeGoldLimit(value: string): void {
  applyChoice(function setGoldLimit(character) {
    character.maxGoldPerUpgrade = goldLimitFromInput(value);
  });
}
