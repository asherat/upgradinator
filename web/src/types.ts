import type { CraftLearning } from "./craft-learning.ts";
import type { Inventory, MaterialSource } from "./crafting-plan.ts";
import type { Guide } from "./profession-guide.ts";
import type { StepRoutes } from "./profession-step-materials.ts";
import type { QuestieDetails } from "./questie.ts";
import type { AuctionPrices } from "./price-source.ts";

export type AttackSpeed = "melee" | "ranged" | "spells";

export interface PriceScope {
  ruleset: string;
  faction: string;
}

export interface FolderCheck {
  isGameFolder: boolean;
  addons: string[];
}

export interface FolderData {
  questie: QuestieDetails | null;
  tsm: AuctionPrices | null;
  inventory: Inventory | null;
}

export type Stats = Record<string, number>;

interface EffectBuff {
  stat: string;
  amount: number;
  seconds: number;
}

export interface CountedEffect {
  ppm?: number;
  perHit?: number;
  icdSeconds?: number;
  everySeconds?: number;
  damage?: number;
  weaponHits?: number;
  mana?: number;
  stats?: Stats;
  buffs?: EffectBuff[];
  inStats?: boolean;
}

export interface Swing {
  seconds: number;
  averageHit: number;
}

export interface EffectValue {
  stats: Stats;
  damagePerSecond: number;
  perMinute: number | null;
}
export type Weights = Record<string, number>;

interface WeaponStats {
  minimumDamage?: number;
  maximumDamage?: number;
  speed?: number;
  damagePerSecond: number;
}

export interface RandomSuffix {
  bonusId: number;
  name: string;
  stats: Stats;
}

export type SourceType = "quest" | "craft" | "drop" | "more-drops" | "world-drop" | "object" | "vendor" | "owned";

export interface ItemSource {
  type: SourceType;
  npc?: string;
  zone?: string;
  questId?: number;
  quest?: string;
  level?: number;
  questLevel?: number;
  elite?: boolean;
  faction?: string;
  price?: number;
  count?: number;
  dungeon?: string;
  holder?: string;
  [field: string]: unknown;
}

export interface Item {
  id: number;
  name: string;
  quality: string;
  slot: string;
  itemClass?: string;
  itemSubclass: string;
  itemLevel?: number;
  requiredLevel?: number;
  usableLevel?: number;
  levelEstimated?: boolean;
  armor?: number;
  stats: Stats;
  effects: string[];
  enchantId?: number;
  unenchanted?: Item;
  weapon?: WeaponStats;
  classes?: string[];
  faction?: string;
  sources?: ItemSource[];
  randomSuffixes?: RandomSuffix[];
  suffix?: RandomSuffix;
  vendorPrice?: number;
  skill?: string;
  icon?: number;
  fromSimulator?: boolean;
  reputation?: string;
  reputationRequirement?: { factionId: number; tier: number };
  binding?: string;
}

export type Equipment = Record<string, Item | undefined>;

export interface QuestLogEntry {
  questId: number;
  complete: boolean;
}

export interface Snapshot {
  level: number;
  className: string;
  factionType: string;
  ruleset: string;
  equipment: Equipment;
  talentSpecs?: string[];
  offTalentSpecs?: string[];
  talentHit?: (TalentHit | null)[];
  talentPoints?: Record<string, number>[];
  completedQuestIds?: number[];
  questLog?: QuestLogEntry[];
  professions: { name: string; skillPoints?: number; maxSkillPoints?: number; recipeIds?: number[] }[];
  reputations: Record<string, number>;
  raceName?: string;
  raceId?: number;
  faction?: string;
  lastLogout?: number;
  render?: string | null;
  money?: number | null;
  perks?: Record<string, number>;
  weaponSpells?: number[];
}

type GearFor = "main" | "off";

export type FeralForm = "cat" | "bear";

export interface Character {
  slug: string;
  displayName: string;
  isHidden?: boolean;
  hiddenItemIds?: number[];
  skippedDungeons?: string[];
  playstyle?: string;
  spec?: string;
  gearFor?: GearFor;
  feralForm?: FeralForm;
  maxGoldPerUpgrade?: number | null;
  route?: SavedRoute;
  professionGuides?: Record<string, SavedGuide>;
  profitGuides?: Record<string, SavedGuide>;
  plans?: Record<string, Record<string, PlanPick[]>>;
}


