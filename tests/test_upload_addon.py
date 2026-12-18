import importlib.util
import json
import unittest
from pathlib import Path

UPLOAD_PATH = Path(__file__).resolve().parent.parent / "tools" / "upload_addon.py"
SPEC = importlib.util.spec_from_file_location("upload_addon", UPLOAD_PATH)
upload_addon = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(upload_addon)


class UploadAddonTest(unittest.TestCase):
    def test_reads_the_version_interface_and_project_from_the_addons_toc(self):
        toc = (Path(__file__).resolve().parent.parent / "addons" / "Upgradinator" / "Upgradinator.toc").read_text(encoding="utf-8")
        self.assertRegex(upload_addon.toc_field(toc, "Version"), r"^\d+\.\d+\.\d+$")
        self.assertEqual(upload_addon.toc_field(toc, "X-Curse-Project-ID"), "1848872")
        self.assertRegex(upload_addon.game_version_name(upload_addon.toc_field(toc, "Interface")), r"^\d+\.\d+\.\d+$")

    def test_an_interface_number_gives_the_game_version_name(self):
        self.assertEqual(upload_addon.game_version_name("16001"), "1.60.1")
        self.assertEqual(upload_addon.game_version_name("16100"), "1.61.0")

    def test_the_tag_must_match_the_addons_version(self):
        self.assertIsNone(upload_addon.tag_problem("addon-v0.6.1", "0.6.1"))
        self.assertEqual(upload_addon.tag_problem("addon-v0.6.0", "0.6.1"), "The tag addon-v0.6.0 doesn't match the addon's version 0.6.1.")
        self.assertIsNotNone(upload_addon.tag_problem("develop", "0.6.1"))

    def test_the_refresh_names_its_tag_and_a_branch_run_is_refused(self):
        self.assertEqual(upload_addon.upload_tag({"ADDON_TAG": "addon-v0.6.1", "GITHUB_REF_NAME": "main"}, "0.6.1"), "addon-v0.6.1")
        self.assertEqual(upload_addon.upload_tag({"GITHUB_REF_NAME": "develop"}, "0.6.1"), "develop")
        self.assertEqual(upload_addon.upload_tag({}, "0.6.1"), "addon-v0.6.1")

    def test_a_crlf_toc_reads_the_same(self):
        self.assertEqual(upload_addon.toc_field("## Interface: 16001\r\n## Version: 0.4.1\r\n", "Version"), "0.4.1")

    def test_picks_the_forever_game_version_when_the_name_is_shared(self):
        versions = [{"id": 1, "name": "1.60.1", "gameVersionTypeID": 10}, {"id": 2, "name": "1.60.1", "gameVersionTypeID": 20}, {"id": 3, "name": "1.15.7", "gameVersionTypeID": 10}]
        types = [{"id": 10, "name": "Classic"}, {"id": 20, "name": "WoW Forever"}]
        self.assertEqual(upload_addon.pick_game_version(versions, types, "1.60.1"), 2)
        self.assertEqual(upload_addon.pick_game_version(versions, types, "1.15.7"), 3)
        with self.assertRaises(SystemExit):
            upload_addon.pick_game_version(versions, types, "1.61.0")

    def test_each_file_names_its_version_and_keeps_the_dependencies(self):
        metadata = upload_addon.file_metadata("0.4.1", 2)
        self.assertEqual(metadata["displayName"], "Upgradinator 0.4.1")
        self.assertEqual(metadata["gameVersions"], [2])
        self.assertEqual(metadata["releaseType"], "release")
        self.assertEqual(metadata["relations"]["projects"], [{"slug": "questiedb", "type": "requiredDependency"}, {"slug": "tradeskill-master", "type": "optionalDependency"}])

    def test_the_upload_body_holds_the_metadata_and_the_zip(self):
        body = upload_addon.multipart_body("b0undary", {"displayName": "Upgradinator 0.4.1"}, "Upgradinator-0.4.1.zip", b"PK\x03\x04zip")
        self.assertTrue(body.startswith(b"--b0undary\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n"))
        self.assertIn(json.dumps({"displayName": "Upgradinator 0.4.1"}).encode("utf-8"), body)
        self.assertIn(b"filename=\"Upgradinator-0.4.1.zip\"\r\nContent-Type: application/zip\r\n\r\nPK\x03\x04zip\r\n--b0undary--\r\n", body)


if __name__ == "__main__":
    unittest.main()
