#!/usr/bin/env python3
"""Publish allowlisted independent Stage 3 research summaries using only saved reports."""
import argparse
import ast
import csv
import fcntl
import hashlib
import io
import json
import math
import os
import re
import tempfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "data/cross_aig"
CASE = re.compile(r"ex[0-9]{3}")
KEY = re.compile(r"[a-z][a-z0-9-]*")
REF_SET = [f"ex{i}" for i in range(200, 300)]
EPS = 1e-8
OFFICIAL_TOP_FIVE = {
    "nup": "JetBrains / NUP / EPFL / MBZUAI",
    "nthu": "NTHU/CUHK",
    "freiburg": "University of Freiburg",
    "ntu": "ALCom Lab, NTU",
    "ningbo": "Ningbo University",
}
STATS = {
    "functional_classes": ("功能等價類", "sum"),
    "nontrivial_classes": ("有多個實作的等價類", "sum"),
    "max_class_size": ("最大等價類實作數", "max"),
    "nodes_before_hashing": ("共同雜湊前 AND 節點", "sum"),
    "nodes_after_hashing": ("共同雜湊後 AND 節點", "sum"),
    "signature_candidates": ("signature 候選", "sum"),
    "accepted_substitutions": ("接受的 substitutions", "sum"),
    "count_accepted_edits": ("接受的 edits", "sum"),
    "count_post_abc_feedback_trials": ("ABC 後 feedback trials", "sum"),
    "count_new_implementations": ("新增 choice implementations", "sum"),
    "count_attempts": ("選擇網路嘗試數", "sum"),
    "joint_trials": ("聯合替換試驗數", "sum"),
    "verified_candidates": ("驗證候選數", "sum"),
    "po_global_verified": ("全域 PO 擷取驗證候選", "sum"),
    "po_exact_targets": ("精確 PO 擷取目標", "sum"),
    "po_proven_targets": ("已證明最優的 PO 擷取目標", "sum"),
    "cut_verified": ("局部 cut 驗證候選", "sum"),
    "area_flow_verified": ("Area-flow 驗證候選", "sum"),
    "saturation_verified": ("Saturation 驗證候選", "sum"),
    "delayed_hybrid_points": ("混合後延遲改善前緣點", "sum"),
    "exploration_lineage_points": ("源自探索族群的前緣點", "sum"),
    "word_raw_verified": ("已驗證 raw crossover", "sum"),
    "internal_verified": ("已驗證 internal graft", "sum"),
    "abc_verified": ("已驗證 ABC 候選", "sum"),
    "seconds_abc": ("ABC 秒數", "sum"),
    "seconds_abc_post_optimization": ("ABC 後最佳化秒數", "sum"),
    "seconds_exact_equivalence": ("精確等價檢查秒數", "sum"),
    "seconds_signature_index": ("signature index 秒數", "sum"),
    "seconds_verification": ("驗證秒數", "sum"),
    "seconds_feedback": ("donor feedback 秒數", "sum"),
    "shared_index_seconds": ("共享 index 建置秒數", "sum"),
    "production_cliffs": ("改善的既有 Cliff 區間", "sum"),
    "production_gaps": ("改善的 Cliff 間整數 Level 約束", "sum"),
    "production_historical": ("含歷史 donor 的最終新點", "sum"),
    "right_new_points": ("起始 Lmax 右側新增點", "sum"),
    "right_lmax_before": ("起始 Lmax", "max"),
    "right_lmax_after": ("最終 Lmax", "max"),
    "right_max_level": ("右側探索最高 Level", "max"),
    "right_worker_seconds": ("右側搜尋秒數", "sum"),
    "right_fixed_gain": ("嚴格右側固定 VBS 分數增量", "mean"),
    "right_final_points": ("右側路徑錄取的最終點", "sum"),
    "right_dominated_retained": ("右側路徑暫留的 dominated 點", "sum"),
    "left_region_gain": ("左側固定 VBS 分數增量", "mean"),
    "middle_region_gain": ("中段固定 VBS 分數增量", "mean"),
    "right_region_gain": ("右側固定 VBS 分數增量", "mean"),
}
METHODS = {
    "M0": "ABC-only", "M1": "Focused PO / MILP（視版本）",
    "M2": "M2", "M3": "M3", "M4": "M4", "M5": "Raw crossover",
    "M6": "Crossover + ABC", "M7": "Crossover + graft + ABC", "N": "Internal graft",
    "A-C": "ABC-only（Pool C）", "B": "Substitution", "C": "Substitution + ABC",
    "D-matched": "Feedback + ABC", "abc": "ABC-only",
    "greedy": "Single-pass", "coordinate": "Coordinate", "group": "Group",
    "group_abc": "Group + ABC", "slack": "Slack-driven",
}
V3_METHODS = {"M0": "ABC-only", "M1": "MILP extraction", "M2": "Area-flow recovery",
              "M3": "Multi-cone substitution", "M4": "Choice expansion"}
V5_METHODS = {"M1": "Focused PO control", "M2": "Timing-driven groups",
              "M3": "Sharing-driven groups", "M4": "Semantic word groups"}


class Unavailable(Exception):
    """A safely publishable artifact is absent or incomplete."""


class Reports:
    def __init__(self, source):
        self.source = source.resolve()
        self.files = {}
        self.used = {}
        self.hashes = {}

    def begin(self):
        self.used = {}

    def read(self, name, kind="json"):
        path = self.source / "out" / name
        if not path.resolve().is_relative_to(self.source / "out"):
            raise ValueError("Report must be inside the allowlisted output tree")
        stat = path.stat()
        stamp = (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns)
        cache_key = (name, kind)
        if cache_key not in self.files or self.files[cache_key][0] != stamp:
            raw = path.read_bytes()
            contents = raw.decode("utf-8")
            after = path.stat()
            if stamp != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
                raise Unavailable("report changed while being read")
            if kind == "csv":
                reader = csv.DictReader(io.StringIO(contents), strict=True)
                data = list(reader)
                if not data or any(None in row or None in row.values() for row in data):
                    raise Unavailable("CSV is empty or incomplete")
            elif kind in ("p1-jsonl", "independent-jsonl"):
                pools = ("P1",) if kind == "p1-jsonl" else ("P1", "P1-new")
                marker = re.compile(r'"pool"\s*:\s*"(?:' + "|".join(map(re.escape, pools)) + ')"')
                data = [json.loads(line) for line in contents.splitlines() if marker.search(line)]
                data = [row for row in data if row.get("pool") in pools]
            else:
                data = json.loads(contents)
            self.files[cache_key] = stamp, data
            self.hashes[name] = hashlib.sha256(raw).hexdigest()
        self.used[name] = stamp
        return self.files[cache_key][1]

    def checked(self):
        for name, stamp in self.used.items():
            stat = (self.source / "out" / name).stat()
            if stamp != (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns):
                raise Unavailable("report changed before export")

    def optional_csv(self, name):
        path = self.source / "out" / name
        if not path.is_file() or path.stat().st_size == 0:
            return []
        return self.read(name, "csv")

    def updated(self, reference):
        artifacts = [stamp[-1] for name, stamp in self.used.items() if name != reference]
        return datetime.fromtimestamp(max(artifacts or [self.used[reference][-1]]) / 1e9,
                                      timezone.utc).isoformat(timespec="seconds")


def number(value):
    if value is None or value == "":
        return None
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("non-finite metric")
    return result


def natural(value):
    parsed = number(value)
    if parsed is None or not parsed.is_integer() or parsed < 0:
        raise ValueError("expected a nonnegative integer")
    return int(parsed)


