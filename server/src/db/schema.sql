-- ArchitectERP Multi-Firm PostgreSQL Schema
-- Strict relational & organization-level isolation across Firms, Users, Clients, Projects, Folders, Files, and Payment Records.

CREATE TABLE IF NOT EXISTS firms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT 'Bespoke Residential & Commercial Architecture',
  registration_number TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  currency_code TEXT NOT NULL DEFAULT 'INR',
  invoice_prefix TEXT NOT NULL DEFAULT 'ARC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  auth_user_id UUID,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Principal Architect' CHECK (role IN ('Studio Owner', 'Super Admin', 'Administrator', 'Architect', 'Staff', 'Principal Architect', 'Senior Architect', 'Project Architect', 'Interior Lead', 'Studio Admin')),
  phone TEXT DEFAULT '',
  avatar_initials TEXT NOT NULL DEFAULT 'AR',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_by UUID;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('Studio Owner', 'Super Admin', 'Administrator', 'Architect', 'Staff', 'Principal Architect', 'Senior Architect', 'Project Architect', 'Interior Lead', 'Studio Admin'));

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID REFERENCES firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  template_type TEXT NOT NULL,
  subject TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_message_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error_message TEXT DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  user_agent TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  name_prefix TEXT NOT NULL DEFAULT '',
  display_name TEXT GENERATED ALWAYS AS (TRIM(BOTH ' ' FROM COALESCE(NULLIF(name_prefix, ''), '') || CASE WHEN NULLIF(name_prefix, '') IS NOT NULL AND full_name <> '' THEN ' ' ELSE '' END || full_name)) STORED,
  phone TEXT NOT NULL,
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  company TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_code TEXT NOT NULL,
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  start_date DATE NOT NULL,
  expected_completion_date DATE,
  actual_completion_date DATE,
  status TEXT NOT NULL DEFAULT 'Planning' CHECK (status IN ('Planning', 'Designing', 'In Progress', 'On Hold', 'Delayed', 'Completed', 'Cancelled')),
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  cover_image_file_id UUID,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, project_code)
);

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_status_check;
ALTER TABLE projects ADD CONSTRAINT projects_status_check CHECK (status IN ('Planning', 'Designing', 'In Progress', 'On Hold', 'Delayed', 'Completed', 'Cancelled'));

-- Soft-delete support: user data is preserved until an authorised user permanently deletes it.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_clients_firm_active ON clients(firm_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_projects_firm_active ON projects(firm_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'custom',
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, name)
);

CREATE TABLE IF NOT EXISTS files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES project_folders(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  storage_url TEXT DEFAULT '',
  file_url TEXT NOT NULL DEFAULT '',
  storage_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  upload_batch_id TEXT DEFAULT '',
  mime_type TEXT NOT NULL,
  file_ext TEXT NOT NULL DEFAULT '',
  file_kind TEXT NOT NULL CHECK (file_kind IN ('image', 'pdf', 'video', 'document')),
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  drawing_type TEXT DEFAULT '',
  description TEXT DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  current_version INTEGER NOT NULL DEFAULT 1,
  revision_count INTEGER NOT NULL DEFAULT 1,
  active_revision_id UUID,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  original_folder_name TEXT DEFAULT '',
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE files ADD COLUMN IF NOT EXISTS file_url TEXT NOT NULL DEFAULT '';
ALTER TABLE files ADD COLUMN IF NOT EXISTS upload_batch_id TEXT DEFAULT '';
ALTER TABLE files ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE files ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE files ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE files ADD COLUMN IF NOT EXISTS revision_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE files ADD COLUMN IF NOT EXISTS active_revision_id UUID;
ALTER TABLE files ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE files ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE files ADD COLUMN IF NOT EXISTS original_folder_name TEXT DEFAULT '';
ALTER TABLE files ALTER COLUMN folder_id DROP NOT NULL;
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_folder_id_fkey;
ALTER TABLE files ADD CONSTRAINT files_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES project_folders(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  receipt_number TEXT NOT NULL,
  payment_type TEXT NOT NULL DEFAULT 'Installment' CHECK (payment_type IN ('Advance', 'Installment', 'Milestone', 'Final Settlement')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer (NEFT/RTGS)',
  transaction_ref TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Received' CHECK (status IN ('Received', 'Pending', 'Cancelled')),
  receipt_file_id UUID REFERENCES files(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, receipt_number)
);

CREATE TABLE IF NOT EXISTS project_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  due_date DATE NOT NULL,
  completed_at DATE,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Completed', 'Delayed')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT 'System',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suggestion_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, name)
);

CREATE TABLE IF NOT EXISTS design_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES suggestion_categories(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  upload_batch_id TEXT DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE design_suggestions ADD COLUMN IF NOT EXISTS upload_batch_id TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS suggestion_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  suggestion_id UUID NOT NULL REFERENCES design_suggestions(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  storage_url TEXT DEFAULT '',
  file_url TEXT NOT NULL DEFAULT '',
  storage_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE suggestion_images ADD COLUMN IF NOT EXISTS file_url TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS project_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  suggestion_id UUID NOT NULL REFERENCES design_suggestions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Suggested' CHECK (status IN ('Suggested', 'Shortlisted', 'Approved', 'Rejected')),
  architect_notes TEXT DEFAULT '',
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, suggestion_id)
);

CREATE TABLE IF NOT EXISTS design_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES project_folders(id) ON DELETE SET NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  revision_label TEXT DEFAULT '',
  description TEXT DEFAULT '',
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  storage_url TEXT DEFAULT '',
  file_url TEXT NOT NULL DEFAULT '',
  storage_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  mime_type TEXT NOT NULL,
  file_ext TEXT NOT NULL DEFAULT '',
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (file_id, version_number)
);

