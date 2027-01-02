import importlib.util
import json
import os
import tempfile
import time
import unittest
from unittest import mock
from pathlib import Path

BUILD_PATH = Path(__file__).resolve().parent.parent / "data" / "build.py"
SPEC = importlib.util.spec_from_file_location("build", BUILD_PATH)
build = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build)


def sample_item(**overrides):
    item = {
        "id": 1,
        "name": "Sample Staff",
        "quality": {"type": "RARE"},
        "inventory_type": {"type": "TWOHWEAPON"},
        "item_class": {"name": "Weapon"},
        "item_subclass": {"name": "Staff"},
        "level": 50,
        "required_level": 0,
        "preview_item": {
            "stats": [{"type": {"type": "AGILITY"}, "value": 10}],
            "spells": [{"description": "Equip: +54 Attack Power in Cat, Bear, and Dire Bear forms only."}],
            "requirements": {},
        },
    }
    item.update(overrides)
    return item


class CompactItemTest(unittest.TestCase):
    def test_reads_feral_attack_power_from_equip_effects(self):
        record = build.compact_item(sample_item())
        self.assertEqual(record["stats"]["FERAL_ATTACK_POWER"], 54)
        self.assertEqual(record["stats"]["AGILITY"], 10)

    def test_estimates_level_when_the_item_has_no_requirement(self):
        record = build.compact_item(sample_item())
        self.assertEqual(record["usableLevel"], 45)
        self.assertTrue(record["levelEstimated"])

    def test_keeps_the_real_required_level(self):
        record = build.compact_item(sample_item(required_level=42))
        self.assertEqual(record["usableLevel"], 42)
        self.assertNotIn("levelEstimated", record)

    def test_records_reputation_requirements(self):
        preview = sample_item()["preview_item"]
        preview["requirements"] = {
            "reputation": {"faction": {"id": 2827}, "min_reputation_level": 5, "display_string": "Requires Powderfuse - Honored"}
        }
        record = build.compact_item(sample_item(preview_item=preview))
        self.assertEqual(record["reputationRequirement"], {"factionId": 2827, "tier": 5})


class FilterTest(unittest.TestCase):
    def test_skips_test_and_placeholder_items(self):
        for name in ["QATest +1000 Spell Dmg Ring", "Ring of Uber Resists (TEST)", "Naxxramas Sword 1H 1 [PH]", "[TMP] Funerary Headdress", "Template Item"]:
            self.assertIsNotNone(build.EXCLUDED_NAME_PATTERN.search(name), name)

    def test_keeps_real_items(self):
        for name in ["Testament of Hope", "Nightscape Cloak", "Legionnaire's Band"]:
            self.assertIsNone(build.EXCLUDED_NAME_PATTERN.search(name), name)


class QuestTest(unittest.TestCase):
    def test_lists_only_elite_quests(self):
        quests = {
            793: {"title": "Broken Alliances", "type": {"name": "Elite", "id": 1}},
            717: {"title": "Tremors of the Earth"},
            2341: {"title": "Necklace Recovery, Take 3", "type": {"name": "Dungeon", "id": 81}},
        }
        self.assertEqual(build.elite_quest_ids(quests), [793])

    def test_collects_reward_items_at_any_depth(self):
        rewards = {"items": {"items": [{"item": {"id": 5}}]}, "choice_of_items": [{"item": {"id": 7}}]}
        self.assertEqual(sorted(build.collect_reward_item_ids(rewards)), [5, 7])

    def test_notices_which_keys_hold_reward_items(self):
        quests = {
            1: {"rewards": {"items": {"items": [{"item": {"id": 5}}, {"item": {"id": 6}}]}}},
            2: {"rewards": {"items": {"items": [{"item": {"id": 5}}]}, "choice_of_items": [{"item": {"id": 7}}]}},
            3: {"rewards": {"money": {"value": 100}}},
        }
        self.assertEqual(build.reward_keys_notice(quests), "::notice::Quest reward items sit under: choice_of_items[] in 1 quests, items.items[] in 2 quests; 1 quests use more than one.")
        self.assertEqual(build.reward_keys_notice({}), "::notice::Quest reward items sit under: nothing; 0 quests use more than one.")

    def test_reads_quest_faction_from_requirements_or_races(self):
        self.assertEqual(build.quest_faction({"requirements": {"faction": {"type": "HORDE"}}}, {}), "HORDE")
        races = {"requirements": {"races": [{"id": 1}, {"id": 3}]}}
        self.assertEqual(build.quest_faction(races, {1: "ALLIANCE", 3: "ALLIANCE"}), "ALLIANCE")
        self.assertIsNone(build.quest_faction({"requirements": {}}, {}))

    @mock.patch.object(build, "fetch_many", return_value={})
    def test_leaves_out_rewards_of_quests_never_put_in_the_game(self, fetch_many):
        quests = {
            5530: {"title": "<NYI> <TXT> Necklace of the Dawn", "rewards": {"items": {"items": [{"item": {"id": 13811}}]}}},
            7741: {"title": "Praise from the Emerald Circle <NYI> <TXT>", "rewards": {"items": {"items": [{"item": {"id": 19065}}]}}},
            9000: {"title": "<UNUSED> Good and Evil", "rewards": {"items": {"items": [{"item": {"id": 1}}]}}},
            9001: {"title": "DNT", "rewards": {"items": {"items": [{"item": {"id": 2}}]}}},
            9002: {"title": "Old Quest DNT", "rewards": {"items": {"items": [{"item": {"id": 3}}]}}},
            717: {"title": "Tremors of the Earth", "rewards": {"items": {"items": [{"item": {"id": 4}}]}}},
        }
        self.assertEqual(list(build.build_quest_sources(quests, {})), [4])

    def test_keeps_quests_whose_titles_only_look_like_tags(self):
        for title in ["Tremors of the Earth", "WANTED: \"Hogger\"", "Dntless Courage"]:
            self.assertFalse(build.is_unreleased_quest(title), title)

    def test_item_faction_comes_from_one_sided_quests(self):
        sources = [{"type": "quest", "faction": "HORDE"}, {"type": "quest", "faction": "HORDE"}]
        self.assertEqual(build.item_faction(sample_item(), sources, {}), "HORDE")
        crafted = [{"type": "craft"}]
        self.assertIsNone(build.item_faction(sample_item(), crafted, {}))



