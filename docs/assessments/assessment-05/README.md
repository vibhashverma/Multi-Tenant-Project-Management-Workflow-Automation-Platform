# Assessment 05 — Advanced Python processing

## 1. Objective
Reusable package that processes large task-activity exports in a streaming fashion and produces CSV/JSON reports.

## 2. Requirements (from the assessment brief)
- CSV + JSON input, streaming/chunked, productivity metrics, overdue identification, aggregation, CSV/JSON reports, validation, error handling
- Package, samples, unit tests, correctness + performance benchmark

## 3. Features implemented
- `worksphere_processing` (`analytics-service/worksphere_processing/`): readers (CSV row-by-row, JSON array decoded incrementally from 64 KiB chunks with `raw_decode`, JSON Lines), pydantic row model, `Validator` (field-level issues, capped detail, duplicate `event_id` skipped), single-pass `Aggregator`, report writers, CLI (`python -m worksphere_processing …`, exit 2 on unusable input).
- Metrics: completed per assignee, cycle/lead time (Welford streaming mean), on-time rate, open/overdue per person and project, daily activity, overdue list with days overdue.

## 4. Architecture and design decisions
Memory is bounded by **distinct tasks/people/days**, not rows (documented honestly — a per-task state is needed to know final status). Out-of-order events: latest timestamp wins.

## 5. Technologies
Python 3.13, pydantic 2, pytest.

## 6. Folder structure
`analytics-service/{worksphere_processing,benchmarks,samples,tests/test_processing.py}`.

## 7. Environment configuration
None.

## 8–9. Installation and execution
```bash
# Prerequisites: Node 22, Python 3.11+, PostgreSQL 16+, Redis 5+ (see root README)
cd backend && npm ci && cp .env.example .env    # fill in secrets
npx prisma migrate deploy && npm run db:seed
npm run dev            # API  http://localhost:4000  (Swagger: /docs)
npm run dev:worker     # background worker
cd ../analytics-service && python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
.venv/Scripts/uvicorn app.main:app --port 8000
cd ../frontend && npm ci && cp .env.example .env.local && npm run dev   # http://localhost:3000
```
Demo accounts (password `WorkSphere!2026`): `admin@worksphere.test`, `owner@acme.test`, `pm@acme.test`, `dev@acme.test`, `auditor@acme.test`, `owner@globex.test` (second tenant).

## 10. API endpoints
n/a

## 11. Database changes
n/a

## 12. Automated tests
`cd analytics-service && pytest tests/test_processing.py` · benchmark: `python benchmarks/benchmark.py --rows 20000 100000 200000`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

**Benchmark (actual, this machine):** correctness vs an independent in-memory implementation on 20k rows — all checks **passed**.

| Rows | File | Streaming time | Streaming peak | Naive time | Naive peak |
|---:|---:|---:|---:|---:|---:|
| 20,000 | 2.4 MB | 2.23 s | 5.4 MB | 0.65 s | 19.1 MB |
| 100,000 | 12.1 MB | 11.37 s | 24.0 MB | 3.58 s | 96.4 MB |
| 200,000 | 24.2 MB | 24.17 s | 49.1 MB | 8.19 s | 193.0 MB |

Streaming uses **~4× less memory**; it is ~3× slower because every row is validated with pydantic (the naive reference does not validate). Trade-off accepted for safety.

## 14. Evidence
`analytics-service/samples/` (CSV, JSON, JSONL inputs with deliberate bad rows; `output-csv/`, `output-json/` reports), `evidence/assessment-05/test-results/assessment-05-benchmark-results.json`, `evidence/assessment-05/logs/`.

## 15. Acceptance criteria checklist
- [x] Streaming, no full load
- [x] Validation with row/field errors, structural errors exit 2
- [x] Benchmarks + tests pass

## 16. Known limitations
Throughput ≈ 8–9k rows/s (validation-bound).

## 17. Future improvements
Optional `--fast` mode with lighter validation; multiprocessing by project shard.

## Screenshots

No screenshots: this assessment has no UI; see the test output in evidence/. Nothing here is mocked up.
