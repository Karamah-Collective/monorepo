-- Dashboard workflow from the Nov 22, 2026 brief:
-- In review sits between In progress and Done, priorities are P1/P2/P3,
-- every task can carry a Drive link and an estimated-hours figure.
-- SQLite cannot change a CHECK constraint in place, so both tables are rebuilt.
-- Columns are rebuilt first: the task table references them.
PRAGMA foreign_keys=OFF;
PRAGMA defer_foreign_keys=ON;

CREATE TABLE project_columns_new (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status_category TEXT NOT NULL DEFAULT 'inbox' CHECK (status_category IN ('inbox','assigned','in_progress','in_review','blocked','completed','cancelled')),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO project_columns_new (id,project_id,name,status_category,position,created_at,updated_at)
SELECT id,project_id,name,status_category,position,created_at,updated_at FROM project_columns;

DROP TABLE project_columns;
ALTER TABLE project_columns_new RENAME TO project_columns;

INSERT INTO project_columns (id,project_id,name,status_category,position)
SELECT id || '-review', id, 'In review', 'in_review',
  COALESCE((SELECT position FROM project_columns c WHERE c.project_id=projects.id AND c.status_category='in_progress' LIMIT 1), 20) + 5
FROM projects
WHERE NOT EXISTS (
  SELECT 1 FROM project_columns existing
  WHERE existing.project_id=projects.id AND existing.status_category='in_review'
);

CREATE TABLE project_tasks_new (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  column_id TEXT NOT NULL REFERENCES project_columns(id),
  status_category TEXT NOT NULL DEFAULT 'inbox' CHECK (status_category IN ('inbox','assigned','in_progress','in_review','blocked','completed','cancelled')),
  priority TEXT NOT NULL DEFAULT 'p3' CHECK (priority IN ('p1','p2','p3','low','normal','medium','high','urgent')),
  assignee_uid TEXT NOT NULL DEFAULT '',
  assignee_email TEXT NOT NULL DEFAULT '',
  start_at TEXT,
  due_at TEXT,
  milestone_id TEXT REFERENCES project_milestones(id),
  source_domain TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_action TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT,
  position REAL NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_by_uid TEXT NOT NULL DEFAULT '',
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  drive_url TEXT NOT NULL DEFAULT '',
  estimated_hours REAL,
  UNIQUE(project_id, task_number),
  UNIQUE(project_id, dedupe_key)
);

INSERT INTO project_tasks_new (
  id,project_id,task_number,title,description,column_id,status_category,priority,
  assignee_uid,assignee_email,start_at,due_at,milestone_id,source_domain,
  source_type,source_id,source_action,dedupe_key,position,revision,created_by_uid,
  created_by_email,created_at,updated_at,completed_at,drive_url,estimated_hours
)
SELECT
  id,project_id,task_number,title,description,column_id,status_category,
  CASE priority
    WHEN 'urgent' THEN 'p1'
    WHEN 'high' THEN 'p1'
    WHEN 'medium' THEN 'p2'
    WHEN 'normal' THEN 'p3'
    WHEN 'low' THEN 'p3'
    ELSE priority
  END,
  assignee_uid,assignee_email,start_at,due_at,milestone_id,source_domain,
  source_type,source_id,source_action,dedupe_key,position,revision,created_by_uid,
  created_by_email,created_at,updated_at,completed_at,'',NULL
FROM project_tasks;

DROP TABLE project_tasks;
ALTER TABLE project_tasks_new RENAME TO project_tasks;

CREATE INDEX IF NOT EXISTS idx_project_tasks_queue ON project_tasks(project_id,status_category,priority,due_at,position);
CREATE INDEX IF NOT EXISTS idx_project_tasks_assignee ON project_tasks(assignee_uid,status_category,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_tasks_source ON project_tasks(source_domain,source_type,source_id);

CREATE TABLE IF NOT EXISTS project_digest_sends (
  recipient_email TEXT NOT NULL COLLATE NOCASE,
  digest_date TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(recipient_email, digest_date)
);

PRAGMA foreign_keys=ON;
