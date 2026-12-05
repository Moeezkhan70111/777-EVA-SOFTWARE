-- Stage 2 of user-owned responsibilities (docs/57 section 4.2 and 13, docs/58 Stage 2, docs/61): a person may hold
-- several roles, this computer keeps the permission version the cloud gives each person, and it keeps the cloud's list
-- of which old local accounts belong to which person.
--
--   user_role_assignments   primary key user_id becomes (user_id, role_code). Rebuilt, every row kept. On this
--                           computer the Access screen still gives one role (it replaces the person's role, as before)
--                           -- only people the cloud sends may hold several.
--   app_users.permission_version   the cloud's people.permission_version (cloud 047). 1 for everyone until it arrives.
--   person_local_accounts   cloud 052's links, for showing old history under the person's name. Written only from
--                           the cloud. Nothing reads it to decide anything.
--
-- Nothing changes who may do what: leases still decide writes, and effective permissions were already the union of
-- every assignment row (users.ts effectivePermissionsFor).
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE user_role_assignments_135 (
  user_id TEXT NOT NULL,
  role_code TEXT NOT NULL,
  assigned_by TEXT,
  assigned_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role_code),
  FOREIGN KEY (user_id) REFERENCES app_users(id),
  FOREIGN KEY (role_code) REFERENCES roles(role_code),
  FOREIGN KEY (assigned_by) REFERENCES app_users(id)
);

INSERT INTO user_role_assignments_135 (user_id, role_code, assigned_by, assigned_at, updated_at)
SELECT user_id, role_code, assigned_by, assigned_at, updated_at FROM user_role_assignments;

DROP TABLE user_role_assignments;

ALTER TABLE user_role_assignments_135 RENAME TO user_role_assignments;

CREATE INDEX IF NOT EXISTS idx_user_role_assignments_role ON user_role_assignments(role_code);

ALTER TABLE app_users ADD COLUMN permission_version INTEGER NOT NULL DEFAULT 1 CHECK (permission_version >= 1);

CREATE TABLE IF NOT EXISTS person_local_accounts (
  device_id TEXT NOT NULL,
  local_user_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  local_username TEXT,
  linked INTEGER NOT NULL CHECK (linked IN (0, 1)),
  linked_at TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  PRIMARY KEY (device_id, local_user_id)
);

CREATE INDEX IF NOT EXISTS idx_person_local_accounts_person ON person_local_accounts(person_id);
