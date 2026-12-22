"""Check Stage 3 frontier math and integrity of the currently published snapshot."""
import csv
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from export_updated_vbs import score_joint_frontier

from export_step3 import DEST, REF_SET, Reports, Unavailable, compare, export, fixed_score, front, production, public_trace, v6


class MetricsTests(unittest.TestCase):
    def test_pruning_and_timing_coverage(self):
        base = [[4, 60], [8, 40]]
        final = front(base + [[2, 100], [4, 62], [6, 39], [8, 38], [11, 42]])
        self.assertEqual(final, [[2, 100], [4, 60], [6, 39], [8, 38]])
        metrics = compare(base, final, [[4, 60], [8, 40]])
        self.assertEqual(metrics["timing_points"], 1)
        self.assertEqual(metrics["new_points"], 3)
        self.assertAlmostEqual(metrics["same_level"], 0.35)
        self.assertEqual(metrics["area_gain"], 2)
        self.assertEqual(metrics["level_gain"], 2)

    def test_zero_and_fixed_score_cap(self):
        self.assertEqual(fixed_score([[3, 10]], [[2, 40], [4, 20]]), 50)
        self.assertEqual(fixed_score([[3, 10]], [[2, 40], [4, 20]], capped=False), 100)
        score = compare([[3, 0]], [[3, 0]], [[3, 0]])
        self.assertEqual(score["base"], 100)
        self.assertIsNone(score["same_level"])
        self.assertIsNone(compare([[4, 10]], [[4, 10]], [[3, 10]])["relative"])

    def test_joint_frontier_prunes_dominated_deadlines_from_either_source(self):
        def points(*pairs):
            return [{"level": level, "area": area} for level, area in pairs]

        official = {"ex200": points((4, 120), (6, 110), (9, 50))}
        entrants = {"official": official, "project": {"ex200": points((3, 200), (5, 90), (10, 70))}}
        mean, stats = score_joint_frontier(entrants, official)
        self.assertEqual(stats, {"added_levels": 2, "removed_levels": 1, "scoring_levels": 4})
        self.assertEqual(mean, {"official": 68.75, "project": 78.75})

    def test_trace_projection(self):
        item = {"point": [1, 8], "file": "/private/secret.aig", "node_ids": [204],
                "structure": {"final_union": 8, "nodes": [1, 2, 3]},
                "lineage": [{"operator": "abc", "point": [1, 8], "commands": ["write /private/aig"],
                             "verification": "verified"}]}
        trace = public_trace(item)
        self.assertEqual(trace["structure"], {"final_union": 8})
        self.assertEqual(trace["lineage"][0]["commands"], [])
        self.assertNotIn("private", str(trace))


