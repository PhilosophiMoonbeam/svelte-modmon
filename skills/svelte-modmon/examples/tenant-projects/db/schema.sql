-- Run once as the disposable database owner, after provisioning the non-owner
-- LOGIN role modmon_app with NOSUPERUSER NOBYPASSRLS and no privileged memberships.
BEGIN;

CREATE SCHEMA identity;
CREATE SCHEMA projects;
CREATE SCHEMA audit;

-- Session lookup establishes the tenant before tenant-scoped queries can run.
CREATE TABLE identity.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'viewer')),
  expires_at timestamptz NOT NULL
);

CREATE TABLE projects.projects (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (
    char_length(title) BETWEEN 1 AND 80 AND title !~ '^[[:space:]]|[[:space:]]$'
  ),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE audit.project_events (
  tenant_id uuid NOT NULL,
  project_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, project_id, occurred_at),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects.projects (tenant_id, id)
);

ALTER TABLE projects.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects.projects FORCE ROW LEVEL SECURITY;
CREATE POLICY project_tenant ON projects.projects
  FOR ALL TO modmon_app
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE audit.project_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit.project_events FORCE ROW LEVEL SECURITY;
CREATE POLICY project_event_tenant ON audit.project_events
  FOR ALL TO modmon_app
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

GRANT USAGE ON SCHEMA identity, projects, audit TO modmon_app;
GRANT SELECT ON identity.sessions TO modmon_app;
GRANT SELECT, INSERT ON projects.projects TO modmon_app;
-- Only the example's RLS test needs UPDATE to prove WITH CHECK on changed
-- rows. Omit this grant for a production role that only lists/creates projects.
GRANT UPDATE ON projects.projects TO modmon_app;
GRANT INSERT ON audit.project_events TO modmon_app;

COMMIT;
