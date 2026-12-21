-- ============================================================================
-- ArchitectERP - Complete Supabase PostgreSQL + Auth + RLS + Storage Migration
-- Run in Supabase SQL Editor or via Supabase CLI (`supabase db push`)
-- Safe and idempotent: preserves existing data if tables already exist.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Core Organization & Identity Tables
CREATE TABLE IF NOT EXISTS public.firms (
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

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'Principal Architect' CHECK (
    role IN (
      'Studio Owner',
      'Super Admin',
      'Administrator',
      'Architect',
      'Staff',
      'Principal Architect',
      'Senior Architect',
      'Project Architect',
      'Interior Lead',
      'Studio Admin'
    )
  ),
  phone TEXT DEFAULT '',
  avatar_initials TEXT NOT NULL DEFAULT 'AR',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  user_agent TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID REFERENCES public.firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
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

-- 2. Architecture Clients, Projects & Isolated Folders
CREATE TABLE IF NOT EXISTS public.clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  name_prefix TEXT NOT NULL DEFAULT '',
  display_name TEXT GENERATED ALWAYS AS (TRIM(BOTH ' ' FROM COALESCE(NULLIF(name_prefix, ''), '') || CASE WHEN NULLIF(name_prefix, '') IS NOT NULL AND full_name <> '' THEN ' ' ELSE '' END || full_name)) STORED,
  phone TEXT NOT NULL,
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  company TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS name_prefix TEXT NOT NULL DEFAULT '';
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS display_name TEXT GENERATED ALWAYS AS (TRIM(BOTH ' ' FROM COALESCE(NULLIF(name_prefix, ''), '') || CASE WHEN NULLIF(name_prefix, '') IS NOT NULL AND full_name <> '' THEN ' ' ELSE '' END || full_name)) STORED;

CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_code TEXT NOT NULL,
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  start_date DATE NOT NULL,
  expected_completion_date DATE,
  actual_completion_date DATE,
  status TEXT NOT NULL DEFAULT 'Planning' CHECK (
    status IN ('Planning', 'Designing', 'In Progress', 'On Hold', 'Delayed', 'Completed', 'Cancelled')
  ),
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  cover_image_file_id UUID,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, project_code)
);

CREATE TABLE IF NOT EXISTS public.project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'custom',
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, name)
);

-- 3. Persistent File Metadata, Design Revisions & Presentations
CREATE TABLE IF NOT EXISTS public.files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES public.project_folders(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'supabase',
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
  deleted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  original_folder_name TEXT DEFAULT '',
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.design_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES public.project_folders(id) ON DELETE SET NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  revision_label TEXT DEFAULT '',
  description TEXT DEFAULT '',
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'supabase',
  storage_url TEXT DEFAULT '',
  file_url TEXT NOT NULL DEFAULT '',
  storage_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  mime_type TEXT NOT NULL,
  file_ext TEXT NOT NULL DEFAULT '',
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (file_id, version_number)
);

CREATE TABLE IF NOT EXISTS public.presentations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT DEFAULT '',
  selected_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Financial Records, Timeline, Reminders, Notifications, Backups & Suggestions
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  receipt_number TEXT NOT NULL,
  payment_type TEXT NOT NULL DEFAULT 'Installment' CHECK (
    payment_type IN ('Advance', 'Installment', 'Milestone', 'Final Settlement')
  ),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer (NEFT/RTGS)',
  transaction_ref TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Received' CHECK (status IN ('Received', 'Pending', 'Cancelled')),
  receipt_file_id UUID REFERENCES public.files(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  recorded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, receipt_number)
);

CREATE TABLE IF NOT EXISTS public.project_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  due_date DATE NOT NULL,
  completed_at DATE,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Completed', 'Delayed')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  due_date DATE NOT NULL,
  due_time TEXT DEFAULT '09:00',
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed', 'Dismissed')),
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  notif_key TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent', 'success')),
  entity_type TEXT DEFAULT '',
  entity_id UUID,
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT 'System',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.suggestion_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (firm_id, name)
);

