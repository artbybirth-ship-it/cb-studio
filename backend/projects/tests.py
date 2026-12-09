import json
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Asset, Project


class ProjectApiTests(APITestCase):
    def test_create_project_also_creates_first_scene(self):
        response = self.client.post("/api/projects", {"title": "Demo"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        project = Project.objects.get(id=response.data["id"])
        self.assertEqual(project.scenes.count(), 1)
        self.assertEqual(project.scenes.first().name, "Scene 1")

    def test_add_scene_action(self):
        project = Project.objects.create(title="Demo")
        response = self.client.post(f"/api/projects/{project.id}/add_scene", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(project.scenes.count(), 1)

    def test_upload_background_asset(self):
        project = Project.objects.create(title="Demo")
        image = SimpleUploadedFile("bg.png", b"fake-png", content_type="image/png")
        response = self.client.post(
            "/api/assets/upload",
            {"project": str(project.id), "kind": "background", "file": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Asset.objects.count(), 1)
        self.assertEqual(response.data["kind"], "background")
        self.assertTrue(response.data["url"].startswith("/media/assets/background/"))

    def test_reject_wrong_voice_mime_type(self):
        project = Project.objects.create(title="Demo")
        wrong = SimpleUploadedFile("voice.txt", b"hello", content_type="text/plain")
        response = self.client.post(
            "/api/assets/upload",
            {"project": str(project.id), "kind": "audio", "file": wrong},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_session_login_and_logout(self):
        initial = self.client.get("/api/admin/session")
        self.assertEqual(initial.status_code, status.HTTP_200_OK)
        self.assertFalse(initial.json()["authenticated"])

        bad = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "wrong"},
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_401_UNAUTHORIZED)

        good = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "CBStudio@2026"},
            format="json",
        )
        self.assertEqual(good.status_code, status.HTTP_200_OK)
        self.assertTrue(good.json()["authenticated"])

        session = self.client.get("/api/admin/session")
        self.assertTrue(session.json()["authenticated"])

        logout = self.client.delete("/api/admin/session")
        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT)
        after = self.client.get("/api/admin/session")
        self.assertFalse(after.json()["authenticated"])

    def test_character_library_mutation_requires_admin(self):
        fake_zip = SimpleUploadedFile("characters.zip", b"not-a-zip", content_type="application/zip")
        response = self.client.post(
            "/api/assets/character-library",
            {"file": fake_zip},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_can_delete_registered_character_library_asset(self):
        login = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "CBStudio@2026"},
            format="json",
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        asset = Asset.objects.create(
            project=None,
            kind="character",
            name="Demo Library",
            url="/media/character_libraries/00000000-0000-0000-0000-000000000001/",
            metadata={
                "characterLibraryPackage": True,
                "packageId": "00000000-0000-0000-0000-000000000001",
                "characters": [],
            },
        )
        response = self.client.delete(f"/api/assets/character-library?packageId={asset.id}")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Asset.objects.filter(id=asset.id).exists())


