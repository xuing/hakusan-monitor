import itertools
import unittest
from datetime import datetime, timedelta, timezone

from backend import analytics as an
from backend.store import JOB_COLUMNS

UTC = timezone.utc


def ts(y, m, d, h=0, mi=0):
    return int(datetime(y, m, d, h, mi, tzinfo=UTC).timestamp())


NOW = ts(2026, 10, 5, 12)          # a Monday, noon
_ids = itertools.count(1)


def job(**kw):
    d = dict(id=next(_ids), array_id=None, user="u1", partition="GPU-1",
             submit=NOW - 86400, eligible=None, start=None, end=None, elapsed=0,
             timelimit=60, state="COMPLETED", nodes=1, cpus=8, gpus=1, gpu_type="nvidia_a40",
             mem_mb=65536, interactive=0, job_key=None)
    d.update(kw)
    if d["array_id"] is None:
        d["array_id"] = d["id"]
    if d["start"] is not None and d["end"] is None and d["state"] not in an.ACTIVE:
        d["end"] = d["start"] + d["elapsed"]
    return tuple(d[k] for k in JOB_COLUMNS)


def ran(user, submit, wait=0, elapsed=3600, **kw):
    """A finished job that waited `wait` seconds and ran `elapsed` seconds."""
    return job(user=user, submit=submit, start=submit + wait, elapsed=elapsed, **kw)


CTX = {
    "now": NOW, "tz": UTC, "window_days": 90,
    "part_pool": {"GPU-1": "a40", "GPU-1A": "a100", "DEF": "cpu"},
    "pools": [
        {"id": "a40", "kind": "gpu", "label": "A40", "units": 4, "nodes": 2, "down": 0},
        {"id": "a100", "kind": "gpu", "label": "A100", "units": 2, "nodes": 1, "down": 0},
        {"id": "cpu", "kind": "cpu", "label": "cpu", "units": 100, "nodes": 1, "down": 0},
    ],
    "caps": {"GPU-1": {"wall_min": 10080, "max_units": 1, "max_cores": 26}},
    "interactive_cap": {"GPU-1": 720},
    "priority": {"type": "priority/multifactor", "weights": {"FairShare": 10000}},
}


def run(rows, free_rows=(), **over):
    col = {k: i for i, k in enumerate(JOB_COLUMNS)}
    arrays = {r[col["array_id"]] for r in rows if r[col["array_id"]] != r[col["id"]]}   # as store.iter_job_history
    history = [(r[col["user"]], r[col["partition"]], r[col["submit"]], r[col["start"]],
                r[col["end"]], r[col["cpus"]], r[col["gpus"]], r[col["eligible"]], r[col["state"]],
                r[col["array_id"]] if r[col["array_id"]] in arrays else None, r[col["id"]]) for r in rows]
    ctx = {**CTX, **over}
    ctx.setdefault("history_since", min(r[col["submit"]] for r in rows))
    return an.compute(rows, history, list(free_rows), ctx)