def front(points):
    xy = ((natural(p["level"]), natural(p["area"])) if isinstance(p, dict)
          else (natural(p[0]), natural(p[1])) for p in points)
    result = []
    for level, area in sorted(xy):
        if not result or area < result[-1][1]:
            result.append([level, area])
    return result


def incumbent(points, level):
    return next((area for delay, area in reversed(points) if delay <= level), None)


def fixed_score(points, reference, capped=True):
    totals = []
    for level, vbs in reference:
        area = incumbent(points, level)
        score = (100 * vbs // area if area else 100 if area == vbs == 0 else 0)
        totals.append(min(100, score) if capped else score)
    return sum(totals) / len(totals) if totals else None


def compare(base, final, reference, capped=True):
    base_score = fixed_score(base, reference, capped)
    final_score = fixed_score(final, reference, capped)
    gain = final_score - base_score if base_score is not None else None
    rates = []
    if base and final:
        for level in sorted({p[0] for p in base + final}):
            before, after = incumbent(base, level), incumbent(final, level)
            if before and after is not None:
                rates.append((before - after) / before)
    new = [p for p in final if incumbent(base, p[0]) is None or incumbent(base, p[0]) > p[1]]
    return {
        "base": base_score, "final": final_score, "gain": gain,
        "relative": gain / base_score if base_score else None,
        "base_level": base[0][0] if base else None, "final_level": final[0][0] if final else None,
        "level_gain": base[0][0] - final[0][0] if base and final else None,
        "base_area": base[-1][1] if base else None, "final_area": final[-1][1] if final else None,
        "area_gain": base[-1][1] - final[-1][1] if base and final else None,
        "same_level": max(rates) if rates else None,
        "new_points": len(new) if base and final else None,
        "timing_points": sum(incumbent(base, p[0]) is None for p in new) if base else None,
    }


def verify_score(points, reference, reported):
    if abs(fixed_score(points, reference, capped=False) - number(reported)) > EPS:
        raise ValueError("saved score disagrees with frontier and fixed reference")


def plots(report, case, series):
    return front(report["plots"][case][series]["front"])


def checked_cases(rows, expected):
    cases = [r["case"] for r in rows]
    if len(set(cases)) != len(cases) or set(cases) != set(expected):
        raise Unavailable("saved report does not contain the expected case set")


class Experiment:
    def __init__(self, spec, refs, planned=REF_SET, status="frozen", coverage="completed", capped=True):
        self.spec = spec
        self.refs = refs
        self.planned = sorted(planned)
        if not self.planned or len(set(self.planned)) != len(self.planned) or not all(
                c in refs and CASE.fullmatch(c) for c in self.planned):
            raise ValueError("invalid planned cases")
        self.status = status
        self.coverage = coverage
        self.capped = capped
        self.rows = {}
        self.details = {}
        self.baselines = {"base": spec["baseline"]}
        self.evidence = []
        self.trace = {}
        self.matrices = {}
        self.series = {"final": spec["label"]}
        self.rounds = []
        self.round_fronts = {}

    def add(self, case, base, final, runtime=None, method=None, status="verified",
            stats=None, alternatives=None, stages=None):
        if case not in self.planned or case in self.rows or not base or not final:
            raise ValueError("unexpected case, duplicate row or empty evaluated frontier")
        comparisons, series = {}, {"final": final}
        for key, points in {"base": base, **(alternatives or {})}.items():
            comparisons[key] = compare(points, final, self.refs[case], self.capped)
            series[key] = points
        series.update(stages or {})
        self.rows[case] = dict(case=case, runtime=number(runtime), method=method,
                               status=status, comparisons=comparisons,
                               stats={k: number(v) for k, v in (stats or {}).items()
                                      if k in STATS and number(v) is not None})
        self.details[case] = series

    def arm(self, case, key, label, control, base, final, runtime=None,
            budget=None, same_pool=None, extra=None, context=None):
        metrics = compare(base, final, self.refs[case], self.capped)
        self.evidence.append(dict(case=case, arm=key, label=label, control=control,
                                  budget=number(budget), same_pool=same_pool,
                                  gain=metrics["gain"], same_level=metrics["same_level"],
                                  runtime=number(runtime), extra=extra, context=context))


def v1(spec, reports, shared, refs):
    rows = reports.read("cross_aig/evaluated_summary.csv", "csv")
    checked_cases(rows, REF_SET)
    run = Experiment(spec, refs)
    for row in rows:
        case = row["case"]
        base = plots(shared, case, "Stage 2 Old")
        final = plots(shared, case, "Stage 3 V1")
        verify_score(base, refs[case], row["fixed_stage2"])
        verify_score(final, refs[case], row["fixed_stage3"])
        run.add(case, base, final, row["runtime"], "局部替換 + ABC",
                "budget" if row["timed_out"] == "True" else "verified", row)
    return run


def v2(spec, reports, shared, refs):
    source = {"selected": "cross_aig_v2_selected/comparison.csv",
              "ex255": "cross_aig_v2_ex255/summary.csv",
              "large-block": "cross_aig_v2_ex299_c_large_block/summary.csv"}[spec.get("study", "selected")]
    all_rows = reports.read(source, "csv")
    cases = sorted({r["case"] for r in all_rows})
    rows = [r for r in all_rows if r["pool"] == spec["arm"]]
    checked_cases(rows, cases)
    run = Experiment(spec, refs, cases, status="partial", coverage="subset")
    for row in rows:
        if row["status"] != "verified":
            continue
        case = row["case"]
        base = plots(shared, case, "Stage 2 Union")
        final = front(base + [[row["level"], row["area"]]])
        verify_score(base, refs[case], row["baseline_fixed_score"])
        verify_score(final, refs[case], row["fixed_score_with_baseline"])
        run.add(case, base, final, row["runtime_seconds"], "最小深度擷取", stats=row)
    return run


def v3_series(row):
    key = row["method"] + "/" + row["pool"]
    return key + (" refined" if row["variant"] == "refined" else "")


def v3(spec, reports, shared, refs):
    doc = reports.read("cross_aig_v3_report/dashboard.json")
    arm = spec["arm"]
    run = Experiment(spec, refs)
    rows = doc["union_benchmarks"] if arm == "V3 Union" else [
        row for row in doc["rows"] if v3_series(row) == arm]
    checked_cases(rows, REF_SET)
    if arm == "V3 Union":
        run.baselines["abc"] = "V3 ABC-only M0/B"
    for row in rows:
        case = row["case"]
        base = plots(shared, case, "Stage 2 Union")
        final = plots(doc, case, arm)
        verify_score(final, refs[case], row["fixed_score"])
        alternatives = {"abc": plots(doc, case, "M0/B")} if arm == "V3 Union" else {}
        run.add(case, base, final, row.get("search_seconds_total", row.get("runtime_seconds")),
                "多方法聯集" if arm == "V3 Union" else "ABC-only",
                "budget" if row.get("status") == "SearchTimeout" else "verified", row, alternatives)
    if arm == "V3 Union":
        controls = {r["case"]: r for r in doc["rows"] if v3_series(r) == "M0/B"}
        for row in doc["rows"]:
            case, key = row["case"], v3_series(row)
            control = controls[case]
            if row["budget_seconds"] != control["budget_seconds"]:
                continue
            base = run.details[case]["base"]
            final, abc = plots(doc, case, key), run.details[case]["abc"]
            extra = fixed_score(final, refs[case]) - fixed_score(abc, refs[case])
            run.arm(case, key, V3_METHODS[row["method"]], "M0/B", base, final,
                    row["runtime_seconds"], row["budget_seconds"], row["pool"] == "B", extra,
                    "搜尋時間，前處理另計")
    return run


def v4(spec, reports, shared, refs):
    publication = reports.read("cross_aig_v4/publication.json")
    doc = reports.read("cross_aig_v4/report.json")
    arm = spec["arm"]
    rows = [row for row in doc["rows"] if row["mode"] == arm]
    if (publication["stage"] != doc["stage"] or
            len(rows) != publication["campaign_cross_aig_coverage"]):
        raise Unavailable("V4 publication and report disagree")
    run = Experiment(spec, refs, status="frozen" if doc["stage"] == "finished" else "partial",
                     coverage="snapshot" if doc["stage"] != "finished" else "completed")
    run.baselines["abc"] = "V4 報告中的歷史 ABC-only A"
    for row in rows:
        case = row["case"]
        base = plots(shared, case, "Stage 2 Union")
        final = plots(doc, case, arm)
        verify_score(final, refs[case], row["fixed_score"])
        run.add(case, base, final, row["end_to_end_worker_seconds"], "D · Donor feedback + ABC",
                "verified", row, {"abc": plots(doc, case, "A")})
    control = {r["case"]: r for r in doc["rows"] if r["mode"] == "A-C"}
    budget = reports.read("cross_aig_v4/config.json")["comparison_seconds"]
    for row in doc["rows"]:
        key, case = row["mode"], row["case"]
        if key not in ("A-C", "B", "C", "D-matched") or case not in control or case not in run.rows:
            continue
        base = run.details[case]["base"]
        final, abc = plots(doc, case, key), plots(doc, case, "A-C")
        run.arm(case, key, METHODS[key], "A-C", base, final, row["search_charged_seconds"],
                budget, True, fixed_score(final, refs[case]) - fixed_score(abc, refs[case]),
                "同搜尋上限，前處理另計")
    return run


def v4_pilot(spec, reports, shared, refs):
    folder = "cross_aig_v4_r11_v5gpf2_pilot/"
    config = reports.read(folder + "config.json")
    study = reports.read(folder + "report.json")
    planned = config["requested_cases"]
    if study["scheduler"]["stage"] != "finished":
        raise Unavailable("R11 pilot is still publishing")
    run = Experiment(spec, refs, planned)
    run.series.update(control="R11 ABC-only A-C", union="R11 D ∪ ABC-only")
    modes = {mode: [row for row in study["rows"] if row["mode"] == mode] for mode in ("D", "A-C")}
    for rows in modes.values():
        checked_cases(rows, planned)
    control = {r["case"]: r for r in modes["A-C"]}
    for row in modes["D"]:
        case = row["case"]
        if row["search_status"] not in ("completed", "slice_budget"):
            continue
        curves = {key: front(study["frontiers"][case][key]) for key in ("r11", "D", "A-C", "combined")}
        base, final, abc = curves["r11"], curves["D"], curves["A-C"]
        verify_score(base, refs[case], row["baseline_fixed_vbs"])
        verify_score(final, refs[case], row["fixed_vbs"])
        verify_score(abc, refs[case], control[case]["fixed_vbs"])
        budget = config["search_seconds"]
        run.add(case, base, final, row["search_seconds"], "D · Donor feedback + ABC",
                "budget" if row["search_status"] == "slice_budget" else "verified", row,
                stages={"control": abc, "union": curves["combined"]})
        for key, record, points, label in (("D", row, final, "Donor feedback + ABC"),
                                           ("A-C", control[case], abc, METHODS["A-C"])):
            extra = fixed_score(points, refs[case]) - fixed_score(abc, refs[case])
            run.arm(case, key, label, "A-C", base, points, record["search_seconds"],
                    budget, True, extra, "同一 R11 pool 與搜尋上限")
    return run


def csv_fronts(rows, axes):
    points = defaultdict(list)
    for row in rows:
        points[tuple(row[key] for key in axes)].append(row)
    return {k: front(items) for k, items in points.items()}


def cliff(spec, reports, shared, refs):
    data = reports.read("cliff_repair/scores.csv", "csv")
    points = csv_fronts(reports.read("cliff_repair/frontiers.csv", "csv"), ["case", "method"])
    rows = [row for row in data if row["method"] == spec["arm"]]
    run = Experiment(spec, refs, [r["case"] for r in rows])
    for row in rows:
        case = row["case"]
        base = plots(shared, case, "Stage 2 Union")
        final = points[case, spec["arm"]]
        verify_score(final, refs[case], row["fixed_score"])
        run.add(case, base, final, method="凍結的 V4 D")
    return run


def json_coords(value):
    # The V5 CSV writer uses Python literals for tuples and dictionaries.
    return front(ast.literal_eval(value))


def focused(spec, reports, shared, refs):
    merged = reports.read("po_recombination/merged_frontiers.csv", "csv")
    points = csv_fronts(merged, ["case"])
    frozen = csv_fronts(reports.read("cliff_repair/frontiers.csv", "csv"), ["case", "method"])
    scores = {r["case"]: r for r in merged}
    run = Experiment(spec, refs, list(scores))
    run.baselines["stage2"] = "Stage 2 Union"
    run.series["focused"] = "Focused F 單獨前緣"
    for case, row in scores.items():
        base, final = frozen[case, "B"], points[case,]
        verify_score(base, refs[case], row["v4_score"])
        verify_score(final, refs[case], row["merged_score"])
        run.add(case, base, final, method="凍結 V4 ∪ Focused F",
                alternatives={"stage2": plots(shared, case, "Stage 2 Union")},
                stages={"focused": frozen[case, "F"]})
    rows = reports.read("po_recombination/group_recombination_results.csv", "csv")
    controls = {row["case"]: row for row in rows if row["mode"] == "abc"}
    for row in rows:
        case, key = row["case"], row["mode"]
        if case not in controls or controls[case]["budget_seconds"] != row["budget_seconds"]:
            continue
        base = plots(shared, case, "Stage 2 Union")
        final, abc = json_coords(row["coordinates"]), json_coords(controls[case]["coordinates"])
        run.arm(case, key, METHODS[key], "abc", base, final, row["runtime"],
                row["budget_seconds"], None,
                fixed_score(final, refs[case]) - fixed_score(abc, refs[case]), "共同 Stage 2 計分前緣")
    return run


TRACE_KINDS = {"word_raw": "Raw word crossover", "focused_raw": "Focused PO crossover",
               "internal": "Internal grafting", "abc": "ABC post-optimization",
               "po_global": "Global multi-donor PO extraction", "cut": "Local NPN cut rewriting",
               "area_flow": "Functional choice area flow", "saturation": "Bounded equality saturation"}
ABC_COMMANDS = {"balance; rewrite -z; balance", "dc2; balance; rewrite",
                "rewrite; refactor; resub; rewrite -z", "resub -K 6; refactor -z; balance",
                "rewrite", "rewrite -z"}
STRUCTURE = ("base_union", "retained_union", "donor_union", "final_union", "removed", "added",
             "preserved", "retained_donor_shared", "cross_parent_union_shared")


def add_profile(trace, root, profiles, matrices):
    base_id, donors = root.get("base"), root.get("donors", [])
    base = profiles.get(base_id, {})
    selection = root.get("output_sources", [])
    changed = set(root.get("changed", []))
    for out in trace["outputs"]:
        po = out["po"]
        donor_id = selection[po] if selection[po] != base_id else donors[0] if len(donors) == 1 else None
        for role, row in (("base", base.get(po)), ("donor", profiles.get(donor_id, {}).get(po))):
            if row is None:
                continue
            for src, dst in (("arrival", "level"), ("full_area", "cone"), ("exclusive_area", "exclusive"),
                             ("shared_area", "shared"), ("support_size", "support")):
                out[f"{role}_{dst}"] = natural(row[src])
        if po in changed:
            out["group"] = 1
    if not base:
        return
    # Base cone pair observations are shared across lineage records for the same parent.
    if base_id not in matrices:
        matrices[base_id] = [
            dict(a=po, b=natural(pair["po"]), shared=natural(pair["shared"]),
                 jaccard=number(pair["jaccard"]), joint=natural(pair["joint_area"]))
            for po, row in base.items() for pair in json.loads(row["po_pairs"])
        ]
    if matrices[base_id]:
        trace["matrix_key"] = base_id


def trace_record(point, events, sources, base, verified, profiles, matrices):
    chain = [point]
    seen = {point["id"]}
    parent = point.get("parent")
    while parent in events and parent not in seen:
        ancestor = events[parent]
        chain.append(ancestor)
        seen.add(parent)
        parent = ancestor.get("parent")
    chain.reverse()
    root = chain[0]
    base_id = root.get("base") or root.get("parent")
    donor_ids = root.get("donors", [])
    parents = {source: index for index, source in enumerate([base_id, *donor_ids]) if source}
    summary = [{**dict(role="base" if index == 0 else "donor", index=index),
                "point": sources.get(source)} for source, index in parents.items()]
    if summary and summary[0]["point"] is None and root.get("before"):
        summary[0]["point"] = [natural(x) for x in root["before"]]
    baseline_area = incumbent(base, point["level"])
    result = dict(
        target=point.get("target"),
        baseline_area=baseline_area,
        same_level=None if not baseline_area else (baseline_area - point["area"]) / baseline_area,
        verification="verified" if (point["level"], point["area"]) in verified else "runner",
        parents=summary,
        outputs=[dict(po=i, source=parents.get(source)) for i, source in enumerate(
            root.get("output_sources", []))],
        structure={k: natural(root["structure"][k]) for k in STRUCTURE if k in root.get("structure", {})},
        lineage=[dict(operator=TRACE_KINDS[p["kind"]], point=[p["level"], p["area"]],
                      commands=[cmd for cmd in p.get("commands", []) if cmd in ABC_COMMANDS],
                      runtime=number(p.get("abc_runtime_seconds")),
                      verification="verified" if (p["level"], p["area"]) in verified else "runner")
                 for p in chain],
    )
    add_profile(result, root, profiles, matrices)
    return result


def v5(spec, reports, shared, refs):
    smoke = spec["campaign"] == "smoke"
    folder = "cross_aig_v5/" + ("smoke/" if smoke else "")
    campaign = reports.read(folder + "campaign.json")
    cases = campaign["cases"]
    if "P1" not in campaign["pools"]:
        raise Unavailable("independent P1 was not part of the campaign")
    if not campaign["finished"]:
        return Experiment(spec, refs, cases, status="running", coverage="pending")
    # A matched-budget report is written after the freeze. The freeze contains private
    # filenames. Use its presence as a completion marker without reading its contents.
    try:
        report_rows = reports.read(folder + "matched_budget_results.csv", "csv")
    except FileNotFoundError:
        return Experiment(spec, refs, cases, status="partial", coverage="pending")
    stable_names = ("frontier_comparison.csv", "verified_aig_outputs.csv", "report.md")
    freeze = reports.source / "out" / folder / "search_freeze.json"
    if not freeze.is_file() or any((freeze.parent / name).stat().st_mtime_ns < freeze.stat().st_mtime_ns
                                   for name in ("matched_budget_results.csv", *stable_names)):
        raise Unavailable("V5 outputs do not belong to the most recent freeze")
    rows = [r for r in report_rows if r["pool"] == "P1" and r["method"] in
            {"M0", "M1", "M2", "M3", "M4", "M5", "M6", "M7", "N"}]
    arm = spec["arm"]
    selected = [r for r in rows if r["method"] == arm]
    done = {"completed", "budget_exhausted"}
    failed = bool(selected) and all(r["status"] not in done for r in selected)
    status = ("failed" if failed else "partial" if smoke or len(selected) < len(cases) or
              any(r["status"] not in done for r in selected) else "frozen")
    run = Experiment(spec, refs, cases, status=status)
    run.series.update(raw="V5 Raw crossover", internal="V5 含 internal grafting",
                      post="V5 ABC 後最佳化候選前緣")
    if arm != "M0":
        run.series["control"] = "V5 ABC-only M0"
    verified = defaultdict(set)
    for row in reports.read(folder + "verified_aig_outputs.csv", "csv"):
        if row["pool"] == "P1" and row["verified"] == "official_truth":
            verified[row["benchmark"], row["method"]].add((natural(row["level"]), natural(row["area"])))
    grouped = defaultdict(list)
    for row in reports.read(folder + "frontier_comparison.csv", "csv"):
        if row["pool"] == "P1" and row["stage"] in ("baseline", "raw", "internal", "final"):
            grouped[row["benchmark"], row["method"], row["stage"]].append(row)
    events = defaultdict(dict)
    for row in reports.read(folder + "crossover_trace.jsonl", "p1-jsonl"):
        if row.get("pool") == "P1" and row.get("kind") in TRACE_KINDS:
            events[row["benchmark"], row["method"]][row["id"]] = row
    profiles = defaultdict(lambda: defaultdict(dict))
    index_seconds = {}
    sources_by_case = defaultdict(dict)
    if not smoke:
        for row in reports.optional_csv(folder + "po_profiles.csv"):
            if row["pool"] == "P1":
                profiles[row["benchmark"]][row["source"]][natural(row["po"])] = row
        for row in reports.optional_csv(folder + "pareto_pool_profiles.csv"):
            if row["pool"] == "P1":
                index_seconds[row["benchmark"]] = row["shared_index_seconds"]
    for row in reports.read("cross_aig_v5/pool_manifest.csv", "csv"):
        if row["pool"] == "P1" and row["status"] == "verified":
            sources_by_case[row["benchmark"]][row["sha256"]] = [natural(row["level"]), natural(row["area"])]
    controls = {row["benchmark"]: row for row in rows if row["method"] == "M0" and row["status"] in done}
    for row in selected:
        if row["status"] not in done:
            continue
        case = row["benchmark"]
        base = json_coords(row["baseline_coordinates"])
        if base != plots(shared, case, "Stage 2 Union"):
            raise ValueError("P1 baseline differs from the independent Stage 2 Union")
        final = json_coords(row["final_coordinates"])
        raw, graft = json_coords(row["raw_coordinates"]), json_coords(row["graft_coordinates"])
        for key, coords in (("baseline", base), ("raw", raw), ("internal", graft), ("final", final)):
            if coords != front(grouped[case, arm, key]):
                raise ValueError("V5 arm frontier tables disagree")
        verify_score(base, refs[case], row["base_fixed_vbs"])
        verify_score(final, refs[case], row["final_fixed_vbs"])
        if any(tuple(p) not in verified[case, arm] for p in final if p not in base):
            raise Unavailable("P1 final frontier has not passed artifact verification")
        records = events[case, arm]
        sources = sources_by_case[case] | {p["id"]: [natural(p["level"]), natural(p["area"])]
                                          for p in grouped[case, arm, "baseline"]}
        post = [p for p in records.values() if p["kind"] == "abc"]
        stages = {"raw": raw, "internal": graft, "post": front(base + post)} if arm != "M0" else {}
        if arm != "M0" and case in controls:
            stages["control"] = json_coords(controls[case]["final_coordinates"])
        stats = ast.literal_eval(row["stats"])
        if case in index_seconds:
            stats["shared_index_seconds"] = index_seconds[case]
        run.add(case, base, final, row["runtime_seconds"], METHODS[arm],
                "budget" if row["status"] == "budget_exhausted" else "verified",
                stats, stages=stages)
        for key in ("final", "raw", "internal", "post"):
            if key not in run.details[case]:
                continue
            points = post if key == "post" else grouped[case, arm, key]
            for point in points:
                xy = [natural(point["level"]), natural(point["area"])]
                trace = records.get(point["id"])
                if not trace or xy in base or xy not in run.details[case][key]:
                    continue
                run.trace.setdefault(case, {})[f"{key}:{xy[0]}:{xy[1]}"] = trace_record(
                    trace, records, sources, base, verified[case, arm],
                    profiles[case], run.matrices.setdefault(case, {}))
    if arm != "M0":
        for row in rows:
            case, key = row["benchmark"], row["method"]
            if case not in run.rows or case not in controls or row["status"] not in done:
                continue
            control = controls[case]
            if row["budget_seconds"] != control["budget_seconds"]:
                continue
            base, final = json_coords(row["baseline_coordinates"]), json_coords(row["final_coordinates"])
            abc = json_coords(control["final_coordinates"])
            if base != run.details[case]["base"] or base != json_coords(control["baseline_coordinates"]):
                raise ValueError("V5 matched budget arms have different P1 baselines")
            verify_score(final, refs[case], row["final_fixed_vbs"])
            label = V5_METHODS.get(key) or METHODS[key]
            run.arm(case, key, label, "M0", base, final, row["runtime_seconds"],
                    row["budget_seconds"], True, fixed_score(final, refs[case]) - fixed_score(abc, refs[case]),
                    "計入前處理分攤")
            if key == arm:
                raw = json_coords(row["raw_coordinates"])
                graft = json_coords(row["graft_coordinates"])
                for stage, points, previous in (("raw", raw, base), ("graft", graft, raw),
                                                ("post", final, graft)):
                    run.arm(case, stage, {"raw": "Raw crossover 聯集", "graft": "加入 internal grafting",
                                         "post": "加入後最佳化 · 最終前緣"}[stage],
                        None, base, points, context="同一方法的累積前緣")
                    run.evidence[-1]["step_gain"] = fixed_score(points, refs[case]) - fixed_score(previous, refs[case])
    reports.checked()
    if any((freeze.parent / name).stat().st_mtime_ns < freeze.stat().st_mtime_ns
           for name in ("matched_budget_results.csv", *stable_names)):
        raise Unavailable("V5 is publishing a newer freeze")
    return run



def v6(spec, reports, shared, refs):
    """Export the completed independent search arms from frozen V6 reports."""
    pool, arm = spec["pool"], spec["arm"]
    if pool not in ("P1", "P1-new"):
        raise ValueError("V6 only publishes independent input pools")
    folder = "cross_aig_v6/"
    campaign = reports.read(folder + "campaign.json")
    if not campaign["finished"] or pool not in campaign["pools"] or arm not in campaign["methods"]:
        raise Unavailable("V6 campaign is not complete")
    bundle = ("matched_budget_results.csv", "frontier_comparison.csv", "verified_aig_outputs.csv",
              "crossover_trace.jsonl", "global_extraction_results.csv")
    freeze = reports.source / "out" / folder / "search_freeze.json"

    def ensure_frozen():
        if any((freeze.parent / name).stat().st_mtime_ns < freeze.stat().st_mtime_ns for name in bundle):
            raise Unavailable("V6 outputs do not belong to the most recent freeze")

    ensure_frozen()
    measured = [r for r in reports.read(folder + bundle[0], "csv")
                if r["pool"] == pool and r["provenance"] == "v6_measured"]
    selected = [r for r in measured if r["method"] == arm]
    planned = spec["cases"]
    checked_cases([{"case": r["benchmark"]} for r in selected], planned)
    run = Experiment(spec, refs, planned)
    stages = {"raw": ("raw_coordinates", "V6 完整 PO 重組"),
              "internal": ("graft_coordinates", "V6 累計局部改寫")}
    grouped, traces, proofs, verified, sources = (defaultdict(list), defaultdict(dict), defaultdict(list),
                                                  defaultdict(set), defaultdict(dict))
    key = lambda r: (r["batch"], r["benchmark"])
    for row in reports.read(folder + bundle[1], "csv"):
        if row["pool"] == pool and row["method"] == arm:
            grouped[(*key(row), row["stage"])].append(row)
    for row in reports.read(folder + bundle[2], "csv"):
        if row["pool"] == pool and row["method"] == arm and row["verified"] == "official_truth":
            verified[key(row)].add((natural(row["level"]), natural(row["area"])))
    for row in reports.read(folder + bundle[3], "independent-jsonl"):
        if row["pool"] != pool or row["method"] != arm or row["kind"] not in TRACE_KINDS:
            continue
        event = dict(row)
        parents = list(dict.fromkeys(event.get("output_sources", [])))
        if parents:
            event["donors"] = [p for p in parents if p != event.get("base")]
        traces[key(row)][row["id"]] = event
    for row in reports.read(folder + bundle[4], "csv"):
        if row["pool"] == pool and row["method"] == arm and row["search"] == "E1":
            proofs[key(row)].append(row)
    manifest = "cross_aig_v5/pool_manifest.csv" if pool == "P1" else folder + "p1_new_manifest.csv"
    for row in reports.read(manifest, "csv"):
        if row["pool"] == pool and row["status"] == "verified":
            sources[row["benchmark"]][row["sha256"]] = [natural(row["level"]), natural(row["area"])]

    control_arm = "T0" if arm.startswith("T") else "S4" if arm.startswith("S") else "B0"
    controls = {r["benchmark"]: r for r in measured if r["method"] == control_arm
                and r["status"] in ("completed", "budget_exhausted")}
    for row in selected:
        case = row["benchmark"]
        k = key(row)
        runtime, budget = number(row["runtime_seconds"]), number(row["budget_seconds"])
        if row["status"] not in ("completed", "budget_exhausted") or not 0 <= runtime <= budget:
            raise Unavailable("V6 arm is incomplete or exceeded its search budget")
        base, final = (json_coords(row[c]) for c in ("baseline_coordinates", "final_coordinates"))
        expected = plots(shared, case, "Stage 2 Union") if pool == "P1" else front(sources[case].values())
        if not expected or base != expected:
            raise ValueError("V6 independent baseline does not match its verified source")
        verify_score(base, refs[case], row["base_fixed_vbs"])
        verify_score(final, refs[case], row["final_fixed_vbs"])
        if any(tuple(p) not in verified[k] for p in final if p not in base):
            raise Unavailable("A new V6 final frontier point lacks verification")
        curves = {}
        previous = base
        for stage, (column, label) in stages.items():
            curve = json_coords(row[column])
            if curve != front(grouped[(*k, stage)]):
                raise ValueError("V6 stage frontier tables disagree")
            if curve != previous and curve != final:
                curves[stage] = curve
                run.series[stage] = label
            previous = curve
        for stage, pts in (("baseline", base), ("final", final)):
            if pts != front(grouped[(*k, stage)]):
                raise ValueError("V6 base/final frontier tables disagree")
        stats = ast.literal_eval(row["stats"])
        for name in ("delayed_hybrid_points", "exploration_lineage_points"):
            stats[name] = natural(row[name])
        if proofs[k]:
            stats["po_exact_targets"] = len(proofs[k])
            stats["po_proven_targets"] = sum(p["proven_optimal"] == "True" for p in proofs[k])
        control = controls.get(case)
        if arm != control_arm and control and number(control["budget_seconds"]) == budget:
            if json_coords(control["baseline_coordinates"]) != base:
                raise ValueError("Matched V6 ABC arm uses a different baseline")
            abc = json_coords(control["final_coordinates"])
            curves["control"] = abc
            control_name = f"V6 {control_arm} ABC-only"
            run.series["control"] = control_name
            run.arm(case, arm, spec["label"].split(" · ", 1)[-1], control_name, base, final,
                    runtime, budget, True, fixed_score(final, refs[case]) - fixed_score(abc, refs[case]),
                    "同池實測，計入輸入載入、索引與驗證")
        run.add(case, base, final, runtime, spec["label"],
                "budget" if row["status"] == "budget_exhausted" else "verified", stats, stages=curves)
        coordinates = sources[case] | {i: [natural(p["level"]), natural(p["area"])]
                                       for i, p in traces[k].items()}
        for stage, curve in (("final", final), *((n, curves[n]) for n in stages if n in curves)):
            for point in grouped[(*k, stage)]:
                xy = [natural(point["level"]), natural(point["area"])]
                event = traces[k].get(point["id"])
                if event and xy not in base and xy in curve:
                    run.trace.setdefault(case, {})[f"{stage}:{xy[0]}:{xy[1]}"] = trace_record(
                        event, traces[k], coordinates, base, verified[k], {}, {})
    reports.checked()
    ensure_frozen()
    return run


def optional_num(row, keys):
    return {key: number(row[key]) for key in keys if row.get(key) is not None}


def public_trace(data):
    """Project an explicitly approved, normalized report onto the numeric trace schema."""
    def point(value):
        return [natural(value[0]), natural(value[1])] if value is not None else None

    outputs = []
    for item in data.get("outputs", []):
        out = {k: natural(item[k]) for k in (
            "po", "source", "base_level", "donor_level", "hybrid_level", "group",
            "base_cone", "donor_cone", "base_exclusive", "donor_exclusive",
            "base_shared", "donor_shared", "base_support", "donor_support") if item.get(k) is not None}
        if "po" not in out:
            raise ValueError("PO index required")
        outputs.append(out)
    matrix = []
    for item in data.get("matrix", []):
        metrics = optional_num(item, ("shared", "jaccard", "joint", "group"))
        if not metrics or any(value < 0 for value in metrics.values()) or metrics.get("jaccard", 0) > 1:
            raise ValueError("invalid sharing matrix entry")
        matrix.append({"a": natural(item["a"]), "b": natural(item["b"]), **metrics})
    parents = [dict(role=p["role"], index=natural(p["index"]), point=point(p.get("point")))
               for p in data.get("parents", []) if p["role"] in ("base", "donor")]
    stages = []
    for item in data.get("lineage", []):
        if item["operator"] not in TRACE_KINDS:
            raise ValueError("unknown lineage operator")
        stages.append(dict(operator=TRACE_KINDS[item["operator"]], point=point(item.get("point")),
                           runtime=number(item.get("runtime")),
                           commands=[cmd for cmd in item.get("commands", []) if cmd in ABC_COMMANDS],
                           verification=item["verification"] if item.get("verification") in
                           ("verified", "runner") else None))
    return dict(**optional_num(data, ("target", "baseline_area", "same_level")),
                verification=data["verification"] if data.get("verification") in ("verified", "runner") else None,
                parents=parents, outputs=outputs, matrix=matrix,
                structure=optional_num(data.get("structure", {}), STRUCTURE), lineage=stages)


def production(spec, reports, shared, refs):
    """Reconstruct each frozen production round and publish only scores and coordinates."""
    release = spec["id"].removesuffix("-production")
    folder = f"{release.replace('-', '_')}_stage3_production/"
    start, alternatives = {
        "r18": ("p-start", {"r18": "r18 standalone", "p-base": "Historical Pareto Union"}),
        "r20": ("B2", {"r18": "r18 standalone", "r18-production": "r18 Production Final",
                       "B0": "r20 standalone（B0）", "B1": "r20 + 歷史 Stage 2（B1）"}),
        "r24": ("B4", {"B0": "r23 standalone（B0）", "B1": "r24 standalone（B1）", "B2": "r23 ∪ r24（B2）",
                       "B3": "所有 Stage 2（B3）", "r18-production": "r18 Production Final",
                       "r20-production": "r20 Production Final"}),
        "near-front": ("B2", {"B0": "Near-front standalone（B0）",
                              "B1": "Near-front ∪ 歷史 Stage 2（B1）"}),
    }[release]
    region_reporting = release in {"r24", "near-front"}
    right_enabled = release == "r20" or region_reporting
    manifest = reports.read(folder + "experiment_manifest.json")
    freeze = reports.read(folder + "search_freeze.json")
    if (manifest["search_frozen"] is not True or manifest["coverage"] != len(REF_SET) or
            manifest["search_freeze_sha256"] != reports.hashes[folder + "search_freeze.json"]):
        raise Unavailable("production run is not frozen")

    def sealed(name, kind="json", hashes=manifest["artifacts"]):
        report = reports.read(folder + name, kind)
        if hashes[name] != reports.hashes[folder + name]:
            raise ValueError("production artifact does not match its freeze")
        return report

    scores = sealed("benchmark_scores.csv", "csv")
    overall = {row["pool"]: row for row in sealed("overall_comparison.csv", "csv")}
    ledger = sealed("ledger.json", hashes=freeze["sha256"])
    selected = {}
    for series in (*alternatives, start, "production-final"):
        rows = [row for row in scores if row["pool"] == series]
        checked_cases(rows, REF_SET)
        selected[series] = {row["case"]: row for row in rows}
        for row in rows:
            verify_score(front(json.loads(row["coordinates"])), refs[row["case"]], row["fixed_vbs_score"])
    if set(ledger["cases"]) != set(REF_SET) or ledger.get("pending_wave"):
        raise Unavailable("production ledger is incomplete")
    count_rounds = natural(ledger["round"])
    waves = [[] for _ in range(count_rounds)]
    run = Experiment(spec, refs, REF_SET, capped=False)
    # Public schema keys are lowercase even when a report uses uppercase baselines.
    run.baselines.update({key.lower(): label for key, label in alternatives.items()})
    right = {}
    if right_enabled:
        rows = sealed("right_side_analysis.csv", "csv")
        checked_cases(rows, REF_SET)
        right = {row["case"]: row for row in rows}
    gains = defaultdict(lambda: defaultdict(float))
    if region_reporting:
        for row in sealed("score_loss_decomposition.csv", "csv"):
            case, region = row["case"], row["frontier_region"]
            if case not in REF_SET or region not in {"left", "middle", "right"}:
                raise ValueError("invalid production score region")
            gains[case][region] += number(row["weighted_gain"])
    for case in REF_SET:
        seed = front(json.loads(selected[start][case]["coordinates"]))
        report = selected["production-final"][case]
        final = front(json.loads(report["coordinates"]))
        previous, elapsed = seed, 0.0
        entry = ledger["cases"][case]
        rounds = [attempt for attempt in entry["history"] if attempt["outcome"] != "interrupted"]
        if not rounds or rounds[0]["round"] != 1 or len(rounds) != entry["rounds"]:
            raise Unavailable("case round history is incomplete")
        run.round_fronts[case] = []
        for attempt in rounds:
            index = natural(attempt["round"])
            name = f"cases/{case}/snapshots/round-{index:02d}.json"
            snapshot = sealed(name, hashes=freeze["sha256"])
            allowed = ("completed", "budget_exhausted", "hard_deadline", "memory_bounded", "global_cap") if right_enabled else (
                "completed", "budget_exhausted")
            if (not 0 < index < count_rounds or snapshot["case"] != case or snapshot["round"] != index or
                    snapshot["status"] != attempt["outcome"] or
                    snapshot["status"] not in allowed):
                raise ValueError("invalid production snapshot")
            raw = snapshot["frontier"]
            if any([p["level"], p["area"]] not in seed and
                   p.get("verified") != "official_truth" for p in raw):
                raise ValueError("unverified snapshot point")
            points = front(raw)
            if not points or front(points + previous) != points:
                raise ValueError("production snapshot regressed")
            metrics = compare(previous, points, refs[case], capped=False)
            total_time = number(snapshot["cumulative_seconds"])
            if total_time < elapsed:
                raise ValueError("production snapshot time regressed")
            waves[index].append(dict(case=case, score=metrics["final"], gain=metrics["gain"],
                                     added=metrics["new_points"], points=len(points), seconds=total_time - elapsed))
            run.round_fronts[case].append([index, points])
            previous, elapsed = points, total_time
        if previous != final or abs(elapsed - entry["used"]) > EPS:
            raise ValueError("last production snapshot disagrees with final report")
        stats = {
            "production_cliffs": report["repaired_cliffs"],
            "production_gaps": report["repaired_gap_deadlines"],
            "production_historical": report["historical_donor_points"],
        }
        if right_enabled:
            side = right[case]
            if (natural(side["lmax_before"]) != seed[-1][0] or natural(side["lmax_after"]) != final[-1][0]
                    or natural(side["minimum_area_before"]) != seed[-1][1]
                    or natural(side["minimum_area_after"]) != final[-1][1]):
                raise ValueError("right-side summary disagrees with frontier")
            stats.update(right_new_points=side["right_new_pareto_points"],
                         right_lmax_before=side["lmax_before"],right_lmax_after=side["lmax_after"],
                         right_max_level=side["maximum_explored_level"],right_worker_seconds=side["right_worker_seconds"],
                         right_fixed_gain=side["strict_right_case_score_gain"])
        if region_reporting:
            if abs(sum(gains[case].values()) -
                   (number(report["fixed_vbs_score"]) - number(selected[start][case]["fixed_vbs_score"]))) > EPS:
                raise ValueError("production region gains do not add to the case gain")
            stats.update(right_final_points=side["right_lane_final_points"],
                         right_dominated_retained=side["right_lane_dominated_retained"],
                         **{f"{region}_region_gain": gains[case][region] for region in ("left", "middle", "right")})
        run.add(case, seed, final, elapsed, "G1/G2 · T3 · ABC", stats=stats,
                alternatives={key.lower(): front(json.loads(selected[key][case]["coordinates"])) for key in alternatives})

    scores = {case: row["comparisons"]["base"]["base"] for case, row in run.rows.items()}
    cumulative = sum(scores.values()) / len(REF_SET)
    if abs(cumulative - number(overall[start]["fixed_vbs_score"])) > EPS:
        raise ValueError("production baseline score differs")
    run.rounds.append(dict(round=0, score=cumulative, gain=0, seconds=0, entries=[]))
    for index, entries in enumerate(waves[1:], 1):
        if not entries and right_enabled and index == count_rounds - 1:
            continue
        if not entries or len({row["case"] for row in entries}) != len(entries):
            raise ValueError("missing or duplicate round participants")
        for row in entries:
            scores[row["case"]] = row["score"]
        score = sum(scores.values()) / len(REF_SET)
        run.rounds.append(dict(round=index, score=score, gain=score - cumulative,
                               seconds=sum(row["seconds"] for row in entries), entries=entries))
        cumulative = score
    if abs(cumulative - number(overall["production-final"]["fixed_vbs_score"])) > EPS:
        raise ValueError("last production round score differs")
    return run


def public(spec, reports, shared, refs):
    doc = reports.read(f"public_step3/{spec['id']}.json")
    if (doc["track"] != "independent" or doc["publication"] != "approved" or doc["status"]
            not in ("frozen", "running", "partial", "failed")):
        raise ValueError("only approved independent snapshots may be exported")
    run = Experiment(spec, refs, doc["planned_cases"], status=doc["status"])
    for case, row in doc["cases"].items():
        if row["status"] not in ("verified", "budget", "failed", "running"):
            raise ValueError("unknown case status")
        if row["status"] in ("failed", "running"):
            if case not in run.planned:
                raise ValueError("unexpected case")
            run.rows[case] = dict(case=case, status=row["status"], comparisons={}, stats={})
            continue
        base, final = front(row["base"]), front(row["final"])
        stages = {k: front(v) for k, v in row.get("stages", {}).items()
                  if k in ("raw", "internal", "post")}
        run.series.update({k: {"raw": "Raw crossover", "internal": "Internal grafting",
                              "post": "ABC post-optimization"}[k] for k in stages})
        run.add(case, base, final, row.get("runtime"), spec["label"], row["status"], row.get("stats"), stages=stages)
        for key, records in row.get("traces", {}).items():
            if key not in run.details[case] or key == "base":
                continue
            for trace in records:
                level, area = map(natural, trace["point"])
                if [level, area] not in run.details[case][key]:
                    raise ValueError("trace does not match an exported frontier point")
                run.trace.setdefault(case, {})[f"{key}:{level}:{area}"] = public_trace(trace)
    return run


ADAPTERS = {"v1": v1, "v2": v2, "v3": v3, "v4": v4, "v4-pilot": v4_pilot, "cliff": cliff,
            "focused": focused, "v5": v5, "v6": v6, "production": production, "public": public}


def json_bytes(doc):
    return (json.dumps(doc, ensure_ascii=False, allow_nan=False, sort_keys=True,
                       separators=(",", ":")) + "\n").encode()


def write_atomic(target, contents):
    if target.is_file() and target.read_bytes() == contents:
        return
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".export-", delete=False) as stream:
        tmp = Path(stream.name)
        try:
            stream.write(contents)
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)
            os.fsync(stream.fileno())
            os.replace(tmp, target)
        finally:
            tmp.unlink(missing_ok=True)


