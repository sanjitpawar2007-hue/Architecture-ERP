# ArchitectERP Supabase Setup Guide

## 1. Apply SQL Migration & Row Level Security (RLS)
Open your Supabase Dashboard -> **SQL Editor** and run:
- `supabase/migrations/001_architecterp_supabase.sql`

This creates all ArchitectERP tables, indexes, organization isolation triggers, Row Level Security (RLS) policies, and the private `architecterp-private` storage bucket (`public = false`).

## 2. Configure Supabase Authentication URLs
In Supabase Dashboard -> **Authentication -> URL Configuration**:
- **Site URL**: `https://your-production-domain.vercel.app` (or `http://localhost:5173` locally)
- **Redirect URLs**:
  - `http://localhost:5173/reset-password`
  - `http://localhost:5173/verify-email`
  - `https://your-production-domain.vercel.app/reset-password`
  - `https://your-production-domain.vercel.app/verify-email`
- Disable public open signup if you only want backend admin-service-role creation (`Authentication -> Providers -> Email`).

## 3. Migrate Existing Local PGlite Data & Uploads
With `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `STORAGE_PROVIDER=supabase` set in `.env`:
```bash
node server/scripts/migrateToSupabase.js --dry-run
node server/scripts/migrateToSupabase.js
```