WAGO_COOLDOWN_TABLES = {
    "SkillLineAbility": [{"ID": "9000", "Spell": "18560"}, {"ID": "9001", "Spell": "2963"}],
    "SpellCooldowns": [
        {"SpellID": "18560", "RecoveryTime": "0", "CategoryRecoveryTime": "345600000"},
        {"SpellID": "2963", "RecoveryTime": "1500", "CategoryRecoveryTime": ""},
    ],
}


class RecipeCooldownsTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_COOLDOWN_TABLES.get)
    def test_marks_recipes_that_can_only_be_made_once_in_a_while(self, wago_table):
        recipes = [{"id": 9000}, {"id": 9001}, {"id": 9002}]
        build.add_recipe_cooldowns(recipes)
        self.assertEqual(recipes[0]["cooldown"], 345600)
        self.assertNotIn("cooldown", recipes[1])
        self.assertNotIn("cooldown", recipes[2])



class NotFoundTest(unittest.TestCase):
    def test_refuses_a_fetch_battle_net_mostly_did_not_have(self):
        self.assertIsNone(build.not_found_problem("quests", 100, 50))
        self.assertIsNone(build.not_found_problem("races", 10, 0))
        self.assertEqual(build.not_found_problem("quests", 100, 49), "Battle.net didn't have 51 of 100 quests: the data isn't rebuilt from that.")
        with self.assertRaises(RuntimeError):
            build.refuse_mostly_not_found("quests", 100, 10)


class WagoTableTest(unittest.TestCase):
    @mock.patch.object(build.time, "sleep")
    @mock.patch.object(build, "current_wago_build", return_value="test-build")
    @mock.patch.object(build, "download_text", side_effect=["<!doctype html>\n<title>Just a moment</title>\n", "ID,SellPrice\n25,7\n"])
    def test_does_not_keep_a_web_page_answered_instead_of_a_table(self, download_text, current_wago_build, sleep):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(build, "CACHE_DIR", Path(folder)), mock.patch.dict(build.wago_tables, clear=True):
            with self.assertRaisesRegex(RuntimeError, "no rows"):
                build.wago_table("ItemSparse")
            self.assertEqual(build.wago_table("ItemSparse")[0]["SellPrice"], "7")
            build.wago_tables.clear()
            self.assertEqual(build.wago_table("ItemSparse")[0]["SellPrice"], "7")


if __name__ == "__main__":
    unittest.main()


class RandomSuffixTest(unittest.TestCase):
    def test_scales_suffix_stats_by_the_item_budget(self):
        rows = [
            {"ParentItemBonusListID": "12727", "Type": "2", "Value_0": "3", "Value_1": "6666"},
            {"ParentItemBonusListID": "12727", "Type": "2", "Value_0": "4", "Value_1": "6666"},
            {"ParentItemBonusListID": "12727", "Type": "5", "Value_0": "14307", "Value_1": "0"},
        ]
        suffix = build.random_suffix(rows, {"14307": "of the Tiger"}, 19)
        self.assertEqual(suffix, {"bonusId": 12727, "name": "of the Tiger", "stats": {"AGILITY": 13, "STRENGTH": 13}})

    def test_ignores_bonus_lists_without_a_suffix_name(self):
        rows = [{"ParentItemBonusListID": "13899", "Type": "0", "Value_0": "0", "Value_1": "0"}]
        self.assertIsNone(build.random_suffix(rows, {}, 19))

    def test_skips_test_suffixes(self):
        rows = [{"ParentItemBonusListID": "1", "Type": "5", "Value_0": "9", "Value_1": "0"}]
        self.assertIsNone(build.random_suffix(rows, {"9": "Test"}, 19))

    def test_budget_depends_on_slot_and_quality(self):
        budgets = {"45": {"Good_0": "19", "Good_1": "14", "Superior_0": "26"}}
        self.assertEqual(build.item_budget({"OverallQualityID": "2", "InventoryType": "1", "ItemLevel": "45"}, budgets), 19)
        self.assertEqual(build.item_budget({"OverallQualityID": "2", "InventoryType": "3", "ItemLevel": "45"}, budgets), 14)
        self.assertEqual(build.item_budget({"OverallQualityID": "3", "InventoryType": "1", "ItemLevel": "45"}, budgets), 26)


class SimulatorItemTest(unittest.TestCase):
    def sample(self, **overrides):
        item = {
            "id": 279480, "name": "Bigger Rock on Bigger Stick", "type": 13, "weaponType": 4, "handType": 4,
            "weaponSpeed": 3.4, "reqLvl": 1, "bindType": 1, "phase": 1, "quality": 3,
            "sources": [{"quest": {"id": 94968, "name": "Eye of Mugg", "faction": 2, "zoneId": 16842}}],
            "scalingOptions": {"0": {"randPropPoints": 27, "weaponDamageMin": 112, "weaponDamageMax": 168, "unroundedDps": 41.197216, "stats": {"0": 14}, "ilvl": 47}},
            "itemEffects": [{"buffName": "Bigger Rock to the Face (1306816)", "proc": {"ppm": 1.5}}],
        }
        item.update(overrides)
        return item

    @mock.patch.object(build, "cached_get", return_value=None)
    def test_converts_a_quest_weapon(self, cached_get):
        record = build.compact_simulator_item(self.sample(), {16842: "Krol'dok Stronghold"}, {}, {})
        self.assertEqual(record["slot"], "TWOHWEAPON")
        self.assertEqual(record["itemSubclass"], "Mace")
        self.assertEqual(record["binding"], "ON_ACQUIRE")
        self.assertEqual(record["stats"], {"STRENGTH": 14})
        self.assertEqual(record["weapon"]["damagePerSecond"], 41.2)
        self.assertEqual(record["effects"], ["Chance on hit: Bigger Rock to the Face"])
        self.assertEqual(record["sources"], [{"type": "quest", "questId": 94968, "quest": "Eye of Mugg", "zone": "Krol'dok Stronghold", "faction": "HORDE"}])

    def test_skips_items_from_later_phases(self):
        self.assertIsNone(build.compact_simulator_item(self.sample(phase=build.SIMULATOR_CURRENT_PHASE + 1), {}, {}, {}))

    def test_equal_healing_and_damage_is_spell_power(self):
        self.assertEqual(build.simulator_stats({"4": 36, "5": 36}), {"SPELL_POWER": 36})
        self.assertEqual(build.simulator_stats({"4": 22, "5": 7}), {"SPELL_HEALING_DONE": 22, "SPELL_DAMAGE_DONE": 7})

    def test_reads_physical_damage_and_health_regeneration(self):
        self.assertEqual(build.simulator_stats({"37": 2, "39": 12}), {"BONUS_STAT_PHYSICAL_DAMAGE_DONE": 2, "HEALTH_REGEN": 12})

    def test_reads_reputation_requirements(self):
        item = self.sample(sources=[{"rep": {"repFactionId": 530, "repLevel": 6}}])
        record = build.compact_simulator_item(item, {}, {530: {"name": "Darkspear Trolls", "side": "HORDE"}}, {})
        self.assertEqual(record["reputationRequirement"], {"factionId": 530, "tier": 5})
        self.assertEqual(record["reputation"], "Requires Darkspear Trolls - Honored")
        self.assertEqual(record["faction"], "HORDE")


