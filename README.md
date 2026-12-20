# ArchitectERP — Architecture Business Management ERP

A dedicated multi-firm ERP web application built specifically for architects and architecture studios to manage clients, isolated client project workspaces, architectural plans & drawings, persistent image & document libraries, manual payment records, timelines, and practice analytics.

## Tech Stack

- **Frontend:** React 18, Vite, Bootstrap 5, React Router, Lucide React
- **Backend:** Node.js, Express.js, Multer, PDFKit, `@aws-sdk/client-s3`
- **Database:** PostgreSQL (`pg` Pool for external PostgreSQL, with persistent embedded `@electric-sql/pglite` fallback when `DATABASE_URL` is unset)
- **Authentication:** Architect-only session authentication using `crypto.scrypt` password hashing, PostgreSQL-backed `user_sessions`, password reset tokens, and authorized firm onboarding (`FIRM_REGISTRATION_KEY`)
- **Storage:** Pluggable persistent object storage (`local` isolated directory tree `uploads/firms/<firmId>/projects/<projectId>/<folderId>/...`, S3-compatible object storage via `@aws-sdk/client-s3`, and signed Cloudinary REST API storage)
- **Payments:** Manual financial record management only (advance, installments, milestones, balances, receipts, and invoices — no online payment checkout)

## Quick Start

1. **Install dependencies:**
   ```bash
   npm run install:all
   ```
2. **Initialize & seed PostgreSQL database:**
   ```bash
   npm run db:init
   ```
3. **Run development servers** (Express API on `:5000` + Vite React on `:5173`):
   ```bash
   npm run dev
   ```
4. **Build & run production server** (serves React app + API on `http://localhost:5000`):
   ```bash
   npm run build
   npm start
   ```

## Initial Studio Credentials

Configure your initial Studio Owner credentials and `FIRM_REGISTRATION_KEY` in `.env` (copy from `.env.example`). Never commit `.env` or hardcode passwords in documentation or client bundles.

## Verification

Run the end-to-end API, multi-firm organization isolation, password reset, payment balance, and restart persistence test suite:
```bash
npm run test:api
```
