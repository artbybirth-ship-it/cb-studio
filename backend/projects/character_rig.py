"""Auto rig: a character's name code ("SR") and the names given to its parts.

Setting the code renames the character's real folders ("Sardar" -> "Sardar SR", its poses -> "Sardar 01SR") and every link to them.
All or nothing: the renaming is done on a copy of the package; only when the database has taken the new links does the copy take the
package's place, and the untouched original becomes the backup (MEDIA_ROOT/.rig-backups). Old addresses keep working: each package lists its
moves in cb-moved.json, which the media server reads when a file is not found (moved_path).

Mirrors frontend/lib/server/characterRig.ts (the desktop backend).
"""
from __future__ import annotations

import json
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlsplit

from django.conf import settings
from django.db import transaction

from .models import Asset, Scene

MOVES_FILE = "cb-moved.json"
FIXES_FILE = "cb-fixes.json"  # a character's fixes (Auto rig "Move up"), next to its .fla: frontend/lib/native/fixes.ts
BACKUPS_DIR = ".rig-backups"
KEEP_BACKUPS = 3
REWRITE_SUFFIXES = {".html", ".htm", ".json", ".svg", ".css", ".js"}
CODE = re.compile(r"[A-Z]{2,4}")

Moves = list[list[str]]  # [old folder, new folder], inside the package, the deepest first


def folder_name(value: Any) -> str:
    """A name that is safe as a real folder on every system and in a web address."""
    text = re.sub(r'[\\/:*?"<>|#%&+\x00-\x1f]+', " ", str(value or ""))
    return re.sub(r"\s+", " ", text).strip(" .")[:80].strip(" .")


def move_path(path: str, moves: Moves) -> str:
    """Where a path inside the package is after `moves`."""
    for old, new in moves:
        if path == old or path.startswith(f"{old}/"):
            return new + path[len(old):]
    return path