class SimulatorSuffixTest(unittest.TestCase):
    def test_reads_a_suffixs_stat_allocations_from_its_unit_stats(self):
        item = {"randomSuffixOptions": [12718, 99]}
        suffixes_by_id = {12718: {"id": 12718, "name": "of the Eagle", "unitStats": {"stats": [0, 0, 6666, 6666, 0]}}}
        suffixes = build.simulator_suffixes(item, suffixes_by_id, 20)
        self.assertEqual([(suffix["bonusId"], suffix["name"]) for suffix in suffixes], [(12718, "of the Eagle")])
        self.assertEqual(suffixes[0]["stats"], build.simulator_stats({"2": 6666, "3": 6666}, 20))


def group_finder_row(full_name, short_name, level, category="2"):
    return {"FullName_lang": full_name, "ShortName_lang": short_name, "MinLevel": str(level), "GroupFinderCategoryID": category}


def dungeon_tables(group_finder_rows):
    return {
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "24"}, {"ID": "2", "MinLevelSquish": "30"}, {"ID": "3", "MinLevelSquish": "55"}, {"ID": "4", "MinLevelSquish": "22"}],
        "LFGDungeons": [
            {"Name_lang": "Razorfen Kraul", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"},
            {"Name_lang": "Scarlet Monastery", "TypeID": "0", "Faction": "-1", "ContentTuningID": "2"},
            {"Name_lang": "Stratholme", "TypeID": "0", "Faction": "-1", "ContentTuningID": "3"},
            {"Name_lang": "Blackfathom Deeps", "TypeID": "0", "Faction": "-1", "ContentTuningID": "4"},
        ],
        "GroupFinderActivity": group_finder_rows,
    }


GROUP_FINDER_ROWS = [
    group_finder_row("Razorfen Kraul", "Razorfen Kraul", 29),
    group_finder_row("Scarlet Monastery - Graveyard", "Scarlet Graveyard", 30),
    group_finder_row("Scarlet Monastery - Library", "Scarlet Library", 33),
    group_finder_row("Scarlet Monastery - Armory", "Scarlet Armory", 36),
    group_finder_row("Scarlet Monastery - Cathedral", "Scarlet Cathedral", 38),
    group_finder_row("Stratholme (Main Gate)", "Stratholme (Main Gate)", 58),
    group_finder_row("Stratholme (Service Gate)", "Stratholme (Service Gate)", 58),
    group_finder_row("Blackfathom Deeps", "Blackfathom Deeps", 24),
    group_finder_row("Blackfathom Deeps", "Blackfathom Deeps", 25, "114"),
]


