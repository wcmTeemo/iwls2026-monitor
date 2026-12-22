#!/usr/bin/env python3
"""Project the verified simulation report onto a public leaderboard schema."""
import argparse
import csv
from hashlib import sha256
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TEAMS = {
    "nup": "JetBrains / NUP / EPFL / MBZUAI",
    "nthu": "NTHU/CUHK",
    "freiburg": "University of Freiburg",
    "ntu": "ALCom Lab, National Taiwan University",
    "ningbo": "Ningbo University",
    "ucla": "UCLA",
    "thu": "AIR, Tsinghua University",
    "sjtu1": "Shanghai Jiao Tong University · Team 1",
    "cuhk": "Chinese University of Hong Kong",
    "hkust": "HKUST (GZ)",
    "sjtu2": "Shanghai Jiao Tong University · Team 2",
    "lix": "LIX, École Polytechnique",
    "project": "本專案合併前緣（來源經稽核）",
}
MODES = {
    "original": ("original_comparison_rank", "original_fixed_score"),
    "fixed": ("fixed_level_updated_rank", "fixed_level_updated_score"),
    "full": ("updated_rank", "fully_reconstructed_updated_score"),
}
PUBLIC_COUNTS = {
    "improved_benchmarks": "improved",
    "lowered_original_constraints": "original_constraints_area_lower",
    "original_coordinates": "original_points",
    "updated_coordinates": "updated_points",
    "added_coordinates": "added_coordinates",
    "removed_coordinates": "removed_coordinates",
    "project_exclusive_coordinates": "project_exclusive_points",
    "project_shared_coordinates": "project_shared_points",
}


def project(source):
    manifest = json.loads((source / "evaluation_manifest.json").read_bytes())
    if (manifest["completed"] is not True or manifest["original_verified"] is not True
            or manifest["simulation"] is not True or manifest["coverage"] != 100
            or manifest["original_team_count"] != 12 or manifest["checks"]["updated_vbs_self_score"] != 100):
        raise ValueError("A completed, verified 100-benchmark simulation is required")
    path = source / "updated_leaderboard.csv"
    if sha256(path.read_bytes()).hexdigest() != manifest["artifacts"][path.name]:
        raise ValueError("Leaderboard differs from its verification certificate")
    teams = []
    with path.open(newline="") as stream:
        for row in csv.DictReader(stream, strict=True):
            key = row["team"]
            rankings = {mode: int(row[columns[0]]) for mode, columns in MODES.items()}
            scores = {mode: float(row[columns[1]]) for mode, columns in MODES.items()}
            if any(not math.isfinite(value) or not 0 <= value <= 100 for value in scores.values()):
                raise ValueError(f"Invalid public overall score: {key}")
            coverage = int(row["benchmark_coverage"])
            original = None if key == "project" else int(row["original_official_rank"])
            if not 0 <= coverage <= 100:
                raise ValueError(f"Invalid benchmark coverage: {key}")
            label = manifest.get("project_label", TEAMS[key]) if key == "project" else TEAMS[key]
            teams.append(dict(id=key, label=label, project=key=="project", official_rank=original,
                              coverage=coverage, ranks=rankings, scores=scores))
    if len(teams) != len(TEAMS) or {t["id"] for t in teams} != set(TEAMS):
        raise ValueError("Incorrect simulation roster")
    if {t["official_rank"] for t in teams if not t["project"]} != set(range(1,13)):
        raise ValueError("Invalid official rank set")
    for mode in MODES:
        rows = sorted(teams, key=lambda t: (-t["scores"][mode], t["id"]))
        if [t["ranks"][mode] for t in rows] != list(range(1,14)):
            raise ValueError(f"Ranking disagrees with scores: {mode}")
    counts = {key: manifest["summary"][column] for key,column in PUBLIC_COUNTS.items()}
    if any(type(v) is not int or v < 0 for v in counts.values()):
        raise ValueError("Invalid VBS improvement counts")
    if counts["original_coordinates"] + counts["added_coordinates"] - counts["removed_coordinates"] != counts["updated_coordinates"]:
        raise ValueError("VBS coordinate counts do not reconcile")
    return dict(schema=1, benchmarks=100, teams=teams, impact=counts)


def write(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as stream:
        stream.write(contents)
        staged = Path(stream.name)
    staged.chmod(0o644)
    staged.replace(path)


def offline(data):
    doc = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    component = (ROOT/"vbs-leaderboard.js").read_text(encoding="utf-8")
    return """<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>IWLS 2026 Updated VBS 模擬排行榜</title>
<style>
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0 auto; max-width: 65rem; padding: clamp(12px, 3vw, 32px); line-height: 1.55; }
.detail-head { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.detail-head label { display: grid; gap: 3px; max-width: 100%; min-width: 0; }
select { max-width: 100%; min-width: 0; padding: 5px; font: inherit; }
.sub { color: color-mix(in srgb, currentColor 70%, transparent); }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { padding: 9px 12px; text-align: right; border-bottom: 1px solid color-mix(in srgb, currentColor 20%, transparent); }
.vbs-team, th:nth-child(2) { min-width: 11rem; text-align: left; overflow-wrap: anywhere; }
.vbs-project { background: color-mix(in srgb, #8952be 16%, transparent); font-weight: bold; }
</style>
<main><section data-vbs-leaderboard></section></main>
<script id="vbs-leaderboard-data" type="application/json">""" + doc + "</script>\n<script>" + component + "</script>\n</html>\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, default=ROOT.parent/"iwls2026-ls-contest/out/updated_vbs_evaluation")
    parser.add_argument("--destination", type=Path, default=ROOT/"data/updated-vbs/leaderboard.json")
    parser.add_argument("--offline-html", type=Path)
    args = parser.parse_args()
    data = project(args.source_dir)
    write(args.destination, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    if args.offline_html:
        write(args.offline_html, offline(data))


if __name__ == "__main__":
    main()
