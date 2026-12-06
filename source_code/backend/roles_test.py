"""Role management test: default grants match the old access, the grid saves with an
e-signature, every change is audited, and the API enforces the new grants.

    python roles_test.py
"""
import os
import sys

os.environ["DATABASE_URL"] = "sqlite:///./_roles.db"
from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

failures = []


def check(cond, msg):
    if not cond:
        failures.append(msg)


def token(user, modules=None):
    data = {"username": user, "password": "password123"}
    if modules:
        data["modules"] = ",".join(modules)
    r = client.post("/api/auth/login", data=data)
    assert r.status_code == 200, f"login {user}: {r.status_code} {r.text}"
    return {"Authorization": "Bearer " + r.json()["access_token"]}


with TestClient(app) as client:
    admin = token("ADM001", ["gxp_it"])
    it = token("IT001")
    emp = token("EMP001")

    # Defaults = access before role management existed
    me = client.get("/api/users/me", headers=it).json()
    check(me["allowed_modules"] == ["user_requests", "folder_requests", "master", "gxp_it"], f"IT modules {me['allowed_modules']}")
    check("gxp_it.preventive_maintenance.edit" in me["permissions"], "IT should edit PM by default")
    me = client.get("/api/users/me", headers=emp).json()
    check(me["allowed_modules"] == ["user_requests", "folder_requests", "master"], f"EMP modules {me['allowed_modules']}")
    me = client.get("/api/users/me", headers=admin).json()
    check("reports" in me["allowed_modules"], "ADMIN must have every module")

    # Only ADMIN can read / change the grid
    check(client.get("/api/roles/permissions", headers=it).status_code == 403, "IT must not open role management")
    grid = client.get("/api/roles/permissions", headers=admin).json()
    check([r["code"] for r in grid["roles"]][0] == "EMPLOYEE", "roles listed")
    grants = dict(grid["grants"])
    admin_count = len(grants["ADMIN"])

    # IT: periodic review view only, no password vault; EMP: inventory report
    grants["IT"] = [k for k in grants["IT"] if k not in ("gxp_it.periodic_review.edit", "gxp_it.password_vault")]
    grants["EMPLOYEE"] = grants["EMPLOYEE"] + ["reports.inventory"]
    grants["ADMIN"] = []  # ignored: ADMIN is locked to full access
    body = {"grants": grants, "auth_password": "wrong", "auth_reason": "Quarterly access review"}
    check(client.put("/api/roles/permissions", json=body, headers=admin).status_code == 401, "wrong password must fail")
    body["auth_password"] = "password123"
    body["auth_reason"] = " "
    check(client.put("/api/roles/permissions", json=body, headers=admin).status_code == 400, "reason required")
    body["auth_reason"] = "Quarterly access review"
    r = client.put("/api/roles/permissions", json=body, headers=admin)
    check(r.status_code == 200 and r.json()["changed"] == 3, f"save: {r.status_code} {r.text[:200]}")
    check(len(r.json()["grants"]["ADMIN"]) == admin_count == 14, "ADMIN grants must not change")

    # Edit/create implies view
    g2 = r.json()["grants"]
    g2["HOD"] = g2["HOD"] + ["gxp_it.backup_schedule.create"]
    r = client.put("/api/roles/permissions", json={**body, "grants": g2}, headers=admin)
    check("gxp_it.backup_schedule.view" in r.json()["grants"]["HOD"], "create schedule should add view schedule")
    check(client.put("/api/roles/permissions", json={**body, "grants": {"HOD": ["nope"]}}, headers=admin).status_code == 400,
          "unknown permission rejected")

    # Enforcement
    check(client.get("/api/periodic-review", headers=it).status_code == 200, "IT can still view periodic review")
    check(client.put("/api/periodic-review/EQ-0001/update-done", json={}, headers=it).status_code == 403, "IT edit PR blocked")
    check(client.get("/api/vault", headers=it).status_code == 403, "IT vault blocked")
    me = client.get("/api/users/me", headers=emp).json()
    check("reports" in me["allowed_modules"], "EMP now has reports module")
    check(client.post("/api/auth/modules", json={"modules": ["reports"]}, headers=emp).status_code == 200, "EMP can open reports")

    # Audited
    audit = client.get("/api/audit", headers=admin).json()
    rows = audit if isinstance(audit, list) else audit.get("items", [])
    actions = [a["action"] for a in rows]
    check(actions.count("ROLE_PERMISSION_REVOKED") == 2, f"revoked audit rows: {actions.count('ROLE_PERMISSION_REVOKED')}")
    check(actions.count("ROLE_PERMISSION_GRANTED") >= 2, "granted audit rows")

print("\n".join(failures) if failures else "ROLES TEST PASSED")
try:
    os.remove("_roles.db")
except OSError:
    pass
sys.exit(1 if failures else 0)