class DungeonNameTest(unittest.TestCase):
    def test_merges_parts_into_one_instance(self):
        self.assertEqual(build.instance_name("Dire Maul - East"), "Dire Maul")
        self.assertEqual(build.instance_name("Dire Maul (East)"), "Dire Maul")
        self.assertEqual(build.instance_name("Lower Blackrock Spire"), "Blackrock Spire")
        self.assertEqual(build.instance_name("Upper Blackrock Spire"), "Blackrock Spire")
        self.assertEqual(build.instance_name("Scarlet Monastery - Graveyard"), "Scarlet Monastery")
        self.assertEqual(build.instance_name("Stratholme (Main Gate)"), "Stratholme")
        self.assertEqual(build.instance_name("Excavation Site: Wetlands"), "Excavation Site: Wetlands")

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect=dungeon_tables(GROUP_FINDER_ROWS).get)
    def test_takes_the_levels_the_group_finder_shows(self, wago_table, cached_get):
        dungeons = {dungeon["name"]: dungeon for dungeon in build.build_dungeons([])}
        self.assertEqual(dungeons["Razorfen Kraul"]["minLevel"], 29)
        self.assertEqual(dungeons["Stratholme"]["minLevel"], 58)
        self.assertEqual(dungeons["Blackfathom Deeps"]["minLevel"], 24)

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect=dungeon_tables(GROUP_FINDER_ROWS).get)
    def test_splits_a_dungeon_whose_parts_open_at_different_levels(self, wago_table, cached_get):
        dungeons = {dungeon["name"]: dungeon for dungeon in build.build_dungeons([])}
        self.assertNotIn("Scarlet Monastery", dungeons)
        self.assertEqual([dungeons[name]["minLevel"] for name in ["Scarlet Graveyard", "Scarlet Library", "Scarlet Armory", "Scarlet Cathedral"]], [30, 33, 36, 38])
        self.assertEqual(dungeons["Scarlet Library"]["instance"], "Scarlet Monastery")
        self.assertEqual(dungeons["Scarlet Library"]["areas"], ["Scarlet Monastery"])
        self.assertEqual(dungeons["Scarlet Library"]["creatureIds"], [3974, 6487])
        self.assertEqual(dungeons["Scarlet Library"]["objectIds"], [19283, 19284, 20726, 650929])
        self.assertNotIn("objectIds", dungeons["Scarlet Armory"])
        self.assertNotIn("instance", dungeons["Stratholme"])

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect=dungeon_tables(GROUP_FINDER_ROWS + [group_finder_row("Stratholme (Back Door)", "Stratholme (Back Door)", 60)]).get)
    def test_refuses_a_part_without_its_creatures(self, wago_table, cached_get):
        with self.assertRaisesRegex(ValueError, "Stratholme"):
            build.build_dungeons([])

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "13"}],
        "LFGDungeons": [{"Name_lang": "Shadowfang Keep", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"}],
        "GroupFinderActivity": [],
    }.get)
    def test_keeps_the_dungeon_finder_level_when_the_group_finder_lacks_it(self, wago_table, cached_get):
        self.assertEqual(build.build_dungeons([])[0]["minLevel"], 13)

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "13"}],
        "LFGDungeons": [{"Name_lang": "Ragefire Chasm", "TypeID": "0", "Field_1_60_2": "0", "ContentTuningID": "1"}],
        "GroupFinderActivity": [],
    }.get)
    def test_stops_when_the_dungeon_table_has_no_faction_column(self, wago_table, cached_get):
        with self.assertRaisesRegex(KeyError, "Faction"):
            build.build_dungeons([])

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "50"}],
        "LFGDungeons": [{"Name_lang": "Molten Core", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"}],
        "GroupFinderActivity": [group_finder_row("Molten Core", "Molten Core", 60, "114")],
    }.get)
    def test_takes_a_raid_level_from_its_raid_row(self, wago_table, cached_get):
        self.assertEqual(build.build_dungeons([])[0]["minLevel"], 60)

    @mock.patch.object(build, "cached_get", side_effect={
        "quest-area-index": {"areas": [{"name": "Hyjal Summit", "id": 16597}, {"name": "Karazhan Crypts", "id": 16074}]},
        "quest-area/16597": {"quests": [{"id": 95001, "name": "Summit Orders"}]},
    }.get)
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "50"}],
        "LFGDungeons": [{"Name_lang": "Molten Core", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"}],
        "GroupFinderActivity": [
            group_finder_row("Hyjal Summit", "Hyjal Summit", 60, "114"),
            group_finder_row("Storm Cliffs", "Storm Cliffs", 60, "114"),
            group_finder_row("Karazhan Crypts", "Karazhan Crypts", 60),
        ],
    }.get)
    def test_adds_a_raid_only_the_group_finder_lists_when_battle_net_names_its_area(self, wago_table, cached_get):
        dungeons = {dungeon["name"]: dungeon for dungeon in build.build_dungeons([])}
        self.assertEqual(sorted(dungeons), ["Hyjal Summit", "Molten Core"])
        self.assertEqual(dungeons["Hyjal Summit"], {"name": "Hyjal Summit", "minLevel": 60, "areas": ["Hyjal Summit"], "questIds": [95001]})

    def test_puts_each_creature_and_object_in_one_part_only(self):
        for field in ["creatureIds", "objectIds"]:
            listed = [spawn_id for part in build.DUNGEON_PARTS.values() for spawn_id in part.get(field, [])]
            self.assertEqual(len(listed), len(set(listed)), field)

    def test_fixes_the_game_data_spellings(self):
        self.assertEqual(build.instance_name("Zul'Farak"), "Zul'Farrak")
        self.assertEqual(build.instance_name("Stormwind Stockades"), "The Stockade")
        self.assertEqual(build.instance_name("Krol'dok Stronghold"), "Krol'dok Stronghold")

    @mock.patch.object(build, "cached_get", side_effect={
        "quest-area-index": {"areas": [{"name": "Gnomeregan", "id": 133}, {"name": "Gnomeregan", "id": 721}, {"name": "Dun Morogh", "id": 1}]},
        "quest-area/133": {"quests": [{"id": 2904, "name": "A Fine Mess"}]},
        "quest-area/721": {"quests": [{"id": 2928, "name": "Gyrodrillmatic Excavationators"}, {"id": 9999, "name": "<NYI> Gnome Test"}]},
    }.get)
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "24"}],
        "LFGDungeons": [{"Name_lang": "Gnomeregan", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"}],
        "GroupFinderActivity": [],
    }.get)
    def test_reads_the_quests_of_every_area_with_the_dungeons_name(self, wago_table, cached_get):
        with mock.patch("builtins.print") as printed:
            self.assertEqual(build.build_dungeons([])[0]["questIds"], [2904, 2928])
        printed.assert_called_once_with("::notice::Dungeon quest areas named more than once, read together: Gnomeregan (area 133: 1 quests, area 721: 1 quests).")

    @mock.patch.object(build, "cached_get", side_effect={
        "quest-area-index": {"areas": [{"name": "Gnomeregan", "id": 133}]},
        "quest-area/133": {"quests": [{"id": 2904, "name": "A Fine Mess"}]},
    }.get)
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "24"}],
        "LFGDungeons": [{"Name_lang": "Gnomeregan", "TypeID": "0", "Faction": "-1", "ContentTuningID": "1"}],
        "GroupFinderActivity": [],
    }.get)
    def test_adds_the_quests_battle_net_hides_but_hidden_gear_names(self, wago_table, cached_get):
        def reward(quest_id, title, zone):
            return {"id": quest_id, "sources": [{"type": "quest", "questId": quest_id, "quest": title, "zone": zone}]}
        hidden_gear = [reward(2929, "The Grand Betrayal", "Gnomeregan"), reward(2904, "A Fine Mess", "Gnomeregan"), reward(7, "<NYI> Rig Test", "Gnomeregan"), reward(8, "Wolves", "Dun Morogh"), {"id": 9}]
        self.assertEqual(build.build_dungeons(hidden_gear)[0]["questIds"], [2904, 2929])

    @mock.patch.object(build, "cached_get", side_effect={
        "quest-area/133": {"quests": [{"id": 2904, "name": "A Fine Mess"}]},
        "quest-area/721": {"quests": [{"id": 2928, "name": "Gyrodrillmatic Excavationators"}, {"id": 2929, "name": "The Grand Betrayal"}]},
    }.get)
    def test_names_the_areas_read_together_so_their_quests_can_be_checked(self, cached_get):
        area_ids = {"Gnomeregan": [133, 721], "Dun Morogh": [1]}
        self.assertEqual(build.merged_areas_notice(["Gnomeregan", "Dun Morogh"], area_ids), "::notice::Dungeon quest areas named more than once, read together: Gnomeregan (area 133: 1 quests, area 721: 2 quests).")
        self.assertIsNone(build.merged_areas_notice(["Dun Morogh"], area_ids))

    @mock.patch.object(build, "cached_get", return_value={"areas": []})
    @mock.patch.object(build, "wago_table", side_effect={
        "ContentTuning": [{"ID": "1", "MinLevelSquish": "13"}, {"ID": "2", "MinLevelSquish": "23"}, {"ID": "3", "MinLevelSquish": "18"}],
        "LFGDungeons": [
            {"Name_lang": "Ragefire Chasm", "TypeID": "0", "Faction": "0", "ContentTuningID": "1"},
            {"Name_lang": "Stormwind Stockades", "TypeID": "0", "Faction": "1", "ContentTuningID": "2"},
            {"Name_lang": "Shadowfang Keep", "TypeID": "0", "Faction": "-1", "ContentTuningID": "3"},
        ],
        "GroupFinderActivity": [],
    }.get)
    def test_keeps_the_side_a_dungeon_is_only_for(self, wago_table, cached_get):
        dungeons = {dungeon["name"]: dungeon for dungeon in build.build_dungeons([])}
        self.assertEqual(dungeons["Ragefire Chasm"]["faction"], "horde")
        self.assertEqual(dungeons["The Stockade"]["faction"], "alliance")
        self.assertNotIn("faction", dungeons["Shadowfang Keep"])


