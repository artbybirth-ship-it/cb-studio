"""Desktop app releases on this server (the CB server): the files the desktop app updates itself from (frontend/electron/updater.cjs)
and the download page offers (frontend/app/download).

POST /api/desktop/publish (tools/desktop/release.cjs): one file at a time, `channel` ("main" or "legacy") and `file`, with the
header X-Release-Token. The token is the text of backend/desktop-release-token (a file kept on the server only, never in git, never
served); without that file nothing can be published. Files are kept in MEDIA_ROOT/desktop/<channel>/ and served from /media/desktop/.
latest.json is sent last (after the app's files and latest.json.sig), so an app never sees a version whose files are not there yet;
when it arrives, files of versions older than the last two are removed.

The release files are signed on the computer that builds them (latest.json.sig, Ed25519): this server only stores them, and the app
checks the signature itself, so a file changed here or on the way is never installed.
"""
import hmac
import json
import os
import re
import tempfile
from pathlib import Path

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

CHANNELS = ("main", "legacy")
TOKEN_FILE = Path(settings.BASE_DIR) / "desktop-release-token"
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$")
VERSION_IN_NAME = re.compile(r"-(\d+\.\d+\.\d+)-")


def _token() -> str:
    try:
        return TOKEN_FILE.read_text().strip()
    except OSError:
        return ""


def _prune(folder: Path, manifest: Path):
    """Keeps the files of the newest two versions (the one just published and the one before)."""
    try:
        current = json.loads(manifest.read_text())["version"]
    except (OSError, ValueError, KeyError):
        return
    versions = sorted({m.group(1) for f in folder.iterdir() if (m := VERSION_IN_NAME.search(f.name))},
                      key=lambda v: tuple(int(n) for n in v.split(".")), reverse=True)
    keep = set(versions[:2]) | {current}
    for f in folder.iterdir():
        m = VERSION_IN_NAME.search(f.name)
        if m and m.group(1) not in keep:
            f.unlink(missing_ok=True)


@csrf_exempt
@require_POST
def publish(request):
    expected = _token()
    given = request.headers.get("X-Release-Token", "")
    if not expected or not hmac.compare_digest(expected, given):
        return JsonResponse({"error": "not allowed"}, status=403)
    channel = request.POST.get("channel", "")
    upload = request.FILES.get("file")
    if channel not in CHANNELS or not upload or not SAFE_NAME.match(upload.name or ""):
        return JsonResponse({"error": "channel (main / legacy) and a file with a plain name are needed"}, status=400)
    folder = Path(settings.MEDIA_ROOT) / "desktop" / channel
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / upload.name
    # Written beside it first, then put in place at once: an app never reads a half-written file.
    handle, temporary = tempfile.mkstemp(dir=folder, prefix=".upload-")
    try:
        with os.fdopen(handle, "wb") as out:
            for chunk in upload.chunks():
                out.write(chunk)
        os.chmod(temporary, 0o644)
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    if upload.name == "latest.json":
        _prune(folder, target)
    return JsonResponse({"ok": True, "channel": channel, "name": upload.name, "size": target.stat().st_size})
