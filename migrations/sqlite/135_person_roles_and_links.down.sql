-- Undo 135: one role per person again. A person holding several keeps the first in code order, as cloud 047 down
-- does. The links and the permission version are forgotten (the cloud still has both).

DROP TABLE IF EXISTS person_local_accounts;

ALTER TABLE app_users DROP COLUMN permission_version;

CREATE TABLE user_role_assignments_134 (
  user_id TEXT PRIMARY KEY,
  role_code TEXT NOT NULL,
  assigned_by TEXT,
  assigned_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES app_users(id),
  FOREIGN KEY (role_code) REFERENCES roles(role_code),
  FOREIGN KEY (assigned_by) REFERENCES app_users(id)
);

INSERT INTO user_role_assignments_134 (user_id, role_code, assigned_by, assigned_at, updated_at)
SELECT a.user_id, a.role_code, a.assigned_by, a.assigned_at, a.updated_at FROM user_role_assignments a
 WHERE a.role_code = (SELECT MIN(b.role_code) FROM user_role_assignments b WHERE b.user_id = a.user_id);

DROP TABLE user_role_assignments;

ALTER TABLE user_role_assignments_134 RENAME TO user_role_assignments;
