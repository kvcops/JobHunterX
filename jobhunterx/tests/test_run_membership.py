"""A new search must never hide what an older search found (Discover 'results disappear' bug)."""

import asyncio

from jobhunterx import storage
from jobhunterx.domain.job import JobPosting
from jobhunterx.services import jobs as jobs_svc


def _run(c):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(c)


def _job(n: int) -> JobPosting:
    return JobPosting(id=f"j{n}", title=f"Backend Engineer {n}", company=f"Acme{n}",
                      apply_url=f"https://jobs.example.com/acme/{n}", canonical_url=f"https://jobs.example.com/acme/{n}")


def test_job_found_again_stays_in_the_older_run_and_joins_the_new_one():
    async def go():
        await storage.migrate()
        a = await storage.save_job(_job(1), None, "run-A")
        b = await storage.save_job(_job(2), None, "run-A")
        again = await storage.save_job(_job(1), None, "run-B")      # run B finds job 1 again
        assert again == a
        ids = lambda items: {j["id"] for j in items}
        run_a, _ = await jobs_svc.list_jobs("all", None, run_id="run-A")
        run_b, _ = await jobs_svc.list_jobs("all", None, run_id="run-B")
        every, _ = await jobs_svc.list_jobs("all", None)
        return ids(run_a), ids(run_b), ids(every), a, b
    run_a, run_b, every, a, b = _run(go())
    assert run_a == {a, b}             # before the fix job 1 vanished from run A (its run_id became run-B)
    assert run_b == {a}
    assert every == {a, b}             # nothing is ever deleted by a search