export type PlanPath = "easy" | "profit";

export interface RankQuest {
  name: string;
  skill: number;
  giverIds: number[];
}

export interface PlanPick {
  itemId: number;
  suffixName?: string;
  enchantId?: number;
  toBuy?: true;
  secondCopy?: true;
}

export interface PrepTick {
  step: number;
  itemId: number;
  recipeId: number;
  count: number;
  at?: number;
}

export interface SavedGuide {
  createdAt: number;
  guide: Guide;
  doneSteps: number[];
  doneStepsAt?: Record<string, number>;
  donePrep?: PrepTick[];
  doneTasks?: string[];
  doneTasksAt?: Record<string, number>;
  boughtMaterials: string[];
  boughtAt?: Record<string, number>;
  materialChoices?: Record<string, MaterialSource>;
  stepRoutes?: StepRoutes;
  boughtReadyMade?: number[];
  ignoredCharacters?: string[];
}

export interface Settings {
  characters: Character[];
  selectedCharacterSlug: string | null;
  lookaheadLevels: number;
  usesOtherEnchanters: boolean;
  professionPlanPath?: PlanPath;
}

export interface SavedLeg {
  zone: string | null;
  toLevel: number;
  removedZones?: string[];
}

export interface SavedRoute {
  startLevel: number | null;
  legs: SavedLeg[];
}

export interface SlotDefinition {
  key: string;
  label: string;
  column: string;
  itemSlots: string[];
  cosmetic?: boolean;
  pairedWith?: string;
  groupLabel?: string;
}

export interface Proficiencies {
  armor: string[];
  armorFromLevel?: Record<string, number>;
  oneHand: string[];
  twoHand: string[];
  ranged: string[];
  dualWieldFromLevel?: number;
}

interface SpecDefinition {
  label: string;
  icon?: string;
  preset: string;
  talentTree?: string;
  bestArmorOnly?: boolean;
  daggersFromLevel?: number;
  talents?: { name: string; stat: string; weight: number }[];
}

export interface TalentPlace {
  tree: string;
  afterPoints: number;
  ranks: number;
}

export interface SpecPreset {
  unit: string;
  speed: AttackSpeed;
  weights: Weights;
}

interface Playstyle {
  label: string;
  multipliers: Weights;
  pvpRulesetLabel?: string;
  pvpRulesetStaminaShare?: number;
  wandDamageWeight?: number;
  wandDamageLastLevel?: number;
  hitCaps: { melee: number; spells: number };
  levelsInDungeons?: boolean;
}

export interface GameRules {
  equipmentSlots: SlotDefinition[];
  classProficiencies: Record<string, Proficiencies>;
  classSpecs: Record<string, string[]>;
  specs: Record<string, SpecDefinition>;
  feralSpecs: { cat: string; bear: string };
  talentTreeOrder: Record<string, string[]>;
  playstyles: Record<string, Playstyle>;
  defaultPlaystyle: string;
  pvpRuleset: string;
  rpRuleset: string;
  rpPvpRuleset: string;
  hardcoreRuleset: string;
  hardcorePvpRuleset: string;
  normalRuleset: string;
  talentPlaces: Record<string, TalentPlace>;
  specPresets: Record<string, SpecPreset>;
  statLabels: Record<string, string>;
  unknownIconId: number;
  favorVendorIds: number[];
  favorFactionIds: Record<string, number>;
  rankQuests: Record<string, Record<string, RankQuest>>;
  replacedQuestIds: number[];
  capitals: Record<string, string[]>;
  weaponSkills: WeaponSkill[];
}

export interface WeaponSkill {
  spellId: number;
  name: string;
  hands: "oneHand" | "twoHand" | "ranged";
  subclass: string;
}

export interface TalentHit {
  melee: number;
  spell: number;
}

export interface TalentTreePoints {
  specialization_name: string;
  spent_points: number;
}

export interface TalentGroup {
  is_active?: boolean;
  specializations?: TalentTreePoints[];
  hit?: TalentHit;
}

export interface TalentSpecializations {
  specialization_groups?: TalentGroup[];
}

export interface QuestieQuest {
  id: number;
  name: string;
  questLevel: number;
  requiredLevel: number;
  zone: string;
  faction: string | null;
  classes: number;
  races: number;
  exclusiveTo: number[];
  requiredSkill: { profession: string; level: number } | null;
  requiredReputation: { factionId: number; tier: number } | null;
}

