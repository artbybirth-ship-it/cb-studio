from django.conf import settings
from django.contrib import admin
from django.http import Http404, JsonResponse
from django.urls import include, path, re_path
from django.views.static import serve

from projects.admin_auth import admin_session
from projects.character_rig import BACKUPS_DIR, moved_path


def health(_request):
    return JsonResponse({"status": "ok", "service": "django"})


def media(request, path):
    """MEDIA_ROOT, as Django's static() serves it; a character file asked for at its address from before Auto rig renamed its folder is
    served from where it is now. The backups made by that renaming are not served."""
    parts = path.split("/")
    if BACKUPS_DIR in parts:
        raise Http404
    try:
        return serve(request, path, document_root=settings.MEDIA_ROOT)
    except Http404:
        if len(parts) < 3 or parts[0] != "character_libraries" or ".." in parts:
            raise
        now = moved_path(settings.MEDIA_ROOT / "character_libraries" / parts[1], "/".join(parts[2:]))
        if not now:
            raise
        return serve(request, f"character_libraries/{parts[1]}/{now}", document_root=settings.MEDIA_ROOT)


urlpatterns = [
    path("admin/", admin.site.urls),
    path("health/", health),
    # Browser admin panel uses /api/admin/session. Keep it outside the DRF
    # router because it is a tiny hard-coded local-admin session endpoint.
    path("api/admin/session", admin_session),
    path("api/", include("projects.urls")),
]
if settings.DEBUG:
    urlpatterns += [re_path(r"^media/(?P<path>.*)$", media)]