def saved_answer(directory, text, age_seconds):
    answer = Path(directory) / "answer.json"
    answer.write_text(text)
    saved_at = time.time() - age_seconds
    os.utime(answer, (saved_at, saved_at))
    return answer


class CacheTest(unittest.TestCase):
    def test_keeps_answers_for_two_days_so_a_failed_rebuild_can_run_again(self):
        with tempfile.TemporaryDirectory() as directory:
            for text in ['{"id": 1}', "null"]:
                self.assertTrue(build.is_fresh_cache(saved_answer(directory, text, 60)))
                self.assertFalse(build.is_fresh_cache(saved_answer(directory, text, build.ANSWER_MAX_AGE_SECONDS + 60)))

    def test_fetches_answers_never_saved(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertFalse(build.is_fresh_cache(Path(directory) / "never.json"))

    @mock.patch.object(build, "WAGO_THROTTLE_SECONDS", 0)
    @mock.patch.object(build, "current_wago_build", return_value="1.60.1.71619")
    @mock.patch.object(build, "download_text", return_value="<!doctype html><title>Just a moment</title>")
    def test_refuses_a_game_table_without_rows(self, download_text, current_wago_build):
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(build, "CACHE_DIR", Path(directory)):
            with self.assertRaisesRegex(RuntimeError, "no rows for ItemAppearance"):
                build.wago_table("ItemAppearance")


class WagoBuildTest(unittest.TestCase):
    def setUp(self):
        build.wago_build = None

    def tearDown(self):
        build.wago_build = None

    @mock.patch.object(build, "download_text", return_value=json.dumps({"wowf": [
        {"version": "1.61.0.72000", "created_at": "2026-12-20 01:00:00", "is_bgdl": True},
        {"version": "1.60.1.71346", "created_at": "2026-12-09 00:58:07", "is_bgdl": False},
    ]}))
    def test_takes_the_newest_build_players_have(self, download_text):
        self.assertEqual(build.current_wago_build(), "1.60.1.71346")
        self.assertEqual(build.current_wago_build(), "1.60.1.71346")
        self.assertEqual(download_text.call_count, 1)


def reagent_row(spell_id, slots):
    row = {"SpellID": spell_id}
    for slot in range(build.REAGENT_SLOTS):
        row[f"Reagent_{slot}"] = "0"
        row[f"ReagentCount_{slot}"] = "0"
    for slot, (item_id, quantity) in slots.items():
        row[f"Reagent_{slot}"] = item_id
        row[f"ReagentCount_{slot}"] = quantity
    return row


WAGO_REAGENT_TABLES = {
    "SpellReagents": [
        reagent_row("12091", {0: ("4339", "5"), 1: ("8343", "3"), 3: ("2324", "1")}),
        reagent_row("9001", {0: ("2589", "1"), 1: ("2321", "2")}),
    ],
    "SkillLineAbility": [{"ID": "6622", "Spell": "12091"}, {"ID": "55502", "Spell": "9001"}],
}


def battle_net_recipe(recipe_id, reagents):
    return {"id": recipe_id, "reagents": [{"reagent": {"id": item_id}, "quantity": quantity} for item_id, quantity in reagents]}


class ReagentTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_REAGENT_TABLES.get)
    def test_finds_reagents_after_an_empty_slot_which_battle_net_leaves_out(self, wago_table):
        self.assertEqual(build.left_out_reagents_by_recipe(), {6622: [[2324, 1]]})

    def test_adds_them_to_battle_net_s_reagents_unless_it_lists_them(self):
        left_out = {6622: [[2324, 1]]}
        self.assertEqual(build.recipe_reagents(battle_net_recipe(6622, [(4339, 5), (8343, 3)]), left_out), [[4339, 5], [8343, 3], [2324, 1]])
        self.assertEqual(build.recipe_reagents(battle_net_recipe(6622, [(4339, 5), (8343, 3), (2324, 1)]), left_out), [[4339, 5], [8343, 3], [2324, 1]])
        self.assertEqual(build.recipe_reagents(battle_net_recipe(55502, [(2589, 1)]), left_out), [[2589, 1]])

    def test_leaves_out_reagents_battle_net_lists_with_a_quantity_of_zero(self):
        self.assertEqual(build.recipe_reagents(battle_net_recipe(55461, [(4305, 6), (11082, 0)]), {}), [[4305, 6]])
        self.assertEqual(build.recipe_reagents(battle_net_recipe(55461, [(4305, 6), (11082, 0)]), {55461: [[11082, 2]]}), [[4305, 6]])

    @mock.patch.object(build, "cached_get", side_effect=[
        {"professions": [{"id": 197, "name": "Tailoring"}]},
        {"skill_tiers": [{"id": 1}]},
        {"categories": [{"recipes": [{"id": 55461}, {"id": 55462}]}]},
    ])
    @mock.patch.object(build, "fetch_many", return_value={
        55461: {**battle_net_recipe(55461, [(4305, 6), (11082, 0)]), "name": "Pristine Gown", "crafted_item": {"id": 261000}},
        55462: {**battle_net_recipe(55462, [(11082, 0)]), "name": "Empty Gown", "crafted_item": {"id": 261001}},
    })
    def test_gives_the_gear_page_no_craft_without_reagents(self, fetch_many, cached_get):
        sources = build.build_crafting_sources({})
        self.assertEqual(sources[261000][0]["reagents"], [{"id": 4305, "quantity": 6}])
        self.assertNotIn(261001, sources)

    @mock.patch.object(build, "cached_get", side_effect=[
        {"professions": [{"id": 197, "name": "Tailoring"}]},
        {"skill_tiers": [{"id": 1}]},
        {"categories": [{"recipes": [{"id": 55461}, {"id": 55463}]}]},
    ])
    @mock.patch.object(build, "fetch_many", return_value={
        55461: {**battle_net_recipe(55461, [(4305, 6)]), "name": "Pristine Gown", "crafted_item": {"id": 261000}},
        55463: {**battle_net_recipe(55463, [(4305, 2)]), "name": "Test Gown [DNT]", "crafted_item": {"id": 261002}},
    })
    def test_gives_the_gear_page_no_craft_of_a_recipe_not_meant_for_players(self, fetch_many, cached_get):
        sources = build.build_crafting_sources({})
        self.assertIn(261000, sources)
        self.assertNotIn(261002, sources)