CREATE TABLE IF NOT EXISTS public.design_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.suggestion_categories(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  upload_batch_id TEXT DEFAULT '',
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.suggestion_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  suggestion_id UUID NOT NULL REFERENCES public.design_suggestions(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'supabase',
  storage_url TEXT DEFAULT '',
  file_url TEXT NOT NULL DEFAULT '',
  storage_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  suggestion_id UUID NOT NULL REFERENCES public.design_suggestions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'Suggested' CHECK (status IN ('Suggested', 'Shortlisted', 'Approved', 'Rejected')),
  architect_notes TEXT DEFAULT '',
  assigned_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, suggestion_id)
);

CREATE TABLE IF NOT EXISTS public.backup_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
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
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- 5. Indexes for High-Scale Asset Libraries & Organization Queries
CREATE INDEX IF NOT EXISTS idx_users_firm ON public.users(firm_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user_id ON public.users(auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_user ON public.user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_firm ON public.email_logs(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verification_user ON public.email_verification_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_clients_firm ON public.clients(firm_id);
CREATE INDEX IF NOT EXISTS idx_projects_firm_client ON public.projects(firm_id, client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects(firm_id, status);
CREATE INDEX IF NOT EXISTS idx_folders_firm_project ON public.project_folders(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_files_firm_project_folder ON public.files(firm_id, project_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_files_firm_active ON public.files(firm_id, deleted_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_batch ON public.files(firm_id, project_id, folder_id, upload_batch_id);
CREATE INDEX IF NOT EXISTS idx_files_kind ON public.files(firm_id, file_kind);
CREATE INDEX IF NOT EXISTS idx_files_fav ON public.files(firm_id, is_favorite) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_revisions_file ON public.design_revisions(firm_id, file_id, version_number);
CREATE INDEX IF NOT EXISTS idx_presentations_proj ON public.presentations(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_reminders_firm_due ON public.project_reminders(firm_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_notifications_firm ON public.notifications(firm_id, is_read, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_firm_key ON public.notifications(firm_id, notif_key) WHERE notif_key <> '';
CREATE INDEX IF NOT EXISTS idx_backups_firm ON public.backup_records(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_firm_project ON public.payments(firm_id, project_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments(firm_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_milestones_firm_due ON public.project_milestones(firm_id, project_id, due_date);
CREATE INDEX IF NOT EXISTS idx_activity_firm_created ON public.activity_logs(firm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suggestion_categories_firm ON public.suggestion_categories(firm_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_firm_category ON public.design_suggestions(firm_id, category_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_batch ON public.design_suggestions(firm_id, upload_batch_id);
CREATE INDEX IF NOT EXISTS idx_suggestion_images_sug ON public.suggestion_images(firm_id, suggestion_id);
CREATE INDEX IF NOT EXISTS idx_project_suggestions_proj ON public.project_suggestions(firm_id, project_id);

-- 6. Cross-Firm & Cross-Project Relational Isolation Trigger
CREATE OR REPLACE FUNCTION public.enforce_firm_and_project_isolation()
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
    SELECT firm_id INTO client_firm_id FROM public.clients WHERE id = NEW.client_id;
    IF client_firm_id IS NULL OR client_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Organization isolation violation: client % does not belong to firm %', NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_folders' THEN
    SELECT firm_id INTO proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Organization isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_milestones' THEN
    SELECT firm_id INTO proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Milestone isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'files' THEN
    IF NEW.folder_id IS NULL THEN
      IF NEW.deleted_at IS NULL THEN
        RAISE EXCEPTION 'Target folder does not exist';
      END IF;
    ELSE
      SELECT project_id, firm_id INTO folder_proj_id, folder_firm_id FROM public.project_folders WHERE id = NEW.folder_id;
      IF folder_proj_id IS NULL THEN
        RAISE EXCEPTION 'Target folder does not exist';
      END IF;
      IF folder_proj_id <> NEW.project_id OR folder_firm_id <> NEW.firm_id THEN
        RAISE EXCEPTION 'Isolation violation: folder % does not match project % / firm %', NEW.folder_id, NEW.project_id, NEW.firm_id;
      END IF;
    END IF;

    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'design_revisions' THEN
    SELECT firm_id, project_id INTO file_firm_id, file_proj_id FROM public.files WHERE id = NEW.file_id;
    IF file_firm_id IS NULL OR file_firm_id <> NEW.firm_id OR file_proj_id <> NEW.project_id THEN
      RAISE EXCEPTION 'Revision isolation violation: file % does not belong to project % / firm %', NEW.file_id, NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'presentations' THEN
    SELECT firm_id INTO proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Presentation isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_reminders' THEN
    IF NEW.project_id IS NOT NULL THEN
      SELECT firm_id INTO proj_firm_id FROM public.projects WHERE id = NEW.project_id;
      IF proj_firm_id IS NULL OR proj_firm_id <> NEW.firm_id THEN
        RAISE EXCEPTION 'Reminder isolation violation: project % does not belong to firm %', NEW.project_id, NEW.firm_id;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'payments' THEN
    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Payment isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'design_suggestions' THEN
    SELECT firm_id INTO cat_firm_id FROM public.suggestion_categories WHERE id = NEW.category_id;
    IF cat_firm_id IS NULL OR cat_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Suggestion isolation violation: category % does not belong to firm %', NEW.category_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'suggestion_images' THEN
    SELECT firm_id INTO sug_firm_id FROM public.design_suggestions WHERE id = NEW.suggestion_id;
    IF sug_firm_id IS NULL OR sug_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Suggestion image isolation violation: suggestion % does not belong to firm %', NEW.suggestion_id, NEW.firm_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'project_suggestions' THEN
    SELECT firm_id INTO sug_firm_id FROM public.design_suggestions WHERE id = NEW.suggestion_id;
    IF sug_firm_id IS NULL OR sug_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Project suggestion isolation violation: suggestion % does not belong to firm %', NEW.suggestion_id, NEW.firm_id;
    END IF;
    SELECT client_id, firm_id INTO proj_client_id, proj_firm_id FROM public.projects WHERE id = NEW.project_id;
    IF proj_client_id IS NULL OR proj_client_id <> NEW.client_id OR proj_firm_id <> NEW.firm_id THEN
      RAISE EXCEPTION 'Project suggestion isolation violation: project % does not match client % / firm %', NEW.project_id, NEW.client_id, NEW.firm_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';

DROP TRIGGER IF EXISTS trg_projects_isolation ON public.projects;
CREATE TRIGGER trg_projects_isolation BEFORE INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_folders_isolation ON public.project_folders;
CREATE TRIGGER trg_folders_isolation BEFORE INSERT OR UPDATE ON public.project_folders FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_milestones_isolation ON public.project_milestones;
CREATE TRIGGER trg_milestones_isolation BEFORE INSERT OR UPDATE ON public.project_milestones FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_files_isolation ON public.files;
CREATE TRIGGER trg_files_isolation BEFORE INSERT OR UPDATE ON public.files FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_payments_isolation ON public.payments;
CREATE TRIGGER trg_payments_isolation BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_suggestions_isolation ON public.design_suggestions;
CREATE TRIGGER trg_suggestions_isolation BEFORE INSERT OR UPDATE ON public.design_suggestions FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_suggestion_images_isolation ON public.suggestion_images;
CREATE TRIGGER trg_suggestion_images_isolation BEFORE INSERT OR UPDATE ON public.suggestion_images FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_project_suggestions_isolation ON public.project_suggestions;
CREATE TRIGGER trg_project_suggestions_isolation BEFORE INSERT OR UPDATE ON public.project_suggestions FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_revisions_isolation ON public.design_revisions;
CREATE TRIGGER trg_revisions_isolation BEFORE INSERT OR UPDATE ON public.design_revisions FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_presentations_isolation ON public.presentations;
CREATE TRIGGER trg_presentations_isolation BEFORE INSERT OR UPDATE ON public.presentations FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();
DROP TRIGGER IF EXISTS trg_reminders_isolation ON public.project_reminders;
CREATE TRIGGER trg_reminders_isolation BEFORE INSERT OR UPDATE ON public.project_reminders FOR EACH ROW EXECUTE FUNCTION public.enforce_firm_and_project_isolation();

-- 7. Private Non-Exposed Supabase Auth Helpers for Row Level Security (RLS)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

DROP FUNCTION IF EXISTS public.architect_current_firm_id() CASCADE;
DROP FUNCTION IF EXISTS public.architect_current_role() CASCADE;
DROP FUNCTION IF EXISTS public.architect_is_owner_or_admin() CASCADE;

CREATE OR REPLACE FUNCTION private.architect_current_firm_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT firm_id
  FROM public.users
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND (auth_user_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.architect_current_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.users
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND (auth_user_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.architect_is_owner_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    private.architect_current_role() IN (
      'Studio Owner',
      'Super Admin',
      'Administrator',
      'Principal Architect',
      'Studio Admin'
    ),
    FALSE
  );
$$;

REVOKE ALL ON FUNCTION private.architect_current_firm_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.architect_current_firm_id() TO authenticated;
REVOKE ALL ON FUNCTION private.architect_current_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.architect_current_role() TO authenticated;
REVOKE ALL ON FUNCTION private.architect_is_owner_or_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.architect_is_owner_or_admin() TO authenticated;

-- 8. Row Level Security (RLS) Policies — Zero Anonymous / Client Access
ALTER TABLE public.firms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.design_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presentations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suggestion_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.design_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suggestion_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_records ENABLE ROW LEVEL SECURITY;

-- Firms policies
DROP POLICY IF EXISTS firms_select_own ON public.firms;
CREATE POLICY firms_select_own ON public.firms FOR SELECT TO authenticated
  USING (id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS firms_update_admin ON public.firms;
CREATE POLICY firms_update_admin ON public.firms FOR UPDATE TO authenticated
  USING (id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()))
  WITH CHECK (id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

-- Users policies (strictly authorized firm staff; self-edits cannot escalate role/status/firm)
DROP POLICY IF EXISTS users_select_firm ON public.users;
CREATE POLICY users_select_firm ON public.users FOR SELECT TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS users_insert_admin ON public.users;
CREATE POLICY users_insert_admin ON public.users FOR INSERT TO authenticated
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

DROP POLICY IF EXISTS users_update_self_or_admin ON public.users;
DROP POLICY IF EXISTS users_update_admin ON public.users;
DROP POLICY IF EXISTS users_update_self_profile ON public.users;
DROP POLICY IF EXISTS users_update_firm ON public.users;
CREATE POLICY users_update_firm ON public.users FOR UPDATE TO authenticated
  USING (
    firm_id = (SELECT private.architect_current_firm_id())
    AND (
      (SELECT private.architect_is_owner_or_admin())
      OR auth_user_id = (SELECT auth.uid())
      OR id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    (
      firm_id = (SELECT private.architect_current_firm_id())
      AND (SELECT private.architect_is_owner_or_admin())
    )
    OR (
      firm_id = (SELECT private.architect_current_firm_id())
      AND (auth_user_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
      AND role = (SELECT private.architect_current_role())
      AND is_active = TRUE
    )
  );

-- Email logs policies (Owner/Admin only)
DROP POLICY IF EXISTS email_logs_select_admin ON public.email_logs;
CREATE POLICY email_logs_select_admin ON public.email_logs FOR SELECT TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

-- Standard Firm-Isolated Entity Policies (Clients, Projects, Folders, Files, Revisions, Presentations, Milestones, Reminders, Suggestions)
DROP POLICY IF EXISTS clients_firm_select ON public.clients;
CREATE POLICY clients_firm_select ON public.clients FOR SELECT TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS clients_firm_insert ON public.clients;
CREATE POLICY clients_firm_insert ON public.clients FOR INSERT TO authenticated WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS clients_firm_update ON public.clients;
CREATE POLICY clients_firm_update ON public.clients FOR UPDATE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id())) WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS clients_firm_delete_admin ON public.clients;
CREATE POLICY clients_firm_delete_admin ON public.clients FOR DELETE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

DROP POLICY IF EXISTS projects_firm_select ON public.projects;
CREATE POLICY projects_firm_select ON public.projects FOR SELECT TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS projects_firm_insert ON public.projects;
CREATE POLICY projects_firm_insert ON public.projects FOR INSERT TO authenticated WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS projects_firm_update ON public.projects;
CREATE POLICY projects_firm_update ON public.projects FOR UPDATE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id())) WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS projects_firm_delete_admin ON public.projects;
CREATE POLICY projects_firm_delete_admin ON public.projects FOR DELETE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

DROP POLICY IF EXISTS project_folders_firm_all ON public.project_folders;
CREATE POLICY project_folders_firm_all ON public.project_folders FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS files_firm_select ON public.files;
CREATE POLICY files_firm_select ON public.files FOR SELECT TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS files_firm_insert ON public.files;
CREATE POLICY files_firm_insert ON public.files FOR INSERT TO authenticated WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS files_firm_update ON public.files;
CREATE POLICY files_firm_update ON public.files FOR UPDATE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id())) WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));
DROP POLICY IF EXISTS files_firm_delete_admin ON public.files;
CREATE POLICY files_firm_delete_admin ON public.files FOR DELETE TO authenticated USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

DROP POLICY IF EXISTS revisions_firm_all ON public.design_revisions;
CREATE POLICY revisions_firm_all ON public.design_revisions FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS presentations_firm_all ON public.presentations;
CREATE POLICY presentations_firm_all ON public.presentations FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

-- Financials strictly protected for Owner & Administrator tiers
DROP POLICY IF EXISTS payments_admin_only ON public.payments;
CREATE POLICY payments_admin_only ON public.payments FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

DROP POLICY IF EXISTS milestones_firm_all ON public.project_milestones;
CREATE POLICY milestones_firm_all ON public.project_milestones FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS reminders_firm_all ON public.project_reminders;
CREATE POLICY reminders_firm_all ON public.project_reminders FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS notifications_firm_all ON public.notifications;
CREATE POLICY notifications_firm_all ON public.notifications FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS activity_logs_firm_all ON public.activity_logs;
CREATE POLICY activity_logs_firm_all ON public.activity_logs FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS suggestion_categories_firm_all ON public.suggestion_categories;
CREATE POLICY suggestion_categories_firm_all ON public.suggestion_categories FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS design_suggestions_firm_all ON public.design_suggestions;
CREATE POLICY design_suggestions_firm_all ON public.design_suggestions FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS suggestion_images_firm_all ON public.suggestion_images;
CREATE POLICY suggestion_images_firm_all ON public.suggestion_images FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

DROP POLICY IF EXISTS project_suggestions_firm_all ON public.project_suggestions;
CREATE POLICY project_suggestions_firm_all ON public.project_suggestions FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()));

-- Backups strictly restricted to Owner & Administrator tiers
DROP POLICY IF EXISTS backup_records_admin_only ON public.backup_records;
CREATE POLICY backup_records_admin_only ON public.backup_records FOR ALL TO authenticated
  USING (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()))
  WITH CHECK (firm_id = (SELECT private.architect_current_firm_id()) AND (SELECT private.architect_is_owner_or_admin()));

-- 9. Private Supabase Storage Bucket & Policies (Never Publicly Readable)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('architecterp-private', 'architecterp-private', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = 52428800;

DROP POLICY IF EXISTS archi_storage_select ON storage.objects;
CREATE POLICY archi_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'architecterp-private'
    AND (storage.foldername(name))[1] = 'firms'
    AND (storage.foldername(name))[2] = (SELECT private.architect_current_firm_id())::text
  );

DROP POLICY IF EXISTS archi_storage_insert ON storage.objects;
CREATE POLICY archi_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'architecterp-private'
    AND (storage.foldername(name))[1] = 'firms'
    AND (storage.foldername(name))[2] = (SELECT private.architect_current_firm_id())::text
  );

DROP POLICY IF EXISTS archi_storage_update ON storage.objects;
CREATE POLICY archi_storage_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'architecterp-private'
    AND (storage.foldername(name))[1] = 'firms'
    AND (storage.foldername(name))[2] = (SELECT private.architect_current_firm_id())::text
  )
  WITH CHECK (
    bucket_id = 'architecterp-private'
    AND (storage.foldername(name))[1] = 'firms'
    AND (storage.foldername(name))[2] = (SELECT private.architect_current_firm_id())::text
  );

DROP POLICY IF EXISTS archi_storage_delete ON storage.objects;
CREATE POLICY archi_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'architecterp-private'
    AND (storage.foldername(name))[1] = 'firms'
    AND (storage.foldername(name))[2] = (SELECT private.architect_current_firm_id())::text
    AND (SELECT private.architect_is_owner_or_admin())
  );