export interface QuestItem {
  itemId: number;
  count: number;
}

export type UnmetNeed = { kind: "profession"; profession: string; level: number } | { kind: "source-reputation"; factionId: number; tier: number } | { kind: "pattern"; itemId: number };

export interface QuestieItemDetail {
  sources: ItemSource[];
  quests: QuestieQuest[];
  vendorFaction: string | null;
}

export interface BossDrops {
  npcId: number;
  name: string;
  items: number[];
}

export interface QuestieData {
  items: Record<string, QuestieItemDetail>;
  quests?: Record<string, QuestieQuest>;
  [field: string]: unknown;
}

export interface CraftSource extends ItemSource {
  type: "craft";
  profession: string;
  recipeId: number;
  reagents: { id: number; quantity: number }[];
  learning?: CraftLearning;
}

export interface ItemScan {
  gameVersion: string;
  gameBuild: string;
  scannedAt: string;
  notInGame: number[];
}

export interface ReputationRequirement {
  factionId: number;
  tier: number;
  text?: string;
}

export interface GuideDungeon {
  name: string;
  minLevel: number;
  areas: string[];
  questIds: number[];
  faction?: string;
  instance?: string;
  creatureIds?: number[];
  objectIds?: number[];
}

export interface QuestSpawns {
  creatureIds: number[];
  objectIds: number[];
}

export interface QuestSpawnSets {
  objectives: QuestSpawns[];
  givers: QuestSpawns[];
}

export interface DungeonGuideEntry {
  endLevel?: number;
  tier?: string;
  hordeTier?: string;
  allianceTier?: string;
  note?: string;
}

export interface GuideZone {
  name: string;
  tier: string;
  minLevel: number;
  maxLevel: number;
  faction: string;
  races?: number[];
  note: string;
  dungeons?: { name: string }[];
  isDungeon?: boolean;
}

export interface RouteLeg {
  zone: string | null;
  fromLevel: number;
  toLevel: number;
  anywhere?: boolean;
  removedZones?: string[];
}

export interface Candidate {
  item: Item;
  availableLevel: number;
  routeLeg: RouteLeg | null;
  gain: number;
  inQuestLog?: boolean;
  buy?: BuyDetails;
}

export type EnchantMaker = { kind: "self" } | { kind: "alt"; name: string } | { kind: "other" } | { kind: "auction" } | { kind: "owned"; source: ItemSource; worth: number };

export interface EnchantChoice {
  enchantId: number;
  isKit: boolean;
  name: string;
  maker: EnchantMaker;
  cost: number;
  materials: { id: number; quantity: number }[];
}

export interface BuyDetails {
  enchant: EnchantChoice | null;
  itemCost: number | null;
  source: ItemSource | null;
  wornUntil: number;
  anySuffix: boolean;
  worn: boolean;
}

export interface EnchantEffect {
  text: string;
  stats?: Stats;
  armor?: number;
  weaponDamage?: number;
  proc?: CountedEffect;
}

export interface EnchantFit {
  slots: string[];
  subclasses?: string[];
}

export interface EnchantItem {
  enchant: number;
  fits: number;
  requiredLevel: number;
  itemLevel?: number;
  skill?: [string, number];
}

export interface CraftingItemData {
  name: string;
  quality: string;
  icon: number | null;
  vendorPrice?: number;
  bindOnPickup?: boolean;
  teachesRank?: [number, number];
}

export interface EnchantData {
  effects: Record<string, EnchantEffect>;
  recipes: Record<string, [number, number]>;
  items: Record<string, EnchantItem>;
  fits: EnchantFit[][];
}

export interface UpgradeOptions {
  slotDefinition: SlotDefinition;
  best: Candidate;
  quicker: Candidate | null;
  onTheWay: Candidate | null;
  priority: number;
}

export interface PairedUpgradeOptions {
  group: true;
  slotDefinition: SlotDefinition;
  parts: UpgradeOptions[];
  priority: number;
}

export interface BlockList {
  pairKeys: Set<string>;
  questIds: Set<number>;
}

export interface MapZone {
  uiMapId: number;
  continent: string;
  rectangle: [number, number, number, number];
}

export interface ZoneGuide {
  tierOrder: string[];
  dungeonGuide?: Record<string, DungeonGuideEntry>;
  zones: GuideZone[];
}