def object_file(destination, group, contents):
    data = json_bytes(contents)
    key = hashlib.sha256(data).hexdigest()[:24]
    folder = destination / group
    folder.mkdir(exist_ok=True)
    write_atomic(folder / f"{key}.json", data)
    return f"{group}/{key}.json"


def rollups(run, categories):
    grouped = defaultdict(lambda: dict(n=0, base=0, final=0, runtime=0, timed=0))
    for case, row in run.rows.items():
        if "base" not in row["comparisons"]:
            continue
        bucket = grouped[categories[case]]
        bucket["n"] += 1
        for key in ("base", "final"):
            bucket[key] += row["comparisons"]["base"][key]
        if row["runtime"] is not None:
            bucket["runtime"] += row["runtime"]
            bucket["timed"] += 1
    return grouped


def catalog_categories(shared):
    categories = {row["case"]: row["category"] for row in shared["stage2_comparison"]["rows"]}
    site_cases = ROOT / "data/evo/cases.json"
    if site_cases.is_file():
        # Match the public CATS labels used in the other tabs.
        for row in json.loads(site_cases.read_bytes()):
            if row["case"] in categories and row.get("category"):
                categories[row["case"]] = row["category"]
    if set(categories) != set(REF_SET) or not all(
            re.fullmatch(r"[A-Za-z0-9 ()/-]{1,64}", value) for value in categories.values()):
        raise ValueError("invalid case categories")
    return categories


