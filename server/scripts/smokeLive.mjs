import assert from 'node:assert/strict';
import { env } from '../src/config/env.js';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from '../src/services/supabaseClient.js';
import { listStorageObjects, parseCliArgs } from './lib/scriptHelpers.js';

/**
 * Live end-to-end smoke check against the running server and live Supabase project.
 *
 * Usage:
 *   node scripts/smokeLive.mjs --password='OwnerPassword' [--base-url=http://127.0.0.1:5000/api]
 *
 * Creates one temporary client/project, uploads files, records a manual payment,
 * exports PDF/CSV, tests recycle bin restore/purge and cloud backup, then removes
 * every temporary record and storage object.
 */

const cli = parseCliArgs(process.argv.slice(2));
const email = env.allowedLoginEmail;
const password = cli.password || process.env.SMOKE_PASSWORD || '';
const baseUrl = (cli.baseUrl || `http://127.0.0.1:${env.port}/api`).replace(/\/$/, '');

if (!email) throw new Error('ALLOWED_LOGIN_EMAIL must be set in .env for the smoke check.');
if (!password) throw new Error('Pass the owner password with --password=... (or SMOKE_PASSWORD env).');

function makePdfBuf(tag) {
  return Buffer.from(
    `%PDF-1.4\n% ${tag}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n`
  );
}

function makePngBuf(tag) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
    Buffer.from(tag)
  ]);
}

function createClient(base) {
  let cookieHeader = '';
  return {
    async fetch(path, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (cookieHeader) headers.Cookie = cookieHeader;
      if (options.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(options.json);
      }
      const res = await fetch(`${base}${path}`, { ...options, headers });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const nextCookie = setCookie.split(';')[0];
        if (!nextCookie.endsWith('=;')) cookieHeader = nextCookie;
      }
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? await res.json()
        : ct.includes('text/') || ct.includes('csv')
          ? await res.text()
          : await res.arrayBuffer();
      return { status: res.status, headers: res.headers, data, contentType: ct };
    }
  };
}

async function countFirmStorageObjects(firmId) {
  if (!isSupabaseAdminConfigured()) return -1;
  const keys = await listStorageObjects(
    getSupabaseAdmin(),
    env.supabase.storageBucket,
    `firms/${firmId}`
  );
  return keys.length;
}