class WeightingTests(unittest.TestCase):
    def test_one_users_many_equal_jobs_do_not_move_a_median_on_the_boundary(self):
        # three users at 60 s, three at 3600 s: the lower median is 60 s however many jobs one of them has
        few = [("q1", 60), ("q2", 60), ("q3", 60), ("s1", 3600), ("s2", 3600), ("s3", 3600)]
        self.assertEqual(an.weighted_quantile(few, 0.5), 60)
        self.assertEqual(an.weighted_quantile([("q1", 60)] * 100000 + few[1:], 0.5), 60)

    def test_a_median_just_short_of_the_boundary_stays_short(self):
        # a: 20000 of 40001 jobs at 0; b: 20002 of 40003. Together 6e-10 under half of the two users: the median is 1
        items = [("a", 0)] * 20000 + [("a", 1)] * 20001 + [("b", 0)] * 20002 + [("b", 1)] * 20001
        self.assertEqual(an.weighted_quantile(items, 0.5), 1)

    def test_each_user_weighs_the_same_in_waits(self):
        t = NOW - 5 * 86400
        rows = [ran("heavy", t + i, wait=7200) for i in range(10)]
        rows += [ran("a", t), ran("b", t)]
        gpu = run(rows)["gpu"]
        self.assertAlmostEqual(gpu["waits"]["start_1m"], 2 / 3, places=3)
        [part] = gpu["waits"]["partitions"]
        self.assertEqual(part["users"], 3)
        self.assertEqual(part["jobs"], 12)
        self.assertEqual([round(b, 3) for b in part["buckets"]], [0.667, 0.0, 0.333, 0.0, 0.0])
        self.assertEqual(part["p50"], 0)
        self.assertEqual(part["p90"], 7200)

    def test_array_wait_starts_from_its_first_running_task(self):
        t = NOW - 86400
        rows = [job(id=900, user="x", submit=t, state="PENDING"),
                job(id=901, array_id=900, user="x", submit=t, start=t + 30, elapsed=60)]
        gpu = run(rows)["gpu"]
        self.assertEqual(gpu["submissions"], 1)
        self.assertEqual(gpu["waits"]["start_1m"], 1.0)

    def test_partition_rows_need_three_users(self):
        t = NOW - 86400
        rows = [ran(u, t, partition="GPU-1A") for u in ("a", "b")]
        rows += [ran(u, t) for u in ("a", "b", "c")]
        names = [p["name"] for p in run(rows)["gpu"]["waits"]["partitions"]]
        self.assertEqual(names, ["GPU-1"])

    def test_submit_rhythm_counts_people_not_jobs(self):
        monday10 = ts(2026, 9, 28, 10)
        rows = [job(user="heavy", submit=monday10 + i) for i in range(100)]
        rows.append(job(user="a", submit=monday10 + 5))
        sub = run(rows)["gpu"]["submit"]
        mondays = sum(1 for i in range(91) if (datetime.fromtimestamp(NOW, UTC) - timedelta(days=90)
                                               + timedelta(days=i)).weekday() == 0)
        self.assertAlmostEqual(sub["cells"][0][10], round(2 / mondays, 2))
        self.assertEqual(sub["cells"][0][11], 0)


class RequestTests(unittest.TestCase):
    def test_limits_ratio_and_partition_max(self):
        t = NOW - 86400
        rows = [ran("a", t, elapsed=3600, timelimit=10080),       # 0.6% of a 7-day cap
                ran("b", t, elapsed=3600, timelimit=60, state="TIMEOUT")]
        lim = run(rows)["gpu"]["limits"]
        self.assertEqual(lim["users"], 2)
        self.assertEqual(lim["bins"][0], 0.5)
        self.assertEqual(lim["bins"][6], 0.5)
        self.assertEqual(lim["at_max"], 0.5)
        self.assertAlmostEqual(lim["median"], round(3600 / (10080 * 60), 4))
        self.assertEqual([x["minutes"] for x in lim["top"]], [10080, 60])

    def test_limit_vs_start_hides_thin_buckets(self):
        t = NOW - 86400
        rows = [ran(f"u{i}", t, wait=0, timelimit=30) for i in range(5)]
        rows += [ran(f"v{i}", t, wait=7200, timelimit=10000) for i in range(5)]
        rows += [ran("w", t, timelimit=2000)]
        [pool] = run(rows)["gpu"]["limit_start"]["pools"]
        self.assertEqual(pool["share"], [1.0, None, None, None, 0.0])
        self.assertEqual(pool["users"], [5, 0, 0, 1, 5])

    def test_interactive_endings_and_hours(self):
        t = NOW - 86400
        rows = [ran("a", t, elapsed=720 * 60, state="TIMEOUT", interactive=1),
                ran("b", t, elapsed=600, state="FAILED", interactive=1),      # shell exited non-zero
                ran("c", t, elapsed=7200)]
        [pool] = run(rows)["gpu"]["interactive"]["pools"]
        self.assertEqual(pool["end"], [0.5, 0.5, 0.0])
        self.assertAlmostEqual(pool["end_hours"][0], 720 / 730, places=3)
        self.assertEqual(pool["cap_min"], 720)
        self.assertAlmostEqual(pool["share_submit"], 2 / 3, places=3)

    def test_gpu_shape_per_unit(self):
        t = NOW - 86400
        rows = [ran("a", t, gpus=2, cpus=52, mem_mb=2 * 131072), ran("b", t, gpus=1, cpus=8)]
        [shape] = run(rows)["gpu"]["shapes"]["pools"]
        self.assertEqual(shape["buckets"], [0.5, 0.5, 0.0])
        self.assertEqual(shape["cpus_per_unit"][1], 26.0)