def not_found(request, timeout):
    raise build.urllib.error.HTTPError(request.full_url, 404, "Not Found", {}, None)


def forbidden(request, timeout):
    raise build.urllib.error.HTTPError(request.full_url, 403, "Forbidden", {}, None)


class DownloadErrorTest(unittest.TestCase):
    @mock.patch.object(build.urllib.request, "urlopen", side_effect=not_found)
    def test_a_failed_download_names_its_address(self, urlopen):
        with self.assertRaisesRegex(RuntimeError, "Download failed with 404: https://example.test/db.json"):
            build.download_text("https://example.test/db.json", 5)

    @mock.patch.object(build, "read_credentials", return_value=("id", "secret"))
    @mock.patch.object(build.urllib.request, "urlopen", side_effect=not_found)
    def test_a_failed_battle_net_sign_in_says_so(self, urlopen, read_credentials):
        with self.assertRaisesRegex(RuntimeError, "Battle.net sign-in failed with 404"):
            build.fetch_access_token()

    @mock.patch.object(build, "get_access_token", return_value="token")
    @mock.patch.object(build.urllib.request, "urlopen", side_effect=forbidden)
    def test_a_refused_battle_net_request_names_its_address(self, urlopen, get_access_token):
        with self.assertRaisesRegex(RuntimeError, "Battle.net answered 403: https://.*/data/wow/item/1\\?"):
            build.api_get("/data/wow/item/1")


WAGO_TOOL_TABLES = {
    "SkillLineAbility": [{"ID": "4289", "Spell": "7418"}, {"ID": "2963", "Spell": "2963"}],
    "SpellTotems": [{"SpellID": "7418", "RequiredTotemCategoryID_0": "373", "RequiredTotemCategoryID_1": "0"}],
    "TotemCategory": [
        {"ID": "373", "Name_lang": "Runed Copper Rod", "TotemCategoryType": "3", "TotemCategoryMask": "1"},
        {"ID": "377", "Name_lang": "Runed Arcanite Rod", "TotemCategoryType": "3", "TotemCategoryMask": "31"},
        {"ID": "162", "Name_lang": "Blacksmith Hammer", "TotemCategoryType": "24", "TotemCategoryMask": "4"},
    ],
    "ItemSparse": [
        {"ID": "6218", "Display_lang": "Runed Copper Rod", "TotemCategoryID": "373"},
        {"ID": "16207", "Display_lang": "Runed Arcanite Rod", "TotemCategoryID": "377"},
        {"ID": "5956", "Display_lang": "Blacksmith Hammer", "TotemCategoryID": "162"},
        {"ID": "25", "Display_lang": "Worn Shortsword", "TotemCategoryID": "0"},
    ],
}


class RecipeToolsTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_TOOL_TABLES.get)
    def test_adds_the_tools_a_recipe_needs_and_the_items_that_count_as_them(self, wago_table):
        recipes = [{"id": 4289, "itemId": None}, {"id": 2963, "itemId": 2996}]
        build.add_recipe_tools(recipes)
        self.assertEqual(recipes[0]["tools"], [373])
        self.assertNotIn("tools", recipes[1])
        tools = build.build_tools(recipes)
        self.assertEqual(tools["items"], {6218: 373, 16207: 377})
        self.assertEqual(tools["categories"][373], {"name": "Runed Copper Rod", "type": 3, "mask": 1, "itemId": 6218})
        self.assertEqual(tools["categories"][377]["mask"], 31)
        self.assertEqual(build.tool_item_ids(tools), {6218, 16207})

WAGO_TEACHING_TABLES = {
    "SkillLineAbility": [{"ID": "3974", "Spell": "2671"}, {"ID": "6599", "Spell": "12092"}, {"ID": "2963", "Spell": "2963"}],
    "ItemEffect": [
        {"ID": "1", "TriggerType": "0", "SpellID": "483"},
        {"ID": "2", "TriggerType": "6", "SpellID": "2671"},
        {"ID": "3", "TriggerType": "6", "SpellID": "12092"},
        {"ID": "4", "TriggerType": "6", "SpellID": "12092"},
    ],
    "ItemXItemEffect": [
        {"ItemEffectID": "1", "ItemID": "5577"},
        {"ItemEffectID": "2", "ItemID": "5577"},
        {"ItemEffectID": "3", "ItemID": "10313"},
        {"ItemEffectID": "4", "ItemID": "254683"},
    ],
    "ItemSparse": [{"ID": "254683"}],
}