// Soft-delete a temporary file, then permanently remove it from the recycle bin.
async function forceDeleteFile(api, id) {
  const del = await api.fetch(`/files/${id}`, { method: 'DELETE' }).catch(() => null);
  if (del?.status === 200) {
    await api.fetch(`/recycle-bin/${id}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function main() {
  const api = createClient(baseUrl);
  let clientId = null;
  let projectId = null;
  let paymentId = null;
  let backupId = null;
  let firmId = null;
  const uploadedFileIds = [];
  let loggedIn = false;

  console.log(`Live smoke check against ${baseUrl}`);
  try {
    const health = await api.fetch('/health');
    assert.equal(health.status, 200, 'Health endpoint must respond 200');

    const config = await api.fetch('/auth/config');
    assert.equal(config.status, 200);
    assert.equal(config.data.singleUserMode, true, 'Single-owner email lockdown must be active');
    assert.equal(config.data.supabaseEnabled, true, 'Supabase integration must be active');
    assert.equal(config.data.resendConfigured, true, 'Resend email must be configured');

    const demoDeny = await api.fetch('/auth/login', {
      method: 'POST',
      json: { email: 'architect@studioatelier.in', password: 'Studio@2026' }
    });
    assert.equal(demoDeny.status, 403, 'Old demo account must be blocked');
    console.log('  [OK] auth config + single-owner lockdown + demo login blocked');

    const login = await api.fetch('/auth/login', {
      method: 'POST',
      json: { email, password }
    });
    assert.equal(login.status, 200, `Owner login failed: ${JSON.stringify(login.data)}`);
    assert.equal(login.data.user.email, email);
    assert.ok(login.data.supabaseSession?.access_token, 'Hybrid login must return a Supabase session');
    assert.ok(login.data.studio?.id, 'Studio profile must be returned');
    firmId = login.data.studio.id;
    loggedIn = true;
    console.log('  [OK] owner login through Supabase Auth + local session');

    const clientRes = await api.fetch('/clients', {
      method: 'POST',
      json: {
        full_name: 'ZZ Live Smoke Client',
        phone: '+91 90000 00000',
        email: 'smoke@example.local',
        project_name: 'ZZ Live Smoke Project',
        project_location: 'Pune',
        start_date: '2026-12-01',
        expected_completion_date: '2027-06-01',
        project_status: 'Designing',
        total_amount: 100000
      }
    });
    assert.equal(clientRes.status, 201, `Client create failed: ${JSON.stringify(clientRes.data)}`);
    clientId = clientRes.data.client.id;
    projectId = clientRes.data.project.id;

    const foldersRes = await api.fetch(`/projects/${projectId}/folders`);
    assert.equal(foldersRes.status, 200);
    assert.equal(foldersRes.data.folders.length, 10);
    const plansFolderId = foldersRes.data.folders[0].id;
    console.log('  [OK] client + project + 10 default folders');

    const pdfBytes = makePdfBuf('live-smoke-plan');
    const pngBytes = makePngBuf('live-smoke-render');
    const uploadFd = new FormData();
    uploadFd.append('files', new Blob([pdfBytes], { type: 'application/pdf' }), 'smoke-plan-A101.pdf');
    uploadFd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'smoke-render.png');
    uploadFd.append('drawing_type', '2D Floor Plan');
    const uploadRes = await api.fetch(
      `/projects/${projectId}/folders/${plansFolderId}/files`,
      { method: 'POST', body: uploadFd }
    );
    assert.equal(uploadRes.status, 201, `Upload failed: ${JSON.stringify(uploadRes.data)}`);
    assert.equal(uploadRes.data.files.length, 2);
    for (const f of uploadRes.data.files) {
      uploadedFileIds.push(f.id);
      assert.equal(f.storage_provider, 'supabase', 'Uploads must go to Supabase private storage');
      assert.ok(String(f.storage_url).startsWith('supabase://'), 'Stored URL must point to Supabase');
    }
    const pdfFileId = uploadRes.data.files[0].id;
    const pngFileId = uploadRes.data.files[1].id;
    console.log('  [OK] private upload to Supabase storage');

    const streamRes = await api.fetch(`/files/${pdfFileId}/content`);
    assert.equal(streamRes.status, 200);
    assert.deepEqual(Buffer.from(streamRes.data), pdfBytes, 'Streamed PDF bytes must match upload');

    const plansRes = await api.fetch(`/files/plans-designs?project_id=${projectId}`);
    assert.equal(plansRes.status, 200);
    assert.ok(plansRes.data.files.some((f) => f.id === pdfFileId));

    const galleryRes = await api.fetch(`/files/gallery?project_id=${projectId}`);
    assert.equal(galleryRes.status, 200);
    assert.ok(galleryRes.data.images.some((i) => i.id === pngFileId));
    console.log('  [OK] private stream + plans list + gallery list');

    const payFd = new FormData();
    payFd.append('project_id', projectId);
    payFd.append('payment_type', 'Advance');
    payFd.append('amount', '100000');
    payFd.append('payment_date', '2026-12-15');
    payFd.append('payment_method', 'UPI');
    payFd.append('status', 'Received');
    payFd.append('receipt', new Blob([makePdfBuf('live-smoke-receipt')], { type: 'application/pdf' }), 'smoke-receipt.pdf');
    const payRes = await api.fetch('/payments', { method: 'POST', body: payFd });
    assert.equal(payRes.status, 201, `Payment create failed: ${JSON.stringify(payRes.data)}`);
    paymentId = payRes.data.payment.id;
    if (payRes.data.payment.receipt_file_id) uploadedFileIds.push(payRes.data.payment.receipt_file_id);
    assert.equal(Number(payRes.data.payment.amount), 100000);

    const summary = await api.fetch(`/projects/${projectId}`);
    assert.equal(summary.status, 200);
    assert.equal(Number(summary.data.project.received_amount), 100000);
    console.log('  [OK] manual payment + receipt upload');

    const pdfReport = await api.fetch(`/projects/${projectId}/report-pdf`, {
      method: 'POST',
      json: { includeOverview: true, includePhotos: true, includeFinancials: true }
    });
    assert.equal(pdfReport.status, 200);
    assert.equal(pdfReport.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(pdfReport.data).subarray(0, 5).toString('ascii'), '%PDF-');

    const csvReport = await api.fetch('/reports/export');
    assert.equal(csvReport.status, 200);
    assert.ok(csvReport.contentType.includes('text/csv'), 'CSV export must return text/csv');
    assert.ok(String(csvReport.data).length > 0);
    console.log('  [OK] PDF report + CSV financial export');

    const softDel = await api.fetch(`/files/${pngFileId}`, { method: 'DELETE' });
    assert.equal(softDel.status, 200);
    const binRes = await api.fetch(`/recycle-bin?project_id=${projectId}`);
    assert.equal(binRes.status, 200);
    assert.ok(binRes.data.items.some((it) => it.id === pngFileId));
    const binPreview = await api.fetch(`/recycle-bin/${pngFileId}/content`);
    assert.equal(binPreview.status, 200);
    const restored = await api.fetch(`/recycle-bin/${pngFileId}/restore`, {
      method: 'POST',
      json: {}
    });
    assert.equal(restored.status, 200);
    const restoredStream = await api.fetch(`/files/${pngFileId}/content`);
    assert.equal(restoredStream.status, 200);
    console.log('  [OK] recycle bin soft delete + preview + restore');

    const backupRes = await api.fetch('/storage/backups', {
      method: 'POST',
      json: { backup_name: 'ZZ Live Smoke Backup', backup_type: 'full' }
    });
    assert.equal(backupRes.status, 201, `Backup failed: ${JSON.stringify(backupRes.data)}`);
    backupId = backupRes.data.backup.id;
    assert.equal(backupRes.data.backup.status, 'completed');
    assert.ok(backupRes.data.backup.checksum_sha256.length === 64);
    assert.ok(backupRes.data.backup.manifest_json?.cloudBackup?.archiveKey, 'Backup must mirror to Supabase');

    const backupDl = await api.fetch(`/storage/backups/${backupId}/download`);
    assert.equal(backupDl.status, 200);
    const dlBuf = Buffer.from(backupDl.data);
    assert.equal(dlBuf[0], 0x1f);
    assert.equal(dlBuf[1], 0x8b, 'Downloaded cloud backup must be gzip');
    console.log('  [OK] verified backup mirrored to Supabase + download');

    if (isSupabaseAdminConfigured()) {
      const cloudCount = await countFirmStorageObjects(firmId);
      assert.ok(cloudCount >= 2, `Expected live storage objects for backup test, got ${cloudCount}`);
    }

    console.log('LIVE SMOKE CHECK PASSED (temporary records will now be removed).');
  } finally {
    if (loggedIn) {
      try {
        if (paymentId) {
          await api.fetch(`/payments/${paymentId}`, { method: 'DELETE' }).catch(() => {});
        }
        if (projectId) {
          const listRes = await api.fetch(`/projects/${projectId}/files`).catch(() => null);
          const ids = new Set(uploadedFileIds);
          for (const f of listRes?.data?.files || []) ids.add(f.id);
          for (const id of ids) await forceDeleteFile(api, id);
        }
        if (clientId) {
          await api.fetch(`/clients/${clientId}`, { method: 'DELETE' }).catch(() => {});
        }
        if (backupId) {
          await api.fetch(`/storage/backups/${backupId}`, { method: 'DELETE' }).catch(() => {});
        }
        const remaining = await api.fetch('/clients').catch(() => null);
        console.log(`Cleanup complete. Remaining clients: ${remaining?.data?.clients?.length ?? 'unknown'}`);
        if (isSupabaseAdminConfigured() && firmId) {
          const cloudCount = await countFirmStorageObjects(firmId);
          console.log(`Remaining firm storage objects: ${cloudCount}`);
        }
      } catch (cleanupErr) {
        console.error('Cleanup warning:', cleanupErr.message);
      }
    }
  }
}

main().catch((err) => {
  console.error('\n[LIVE SMOKE FAILED]', err.message);
  process.exit(1);
});