CREATE TABLE IF NOT EXISTS presentations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT DEFAULT '',
  selected_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  due_date DATE NOT NULL,
  due_time TEXT DEFAULT '09:00',
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed', 'Dismissed')),
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  notif_key TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent', 'success')),
  entity_type TEXT DEFAULT '',
  entity_id UUID,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backup_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  backup_name TEXT NOT NULL,
  backup_type TEXT NOT NULL DEFAULT 'full' CHECK (backup_type IN ('full', 'database', 'files')),
  destination_path TEXT NOT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'local',
  status TEXT NOT NULL DEFAULT 'creating' CHECK (status IN ('creating', 'completed', 'failed')),
  file_count INTEGER NOT NULL DEFAULT 0,
  db_record_count INTEGER NOT NULL DEFAULT 0,
  archive_size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum_sha256 TEXT DEFAULT '',
  manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- Enforce strict Firm + Project + Folder isolation at the PostgreSQL layer
CREATE OR REPLACE FUNCTION enforce_firm_and_project_isolation()
RETURNS TRIGGER AS $$
DECLARE
  client_firm_id UUID;
  proj_firm_id UUID;
  proj_client_id UUID;
  folder_proj_id UUID;
  folder_firm_id UUID;
  cat_firm_id UUID;
  sug_firm_id UUID;
  file_firm_id UUID;
  file_proj_id UUID;
BEGIN
  IF TG_TABLE_NAME = 'projects' THEN
    SELECT firm_id INTO client_firm_id FROM clients WHERE id = NEW.client_id;
    IF client_firm_id IS NULL OR client_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Organization isolation violation: client % does not belong to firm %', NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_folders' THEN
    SELECT firm_id INTO proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Organization isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_milestones' THEN
    SELECT firm_id INTO proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Milestone isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'files' THEN
    IF NEW.folder_id IS NULL THEN
      IF NEW.deleted_at IS NULL THEN
        RAISE EXCEPTION 'Target folder does not exist';
      END IF;
    ELSE
      SELECT project_id, firm_id INTO folder_proj_id, folder_firm_id FROM project_folders WHERE id = NEW.folder_id;
      IF folder_proj_id IS NULL THEN
        RAISE EXCEPTION 'Target folder does not exist';
      END IF;
      IF folder_proj_id <> NEW.project_id OR folder_firm_id <> NEW.firm_id THEN
        RAISE EXCEPTION 'Isolation violation: folder % does not match project % / firm %', NEW.folder_id, NEW.project_id, NEW.firm_id;
      END IF;
    END IF;

    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'design_revisions' THEN
    SELECT firm_id, project_id INTO file_firm_id, file_proj_id FROM files WHERE id = NEW.file_id;
    IF file_firm_id IS NULL OR file_firm_id <> NEW.firm_id OR file_proj_id <> NEW.project_id THEN
      RAISE EXCEPTION 'Revision isolation violation: file % does not belong to project % / firm %', NEW.file_id, NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'presentations' THEN
    SELECT firm_id INTO proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Presentation isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_reminders' THEN
    IF NEW.project_id IS NOT NULL THEN
      SELECT firm_id INTO proj_firm_id FROM projects WHERE id = NEW.project_id;
      IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
        RAISE EXCEPTION 'Reminder isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'payments' THEN
    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Payment isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'design_suggestions' THEN
    SELECT firm_id INTO cat_firm_id FROM suggestion_categories WHERE id = NEW.category_id;
    IF cat_firm_id IS NULL OR cat_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Suggestion isolation violation: category % does not belong to firm %', NEW.category_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'suggestion_images' THEN
    SELECT firm_id INTO sug_firm_id FROM design_suggestions WHERE id = NEW.suggestion_id;
    IF sug_firm_id IS NULL OR sug_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Suggestion image isolation violation: suggestion % does not belong to firm %', NEW.suggestion_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_suggestions' THEN
    SELECT firm_id INTO sug_firm_id FROM design_suggestions WHERE id = NEW.suggestion_id;
    IF sug_firm_id IS NULL OR sug_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Project suggestion isolation violation: suggestion % does not belong to firm %', NEW.suggestion_id, NEW.firm_id;
    END IF;
    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Project suggestion isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_projects_isolation ON projects;
