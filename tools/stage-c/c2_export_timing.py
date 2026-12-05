"""Stage C2: the real MP4 export (projects.tasks.render_project, run here in one process) of the baseline copies, filmed from
today's page (render-harness.html) and from the one scene engine (scene-harness.html), timed. Run inside the worker container:
  docker exec characterbazaarstudio_mvp_v112-worker-1 python manage.py shell -c "exec(open('/app/../c2_export_timing.py').read())"
(the script is copied next to manage.py first). Prints one JSON line per export."""
import json, os, time
from projects.models import Project, RenderJob
from projects.tasks import render_project
COPIES = {"native-drawings": "5a7e1b59-522e-4280-971a-574f58b09535", "native-text": "238ce5a5-ec41-4687-b293-4161eeed6d11",
          "two-native": "42431176-e5bb-429d-903e-194f5d05b3e2", "player-old-edits": "d32519e4-44bb-4fdb-94c2-58db0682ae38",
          "player-keys": "5af05d7b-1eca-4aa7-bf4a-8de8005f5b3b"}
for name, pid in COPIES.items():
    for page in ("render-harness.html", "scene-harness.html"):
        os.environ["RENDER_HARNESS_PAGE"] = page
        job = RenderJob.objects.create(project=Project.objects.get(id=pid))
        t0 = time.time()
        try:
            render_project.apply(args=[str(job.id), "mp4"])
        except Exception as exc:
            print("raised", repr(exc)[:200])
        job.refresh_from_db()
        print(json.dumps({"scene": name, "page": page, "status": job.status, "seconds": round(time.time() - t0, 1), "output": job.output_url, "error": (job.error or "")[:300]}), flush=True)