class HistoryTests(unittest.TestCase):
    def test_weekly_util_splits_a_job_across_weeks(self):
        sunday_noon = ts(2026, 10, 4, 12)
        rows = [job(user="a", submit=sunday_noon, start=sunday_noon, end=NOW,
                    elapsed=NOW - sunday_noon, state="RUNNING")]
        pools = [{"id": "a40", "kind": "gpu", "label": "A40", "units": 1, "nodes": 1, "down": 0}]
        weekly = run(rows, pools=pools)["gpu"]["weekly"]
        self.assertEqual(len(weekly["starts"]), 2)
        self.assertTrue(weekly["partial"])
        self.assertAlmostEqual(weekly["util"]["a40"][0], round(12 / 168, 4))
        self.assertEqual(weekly["util"]["a40"][1], 1.0)
        self.assertEqual(weekly["util13"]["pools"]["a40"], round(12 / 168, 4))

    def test_new_columns_do_not_change_the_week_grid(self):
        rows = [ran("a", ts(2026, 9, 28), wait=3600)]
        weekly = run(rows)["gpu"]["weekly"]
        self.assertEqual(weekly["starts"], [ts(2026, 9, 28), ts(2026, 10, 5)])      # the first job's week, the running week
        for series in (weekly["queue"]["waiting"]["a40"], weekly["queue"]["waiting_all"],
                       weekly["queue"]["wait_p50"]["a40"], weekly["queue"]["long_share"]["a40"]):
            self.assertEqual(len(series), 2)
        self.assertEqual(weekly["queue"]["long_run"], 3 * 86400)

    def test_days_without_any_start_are_outages(self):
        rows = [ran("a", ts(2026, 9, 1, 9)), ran("a", ts(2026, 9, 4, 9))]
        rows += [ran("a", NOW - 3600)]
        out = run(rows)
        self.assertIn(["2026-09-02", "2026-09-03"], out["outages"])

    def test_new_users_by_first_month(self):
        rows = [ran("a", ts(2026, 8, 10)), ran("a", ts(2026, 9, 10)), ran("b", ts(2026, 9, 12))]
        self.assertEqual(run(rows)["gpu"]["weekly"]["new_users"],
                         [{"month": "2026-08", "users": 1}, {"month": "2026-09", "users": 1}])