def moved_path(package_root: Path, path: str) -> str | None:
    """The present place of a file asked for at an address from before its folder was renamed; None when it has not moved."""
    try:
        batches = json.loads((package_root / MOVES_FILE).read_text(encoding="utf-8"))["batches"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    now = path
    for moves in batches:
        now = move_path(now, moves)
    return now if now != path else None


def rewrite_links(text: str, package_hex: str, moves: Moves) -> str:
    """Every address of a moved folder in `text`, however it was written (plain, %-encoded, or inside another address's query)."""
    if package_hex not in text:
        return text
    base = f"/media/character_libraries/{package_hex}/"
    pairs: dict[str, str] = {}
    for old, new in moves:
        target = f"{base}{quote(new, safe='/')}/"
        for spelled in (old, quote(old, safe="/"), quote(old, safe="/!'()*")):
            source = f"{base}{spelled}/"
            pairs.setdefault(source, target)
            for safe in ("", "!'()*"):
                pairs.setdefault(quote(source, safe=safe), quote(target, safe=safe))
    # The longest first (a pose's folder before its character's), in one pass so that nothing is moved twice.
    pattern = re.compile("|".join(re.escape(key) for key in sorted(pairs, key=len, reverse=True)))
    return pattern.sub(lambda match: pairs[match.group(0)], text)


def _inside(url: str, package_hex: str) -> str | None:
    """The path inside the package of one of its addresses."""
    prefix = f"/media/character_libraries/{package_hex}/"
    path = unquote(urlsplit(str(url or "")).path)
    return path[len(prefix):] if path.startswith(prefix) else None


def plan_moves(package_root: Path, package_hex: str, catalog: list[dict[str, Any]], character: dict[str, Any], name: str, pose_names: dict[str, str]) -> Moves:
    """The folders to rename: the pose folders, the folder that holds them, and the folder the character was uploaded in."""
    moves: dict[str, str] = {}
    holders: set[str] = set()
    poses: dict[str, tuple[str, str]] = {}
    for action in character.get("actions") or []:
        inside = _inside(action.get("assetUrl"), package_hex)
        if not inside or not inside.endswith("/player.html"):
            continue
        folder = inside.rsplit("/", 1)[0]
        if folder.count("/") < 2 or not folder.startswith("cb-isolated-symbols/"):
            continue
        holder, _ = folder.rsplit("/", 1)
        holders.add(holder)
        poses[folder] = (holder, pose_names.get(str(action.get("id"))) or "")
    new_holders = {holder: f"{holder.rsplit('/', 1)[0]}/{name}" if len(holders) == 1 else holder for holder in holders}
    for folder, (holder, pose_name) in poses.items():
        target = f"{new_holders[holder]}/{pose_name or folder.rsplit('/', 1)[1]}"
        if target != folder:
            moves[folder] = target
    for holder, target in new_holders.items():
        if target != holder:
            moves[holder] = target
    # The uploaded folder, unless another character of the package shares it.
    source = str(character.get("sourceFolder") or "").strip("/")
    shared = any(other is not character and str(other.get("sourceFolder") or "").strip("/") == source for other in catalog)
    if source and source not in (".", "..") and ".." not in source.split("/") and not shared and (package_root / source).is_dir():
        target = f"{source.rsplit('/', 1)[0]}/{name}" if "/" in source else name
        if target != source and not target.startswith("cb-"):
            moves[source] = target
    targets = list(moves.values())
    if len({t.lower() for t in targets}) != len(targets):
        raise ValueError("Two poses would get the same folder name")
    for old, target in moves.items():
        # (A different spelling of the same folder is not a clash on a Mac.)
        if (package_root / target).exists() and target.lower() != old.lower():
            raise ValueError(f"There is already a folder named “{target}”")
    return [[old, moves[old]] for old in sorted(moves, key=lambda item: (-item.count("/"), -len(item), item))]


def apply_moves(root: Path, moves: Moves) -> None:
    """Renames the folders. A pose's folder is first renamed where it is, then its character's folder around it."""
    for old, new in moves:
        here = root / old
        wanted = new.rsplit("/", 1)[-1]
        if here.name == wanted:
            continue
        step = here.with_name(f"{wanted}.cb-{uuid.uuid4().hex[:8]}")
        here.rename(step)  # (through another name: a change of capitals alone is no change on a Mac)
        step.rename(here.with_name(wanted))


def rewrite_files(root: Path, package_hex: str, moves: Moves) -> None:
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in REWRITE_SUFFIXES or path.name == MOVES_FILE:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        changed = rewrite_links(text, package_hex, moves)
        if changed != text:
            path.write_text(changed, encoding="utf-8")


def _rename_poses(value: Any, names_by_url: dict[str, str]) -> None:
    """Scene objects that show one of the poses take its new name."""
    if isinstance(value, dict):
        url = value.get("assetUrl")
        if isinstance(url, str) and "actionName" in value:
            name = names_by_url.get(url.split("?")[0])
            if name:
                value["actionName"] = name
        for item in value.values():
            _rename_poses(item, names_by_url)
    elif isinstance(value, list):
        for item in value:
            _rename_poses(item, names_by_url)


def _locked(asset_id: Any) -> tuple[Asset, dict[str, Any], list[dict[str, Any]]]:
    asset = Asset.objects.select_for_update().get(pk=asset_id)
    metadata = asset.metadata or {}
    return asset, metadata, [item for item in metadata.get("characters") or [] if isinstance(item, dict)]


def _character(catalog: list[dict[str, Any]], character_id: str) -> dict[str, Any]:
    found = next((item for item in catalog if item.get("id") == character_id), None)
    if not found:
        raise ValueError("Character not found")
    return found


def code_owner(code: str, character_id: str) -> str | None:
    """The name of another character that has this code."""
    for asset in Asset.objects.filter(kind="character", project__isnull=True):
        for item in (asset.metadata or {}).get("characters") or []:
            if isinstance(item, dict) and item.get("id") != character_id and (item.get("rig") or {}).get("code") == code:
                return str(item.get("name") or "another character")
    return None


def _prune_backups(root: Path, package_hex: str) -> None:
    kept = sorted(root.glob(f"{package_hex}-*"))
    for old in kept[:-KEEP_BACKUPS]:
        shutil.rmtree(old, ignore_errors=True)


def set_rig_code(asset_id: Any, data: dict[str, Any]) -> dict[str, Any]:
    """data: characterId, rigCode, name, plainName, poses [{id, no, plain, name}]. Returns the new catalog and how many scenes were updated."""
    code = str(data.get("rigCode") or "").strip().upper()
    if not CODE.fullmatch(code):
        raise ValueError("The name code is 2 to 4 letters")
    character_id = str(data.get("characterId") or "")
    name = folder_name(data.get("name"))
    wanted = {str(item.get("id")): item for item in data.get("poses") or [] if isinstance(item, dict)}
    pose_names = {key: folder_name(item.get("name")) for key, item in wanted.items()}
    if not name or not name.endswith(code) or any(not value or not value.endswith(code) for value in pose_names.values()):
        raise ValueError("Every name has to end with the name code")

    media_root = Path(settings.MEDIA_ROOT)
    libraries = media_root / "character_libraries"
    staging: Path | None = None
    swapped: tuple[Path, Path] | None = None
    try:
        with transaction.atomic():
            asset, metadata, catalog = _locked(asset_id)
            owner = code_owner(code, character_id)
            if owner:
                raise ValueError(f"{owner} already has the name code {code}")
            character = _character(catalog, character_id)
            if set(pose_names) != {str(action.get("id")) for action in character.get("actions") or []}:
                raise ValueError("The character's poses have changed — reload and try again")
            package_hex = uuid.UUID(str(metadata.get("packageId") or "")).hex
            package_root = libraries / package_hex
            if not package_root.is_dir():
                raise ValueError("The character's files are missing")
            moves = plan_moves(package_root, package_hex, catalog, character, name, pose_names)

            staging = media_root / BACKUPS_DIR / f"working-{uuid.uuid4().hex}"
            staging.parent.mkdir(parents=True, exist_ok=True)
            shutil.copytree(package_root, staging, symlinks=True)
            apply_moves(staging, moves)
            rewrite_files(staging, package_hex, moves)
            batches: list[Moves] = list((character.get("rig") or {}).get("moves") or [])
            try:
                on_disk = json.loads((staging / MOVES_FILE).read_text(encoding="utf-8"))["batches"]
            except (OSError, ValueError, KeyError, TypeError):
                on_disk = []
            if moves:
                batches.append(moves)
                on_disk.append(moves)
                (staging / MOVES_FILE).write_text(json.dumps({"batches": on_disk}, ensure_ascii=False), encoding="utf-8")

            # The catalog: the new addresses, names and the code.
            index = catalog.index(character)
            catalog = json.loads(rewrite_links(json.dumps(catalog, ensure_ascii=False), package_hex, moves))
            character = catalog[index]
            old_rig = character.get("rig") or {}
            old_source = str(character.get("sourceFolder") or "")
            character.update(name=name, sourceFolder=move_path(old_source, moves), userNamed=True)
            rig_poses = {}
            for action in character.get("actions") or []:
                action_id = str(action.get("id"))
                action.update(actionName=pose_names[action_id], characterName=name, sourceFolder=move_path(str(action.get("sourceFolder") or ""), moves))
                before = (old_rig.get("poses") or {}).get(action_id) or {}
                rig_poses[action_id] = {"no": int(wanted[action_id].get("no") or 0), "plain": str(wanted[action_id].get("plain") or "")[:200], "names": before.get("names") or {}}
                if isinstance(before.get("removed"), list):
                    rig_poses[action_id]["removed"] = before["removed"]
            character["rig"] = {"code": code, "plainName": str(data.get("plainName") or "")[:200], "poses": rig_poses, "moves": batches}
            names_by_url = {str(action.get("assetUrl")).split("?")[0]: str(action.get("actionName")) for action in character.get("actions") or []}

            # The scenes that use it.
            before_scenes = []
            for scene in Scene.objects.select_for_update().order_by("pk"):
                text = json.dumps(scene.editor_data, ensure_ascii=False)
                if package_hex not in text:
                    continue
                before_scenes.append({"id": str(scene.pk), "editor_data": scene.editor_data})
                fresh = json.loads(rewrite_links(text, package_hex, moves))
                _rename_poses(fresh, names_by_url)
                Scene.objects.filter(pk=scene.pk).update(editor_data=fresh)

            backup = media_root / BACKUPS_DIR / f"{package_hex}-{datetime.now():%Y%m%d-%H%M%S-%f}"
            backup.mkdir(parents=True)
            (backup / "before.json").write_text(json.dumps({"asset": str(asset.pk), "name": asset.name, "metadata": asset.metadata, "scenes": before_scenes}, ensure_ascii=False), encoding="utf-8")
            if len(catalog) == 1:
                asset.name = name[:200]
            asset.metadata = {**metadata, "characters": catalog}
            asset.save(update_fields=["metadata", "name"])
            # The files last, so that anything that failed above has changed nothing.
            package_root.rename(backup / "files")
            swapped = (package_root, backup / "files")
            staging.rename(package_root)
            staging = None
    except Exception:
        # The database took nothing: the original files go back.
        if swapped:
            shutil.rmtree(swapped[0], ignore_errors=True)
            swapped[1].rename(swapped[0])
        raise
    finally:
        if staging:
            shutil.rmtree(staging, ignore_errors=True)
    _prune_backups(media_root / BACKUPS_DIR, package_hex)
    return {"characters": catalog, "scenesUpdated": len(before_scenes)}


def clean_names(value: Any) -> dict[str, dict[str, str]]:
    """{symbol the part sits in: {the part's place there: the name given to it}}."""
    if not isinstance(value, dict):
        raise ValueError("rigNames must be an object")
    out: dict[str, dict[str, str]] = {}
    total = 0
    for symbol, parts in value.items():
        if not isinstance(parts, dict):
            raise ValueError("rigNames must be an object of objects")
        for place, name in parts.items():
            text = re.sub(r"\s+", " ", re.sub(r"[\\/\x00-\x1f]+", " ", str(name or ""))).strip()[:80]
            if not text:
                continue
            total += 1
            if total > 3000:
                raise ValueError("Too many names")
            out.setdefault(str(symbol)[:300], {})[str(place)[:300]] = text
    return out


def clean_removed(value: Any) -> list[str]:
    """The library symbols taken out of a pose's Library (Auto rig: the ones it does not use)."""
    if not isinstance(value, list):
        raise ValueError("rigRemoved must be a list")
    if len(value) > 5000:
        raise ValueError("Too many symbols")
    out: list[str] = []
    for item in value:
        text = str(item or "")[:300]
        if text and text not in out:
            out.append(text)
    return out


def set_rig_names(asset_id: Any, data: dict[str, Any]) -> dict[str, Any]:
    """data: characterId, actionId, and rigNames (the names given to the parts of one pose) and / or rigRemoved (symbols taken out of its Library)."""
    names = clean_names(data.get("rigNames")) if "rigNames" in data else None
    removed = clean_removed(data.get("rigRemoved")) if "rigRemoved" in data else None
    with transaction.atomic():
        asset, metadata, catalog = _locked(asset_id)
        character = _character(catalog, str(data.get("characterId") or ""))
        rig = character.get("rig") or {}
        pose = (rig.get("poses") or {}).get(str(data.get("actionId") or ""))
        if not rig.get("code") or pose is None:
            raise ValueError("This character has no name code yet")
        if names is not None:
            pose["names"] = names
        if removed is not None:
            pose["removed"] = removed
        asset.metadata = {**metadata, "characters": catalog}
        asset.save(update_fields=["metadata"])
    return {"characterId": character.get("id"), "actionId": data.get("actionId"), "rigNames": pose.get("names") or {}, "rigRemoved": pose.get("removed")}


def clean_fixes(value: Any) -> list[dict[str, Any]]:
    """Auto rig's "Move up" fixes, as frontend/lib/native/fixes.ts PartFix."""
    if not isinstance(value, list) or len(value) > 200:
        raise ValueError("rigFixes.fixes must be a list")
    out: list[dict[str, Any]] = []
    for fix in value:
        if not isinstance(fix, dict) or fix.get("kind") != "moveUp" or fix.get("where") not in ("above", "below"):
            raise ValueError("Not a Move up fix")
        item = {key: str(fix.get(key) or "")[:300] for key in ("id", "symbol", "place", "item", "name")}
        if not all(item.values()):
            raise ValueError("A Move up fix needs its symbol, place, part and name")
        parents = fix.get("parents") or []
        if not isinstance(parents, list) or len(parents) > 5000:
            raise ValueError("rigFixes parents must be a list")
        out.append({**item, "kind": "moveUp", "where": fix["where"], "parents": [str(name)[:300] for name in parents]})
    return out


def set_rig_fixes(asset_id: Any, data: dict[str, Any]) -> dict[str, Any]:
    """data: rigFixes {flaUrl, fixes}. Writes the fixes next to the character's .fla (none: the file goes)."""
    body = data.get("rigFixes")
    if not isinstance(body, dict):
        raise ValueError("rigFixes must be an object")
    fixes = clean_fixes(body.get("fixes"))
    asset = Asset.objects.get(pk=asset_id)
    package_hex = uuid.UUID(str((asset.metadata or {}).get("packageId") or "")).hex
    root = (Path(settings.MEDIA_ROOT) / "character_libraries" / package_hex).resolve()
    inside = _inside(str(body.get("flaUrl") or ""), package_hex)
    if not inside or not inside.lower().endswith(".fla"):
        raise ValueError("That is not this character's Animate file")
    if not (root / inside).is_file():
        inside = moved_path(root, inside) or inside  # an address from before the folders were renamed
    fla = (root / inside).resolve()
    if root not in fla.parents or not fla.is_file():
        raise ValueError("That is not this character's Animate file")
    target = fla.parent / FIXES_FILE
    if fixes:
        staging = target.with_name(f".{FIXES_FILE}.{uuid.uuid4().hex}")
        staging.write_text(json.dumps({"version": 1, "fixes": fixes}, ensure_ascii=False), encoding="utf-8")
        staging.replace(target)
    elif target.exists():
        target.unlink()
    return {"flaUrl": body.get("flaUrl"), "fixes": fixes}


def without_code(catalog: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A duplicated character: the parts keep their names, but it gets a code of its own (no two characters share one)."""
    for character in catalog:
        rig = character.get("rig")
        if not rig:
            continue
        for action in character.get("actions") or []:
            plain = ((rig.get("poses") or {}).get(str(action.get("id"))) or {}).get("plain")
            if plain:
                action["actionName"] = plain
        character["rig"] = {**rig, "code": "", "plainName": ""}
    return catalog
