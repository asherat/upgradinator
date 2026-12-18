import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("add_data_refresh_changelog", ROOT / "tools" / "add-data-refresh-changelog.py")
changelog = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(changelog)

INTRO = "# Changelog\n\nVersions follow `vX.Y.Z` tags on `main`.\n\n"
BEFORE_ONE = "## Before 1.0\n\nWhat it does so far.\n"
OLDER = "## v1.0.0 — 2027-01-01\n\n- First release.\n\n"
REFRESH = "## v1.0.1 — 2027-01-15\n\n- Game data refreshed from the Battle.net API and the wowsims database.\n\n"


class DataRefreshChangelogTest(unittest.TestCase):
    def test_the_first_entry_goes_above_the_before_one_section(self):
        self.assertEqual(changelog.with_refresh_entry(INTRO + BEFORE_ONE, "1.0.1", "2027-01-15"), INTRO + REFRESH + BEFORE_ONE)

    def test_a_new_entry_goes_above_the_newest_one(self):
        self.assertEqual(changelog.with_refresh_entry(INTRO + OLDER + BEFORE_ONE, "1.0.1", "2027-01-15"), INTRO + REFRESH + OLDER + BEFORE_ONE)

    def test_entries_kept_below_the_before_one_section_get_the_new_one_on_top(self):
        self.assertEqual(changelog.with_refresh_entry(INTRO + BEFORE_ONE + "\n" + OLDER, "1.0.1", "2027-01-15"), INTRO + BEFORE_ONE + "\n" + REFRESH + OLDER)

    def test_versions_before_one_leave_the_changelog_as_it_is(self):
        self.assertEqual(changelog.with_refresh_entry(INTRO + BEFORE_ONE, "0.145.19", "2026-12-15"), INTRO + BEFORE_ONE)

    def test_an_addon_update_gets_its_own_line(self):
        line = changelog.entry_line(["--addon", "0.6.1", "1.61.0.80000"])
        self.assertEqual(line, "- The Upgradinator addon 0.6.1 updated for Forever 1.61.0.80000.")
        self.assertEqual(changelog.with_refresh_entry(INTRO + BEFORE_ONE, "1.0.2", "2027-01-20", line), INTRO + "## v1.0.2 — 2027-01-20\n\n" + line + "\n\n" + BEFORE_ONE)
        self.assertEqual(changelog.entry_line([]), changelog.DATA_LINE)

    def test_the_changelog_in_the_repository_takes_its_first_entry(self):
        text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
        updated = changelog.with_refresh_entry(text, "1.0.1", "2027-01-15")
        self.assertIn(REFRESH, updated)
        self.assertEqual(len(updated), len(text) + len(REFRESH))


if __name__ == "__main__":
    unittest.main()