class SharesTests(unittest.TestCase):
    def test_free_hours_split_weekday_and_weekend(self):
        rows = [ran("a", NOW - 3600)]
        free = [(ts(2026, 9, 28, 5), "a40", 30, 15), (ts(2026, 10, 3, 5), "a40", 30, 30)]
        a40 = run(rows, free)["gpu"]["free"]["pools"][0]
        self.assertEqual(a40["weekday"][5], 0.5)
        self.assertEqual(a40["weekend"][5], 1.0)
        self.assertIsNone(a40["weekday"][6])
        self.assertEqual(a40["mean"], 0.75)

    def test_concentration_groups(self):
        t = NOW - 86400
        rows = [ran("a", t, elapsed=50 * 3600), ran("b", t, elapsed=30 * 3600),
                ran("c", t, elapsed=20 * 3600)]
        conc = run(rows)["gpu"]["concentration"]
        self.assertEqual(conc["users"], 3)
        self.assertEqual(conc["half"], 1)
        self.assertEqual(conc["groups"], [{"from": 1, "to": 1, "share": 0.5},
                                          {"from": 2, "to": 3, "share": 0.5}])

    def test_earlier_runs_count_toward_resource_hours(self):
        t = NOW - 86400
        rows = [ran("a", t, elapsed=3600)]
        attempts = [("a", "GPU-1", t - 7200, t - 3600, 8, 2)]          # 1 h on 2 GPUs before a requeue
        col = {k: i for i, k in enumerate(JOB_COLUMNS)}
        history = [(r[col["user"]], r[col["partition"]], r[col["submit"]], r[col["start"]],
                    r[col["end"]], r[col["cpus"]], r[col["gpus"]], r[col["eligible"]], r[col["state"]],
                    None, r[col["id"]]) for r in rows]
        out = an.compute(rows, history, [], {**CTX, "history_since": t - 7200}, attempts)
        self.assertEqual(out["gpu"]["concentration"]["unit_hours"], 3)
        self.assertEqual(out["gpu"]["waits"]["partitions"], [])       # still one job, one user

    def test_cpu_view_counts_core_hours(self):
        t = NOW - 86400
        rows = [ran("a", t, partition="DEF", cpus=64, gpus=0), ran("b", t)]
        out = run(rows)
        self.assertEqual(out["cpu"]["concentration"]["unit_hours"], 64)
        self.assertEqual(out["gpu"]["concentration"]["unit_hours"], 1)
        self.assertEqual(out["cpu"]["users"], 1)

    def test_outcomes_and_fast_failures(self):
        t = NOW - 86400
        rows = [ran("a", t, elapsed=20, state="FAILED"), ran("b", t, elapsed=7200)]
        [pool] = run(rows)["gpu"]["outcomes"]["pools"]
        self.assertEqual(pool["states"], [0.5, 0.5, 0.0, 0.0, 0.0])
        self.assertEqual(pool["fail_fast"], 0.5)


class ContextTests(unittest.TestCase):
    def test_context_from_snapshot(self):
        snap = {"part_pool": {"GPU-1": "a40"},
                "pools": [{"id": "a40", "kind": "gpu", "nodes": 20, "partitions": ["GPU-1"],
                           "gpu": {"label": "A40", "total": 40, "down": 1}, "cores": {"total": 1040}},
                          {"id": "cpu", "kind": "cpu", "nodes": 124, "down_nodes": 2,
                           "cores": {"total": 31744}}],
                "policy": {"partition_caps": {"GPU-1": {"wall": "7d", "maxGpus": 1, "maxCores": 26},
                                              "TINY": {"wall": "30m", "maxCores": 16}},
                           "lua": {"partitions": {"GPU-1": {"interactive_time_min": 720}}}}}
        ctx = an.context_from_snapshot(snap, {}, NOW, UTC)
        self.assertEqual(ctx["caps"]["GPU-1"]["wall_min"], 10080)
        self.assertEqual(ctx["caps"]["TINY"]["wall_min"], 30)
        self.assertEqual(ctx["interactive_cap"], {"GPU-1": 720})
        self.assertEqual([(p["id"], p["units"], p["down"]) for p in ctx["pools"]],
                         [("a40", 40, 1), ("cpu", 31744, 2)])
        self.assertIsNone(an.wall_minutes("bogus"))


WEEK = ts(2026, 9, 28)             # Monday of the last full week before NOW
H = 3600


def queue(rows, kind="gpu", **over):
    return run(rows, **over)[kind]["weekly"]["queue"]