class TeachingItemsTest(unittest.TestCase):
    @mock.patch.object(build, "teaching_items", return_value={})
    @mock.patch.object(build, "wago_table", side_effect=WAGO_TEACHING_TABLES.get)
    def test_takes_each_recipe_pattern_from_the_game_files(self, wago_table, teaching_items):
        recipes = [{"id": 3974, "name": "Rough Bronze Bracers"}, {"id": 6599, "name": "Shadowskin Gloves"}, {"id": 2963, "name": "Bolt of Linen Cloth"}]
        build.add_teaching_items(recipes)
        self.assertEqual(recipes[0], {"id": 3974, "teachingItemId": 5577})
        self.assertEqual(recipes[1]["teachingItemId"], 254683)
        self.assertEqual(recipes[2], {"id": 2963})

    def test_prefers_the_pattern_battle_net_names_the_recipe_after_then_one_in_the_game_files(self):
        self.assertEqual(build.chosen_teaching_item([7678, 18160], 18160, {7678, 18160}), 18160)
        self.assertEqual(build.chosen_teaching_item([10313, 254683], 7088, {254683}), 254683)
        self.assertEqual(build.chosen_teaching_item([238782, 250400], None, set()), 238782)


WAGO_RANK_BOOK_TABLES = {
    "SpellEffect": [
        {"SpellID": "19886", "Effect": "36", "EffectTriggerSpell": "3413"},
        {"SpellID": "3413", "Effect": "118", "EffectMiscValue_0": "185", "EffectBasePointsF": "3"},
        {"SpellID": "19887", "Effect": "36", "EffectTriggerSpell": "18260"},
        {"SpellID": "18260", "Effect": "118", "EffectMiscValue_0": "185", "EffectBasePointsF": "4"},
        {"SpellID": "7193", "Effect": "36", "EffectTriggerSpell": "2671"},
    ],
    "ItemEffect": [{"ID": "7", "SpellID": "19886"}, {"ID": "8", "SpellID": "7193"}, {"ID": "9", "SpellID": "19887"}],
    "ItemXItemEffect": [
        {"ItemEffectID": "7", "ItemID": "250000"},
        {"ItemEffectID": "7", "ItemID": "16072"},
        {"ItemEffectID": "9", "ItemID": "16073"},
        {"ItemEffectID": "8", "ItemID": "5577"},
    ],
    "ItemSparse": [{"ID": "16072"}, {"ID": "250000"}, {"ID": "5577"}],
}


class RankBookTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_RANK_BOOK_TABLES.get)
    def test_finds_the_book_in_the_game_files_that_teaches_each_profession_rank(self, wago_table):
        self.assertEqual(build.rank_books(), {16072: [185, 3]})


WAGO_BUNDLE_TABLES = {
    "ItemSparse": [
        {"ID": "8925", "VendorStackCount": "5", "Bonding": "0"},
        {"ID": "3030", "VendorStackCount": "200", "Bonding": "0"},
        {"ID": "2320", "VendorStackCount": "1", "Bonding": "1"},
    ],
}


def battle_net_crafting_item(item_id, name, purchase_price):
    return {"id": item_id, "name": name, "quality": {"type": "COMMON"}, "purchase_price": purchase_price}


WAGO_ICON_TABLES = {
    "ItemAppearance": [
        {"ID": "8829", "DefaultIconFileDataID": "133766"},
        {"ID": "8830", "DefaultIconFileDataID": "0"},
    ],
    "Item": [
        {"ID": "17", "IconFileDataID": "132759"},
        {"ID": "34085", "IconFileDataID": "0"},
        {"ID": "34086", "IconFileDataID": "0"},
    ],
    "ItemModifiedAppearance": [
        {"ItemID": "17", "ItemAppearanceID": "8829"},
        {"ItemID": "34085", "ItemAppearanceID": "8829"},
        {"ItemID": "34086", "ItemAppearanceID": "8830"},
    ],
}


class GameFileIconTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_ICON_TABLES.get)
    def test_takes_an_items_own_icon_else_the_icon_of_how_it_looks(self, wago_table):
        items = [{"id": 17}, {"id": 34085, "fromSimulator": True}, {"id": 34086}, {"id": 5}]
        build.add_icons(items, build.game_file_icons())
        self.assertEqual(items, [{"id": 17, "icon": 132759}, {"id": 34085, "fromSimulator": True, "icon": 133766}, {"id": 34086}, {"id": 5}])


class VendorBundleTest(unittest.TestCase):
    @mock.patch.object(build, "fetch_many", return_value={
        8925: battle_net_crafting_item(8925, "Crystal Vial", 2500),
        3030: battle_net_crafting_item(3030, "Razor Arrow", 300),
        2320: battle_net_crafting_item(2320, "Coarse Thread", 10),
    })
    @mock.patch.object(build, "wago_table", side_effect=WAGO_BUNDLE_TABLES.get)
    def test_prices_a_material_vendors_sell_in_bundles_per_item(self, wago_table, fetch_many):
        items = build.build_crafting_items([], [8925, 3030, 2320], {}, {8925: 132793}, [])
        self.assertEqual(items[8925]["icon"], 132793)
        self.assertEqual(items[8925]["vendorPrice"], 500)
        self.assertEqual(items[3030]["vendorPrice"], 1.5)
        self.assertEqual(items[2320]["vendorPrice"], 10)

    @mock.patch.object(build, "fetch_many", return_value={
        8925: dict(battle_net_crafting_item(8925, "Crystal Vial", 2500), preview_item={"binding": {"type": "ON_ACQUIRE"}}),
        2320: battle_net_crafting_item(2320, "Coarse Thread", 10),
    })
    @mock.patch.object(build, "wago_table", side_effect=WAGO_BUNDLE_TABLES.get)
    def test_reads_from_the_game_files_whether_a_crafting_item_binds_on_pickup(self, wago_table, fetch_many):
        items = build.build_crafting_items([], [8925, 2320], {}, {}, [])
        self.assertNotIn("bindOnPickup", items[8925])
        self.assertTrue(items[2320]["bindOnPickup"])

    @mock.patch.object(build, "fetch_many", return_value={2320: battle_net_crafting_item(2320, "Coarse Thread", 10)})
    @mock.patch.object(build, "wago_table", side_effect=WAGO_BUNDLE_TABLES.get)
    def test_lists_a_craft_battle_net_hides_with_what_its_gear_record_says(self, wago_table, fetch_many):
        recipes = [{"itemId": 273907, "reagents": [[2320, 1]]}]
        boots = {"id": 273907, "name": "Manaflare Boots", "quality": "EPIC", "binding": "ON_ACQUIRE", "icon": 132537}
        belt = {"id": 5, "name": "Uncrafted Belt", "quality": "RARE", "binding": "ON_EQUIP"}
        items = build.build_crafting_items(recipes, [], {}, {}, [boots, belt])
        self.assertEqual(items[273907], {"name": "Manaflare Boots", "quality": "EPIC", "vendorPrice": 0, "bindOnPickup": True, "icon": 132537})
        self.assertEqual(items[2320]["name"], "Coarse Thread")
        self.assertNotIn(5, items)