def history_leaderboard(source, experiments):
    """Show certified project snapshots alongside the five official leaders."""
    complete = []
    for exp in experiments:
        if (exp["version"], exp["status"], exp["coverage"], exp.get("score_mode")) != (
                "production", "frozen", "completed", "uncapped") or exp["evaluated"] != len(REF_SET):
            continue
        buckets = exp["rollups"].values()
        if sum(bucket["n"] for bucket in buckets) == len(REF_SET):
            complete.append((math.fsum(bucket["final"] for bucket in buckets) / len(REF_SET), exp))
    if not complete:
        return None
    with (source / "results/scores.csv").open(newline="", encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream, strict=True))
    if len(rows) != len(REF_SET) + 1 or {row["benchmark"] for row in rows[:-1]} != set(REF_SET):
        raise ValueError("Incomplete official score table")
    final = rows[-1]
    if final.pop("benchmark") != "FINAL_AVG":
        raise ValueError("Missing official final averages")
    scores = sorted(((number(value), key) for key, value in final.items()), reverse=True)[:5]
    if {key for _, key in scores} != set(OFFICIAL_TOP_FIVE):
        raise ValueError("The official top five differs from the published standings")
    result = [dict(id=key,label=OFFICIAL_TOP_FIVE[key],score=value,project=False)
              for value,key in scores]
    best, run = max(complete, key=lambda entry: (entry[0], entry[1]["updated"], entry[1]["id"]))
    result.append(dict(id=run["id"],label=run["label"],score=round(best,4),project=True))
    union = source / "out/near_front_union_evaluation"
    manifest = union / "experiment_manifest.json"
    if manifest.is_file():
        raw = (union / "overall_comparison.csv").read_bytes()
        if hashlib.sha256(raw).hexdigest() != json.loads(manifest.read_bytes())["artifacts"]["overall_comparison.csv"]:
            raise ValueError("Near-front union score table failed its certificate check")
        row, = (r for r in csv.DictReader(io.StringIO(raw.decode())) if r["pool"] == "near-front+r24-final")
        if natural(row["benchmarks"]) != len(REF_SET):
            raise ValueError("Incomplete Near-front union coverage")
        points = natural(row["pareto_points"])
        result.append(dict(id="near-front-merged-before-run",
                           label=f"Near-front 合併前緣（本輪搜尋前，{points} 點）",
                           score=round(number(row["fixed_vbs_score"]), 4), project=True))
    return sorted(result,key=lambda row:-row["score"])


