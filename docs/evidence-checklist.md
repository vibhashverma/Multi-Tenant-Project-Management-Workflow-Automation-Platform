# Evidence checklist

Captured automatically (genuine): Playwright screenshots (A01, A06, A07, A15), test logs + JUnit + coverage (A01, A05, A06, A12), benchmark (A05), drill logs (A15), backup/restore log (A14), migration log (A03).

**Still to capture manually**
| ID | Item | How |
|---|---|---|
| 1.1 | Frontend architecture diagram screenshot | export diagram 2 from `docs/architecture` |
| 2.1 | Swagger UI (Express) | open `http://localhost:4000/docs` → `evidence/assessment-02/screenshots/` |
| 2.2 | Postman run | import `postman/*.json`, run collection, screenshot |
| 3.1 | DB screenshot (tables) | pgAdmin/psql `\dt` |
| 6.1 | FastAPI Swagger | `http://localhost:8000/docs` |
| 7.1 | Real-time demo recording | two browsers on the same board, move a card |
| 7.2 | Redis/queue screenshot | Admin → Overview "Background queues" |
| 8.1 | Mailpit inbox | requires Docker (`docker compose --profile dev up`) |
| 9.1–9.4 | `docker compose up`, `ps` health, volume persistence after `down`/`up` | requires Docker |
| 10.1–10.5 | GitHub branches, PRs, issues, branch protection, CODEOWNERS active | requires GitHub remote |
| 11.1–11.4 | Successful CI run, failed-test demo, Docker build logs, deployment logs | requires GitHub |
| 14.1–14.5 | Live URL, API URL, HTTPS padlock, deployed health check, production backup | requires hosting |
| 15.x | Short demo recording | screen-record the E2E journey |