class CharacterRigTests(APITestCase):
    """Auto rig's name code: the real folders and every link to them are renamed, all or nothing."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        override = self.settings(MEDIA_ROOT=Path(self.dir.name))
        override.enable()
        self.addCleanup(override.disable)
        self.hex = "c0ddd556613149e6abdf27287d071cec"
        self.base = f"/media/character_libraries/{self.hex}"
        self.root = Path(self.dir.name) / "character_libraries" / self.hex
        for folder in ("Sardar (A)", "cb-isolated-symbols/sardar/001-a", "cb-isolated-symbols/sardar/002-b"):
            (self.root / folder).mkdir(parents=True)
        (self.root / "Sardar (A)/Sardar.fla").write_bytes(b"fla")
        for pose in ("001-a", "002-b"):
            (self.root / f"cb-isolated-symbols/sardar/{pose}/player.html").write_text(f'<script src="{self.base}/Sardar%20%28A%29/Sardar.js"></script>')
        self.url = lambda pose: f"{self.base}/cb-isolated-symbols/sardar/{pose}/player.html"
        catalog = [{"id": "c1", "name": "Sardar", "sourceFolder": "Sardar (A)", "actions": [
            {"id": "a1", "actionName": "A", "characterName": "Sardar", "sourceFolder": "Sardar (A)", "assetUrl": self.url("001-a"), "thumbUrl": self.url("001-a") + "?cbPreview=1"},
            {"id": "a2", "actionName": "B", "characterName": "Sardar", "sourceFolder": "Sardar (A)", "assetUrl": self.url("002-b")},
        ]}]
        self.asset = Asset.objects.create(kind="character", name="Sardar", url=f"{self.base}/", metadata={"characterLibraryPackage": True, "scope": "custom", "packageId": self.hex, "characters": catalog,
            "bridgeVersion": 999, "poseLengthVersion": 999, "flaTimelineVersion": 999, "fingerprint": "x"})
        project = Project.objects.create(title="P")
        self.scene = project.scenes.create(name="S", editor_data={"objects": [{"id": "o", "type": "character", "actionName": "A", "assetUrl": self.url("001-a"),
            "part": f"/x?js={self.base.replace('/', '%2F')}%2FSardar%2520(A)%2FSardar.js"}]})

    def send(self, code="SR", **more):
        body = {"packageId": str(self.asset.pk), "characterId": "c1", "rigCode": code, "name": f"Sardar {code}", "plainName": "Sardar",
            "poses": [{"id": "a1", "no": 1, "plain": "A", "name": f"A 01{code}"}, {"id": "a2", "no": 2, "plain": "B", "name": f"B 02{code}"}], **more}
        return self.client.patch("/api/assets/character-library?scope=custom", body, format="json")

    def test_code_renames_folders_and_links(self):
        response = self.send()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["scenesUpdated"], 1)
        self.assertTrue((self.root / "Sardar SR/Sardar.fla").is_file())
        player = self.root / "cb-isolated-symbols/Sardar SR/A 01SR/player.html"
        self.assertIn(f"{self.base}/Sardar%20SR/Sardar.js", player.read_text())
        self.assertFalse((self.root / "Sardar (A)").exists() or (self.root / "cb-isolated-symbols/sardar").exists())
        self.asset.refresh_from_db(); self.scene.refresh_from_db()
        character = self.asset.metadata["characters"][0]
        new = f"{self.base}/cb-isolated-symbols/Sardar%20SR/A%2001SR/player.html"
        self.assertEqual((character["name"], character["sourceFolder"], character["actions"][0]["assetUrl"], character["actions"][0]["thumbUrl"]), ("Sardar SR", "Sardar SR", new, new + "?cbPreview=1"))
        placed = self.scene.editor_data["objects"][0]
        self.assertEqual((placed["assetUrl"], placed["actionName"]), (new, "A 01SR"))
        self.assertIn("%2FSardar%2520SR%2FSardar.js", placed["part"])

    def test_old_addresses_still_found_and_code_can_change(self):
        from .character_rig import moved_path
        self.send(); response = self.send("SD")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(moved_path(self.root, "Sardar (A)/Sardar.fla"), "Sardar SD/Sardar.fla")
        self.assertEqual(moved_path(self.root, "cb-isolated-symbols/sardar/001-a/player.html"), "cb-isolated-symbols/Sardar SD/A 01SD/player.html")
        self.assertTrue((self.root / "cb-isolated-symbols/Sardar SD/A 01SD/player.html").is_file())

    def test_nothing_changes_when_it_fails(self):
        from unittest.mock import patch
        before = self.asset.metadata
        with patch("projects.character_rig.Asset.save", side_effect=OSError("disk")):
            self.assertEqual(self.send().status_code, 400)
        self.assertTrue((self.root / "Sardar (A)/Sardar.fla").is_file() and (self.root / "cb-isolated-symbols/sardar/001-a").is_dir())
        self.asset.refresh_from_db(); self.scene.refresh_from_db()
        self.assertEqual(self.asset.metadata, before)
        self.assertEqual(self.scene.editor_data["objects"][0]["actionName"], "A")
        self.assertEqual(self.send(poses=[]).status_code, 400)
        self.assertEqual(self.send("S1").status_code, 400)

    def test_move_up_fixes_live_next_to_the_fla(self):
        fix = {"id": "f1", "kind": "moveUp", "symbol": "Symbol 9", "place": "Layer_2|0|0", "item": "Symbol 31", "name": "Neck", "where": "above", "parents": ["Symbol 1"]}
        send = lambda fixes, url=f"{self.base}/Sardar%20(A)/Sardar.fla": self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "rigFixes": {"flaUrl": url, "fixes": fixes}}, format="json")
        saved = send([fix])
        self.assertEqual(saved.status_code, 200, saved.data)
        written = json.loads((self.root / "Sardar (A)/cb-fixes.json").read_text())
        self.assertEqual(written["fixes"][0]["name"], "Neck")
        self.assertEqual(send([{**fix, "where": "sideways"}]).status_code, 400)
        self.assertEqual(send([fix], url="/media/character_libraries/0000/x.fla").status_code, 400, "another package's file")
        self.assertEqual(send([fix], url=f"{self.base}/../../x.fla").status_code, 400)
        # The folders renamed by a code: the old address still finds the file, and the fixes go with the folder.
        self.send()
        self.assertTrue((self.root / "Sardar SR/cb-fixes.json").exists())
        self.assertEqual(send([]).status_code, 200)
        self.assertFalse((self.root / "Sardar SR/cb-fixes.json").exists(), "no fixes: no file")

    def test_code_is_unique_and_names_are_kept(self):
        self.send()
        other = Asset.objects.create(kind="character", name="X", url="", metadata={"characterLibraryPackage": True, "scope": "custom", "characters": [{"id": "z", "name": "Zed", "rig": {"code": "ZZ"}}]})
        refused = self.send("ZZ")
        self.assertEqual(refused.status_code, 400); self.assertIn("Zed", refused.data["detail"])
        names = {"Symbol 1": {"Symbol_3|0|0": "Left Shoulder"}}
        saved = self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigNames": names}, format="json")
        self.assertEqual(saved.status_code, 200, saved.data)
        removed = self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigRemoved": ["Symbol 9 copy", "Symbol 9 copy", ""]}, format="json")
        self.assertEqual(removed.status_code, 200, removed.data)
        self.assertEqual(removed.data["rigRemoved"], ["Symbol 9 copy"]); self.assertEqual(removed.data["rigNames"], names)
        self.assertEqual(self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigRemoved": "x"}, format="json").status_code, 400)
        self.send("SD"); self.asset.refresh_from_db()
        pose = self.asset.metadata["characters"][0]["rig"]["poses"]["a1"]
        self.assertEqual(pose["names"], names)
        self.assertEqual(pose["removed"], ["Symbol 9 copy"], "a new code keeps what was taken out of the Library")
        other.delete()
