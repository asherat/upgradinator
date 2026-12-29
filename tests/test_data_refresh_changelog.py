import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("add_data_refresh_changelog", ROOT / "tools" / "add-data-refresh-changelog.py")
changelog = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(changelog)

INTRO = "# Changelog\n\nVersions follow `vX.Y.Z` tags on `main`.\n\n"
BEFORE_ONE = "## Before 1.0\n\nEach version is a git tag.\n"
OLDER = "## v1.0.0 — 2027-01-01\n\n- First release.\n\n"
TEXT = INTRO + OLDER + BEFORE_ONE
REFRESH = "## v1.0.1 — 2027-01-15\n\n- Game data refreshed from the Battle.net API and the wowsims database.\n\n"


class DataRefreshChangelogTest(unittest.TestCase):
    def test_a_new_entry_goes_above_the_newest_one(self):
        self.assertEqual(changelog.with_refresh_entry(TEXT, "1.0.1", "2027-01-15"), INTRO + REFRESH + OLDER + BEFORE_ONE)

    def test_an_addon_update_gets_its_own_line(self):
        line = changelog.entry_line(["--addon", "0.6.1", "1.61.0.80000"])
        self.assertEqual(line, "- The Upgradinator addon 0.6.1 updated for Forever 1.61.0.80000.")
        self.assertEqual(changelog.with_refresh_entry(TEXT, "1.0.2", "2027-01-20", line), INTRO + "## v1.0.2 — 2027-01-20\n\n" + line + "\n\n" + OLDER + BEFORE_ONE)
        self.assertEqual(changelog.entry_line([]), changelog.DATA_LINE)

    def test_the_changelog_in_the_repository_takes_a_new_entry(self):
        text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
        updated = changelog.with_refresh_entry(text, "1.0.1", "2027-01-15")
        self.assertIn(REFRESH, updated)
        self.assertEqual(len(updated), len(text) + len(REFRESH))


if __name__ == "__main__":
    unittest.main()
