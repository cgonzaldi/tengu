"""Keep only what the hosted page needs from GeoLibre's files. Runs while the image is built."""
import json
from pathlib import Path
import shutil
import sys

page = Path(sys.argv[1])
# SQL and notebooks are off in the hosted page.
shutil.rmtree(page / "jupyterlite", ignore_errors=True)
for file in page.glob("assets/duckdb-*.wasm"):
    file.unlink()
# The plugin list would come from another site. The hosted page offers no plugins, so it reads an empty list.
settings = json.loads((page / "deployment.json").read_text())
settings["plugins"] = {**settings.get("plugins", {}), "registryUrl": "/plugins/registry.json"}
(page / "deployment.json").write_text(json.dumps(settings))
(page / "plugins").mkdir(exist_ok=True)
(page / "plugins/registry.json").write_text('{"version":1,"plugins":[]}')
(page / "plugins/blocklist.json").write_text('{"version":1,"blocked":[]}')
for path in page.rglob("*"):
    path.chmod(0o755 if path.is_dir() else 0o644)