class SnapshotTests(unittest.TestCase):
    def test_r24_imports_frozen_rounds_and_projects_public_fields(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            output = root / "out" / "r24_stage3_production"
            output.mkdir(parents=True)
            frozen, artifacts = {}, {}

            def json_file(name, body):
                path = output / name
                path.parent.mkdir(parents=True, exist_ok=True)
                data = json.dumps(body).encode()
                path.write_bytes(data)
                return hashlib.sha256(data).hexdigest()

            def csv_file(name, rows):
                path = output / name
                with path.open("w", newline="") as stream:
                    writer = csv.DictWriter(stream, list(rows[0]))
                    writer.writeheader()
                    writer.writerows(rows)
                artifacts[name] = hashlib.sha256(path.read_bytes()).hexdigest()

            pools = ("B0", "B1", "B2", "B3", "B4", "r18-production", "r20-production")
            scores = [
                dict(case=case, pool=key, coordinates="[[4,50]]", fixed_vbs_score=80,
                     repaired_cliffs=0, repaired_gap_deadlines=0, historical_donor_points=0)
                for case in REF_SET for key in pools
            ]
            for case in REF_SET:
                scores.append(dict(case=case,pool="production-final",coordinates="[[4,40]]",fixed_vbs_score=100,
                                   repaired_cliffs=0,repaired_gap_deadlines=0,historical_donor_points=1))
                name = f"cases/{case}/snapshots/round-01.json"
                frozen[name] = json_file(name, dict(case=case,round=1,status="completed",cumulative_seconds=7,
                    frontier=[dict(level=4,area=40,verified="official_truth",file="/private/secret.aig")]))
            frozen["ledger.json"] = json_file("ledger.json", dict(round=2,cases={
                case: dict(used=7,rounds=1,history=[dict(round=1,outcome="completed")]) for case in REF_SET
            }))
            csv_file("benchmark_scores.csv", scores)
            csv_file("overall_comparison.csv", [dict(pool="B4",fixed_vbs_score=80),
                                                dict(pool="production-final",fixed_vbs_score=100)])
            csv_file("right_side_analysis.csv", [
                dict(case=case,lmax_before=4,lmax_after=4,minimum_area_before=50,minimum_area_after=40,
                     right_new_pareto_points=0,maximum_explored_level=6,right_worker_seconds=2,
                     strict_right_case_score_gain=0,right_lane_final_points=1,right_lane_dominated_retained=1)
                for case in REF_SET
            ])
            csv_file("score_loss_decomposition.csv", [
                dict(case=case,frontier_region="left",weighted_gain=20) for case in REF_SET
            ])
            seal = json_file("search_freeze.json", {"sha256": frozen})
            spec = dict(id="r24-production", baseline="B4", label="Public fixture")
            reference = {case: [[4,40]] for case in REF_SET}
            json_file("experiment_manifest.json", dict(search_frozen=False,coverage=100,
                      search_freeze_sha256=seal,artifacts=artifacts))
            with self.assertRaises(Unavailable):
                production(spec,Reports(root),{},reference)
            json_file("experiment_manifest.json", dict(search_frozen=True,coverage=100,
                      search_freeze_sha256=seal,artifacts=artifacts))
            run = production(spec,Reports(root),{},reference)
            self.assertEqual(len(run.rows),100)
            self.assertEqual(run.rounds[-1]["score"],100)
            self.assertEqual(run.rounds[-1]["seconds"],700)
            self.assertEqual(run.round_fronts["ex255"],[[1,[[4,40]]]])
            self.assertEqual(run.details["ex255"]["b3"],[[4,50]])
            self.assertEqual(run.rows["ex255"]["stats"]["left_region_gain"],20)
            self.assertNotIn("/private/", str(run.details) + str(run.round_fronts))
            (output/"cases/ex255/snapshots/round-01.json").write_text("{}")
            with self.assertRaisesRegex(ValueError,"does not match its freeze"):
                production(spec,Reports(root),{},reference)

    def test_manifest_extension_and_atomic_retry(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            reference_dir = root / "out" / "dashboard_stage2_comparison"
            public_dir = root / "out" / "public_step3"
            reference_dir.mkdir(parents=True)
            public_dir.mkdir()
            shared = {"plots": {c: {"Official VBS": {"front": [[4, 40]]},
                                    "Stage 2 Union": {"front": [[4, 50]]}} for c in REF_SET},
                      "stage2_comparison": {"rows": [{"case": c, "category": "Fixture"} for c in REF_SET]}}
            (reference_dir / "viewer_data.json").write_text(json.dumps(shared))
            manifest = root / "manifest.json"
            manifest.write_text(json.dumps({
                "default": "v6-fixture",
                "versions": [{"id": "v6", "name": "V6", "description": "Fixture"}],
                "experiments": [{"id": "v6-fixture", "version": "v6", "adapter": "public",
                                 "label": "Fixture", "input": "Public fixture", "baseline": "Baseline",
                                 "detail": "Fixture"}],
            }))
            source = public_dir / "v6-fixture.json"
            source.write_text(json.dumps({
                "track": "independent", "publication": "approved", "status": "partial",
                "planned_cases": ["ex200", "ex201"],
                "cases": {"ex200": {"status": "verified", "base": [[4, 50]], "final": [[4, 45]]},
                          "ex201": {"status": "running"}},
            }))
            with patch("export_step3.DEST", root / "public"), patch("builtins.print"):
                export(root, manifest)
                index = root / "public" / "index.json"
                first = index.read_bytes()
                self.assertEqual(json.loads(first)["experiments"][0]["evaluated"], 1)
                export(root, manifest, experiment="v6-fixture")
                self.assertEqual(first, index.read_bytes())
                source.write_text('{"status":')
                export(root, manifest)
                self.assertEqual(first, index.read_bytes())
                source.write_text(json.dumps({"track": "reproduction", "publication": "approved"}))
                export(root, manifest)
                self.assertEqual(first, index.read_bytes())

    def test_v6_reads_only_independent_trace_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            out = root / "out"
            out.mkdir()
            trace = out / "trace.jsonl"
            trace.write_text("\n".join(json.dumps({"pool": pool, "value": i})
                                       for i, pool in enumerate(("P1", "P1-new", "P2", "P3"))))
            reports = Reports(root)
            self.assertEqual([row["value"] for row in reports.read("trace.jsonl", "independent-jsonl")],
                             [0, 1])
            self.assertEqual([row["value"] for row in reports.read("trace.jsonl", "p1-jsonl")], [0])
            with self.assertRaisesRegex(ValueError, "independent"):
                v6({"pool": "P2", "arm": "E"}, reports, {}, {})

    def test_schema_and_referenced_objects(self):
        try:
            from jsonschema import Draft7Validator
        except ImportError:
            self.skipTest("install jsonschema to run machine schema validation")
        schema = json.loads(Path(__file__).with_name("step3.schema.json").read_text())
        Draft7Validator.check_schema(schema)
        validated = {}

        def load(name, kind):
            if name in validated:
                return validated[name]
            raw = (DEST / name).read_bytes()
            if name != "index.json":
                self.assertEqual(Path(name).stem, hashlib.sha256(raw).hexdigest()[:24])
            data = json.loads(raw)
            validator = Draft7Validator({"$ref": f"#/definitions/{kind}", "definitions": schema["definitions"]})
            validator.validate(data)
            self.assertNotRegex(raw.decode(), r'\.aig\b|/home/|/mnt/|[a-f0-9]{64}|"(P2|P3)"')
            validated[name] = data
            return data

        index = load("index.json", "index")
        catalog = load(index["catalog"], "catalog")
        self.assertEqual(index["reference_cases"], len(catalog))
        for exp in index["experiments"]:
            data = load(exp["summary"], "summary")
            self.assertEqual(exp["planned"], len(data["planned_cases"]))
            self.assertEqual(exp["evaluated"], len(data["details"]))
            self.assertEqual(exp["evaluated_cases"], sorted(data["details"]))
            self.assertEqual(sum(c["n"] for c in exp["rollups"].values()), exp["evaluated"])
            rows = {r["case"]: r for r in data["rows"]}
            self.assertEqual(set(rows), set(rows).intersection(data["planned_cases"]))
            carried_scores = {case: r["comparisons"]["base"]["base"] for case, r in rows.items()} if data.get("rounds") else {}
            participation = {}
            for wave_number, wave in enumerate(data.get("rounds", [])):
                self.assertEqual(wave_number, wave["round"])
                participation[wave_number] = {entry["case"]: entry for entry in wave["entries"]}
                self.assertEqual(len(participation[wave_number]), len(wave["entries"]))
                for case, entry in participation[wave_number].items():
                    self.assertAlmostEqual(entry["score"] - carried_scores[case], entry["gain"])
                    carried_scores[case] = entry["score"]
                self.assertAlmostEqual(sum(carried_scores.values()) / len(REF_SET), wave["score"])
                self.assertAlmostEqual(sum(e["seconds"] for e in wave["entries"]), wave["seconds"])
            for case, name in data["details"].items():
                detail = load(name, "frontier")
                self.assertEqual(case, detail["case"])
                for points in detail["series"].values():
                    self.assertEqual(front(points), points)
                for key, metrics in rows[case]["comparisons"].items():
                    self.assertEqual(compare(detail["series"][key], detail["series"]["final"], catalog[case]["official"],
                                             capped=exp.get("score_mode") != "uncapped"), metrics)
                if participation:
                    self.assertEqual([n for n, _ in detail["rounds"]],
                                     [n for n, entries in participation.items() if case in entries])
                    previous = detail["series"]["base"]
                    for wave_number, points in detail["rounds"]:
                        self.assertEqual(front(points + previous), points)
                        metrics = compare(previous, points, catalog[case]["official"], capped=False)
                        entry = participation[wave_number][case]
                        self.assertAlmostEqual(metrics["final"], entry["score"])
                        self.assertEqual(metrics["new_points"], entry["added"])
                        previous = points
                    self.assertEqual(previous, detail["series"]["final"])
                if detail["trace"]:
                    for key, trace in load(detail["trace"], "traces").items():
                        series, level, area = key.split(":")
                        self.assertIn([int(level), int(area)], detail["series"][series])
                        if trace.get("matrix_ref"):
                            load(trace["matrix_ref"], "matrix")
        self.assertGreater(len(validated), len(index["experiments"]))


if __name__ == "__main__":
    unittest.main()
