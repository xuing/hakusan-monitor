"""/llms.txt: what this dashboard serves, for a program that reads it for a person.

The pages are a JavaScript app, so a program that fetches a page URL gets an
empty shell. This file names the JSON endpoints behind the pages and what
each holds. It follows the llms.txt layout (a title, a summary, link lists)
and is rendered per request: names come from the site file, intervals from
the running configuration, and an endpoint is listed only while this
instance serves it.
"""


def _every(seconds):
    """An interval in the largest unit that keeps it a whole number."""
    if seconds != int(seconds):
        return f"{seconds:g} s"
    s = int(seconds)
    if s >= 3600 and s % 3600 == 0:
        return f"{s // 3600} h"
    if s >= 60 and s % 60 == 0:
        return f"{s // 60} min"
    return f"{s} s"


def render(*, name, cluster, org, interval, analytics_interval, login_nodes, job_history, mask_users):
    """The file's text. Links are relative to the file, so they hold under
    whatever path prefix a proxy serves the dashboard at."""
    where = f"{cluster} ({org})" if org else cluster
    who = "a masked user name" if mask_users else "the user's login name"
    lines = [
        f"# {name} Monitor",
        "",
        f"> Read-only dashboard of the Slurm cluster {where}: load of nodes and GPUs, the job queue"
        f"{', partition limits, and statistics over the job history' if job_history else ' and partition limits'}. "
        "The pages are a JavaScript app, so a page URL returns no data; the JSON endpoints below hold "
        "the figures the pages show.",
        "",
        "- Every endpoint answers GET with JSON, needs no key, and allows cross-origin reads. "
        "Send `Accept-Encoding: gzip` for the large ones.",
        "- Links are relative to this file.",
        f"- The cluster is sampled about every {_every(interval)}; between two samples every request gets "
        "the same data. A snapshot gives the time of its sample as `generated_at` (Unix seconds) and its "
        "age as `age_s`; `stale` is true while the latest sample failed and an earlier one is served.",
        "- The cluster's time zone is `time_zone` in api/site.",
        "",
        "## Cluster now",
        "",
        "- [Snapshot](api/snapshot): one sample of the whole cluster, a large payload; HTTP 503 until the "
        "first sample exists. `pools`: groups of like nodes as the site defines them (a GPU model, a CPU "
        "class), with idle nodes, running and pending job counts and, for a GPU pool, GPUs in total, in "
        "use and free (`gpu`). `partitions`: each partition's node count, the size of its largest node and "
        f"its job counts. `nodes`: every node's state, CPUs, memory and GPUs in use. `jobs`: every running "
        f"and pending job as squeue reports it, with {who} (`user_name`), the request, the state and the "
        "pending reason. `queue`: totals, pending reasons, and the running jobs that end next "
        "(`releases`). `policy`: limits per partition and QoS, once they have been read. `licenses`.",
        "- [Health](api/health): `ok`, the data source, `age_s` and the last error; HTTP 503 while `ok` is false.",
        "- [Meta](api/meta): cluster name, Slurm version, sample interval, the partition list, and what the "
        "history store holds.",
    ]
    if login_nodes:
        lines += [
            "- [Login nodes](api/login-nodes): load, CPU, memory and disks of each login node, and the "
            "users with most CPU and memory in use across them (`top_users`).",
            "- [Login-node history](api/login-nodes/history?hours=24): the load figures over time; "
            "`hours` from 1 to 168, `points` from 10 to 2000.",
        ]
    if job_history:
        lines += [
            "",
            "## Job history",
            "",
            "- [Analytics](api/analytics): statistics over the job records sacct has reported, recomputed "
            f"about every {_every(analytics_interval)}. `status` is `ready` once a computation is done; "
            "until then the payload has no statistics. Two views, `gpu` and `cpu`. In each, `weekly` covers "
            "the stored history since `history_since`: allocation per pool, and in `weekly.queue` the "
            "people waiting, the median wait before a job started, the share of resource-hours from runs "
            "longer than `long_run` seconds, and the share used by the `top_users` users who used most "
            "each week. The rest covers the last `window_days` days: `waits` per partition, `submit` (how "
            "many people submit, by weekday and hour), `free` (how often GPUs or whole nodes were free, by "
            "weekday and hour), `limits` (time used against time requested), `runtime` (how long jobs "
            "ran), `shapes`, `interactive`, `outcomes` and `concentration`. The statistics hold no user "
            "names: users appear only as counts and shares.",
        ]
    lines += [
        "",
        "## Limits and policy",
        "",
        "- [Policy source](api/policy-source): the text of the cluster's job_submit.lua, QoS table and "
        "partition configuration as last fetched, and how the dashboard read them.",
        "- [Site](api/site): names, links, login hosts, the time zone and the partition order.",
        "",
        "## Optional",
        "",
        "- [Stream](api/stream): Server-Sent Events: the current snapshot, then a new one after every "
        "sample; HTTP 503 while too many readers are connected.",
        "- [Visits](api/visits?days=30): per day, how many distinct browsers opened this dashboard and "
        "how many pages they loaded.",
        "",
    ]
    return "\n".join(lines)
