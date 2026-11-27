import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

TEST_TOKEN = "test-service-token-0123456789abcdefghijklmnop"
os.environ["ANALYTICS_SERVICE_TOKEN"] = TEST_TOKEN
os.environ["ENVIRONMENT"] = "test"
os.environ["LOG_LEVEL"] = "WARNING"


@pytest.fixture
def auth_headers():
    return {"Authorization": f"Bearer {TEST_TOKEN}"}


@pytest.fixture
def dataset():
    """Small hand-built dataset with known answers (asOf = 2026-11-27T00:00Z)."""
    return {
        "organizationId": "7d9c2a52-3c41-4b55-9d8e-6f1a2b3c4d5e",
        "asOf": "2026-11-27T00:00:00Z",
        "windowDays": 30,
        "projects": [
            {"id": "p1", "key": "WEB", "name": "Website", "status": "ACTIVE", "startDate": "2026-11-01", "dueDate": "2026-12-21"},
            {"id": "p2", "key": "OPS", "name": "Ops", "status": "ACTIVE"},
            {"id": "p3", "key": "EMP", "name": "Empty", "status": "PLANNING"},
        ],
        "members": [{"userId": "u1", "name": "Ana"}, {"userId": "u2", "name": "Ben"}, {"userId": "u3", "name": "Cy"}],
        "tasks": [
            # p1: 4 tasks (1 cancelled ignored): t1 done on time, t2 done late, t3 overdue+blocked, t4 open future
            {
                "id": "t1",
                "projectId": "p1",
                "status": "DONE",
                "priority": "HIGH",
                "assigneeId": "u1",
                "createdAt": "2026-11-10T00:00:00Z",
                "startedAt": "2026-11-11T00:00:00Z",
                "completedAt": "2026-11-12T00:00:00Z",
                "dueDate": "2026-11-15T00:00:00Z",
                "estimateHours": 8,
            },
            {
                "id": "t2",
                "projectId": "p1",
                "status": "DONE",
                "priority": "LOW",
                "assigneeId": "u1",
                "createdAt": "2026-11-10T00:00:00Z",
                "startedAt": "2026-11-20T00:00:00Z",
                "completedAt": "2026-11-22T00:00:00Z",
                "dueDate": "2026-11-21T00:00:00Z",
            },
            {
                "id": "t3",
                "projectId": "p1",
                "status": "BLOCKED",
                "priority": "URGENT",
                "assigneeId": "u2",
                "createdAt": "2026-11-05T00:00:00Z",
                "dueDate": "2026-11-20T00:00:00Z",
                "estimateHours": 30,
            },
            {
                "id": "t4",
                "projectId": "p1",
                "status": "TODO",
                "priority": "MEDIUM",
                "assigneeId": "u2",
                "createdAt": "2026-11-25T00:00:00Z",
                "dueDate": "2026-11-30T00:00:00Z",
                "estimateHours": 40,
            },
            {"id": "t5", "projectId": "p1", "status": "CANCELLED", "priority": "LOW", "createdAt": "2026-11-01T00:00:00Z"},
            # p2: one unassigned open task without estimate, overdue by 10 days
            {
                "id": "t6",
                "projectId": "p2",
                "status": "IN_PROGRESS",
                "priority": "HIGH",
                "createdAt": "2026-11-01T00:00:00Z",
                "startedAt": "2026-11-02T00:00:00Z",
                "dueDate": "2026-11-17T00:00:00Z",
            },
        ],
    }
