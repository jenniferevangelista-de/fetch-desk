"""Run the ORIGINAL Judge's Clerk checks (Python) on Fetch's judge fixtures and
write what each check found. tests/parity.test.mjs compares it with the JS port.

    python scripts/parity_dump.py path/to/judges-clerk
"""
import json
import sys
from pathlib import Path

clerk_dir = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(clerk_dir))
from clerk import repo as R  # noqa: E402

here = Path(__file__).resolve().parent.parent / "tests" / "parity"
data = json.loads((here / "fixtures.json").read_text(encoding="utf-8"))
ev = data["event"]
kickoff, freeze = R.parse_time(ev["kickoff"]), R.parse_time(ev["freeze"])

out = {}
for name, r in data["repos"].items():
    meta = dict(r["meta"])
    meta["license"] = {"spdx_id": meta["license"]} if meta.get("license") else None
    commits = [{"sha": c["sha"], "commit": {"author": {"date": c["author_date"]}, "committer": {"date": c["committer_date"]}, "message": c["message"]}} for c in r["commits"]]
    res = {
        "license": R.check_meta(meta),
        "timeline": R.check_timeline(meta, commits, kickoff, freeze),
        "files": R.check_tree(r["paths"]),
        "secrets": R.check_secrets(r["files"]),
        "readme": R.check_readme(r["files"]["README.md"]),
    }
    out[name] = {k: sorted(f"{f['check']}|{f['severity']}" for f in v) for k, v in res.items()}

(here / "expected.json").write_text(json.dumps(out, indent=1, sort_keys=True), encoding="utf-8")
print("wrote tests/parity/expected.json for", len(out), "repos")