CREATE TRIGGER trg_projects_isolation
BEFORE INSERT OR UPDATE ON projects
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_folders_isolation ON project_folders;
CREATE TRIGGER trg_folders_isolation
BEFORE INSERT OR UPDATE ON project_folders
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_milestones_isolation ON project_milestones;
CREATE TRIGGER trg_milestones_isolation
BEFORE INSERT OR UPDATE ON project_milestones
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_files_isolation ON files;
CREATE TRIGGER trg_files_isolation
BEFORE INSERT OR UPDATE ON files
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_payments_isolation ON payments;
CREATE TRIGGER trg_payments_isolation
BEFORE INSERT OR UPDATE ON payments
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_suggestions_isolation ON design_suggestions;
CREATE TRIGGER trg_suggestions_isolation
BEFORE INSERT OR UPDATE ON design_suggestions
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_suggestion_images_isolation ON suggestion_images;
CREATE TRIGGER trg_suggestion_images_isolation
BEFORE INSERT OR UPDATE ON suggestion_images
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_project_suggestions_isolation ON project_suggestions;
CREATE TRIGGER trg_project_suggestions_isolation
BEFORE INSERT OR UPDATE ON project_suggestions
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_revisions_isolation ON design_revisions;
CREATE TRIGGER trg_revisions_isolation
BEFORE INSERT OR UPDATE ON design_revisions
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_presentations_isolation ON presentations;
CREATE TRIGGER trg_presentations_isolation
BEFORE INSERT OR UPDATE ON presentations
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

DROP TRIGGER IF EXISTS trg_reminders_isolation ON project_reminders;
CREATE TRIGGER trg_reminders_isolation
BEFORE INSERT OR UPDATE ON project_reminders
FOR EACH ROW EXECUTE FUNCTION enforce_firm_and_project_isolation();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_firm ON users(firm_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user_id ON users(auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_logs_firm ON email_logs(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verification_user ON email_verification_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_clients_firm ON clients(firm_id);
CREATE INDEX IF NOT EXISTS idx_projects_firm_client ON projects(firm_id, client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(firm_id, status);
CREATE INDEX IF NOT EXISTS idx_folders_firm_project ON project_folders(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_files_firm_project_folder ON files(firm_id, project_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_files_firm_active ON files(firm_id, deleted_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_batch ON files(firm_id, project_id, folder_id, upload_batch_id);
CREATE INDEX IF NOT EXISTS idx_files_kind ON files(firm_id, file_kind);
CREATE INDEX IF NOT EXISTS idx_files_fav ON files(firm_id, is_favorite) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_revisions_file ON design_revisions(firm_id, file_id, version_number);
CREATE INDEX IF NOT EXISTS idx_presentations_proj ON presentations(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_reminders_firm_due ON project_reminders(firm_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_notifications_firm ON notifications(firm_id, is_read, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_firm_key ON notifications(firm_id, notif_key) WHERE notif_key <> '';
CREATE INDEX IF NOT EXISTS idx_backups_firm ON backup_records(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_firm_project ON payments(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(firm_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_milestones_firm_due ON project_milestones(firm_id, project_id, due_date);
CREATE INDEX IF NOT EXISTS idx_activity_firm_created ON activity_logs(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suggestion_categories_firm ON suggestion_categories(firm_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_firm_category ON design_suggestions(firm_id, category_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_batch ON design_suggestions(firm_id, upload_batch_id);
CREATE INDEX IF NOT EXISTS idx_suggestion_images_sug ON suggestion_images(firm_id, suggestion_id);
CREATE INDEX IF NOT EXISTS idx_project_suggestions_proj ON project_suggestions(firm_id, project_id);

-- Query indexes for list, gallery, financial and workspace screens.
CREATE INDEX IF NOT EXISTS idx_payments_firm_client ON payments(firm_id, client_id);
CREATE INDEX IF NOT EXISTS idx_payments_firm_project_date ON payments(firm_id, project_id, payment_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_firm_status_date ON payments(firm_id, status, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_files_firm_client_project ON files(firm_id, client_id, project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_files_firm_project_active ON files(firm_id, project_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_files_firm_kind_created ON files(firm_id, file_kind, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_milestones_firm_status ON project_milestones(firm_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_reminders_project ON project_reminders(firm_id, project_id, due_date);
CREATE INDEX IF NOT EXISTS idx_suggestions_firm_created ON design_suggestions(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_firm_created ON notifications(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recycle_files_firm_deleted ON files(firm_id, deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clients_firm_created ON clients(firm_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_projects_firm_created ON projects(firm_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_active_lookup ON user_sessions(id, user_id) WHERE revoked_at IS NULL;

-- Archive for soft-deleted records that are not files/clients/projects.
-- Rows stay here until an authorised user restores or permanently deletes them.
CREATE TABLE IF NOT EXISTS deleted_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id UUID,
  project_id UUID,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_deleted_records_firm ON deleted_records(firm_id, deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_deleted_records_entity ON deleted_records(firm_id, entity_type, entity_id);