class QueueTrendTests(unittest.TestCase):
    """The weekly queue series: [the week of 09-28, the running week of 10-05 (12 h so far)]."""

    def test_a_user_with_several_queued_jobs_is_one_person_waiting(self):
        # a: two jobs queued over the same 84 h (half the week); b: one job for 42 h
        rows = [ran("a", WEEK, wait=84 * H), ran("a", WEEK + H, wait=83 * H), ran("b", WEEK, wait=42 * H)]
        q = queue(rows)
        self.assertEqual(q["waiting"]["a40"], [0.75, 0.0])       # (84 + 42) h of 168 h
        self.assertEqual(q["waiting_all"], [0.75, 0.0])

    def test_a_pending_job_waits_until_now_across_the_week_boundary(self):
        rows = [job(user="a", submit=WEEK + 6 * 86400, eligible=WEEK + 6 * 86400, state="PENDING")]   # queued since Sunday 00:00
        self.assertEqual(queue(rows)["waiting"]["a40"], [round(24 / 168, 2), 1.0])

    def test_a_job_cancelled_while_pending_waited_until_it_was_cancelled(self):
        rows = [job(user="a", submit=WEEK, eligible=WEEK, end=WEEK + 42 * H, state="CANCELLED")]
        self.assertEqual(queue(rows)["waiting"]["a40"], [0.25, 0.0])

    def test_the_wait_starts_when_the_job_may_run(self):
        # held back by --begin for 84 h, then queued for 42 h
        rows = [job(user="a", submit=WEEK, eligible=WEEK + 84 * H, start=WEEK + 126 * H, elapsed=H)]
        self.assertEqual(queue(rows)["waiting"]["a40"], [0.25, 0.0])

    def test_a_user_waiting_in_two_pools_is_one_person_in_the_view(self):
        rows = [ran("a", WEEK, wait=84 * H), ran("a", WEEK, wait=84 * H, partition="GPU-1A")]
        q = queue(rows)
        self.assertEqual((q["waiting"]["a40"][0], q["waiting"]["a100"][0], q["waiting_all"][0]), (0.5, 0.5, 0.5))

    def test_a_pool_named_like_its_view_keeps_both_series(self):
        # the CPU view has a pool whose id is "cpu"; a second CPU pool has another person queued
        two = {"part_pool": {**CTX["part_pool"], "VM": "vm"},
               "pools": CTX["pools"] + [{"id": "vm", "kind": "cpu", "label": "vm", "units": 10, "nodes": 1, "down": 0}]}
        rows = [ran("a", WEEK, wait=84 * H, partition="DEF", gpus=0), ran("b", WEEK, wait=84 * H, partition="VM", gpus=0)]
        q = queue(rows, kind="cpu", **two)
        self.assertEqual((q["waiting"]["cpu"][0], q["waiting"]["vm"][0], q["waiting_all"][0]), (0.5, 0.5, 1.0))

    def test_an_array_in_the_other_view_does_not_stand_in_for_this_one(self):
        # one array with a CPU task that started first and a GPU task that waited 2 h:
        # in the GPU view the GPU task is the array's first, as on the per-partition card
        rows = [ran(u, WEEK, wait=2 * H) for u in "abcd"]
        rows += [ran("e", WEEK, wait=H, id=900, array_id=900, partition="DEF", gpus=0),
                 ran("e", WEEK, wait=2 * H, id=901, array_id=900)]
        self.assertEqual(queue(rows)["wait_p50"]["a40"][0], 2 * H)
        self.assertEqual(run(rows)["gpu"]["waits"]["partitions"][0]["p50"], 2 * H)

    def test_an_earlier_run_of_a_requeued_job_is_not_a_wait(self):
        rows = [ran("a", WEEK, wait=H)]
        history = [("a", "GPU-1", WEEK, WEEK + H, WEEK + 2 * H, 8, 1, None, "COMPLETED", None, 7),
                   ("a", "GPU-1", WEEK - 50 * H, WEEK - 10 * H, WEEK - 5 * H, 8, 1, None, None, None, 7)]   # earlier run
        out = an.compute(rows, history, [], {**CTX, "history_since": WEEK - 50 * H})
        waiting = out["gpu"]["weekly"]["queue"]["waiting"]["a40"]
        self.assertEqual(waiting[-2], round(1 / 168, 2))
        self.assertEqual(sum(waiting[:-2]), 0)

    def test_start_wait_is_a_per_user_median_and_needs_enough_users(self):
        rows = [ran(u, WEEK, wait=H) for u in "abcd"]
        self.assertIsNone(queue(rows)["wait_p50"]["a40"][0])     # four users: below the threshold of 5
        # a fifth user's 20 quick jobs weigh as one user, not as 20 jobs
        rows += [ran("e", WEEK, wait=60) for _ in range(20)]
        self.assertEqual(queue(rows)["wait_p50"]["a40"][0], H)

    def test_a_job_that_never_became_eligible_was_not_queued(self):
        # held from submission and cancelled 84 h later; another held one is still pending
        rows = [job(user="a", submit=WEEK, end=WEEK + 84 * H, state="CANCELLED"),
                job(user="b", submit=WEEK, state="PENDING")]
        self.assertEqual(queue(rows)["waiting"]["a40"], [0.0, 0.0])
        # eligible after 42 h, cancelled at 84 h: queued for 42 h
        rows = [job(user="a", submit=WEEK, eligible=WEEK + 42 * H, end=WEEK + 84 * H, state="CANCELLED")]
        self.assertEqual(queue(rows)["waiting"]["a40"], [0.25, 0.0])

    def test_an_array_counts_once_by_its_earliest_started_task(self):
        # two users waited 1 h, two 99 h; e's array of 3 tasks waited 1 h, 50 h and 99 h.
        # As one submission of 1 h, e puts the median at 1 h; task by task it would be 50 h.
        rows = [ran(u, WEEK, wait=H) for u in "ab"] + [ran(u, WEEK, wait=99 * H) for u in "cd"]
        tasks = [ran("e", WEEK, wait=w, id=i, array_id=900) for i, w in ((902, 99 * H), (901, 50 * H), (900, H))]
        for order in (tasks, tasks[::-1], [tasks[1], tasks[2], tasks[0]]):           # whatever order the rows come in
            self.assertEqual(queue(rows + order)["wait_p50"]["a40"], [H, None])
            self.assertEqual(run(rows + order)["gpu"]["waits"]["partitions"][0]["p50"], H)   # the per-partition card agrees
        rows += tasks
        # the array's first record is still pending: the task that started stands for the array
        rows[4:] = [ran("e", WEEK, wait=2 * H, id=901, array_id=900),
                    job(user="e", submit=WEEK, eligible=WEEK, id=900, array_id=900, state="PENDING")]
        self.assertEqual(queue(rows)["wait_p50"]["a40"][0], 2 * H)

    def test_a_start_before_the_eligible_time_is_a_wait_of_zero(self):
        rows = [ran(u, WEEK, wait=H) for u in "ab"]
        rows += [job(user=u, submit=WEEK, eligible=WEEK + 2 * H, start=WEEK + H, elapsed=H) for u in "cde"]
        self.assertEqual(queue(rows)["wait_p50"]["a40"][0], 0)                       # five starters, three waited 0

    def test_start_wait_belongs_to_the_week_the_job_started(self):
        rows = [ran(u, WEEK + 6 * 86400, wait=30 * H) for u in "abcde"]   # Sunday 00:00 -> Monday 06:00
        self.assertEqual(queue(rows)["wait_p50"]["a40"], [None, 30 * H])

    def test_long_runs_share_of_resource_hours(self):
        # a: 2 GPUs for 96 h = 192 GPU·h of a long run; four others: 24 GPU·h of short runs
        rows = [ran("a", WEEK, elapsed=4 * 86400, gpus=2)] + [ran(u, WEEK, elapsed=6 * H) for u in "bcde"]
        self.assertEqual(queue(rows)["long_share"]["a40"][0], round(192 / 216, 4))

    def test_long_run_share_needs_enough_users(self):
        rows = [ran("a", WEEK, elapsed=4 * 86400)] + [ran(u, WEEK, elapsed=6 * H) for u in "bcd"]    # four users ran
        self.assertIsNone(queue(rows)["long_share"]["a40"][0])

    def test_a_running_job_is_long_only_once_it_has_run_that_long(self):
        # four users with a 1 h run in each of the two weeks, so every week has five users with the fifth below
        others = [ran(u, t, elapsed=H) for u in "bcde" for t in (WEEK, NOW - 2 * H)]
        young = job(user="a", submit=NOW - 86400, start=NOW - 86400, state="RUNNING")   # 1 day so far, over both weeks
        self.assertEqual(queue(others + [young])["long_share"]["a40"], [None, None])
        old = job(user="a", submit=WEEK, start=WEEK, state="RUNNING")                   # 7.5 days so far
        self.assertEqual(queue(others + [old])["long_share"]["a40"], [round(168 / 172, 4), 0.75])

