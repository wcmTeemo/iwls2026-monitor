#!/usr/bin/env python3
"""Project the verified simulation report onto a public leaderboard schema."""
import argparse
import csv
from collections import defaultdict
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
    if manifest.get("site_rule") == "vbs_ext":
        path = source / "vbs_ext_leaderboard.csv"
        raw = path.read_bytes()
        if sha256(raw).hexdigest() != manifest["artifacts"][path.name]:
            raise ValueError("Extended VBS leaderboard differs from its certificate")
        import io
        rows = {r["team"]: r for r in csv.DictReader(io.StringIO(raw.decode()), strict=True)}
        if rows.keys() != TEAMS.keys():
            raise ValueError("Incorrect extended VBS roster")
        for team in teams:
            row = rows[team["id"]]
            value = float(row["vbs_ext"])
            if not math.isfinite(value) or value < 0 or (not team["project"] and
                    (int(row["added_levels"]) or not math.isclose(value, team["scores"]["original"], abs_tol=1e-10))):
                raise ValueError("Invalid extended VBS score")
            team["scores"]["vbs_ext"] = value
            team["ranks"]["vbs_ext"] = int(row["rank"])
        if [t["ranks"]["vbs_ext"] for t in sorted(teams, key=lambda t: (-t["scores"]["vbs_ext"], t["id"]))] != list(range(1,14)):
            raise ValueError("Incorrect extended VBS ranks")
    return dict(schema=1, benchmarks=100, teams=teams, impact=counts)


def normalized_project(source, official_dir):
    """Rebuild the strict VBS across all entrants and scale the leader to 100."""
    doc = project(source)
    campaign = json.loads((source / "experiment_manifest.json").read_bytes())
    seal = source / "search_freeze.json"
    frontier_path = source / "frontier_comparison.csv"
    if (campaign["search_frozen"] is not True or campaign["coverage"] != 100
            or sha256(seal.read_bytes()).hexdigest() != campaign["search_freeze_sha256"]
            or sha256(frontier_path.read_bytes()).hexdigest() != campaign["artifacts"][frontier_path.name]):
        raise ValueError("Project frontier differs from the sealed production report")

    official_path = official_dir / "official_reconstruction.json"
    official_manifest = json.loads((official_dir / "evaluation_manifest.json").read_bytes())
    project_manifest = json.loads((source / "evaluation_manifest.json").read_bytes())
    official_hash = sha256(official_path.read_bytes()).hexdigest()
    if official_hash != official_manifest["artifacts"][official_path.name] or (
            official_hash != project_manifest["official_reconstruction_sha256"]):
        raise ValueError("Official reconstruction differs from the certified reference")
    official = json.loads(official_path.read_bytes())
    ours = defaultdict(list)
    with frontier_path.open(newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream, strict=True):
            if row["pool"] == "production-final":
                ours[row["case"]].append(dict(level=int(row["level"]), area=int(row["area"])))
    cases = {f"ex{n}" for n in range(200, 300)}
    if set(ours) != cases or set(official["reference"]) != cases or (
            set(official["fronts"]) != set(TEAMS) - {"project"}):
        raise ValueError("Incomplete 100-case simulation or incorrect team roster")
    fronts = {**official["fronts"], "project": ours}
    means, stats = score_joint_frontier(fronts, official["reference"])
    top = max(means.values())
    if not 0 < top <= 100:
        raise ValueError("Invalid leader score")
    ordered = sorted(means, key=lambda key: (-means[key], key))
    for rank, key in enumerate(ordered, 1):
        team = next(t for t in doc["teams"] if t["id"] == key)
        if not math.isclose(team["scores"]["full"], means[key], rel_tol=0, abs_tol=1e-12) or (
                team["ranks"]["full"] != rank):
            raise ValueError(f"Joint frontier disagrees with the certified simulation: {key}")
        team["ranks"]["normalized"] = rank
        team["scores"]["normalized"] = 100 * (means[key] / top)
    doc["joint_frontier"] = dict(**stats, leader_raw_score=top)
    return doc


def score_joint_frontier(fronts, official):
    """Apply the official formula only at strict global Pareto coordinates."""
    values = defaultdict(list)
    added = removed = constraints = 0
    for case in sorted(official):
        candidates = {team: sorted((p["level"], p["area"]) for p in cases[case])
                      for team, cases in fronts.items()}
        joint = []
        for level, area in sorted({p for points in candidates.values() for p in points}):
            if not joint or area < joint[-1][1]:
                joint.append((level, area))
        if not joint:
            raise ValueError(f"Missing VBS reference: {case}")
        prior = {point["level"] for point in official[case]}
        levels = {level for level, _ in joint}
        added += len(levels - prior)
        removed += len(prior - levels)
        constraints += len(joint)
        for team, points in candidates.items():
            marks = []
            for level, best in joint:
                area = min((a for delay, a in points if delay <= level), default=None)
                mark = 0 if area is None else 100 if area == best else 100 * best // area
                marks.append(mark)
            values[team].append(math.fsum(marks) / len(marks))
    return ({team:math.fsum(scores)/len(official) for team, scores in values.items()},
            dict(added_levels=added, removed_levels=removed, scoring_levels=constraints))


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
    parser.add_argument("--official-dir", type=Path, help="Rebuild the joint Pareto VBS using this certified reconstruction")
    args = parser.parse_args()
    data = (normalized_project(args.source_dir, args.official_dir) if args.official_dir
            else project(args.source_dir))
    write(args.destination, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    if args.offline_html:
        write(args.offline_html, offline(data))


if __name__ == "__main__":
    main()
