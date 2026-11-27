# @worksphere/shared

Framework-free TypeScript contracts consumed by both `backend/` and `frontend/` (linked with a `file:` dependency).

| Export | Purpose |
|---|---|
| `ORG_ROLES`, `ROLE_PERMISSIONS`, `roleHas()` | RBAC table. The **backend enforces** it; the frontend only uses it to hide controls. |
| `ASSIGNABLE_ROLES` | Which roles a role may grant (prevents privilege escalation through invitations/role changes). |
| `TASK_TRANSITIONS`, `canTransition()` | Explicit task state machine (invalid transitions → `422 INVALID_STATE_TRANSITION`). |
| `ApiSuccess`, `ApiErrorBody`, `ERROR_CODES` | Response envelope contract. |
| `REALTIME_EVENTS` | Socket.IO event names. |
| `ATTACHMENT_LIMITS` | Upload size / MIME allow-list shared by API validation and the upload UI. |

Keeping these in one place means a permission change is a one-line edit that both tiers pick up, and the backend test-suite verifies the enforcement.