WAGO_AREA_TABLES = {
    "AreaTable": [
        {"ID": "12", "AreaName_lang": "Elwynn Forest", "ParentAreaID": "0"},
        {"ID": "9", "AreaName_lang": "Northshire Valley", "ParentAreaID": "12"},
        {"ID": "59", "AreaName_lang": "Northshire Abbey", "ParentAreaID": "9"},
        {"ID": "2597", "AreaName_lang": "Alterac Valley", "ParentAreaID": "0"},
        {"ID": "1357", "AreaName_lang": "Alterac Valley", "ParentAreaID": "36"},
        {"ID": "36", "AreaName_lang": "Alterac Mountains", "ParentAreaID": "0"},
        {"ID": "100", "AreaName_lang": "Crossroads", "ParentAreaID": "17"},
        {"ID": "17", "AreaName_lang": "The Barrens", "ParentAreaID": "0"},
        {"ID": "101", "AreaName_lang": "Crossroads", "ParentAreaID": "12"},
    ],
}


class QuestZoneTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_AREA_TABLES.get)
    def test_names_the_zone_a_subzone_lies_in(self, wago_table):
        self.assertEqual(build.zones_of_subzones({12: "Elwynn Forest"}), {"Northshire Valley": "Elwynn Forest", "Northshire Abbey": "Elwynn Forest"})

    def test_gives_quest_rewards_the_zone_their_subzone_lies_in(self):
        start = {"type": "quest", "questId": 1, "quest": "A", "zone": "Northshire Valley"}
        valley = {"type": "quest", "questId": 2, "quest": "B", "zone": "Alterac Valley"}
        warrior = {"type": "quest", "questId": 3, "quest": "C", "zone": "Warrior"}
        items = [{"id": 1, "sources": [start, valley, warrior, {"type": "craft", "zone": "Northshire Valley"}]}]
        build.name_quest_zones(items, {"Northshire Valley": "Elwynn Forest"})
        self.assertEqual([source.get("zone") for source in items[0]["sources"]], ["Elwynn Forest", "Alterac Valley", "Warrior", "Northshire Valley"])


WAGO_CRAFTED_AMOUNT_TABLES = {
    "SkillLineAbility": [{"ID": "2427", "Spell": "3931"}, {"ID": "2432", "Spell": "3937"}],
    "SpellEffect": [
        {"SpellID": "3931", "Effect": "24", "EffectItemType": "4365", "EffectBasePointsF": "2"},
        {"SpellID": "3937", "Effect": "24", "EffectItemType": "4370", "EffectBasePointsF": "3"},
        {"SpellID": "3937", "Effect": "6", "EffectItemType": "0", "EffectBasePointsF": "40"},
    ],
}


class CraftedAmountTest(unittest.TestCase):
    @mock.patch.object(build, "wago_table", side_effect=WAGO_CRAFTED_AMOUNT_TABLES.get)
    def test_reads_how_many_items_a_recipe_makes_from_the_game_files(self, wago_table):
        self.assertEqual(build.game_file_crafted_amounts(), {2427: {4365: 2}, 2432: {4370: 3}})

    def test_takes_the_game_files_amount_when_battle_net_says_one_or_nothing(self):
        amounts = {2427: {4365: 2}, 13137: {20744: 0}}
        self.assertEqual(build.crafted_quantity({"id": 2427, "crafted_quantity": {"value": 1}}, 4365, amounts), 2)
        self.assertEqual(build.crafted_quantity({"id": 2427}, 4365, amounts), 2)
        self.assertEqual(build.crafted_quantity({"id": 2427, "crafted_quantity": {"value": 4}}, 4365, amounts), 4)
        self.assertEqual(build.crafted_quantity({"id": 13137, "crafted_quantity": {"value": 1}}, 20744, amounts), 1)
        self.assertEqual(build.crafted_quantity({"id": 9999, "crafted_quantity": {"value": 4}}, 4365, amounts), 4)
        self.assertEqual(build.crafted_quantity({"id": 9999, "crafted_quantity": {"minimum": 3, "maximum": 5}}, 4365, amounts), 3)
        self.assertEqual(build.crafted_quantity({"id": 9999}, 4365, amounts), 1)


class TestProfessionTest(unittest.TestCase):
    @mock.patch.object(build, "cached_get", side_effect=[
        {"professions": [{"id": 1, "name": "Test Profession [DNT]"}, {"id": 186, "name": "Mining"}]},
        {"skill_tiers": [{"id": 1}]},
        {"categories": [{"recipes": [{"id": 2658}]}]},
        {"id": 2658, "name": "Smelt Copper", "crafted_item": {"id": 2840}, "reagents": [{"reagent": {"id": 2770}, "quantity": 1}]},
    ])
    def test_leaves_out_professions_not_meant_for_players(self, cached_get):
        recipes = build.build_recipe_list({}, {})
        self.assertEqual([(recipe["id"], recipe["profession"]) for recipe in recipes], [(2658, "Mining")])

    @mock.patch.object(build, "cached_get", side_effect=[
        {"professions": [{"id": 1, "name": "Test Profession [DNT]"}, {"id": 197, "name": "Tailoring"}]},
        {"skill_tiers": [{"id": 1}]},
        {"categories": [{"recipes": [{"id": 55461}]}]},
    ])
    @mock.patch.object(build, "fetch_many", return_value={
        55461: {**battle_net_recipe(55461, [(4305, 6)]), "name": "Pristine Gown", "crafted_item": {"id": 261000}},
    })
    def test_gives_the_gear_page_no_craft_of_a_test_profession(self, fetch_many, cached_get):
        sources = build.build_crafting_sources({})
        self.assertEqual(sources[261000][0]["profession"], "Tailoring")