class TopUsersTests(unittest.TestCase):
    """The weekly share of a view's resource-hours used by its 5 biggest users."""

    def week(self, rows, kind="gpu", **over):
        q = queue(rows, kind=kind, **over)
        return q["top_share"][0], q["top_long"][0]

    def test_the_five_who_used_most_and_their_long_runs(self):
        # a: 2 GPUs for 96 h (a long run, 192 GPU·h); b-e: 2 GPUs for 60 h (120 each); f-j: 1 h each
        rows = [ran("a", WEEK, elapsed=96 * H, gpus=2)] + [ran(u, WEEK, elapsed=60 * H, gpus=2) for u in "bcde"]
        rows += [ran(u, WEEK, elapsed=H) for u in "fghij"]
        self.assertEqual(self.week(rows), (round(672 / 677, 4), round(192 / 677, 4)))
        self.assertEqual(queue(rows)["top_users"], 5)

    def test_a_long_run_of_someone_outside_the_five_is_not_theirs(self):
        # f's 96 h on 1 GPU is a long run, but five others each used 120 GPU·h in short runs
        rows = [ran(u, WEEK, elapsed=60 * H, gpus=2) for u in "abcde"] + [ran("f", WEEK, elapsed=96 * H)]
        rows += [ran(u, WEEK, elapsed=H) for u in "ghij"]
        self.assertEqual(self.week(rows), (round(600 / 700, 4), 0.0))

    def test_a_user_is_ranked_by_all_pools_of_the_view_and_all_their_jobs(self):
        # a: 30 h on A40 + 30 h on A100 in two jobs; b-e: 50 h each; f-j: 55 h each. a is in the five only as one person
        rows = [ran("a", WEEK, elapsed=30 * H), ran("a", WEEK, elapsed=30 * H, partition="GPU-1A")]
        rows += [ran(u, WEEK, elapsed=50 * H) for u in "bcde"] + [ran(u, WEEK, elapsed=55 * H) for u in "fghij"]
        self.assertEqual(self.week(rows)[0], round((60 + 4 * 55) / (60 + 200 + 275), 4))
        # CPU jobs of the same people do not enter the GPU view
        rows += [ran("b", WEEK, elapsed=100 * H, partition="DEF", gpus=0, cpus=64)]
        self.assertEqual(self.week(rows)[0], round((60 + 4 * 55) / (60 + 200 + 275), 4))

    def test_a_week_with_fewer_than_ten_users_shows_no_share(self):
        rows = [ran(u, WEEK, elapsed=H) for u in "abcdefghi"]
        self.assertEqual(self.week(rows), (None, None))
        self.assertEqual(self.week(rows + [ran("j", WEEK, elapsed=H)]), (0.5, 0.0))

    def test_a_young_running_job_leaves_the_long_part_open_but_not_the_share(self):
        rows = [ran(u, t, elapsed=10 * H) for u in "abcdefghij" for t in (WEEK, NOW - 11 * H)]
        young = job(user="a", submit=NOW - 86400, start=NOW - 86400, state="RUNNING")   # 1 day so far, over both weeks
        q = queue(rows + [young])
        self.assertEqual(q["top_long"], [None, None])
        self.assertEqual(q["top_share"], [round((22 + 40) / 112, 4), round((22 + 40) / 112, 4)])

    def test_equal_usage_ranks_the_same_whatever_order_the_jobs_come_in(self):
        # b-e: 120 GPU·h each. a: 96 GPU·h in one long run. f: 96 GPU·h in three short runs whose float sum
        # depends on their order. a and f tie for the fifth place: it goes to a, with a's long run
        base = [ran(u, WEEK, elapsed=60 * H, gpus=2) for u in "bcde"] + [ran("a", WEEK, elapsed=96 * H)]
        base += [ran(u, WEEK, elapsed=H) for u in "ghij"]
        for order in itertools.permutations((1, 245600, 99999)):
            rows = base + [ran("f", WEEK, elapsed=s) for s in order]
            self.assertEqual(self.week(rows), (round(576 / 676, 4), round(96 / 676, 4)), order)
            self.assertEqual(self.week(rows[::-1]), (round(576 / 676, 4), round(96 / 676, 4)), order)

    def test_every_long_run_of_one_of_the_five_counts(self):
        # a: two 80 h runs; b-j: 1 h each. Both of a's runs are long
        rows = [ran("a", WEEK, elapsed=80 * H), ran("a", WEEK + H, elapsed=80 * H)] + [ran(u, WEEK, elapsed=H) for u in "bcdefghij"]
        self.assertEqual(self.week(rows), (round(164 / 169, 4), round(160 / 169, 4)))

    def test_a_run_of_exactly_3_days_is_not_a_long_run(self):
        rows = [ran("a", WEEK, elapsed=72 * H)] + [ran(u, WEEK, elapsed=H) for u in "bcdefghij"]
        self.assertEqual(self.week(rows), (round(76 / 81, 4), 0.0))
        self.assertEqual(queue(rows)["long_share"]["a40"][0], 0.0)
        rows[0] = ran("a", WEEK, elapsed=72 * H + 1)
        self.assertEqual(self.week(rows)[1], round((72 * H + 1) / (72 * H + 1 + 9 * H), 4))

    def test_the_cpu_view_ranks_by_core_hours(self):
        # a: 6 cores for 10 h; b-j: 1 core for 10 h. The five are a and four of the others
        rows = [ran("a", WEEK, elapsed=10 * H, partition="DEF", gpus=0, cpus=6)]
        rows += [ran(u, WEEK, elapsed=10 * H, partition="DEF", gpus=0, cpus=1) for u in "bcdefghij"]
        self.assertEqual(self.week(rows, kind="cpu"), (round(100 / 150, 4), 0.0))
        self.assertEqual(self.week(rows), (None, None))                # no GPU job: nothing in the GPU view

    def test_an_earlier_run_of_a_requeued_job_counts_for_its_user(self):
        # ten users, 10 GPU·h each; before a requeue a's job had already run 50 h on 2 GPUs
        rows = [ran(u, WEEK + 60 * H, elapsed=10 * H) for u in "abcdefghij"]
        col = {k: i for i, k in enumerate(JOB_COLUMNS)}
        history = [(r[col["user"]], r[col["partition"]], r[col["submit"]], r[col["start"]],
                    r[col["end"]], r[col["cpus"]], r[col["gpus"]], r[col["eligible"]], r[col["state"]],
                    None, r[col["id"]]) for r in rows]
        # as store.iter_job_history yields a job_attempts row: no eligible time, state or array
        history.append(("a", "GPU-1", WEEK, WEEK, WEEK + 50 * H, 8, 2, None, None, None, rows[0][col["id"]]))
        q = an.compute(rows, history, [], {**CTX, "history_since": WEEK})["gpu"]["weekly"]["queue"]
        self.assertEqual((q["top_share"][0], q["top_long"][0]), (round(150 / 200, 4), 0.0))
        # an earlier run of more than 3 days is a long run of that user
        history[-1] = ("a", "GPU-1", WEEK, WEEK, WEEK + 80 * H, 8, 1, None, None, None, rows[0][col["id"]])
        q = an.compute(rows, history, [], {**CTX, "history_since": WEEK})["gpu"]["weekly"]["queue"]
        self.assertEqual((q["top_share"][0], q["top_long"][0]), (round(130 / 180, 4), round(80 / 180, 4)))


if __name__ == "__main__":
    unittest.main()