def export(source, manifest, version=None, experiment=None, destination=None):
    config = json.loads(manifest.read_text(encoding="utf-8"))
    specs = config["experiments"]
    version_ids = {v["id"] for v in config["versions"]}
    ids = {s["id"] for s in specs}
    if (len(ids) != len(specs) or not all(KEY.fullmatch(i) for i in ids | version_ids) or
            config["default"] not in ids or any(s["version"] not in version_ids for s in specs)):
        raise ValueError("invalid experiment or version identifiers")
    selected = [s for s in specs if (not version or version == s["version"]) and
                (not experiment or experiment == s["id"])]
    if not selected:
        raise ValueError("no experiment matches the requested selector")
    reports = Reports(source)
    shared_name = "dashboard_stage2_comparison/viewer_data.json"
    destination = destination or DEST
    destination.mkdir(parents=True, exist_ok=True)
    # Lock only the export directory, so two exporters cannot race the index.
    lock = os.open(destination, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        index_path = destination / "index.json"
        old = json.loads(index_path.read_bytes()) if index_path.exists() else {}
        previous = {e["id"]: e for e in old.get("experiments", [])}
        for spec in selected:
            key = spec["id"]
            try:
                reports.begin()
                shared = reports.read(shared_name)
                refs = {c: plots(shared, c, "Official VBS") for c in REF_SET}
                categories = catalog_categories(shared)
                run = ADAPTERS[spec["adapter"]](spec, reports, shared, refs)
                reports.checked()
                updated = reports.updated(shared_name)
                # A restarted runner can expose a status file ahead of its next verified report.
                if not run.details and key in previous and previous[key]["evaluated"]:
                    raise Unavailable("no newer verified results; retaining the previous snapshot")
            except (AttributeError, FileNotFoundError, PermissionError, KeyError, TypeError, ValueError,
                    csv.Error, Unavailable) as err:
                print(f"{key}: 保留先前有效資料（{type(err).__name__}）")
                continue
            trace_files = {}
            for case, traces in run.trace.items():
                matrices = {key: object_file(destination, "matrices", values)
                            for key, values in run.matrices.get(case, {}).items() if values}
                for item in traces.values():
                    if "matrix_key" in item:
                        item["matrix_ref"] = matrices[item.pop("matrix_key")]
                trace_files[case] = object_file(destination, "traces", traces)
            details = {}
            for case, series in run.details.items():
                detail = {"case": case, "series": series, "trace": trace_files.get(case)}
                if case in run.round_fronts:
                    detail["rounds"] = run.round_fronts[case]
                details[case] = object_file(destination, "frontiers", detail)
            data = {"rows": list(run.rows.values()), "evidence": run.evidence, "details": details,
                    "planned_cases": run.planned}
            if run.rounds:
                data["rounds"] = run.rounds
            info = {k: spec[k] for k in ("id", "version", "label", "input", "detail")}
            if not run.capped:
                info["score_mode"] = "uncapped"
            previous[key] = {**info, "status": run.status, "coverage": run.coverage, "updated": updated,
                             "planned": len(run.planned), "evaluated": len(run.details),
                             "evaluated_cases": sorted(run.details), "rollups": rollups(run, categories),
                             "baselines": run.baselines, "series": run.series,
                             "summary": object_file(destination, "summaries", data)}
            print(f"{key}: {len(run.details)}/{len(run.planned)} · {run.status}")
        try:
            reports.begin()
            shared = reports.read(shared_name)
            refs = {c: plots(shared, c, "Official VBS") for c in REF_SET}
            if any(not pts for pts in refs.values()):
                raise ValueError("incomplete reference")
            category = catalog_categories(shared)
            reports.checked()
            catalog = object_file(destination, "references", {
                c: {"category": category[c], "official": refs[c],
                    "stage2": plots(shared, c, "Stage 2 Union")} for c in REF_SET})
        except (FileNotFoundError, PermissionError, KeyError, TypeError, ValueError, Unavailable) as err:
            catalog = old.get("catalog")
            if not catalog:
                raise ValueError("No valid shared Stage 2 and VBS reference catalog") from err
        index = {"schema": 1, "catalog": catalog, "reference_cases": len(REF_SET),
                 "default": config["default"] if config["default"] in previous else next(iter(previous),config["default"]),
                 "versions": config["versions"],
                 "experiments": [previous[s["id"]] for s in specs if s["id"] in previous],
                 "stats": STATS}
        try:
            standings = history_leaderboard(reports.source, index["experiments"])
            if standings:
                index["leaderboard"] = object_file(destination, "leaderboards", standings)
        except (OSError, ValueError, TypeError, KeyError, csv.Error) as error:
            if "leaderboard" in old:
                index["leaderboard"] = old["leaderboard"]
            print(f"leaderboard: 無法更新（{type(error).__name__}）")
        write_atomic(index_path, json_bytes(index))
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=ROOT.parent / "iwls2026-ls-contest")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).with_name("step3_experiments.json"))
    parser.add_argument("--version", help="refresh only this version, preserving the others")
    parser.add_argument("--experiment", help="refresh only this experiment, preserving the others")
    parser.add_argument("--destination", type=Path, help="write an independent monitor data bundle")
    args = parser.parse_args()
    if not args.source_root.is_dir():
        parser.error("source root is unavailable")
    export(args.source_root, args.manifest, args.version, args.experiment, args.destination)


if __name__ == "__main__":
    main()
