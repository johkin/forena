"""Build deterministic skill archives. Optionally bind them to an existing Förena app."""
import argparse
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent


def archive(path, files):
    with ZipFile(path, "w") as output:
        for name, data in sorted(files.items()):
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.external_attr = 0o100644 << 16
            output.writestr(entry, data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--app-id", help="Verified technical ID from the existing Förena plugin")
    options = parser.parse_args()
    if options.app_id and not re.fullmatch(r"plugin_asdk_app_[0-9a-f]+", options.app_id):
        parser.error("Expected the registered plugin_asdk_app_ technical ID")
    options.output.mkdir(parents=True, exist_ok=True)
    if not options.app_id and (options.output / "forena.zip").exists():
        parser.error("This directory contains an app-bound bundle. Choose another output directory for standalone skills.")
    combined = {}
    for source in sorted((ROOT / "skills").glob("*/SKILL.md")):
        name = source.parent.name
        data = source.read_bytes()
        if not data.startswith(f"---\nname: {name}\ndescription: ".encode()):
            raise ValueError(f"Invalid skill metadata in {source}")
        archive(options.output / f"{name}.zip", {f"{name}/SKILL.md": data})
        combined[f"skills/{name}/SKILL.md"] = data
    if options.app_id:
        combined["plugin.json"] = (ROOT / "plugin.json").read_bytes()
        combined[".app.json"] = json.dumps({"apps": {"forena": {"id": options.app_id}}})
        archive(options.output / "forena.zip", combined)


if __name__ == "__main__":
    main()
