import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'architerp-verify-'));
const isolatedUploadDir = path.join(testRoot, 'uploads');
const isolatedBackupDir = path.join(testRoot, 'backups');
const isolatedPgliteDir = path.join(testRoot, 'pgdata');

// Isolate environment BEFORE dynamically importing server/src/* so dotenv never leaks live .env
process.env.NODE_ENV = 'test';
process.env.DB_MODE = 'pglite';
process.env.DATABASE_URL = '';
process.env.PGLITE_DATA_DIR = isolatedPgliteDir;
process.env.STORAGE_PROVIDER = 'local';
process.env.LOCAL_UPLOAD_DIR = isolatedUploadDir;
process.env.BACKUP_DIR = isolatedBackupDir;
process.env.MAX_UPLOAD_SIZE_MB = '100';
process.env.AUTH_PROVIDER = 'local';
process.env.ALLOWED_LOGIN_EMAIL = '';
process.env.ALLOW_DEV_RESET_PREVIEW = 'true';
process.env.ENABLE_DEMO_SEED = 'true';
process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_ANON_KEY = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.SUPABASE_JWT_SECRET = '';
process.env.RESEND_API_KEY = '';
process.env.AUTH_LOGIN_RATE_LIMIT_MAX = '25';
process.env.AUTH_SENSITIVE_RATE_LIMIT_MAX = '15';

const { createApp } = await import('../src/app.js');
const { runMigrations } = await import('../src/db/migrate.js');
const { seedDatabaseIfEmpty } = await import('../src/db/seed.js');
const { closeDb, query } = await import('../src/db/index.js');
const { env, validateProductionConfig } = await import('../src/config/env.js');
const { renderArchitectEmailTemplate } = await import('../src/services/emailService.js');
const { resetRateLimitStore } = await import('../src/middleware/rateLimit.js');
const { buildBackupTarGzBuffer, extractBackupTarGzBuffer } = await import(
  '../src/services/backupService.js'
);

function makeJpegBuf(tag) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), Buffer.from(tag)]);
}
function makePngBuf(tag) {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]), Buffer.from(tag)]);
}
function makeWebpBuf(tag) {
  return Buffer.concat([Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 '), Buffer.from(tag)]);
}
function makePdfBuf(tag) {
  return Buffer.from(`%PDF-1.4\n% ${tag}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n`);
}

function createClient(baseUrl) {
  let cookieHeader = '';
  return {
    getCookie: () => cookieHeader,
    setCookie: (c) => {
      cookieHeader = c;
    },
    async fetch(path, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (cookieHeader) headers.Cookie = cookieHeader;
      if (options.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(options.json);
      }
      const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const nextCookie = setCookie.split(';')[0];
        if (!nextCookie.endsWith('=;')) {
          cookieHeader = nextCookie;
        }
      }
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? await res.json()
        : ct.includes('text/')
          ? await res.text()
          : await res.arrayBuffer();
      return { status: res.status, headers: res.headers, data };
    }
  };
}

async function startTempServer() {
  await runMigrations();
  await seedDatabaseIfEmpty();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, rootUrl: `http://127.0.0.1:${port}`, apiUrl: `http://127.0.0.1:${port}/api` };
}

async function runVerification() {
  // === PHASE 1: Start Instance 1 ===
  let { server, rootUrl, apiUrl } = await startTempServer();
  const firm1 = createClient(apiUrl);
  const firm2 = createClient(apiUrl);

  let persistedFileId = null;
  let persistedInteriorIds = [];
  let persistedGalleryWebpId = null;
  let persistedProjectId = null;
  let persistedClientId = null;
  let persistedSuggestionId = null;
  let firm1SavedCookie = '';
  let firm2Id = null;

  try {
    // 1. Built React SPA HTML served cleanly
    const spaRes = await fetch(`${rootUrl}/`);
    assert.equal(spaRes.status, 200, 'Built frontend index.html should be served');
    const spaHtml = await spaRes.text();
    assert.ok(spaHtml.includes('ArchitectERP'));

    // 2. Unauthenticated rejection & no Razorpay endpoints
    const unauth = await firm1.fetch('/clients');
    assert.equal(unauth.status, 401);
    const noRazorpay = await firm1.fetch('/payments/razorpay/order', { method: 'POST', json: {} });
    assert.equal(noRazorpay.status, 401);

    // 3. Login + Logout + Session Revocation check
    const loginRes = await firm1.fetch('/auth/login', {
      method: 'POST',
      json: { email: env.seedAdmin.email, password: env.seedAdmin.password }
    });
    assert.equal(loginRes.status, 200);
    const oldSessionCookie = firm1.getCookie();

    const logoutRes = await firm1.fetch('/auth/logout', { method: 'POST' });
    assert.equal(logoutRes.status, 200);

    // Reusing revoked session cookie must fail with 401
    firm1.setCookie(oldSessionCookie);
    const afterLogoutMe = await firm1.fetch('/auth/me');
    assert.equal(afterLogoutMe.status, 401, 'Logged out session must be revoked in PostgreSQL');

    // Re-login cleanly
    firm1.setCookie('');
    const relogin = await firm1.fetch('/auth/login', {
      method: 'POST',
      json: { email: env.seedAdmin.email, password: env.seedAdmin.password }
    });
    assert.equal(relogin.status, 200);
    firm1SavedCookie = firm1.getCookie();

    // Verify no Razorpay endpoint exists even while authenticated
    const razorpayAuthed = await firm1.fetch('/payments/razorpay/order', { method: 'POST', json: {} });
    assert.equal(razorpayAuthed.status, 404, 'Online payment endpoints must not exist');

    // 4. Dashboard 7 KPIs & recent uploads check
    const dash = await firm1.fetch('/dashboard/overview');
    assert.equal(dash.status, 200);
    assert.ok(dash.data.stats.total_clients >= 5);
    assert.ok(dash.data.stats.total_projects >= 5);
    assert.ok(Number(dash.data.stats.total_project_value) > 0);
    assert.ok(Number(dash.data.stats.total_amount_received) > 0);
    assert.ok(Number(dash.data.stats.total_pending_amount) >= 0);

    // 5. Authorized Firm Registration + Organization-level Isolation + Forgot/Reset Password
    const badFirmReg = await firm2.fetch('/auth/register-firm', {
      method: 'POST',
      json: {
        authorization_code: 'WRONG-CODE',
        firm_name: 'Unauthorized Public Firm',
        full_name: 'Outsider',
        email: 'outsider@test.local',
        password: 'Password123'
      }
    });
    assert.equal(badFirmReg.status, 403, 'Unauthorized firm registration must be rejected');

    const regRes = await firm2.fetch('/auth/register-firm', {
      method: 'POST',
      json: {
        authorization_code: env.firmRegistrationKey,
        firm_name: 'Verify Meridian Studio',
        full_name: 'Ar. Ananya Verify',
        email: 'ananya.verify@meridian.local',
        phone: '+91 98000 33333',
        password: 'InitialPassword123'
      }
    });
    assert.equal(regRes.status, 201);
    firm2Id = regRes.data.studio.id;

    // Forgot password & reset password flow on Firm 2 user
    const forgotRes = await firm2.fetch('/auth/forgot-password', {
      method: 'POST',
      json: { email: 'ananya.verify@meridian.local' }
    });
    assert.equal(forgotRes.status, 200);
    assert.ok(forgotRes.data.devResetToken, 'Dev password reset token should be issued');

    const resetRes = await firm2.fetch('/auth/reset-password', {
      method: 'POST',
      json: {
        token: forgotRes.data.devResetToken,
        new_password: 'UpdatedPassword456'
      }
    });
    assert.equal(resetRes.status, 200);

    // Sign in with new password
    firm2.setCookie('');
    const loginNewPass = await firm2.fetch('/auth/login', {
      method: 'POST',
      json: { email: 'ananya.verify@meridian.local', password: 'UpdatedPassword456' }
    });
    assert.equal(loginNewPass.status, 200, 'Login with reset password must succeed');

    // Organization isolation check: Firm 2 must see 0 clients, 0 projects, 0 images of Firm 1
    const firm2Dash = await firm2.fetch('/dashboard/overview');
    assert.equal(firm2Dash.data.stats.total_clients, 0, 'Firm 2 must not see Firm 1 clients');
    assert.equal(firm2Dash.data.stats.total_projects, 0, 'Firm 2 must not see Firm 1 projects');
    assert.equal(firm2Dash.data.stats.total_images, 0, 'Firm 2 must not see Firm 1 images');

    // 6. Client + Multiple Projects + 10 Default Folders + Custom Folder + Upload + Payment Math in Firm 1
    const clientRes = await firm1.fetch('/clients', {
      method: 'POST',
      json: {
        full_name: 'Verify Multi-Project Client',
        phone: '+91 90000 55555',
        email: 'multi@client.local',
        project_name: 'Primary Residence Villa',
        project_location: 'Pune',
        start_date: '2026-12-01',
        expected_completion_date: '2027-06-01',
        project_status: 'Designing',
        total_amount: 1000000
      }
    });
    assert.equal(clientRes.status, 201);
    persistedClientId = clientRes.data.client.id;
    persistedProjectId = clientRes.data.project.id;

    // Assign second project to the same client
    const proj2Res = await firm1.fetch('/projects', {
      method: 'POST',
      json: {
        client_id: persistedClientId,
        name: 'Guest House Pavilion',
        location: 'Pune',
        start_date: '2026-12-10',
        status: 'Planning',
        total_amount: 500000
      }
    });
    assert.equal(proj2Res.status, 201);
    const proj2Id = proj2Res.data.project.id;

    const folders1 = await firm1.fetch(`/projects/${persistedProjectId}/folders`);
    assert.equal(folders1.data.folders.length, 10);
    assert.equal(folders1.data.folders[0].name, 'Plans & Drawings');
    assert.equal(folders1.data.folders[1].name, 'Exterior');
    assert.equal(folders1.data.folders[2].name, 'Interior');
    assert.equal(folders1.data.folders[9].name, 'Documents');

    const plansFolderId = folders1.data.folders[0].id;
    const exteriorFolderId = folders1.data.folders[1].id;
    const interiorFolderId = folders1.data.folders[2].id;
    const furnitureFolderId = folders1.data.folders[3].id;

    // Storage status check (capacity, write permission, limits)
    const storageStatusRes = await firm1.fetch('/files/storage-status');
    assert.equal(storageStatusRes.status, 200);
    assert.ok(['local', 's3', 'cloudinary'].includes(storageStatusRes.data.activeProvider));
    assert.equal(storageStatusRes.data.writable, true, 'Storage directory must be writable');
    assert.equal(storageStatusRes.data.maxBatchFiles, 20);
    assert.equal(storageStatusRes.data.maxUploadSizeMb, 100);
    assert.ok(storageStatusRes.data.availableGb > 0, 'Disk space check must report positive free GB');

    // Upload PDF architectural drawing to Plans & Drawings + CAD .dwg
    const planFd = new FormData();
    planFd.append('files', new Blob([makePdfBuf('ground-floor-plan-v1')], { type: 'application/pdf' }), 'floor-plan-A101.pdf');
    planFd.append('files', new Blob([Buffer.from('AC1032 dummy dwg CAD stream')], { type: 'application/acad' }), 'structural-grid.dwg');
    planFd.append('drawing_type', '2D Floor Plan');
    const planUpRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${plansFolderId}/files`,
      { method: 'POST', body: planFd }
    );
    assert.equal(planUpRes.status, 201);
    assert.equal(planUpRes.data.files.length, 2);
    const plansList = await firm1.fetch(`/files/plans-designs?project_id=${persistedProjectId}`);
    assert.equal(plansList.status, 200);
    assert.equal(plansList.data.files.length, 2);

    // Upload Furniture image + Custom Folder creation & upload
    const furnFd = new FormData();
    furnFd.append('files', new Blob([makeJpegBuf('custom-dining-table')], { type: 'image/jpeg' }), 'walnut-table.jpg');
    const furnUpRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${furnitureFolderId}/files`,
      { method: 'POST', body: furnFd }
    );
    assert.equal(furnUpRes.status, 201);

    const customFolderRes = await firm1.fetch(`/projects/${persistedProjectId}/folders`, {
      method: 'POST',
      json: { name: 'Facade Mockups' }
    });
    assert.equal(customFolderRes.status, 201);
    const customFolderId = customFolderRes.data.folder.id;
    const customUpFd = new FormData();
    customUpFd.append('files', new Blob([makePngBuf('custom-folder-render')], { type: 'image/png' }), 'terracotta-screen.png');
    const customUpRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${customFolderId}/files`,
      { method: 'POST', body: customUpFd }
    );
    assert.equal(customUpRes.status, 201);

    // Batch limit enforcement (21 files must return clear 400 Multer error)
    const tooManyFd = new FormData();
    for (let k = 0; k < 21; k++) {
      tooManyFd.append('files', new Blob([makePngBuf(`batch-${k}`)], { type: 'image/png' }), `batch-${k}.png`);
    }
    const tooManyRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${furnitureFolderId}/files`,
      { method: 'POST', body: tooManyFd }
    );
    assert.equal(tooManyRes.status, 400);

    // Partial batch resilience: 1 valid PNG + 1 spoofed JPG -> 207 with saved + failed item
    const partialFd = new FormData();
    partialFd.append('files', new Blob([makePngBuf('partial-valid-png')], { type: 'image/png' }), 'partial-valid.png');
    partialFd.append('files', new Blob([Buffer.from('corrupt-fake-bytes')], { type: 'image/jpeg' }), 'partial-corrupt.jpg');
    const partialRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${furnitureFolderId}/files`,
      { method: 'POST', body: partialFd }
    );
    assert.equal(partialRes.status, 207, 'Mixed valid/invalid batch must return 207 partial success');
    assert.equal(partialRes.data.files.length, 1);
    assert.equal(partialRes.data.failed.length, 1);

    // Upload single PNG image to Exterior
    const fd = new FormData();
    const imgPayload = makePngBuf('persistent-architectural-render');
    fd.append('files', new Blob([imgPayload], { type: 'image/png' }), 'persisted-render.png');
    fd.append('drawing_type', '3D Render');
    const upRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${exteriorFolderId}/files`,
      { method: 'POST', body: fd }
    );
    assert.equal(upRes.status, 201);
    persistedFileId = upRes.data.files[0].id;

    // Upload MULTIPLE JPG images to Interior with batch idempotency check
    const intBatchId = 'qa-interior-batch-001';
    const buildIntFd = () => {
      const f = new FormData();
      f.append('files', new Blob([makeJpegBuf('interior-img-1')], { type: 'image/jpeg' }), 'interior-living-1.jpg');
      f.append('files', new Blob([makeJpegBuf('interior-img-2')], { type: 'image/jpeg' }), 'interior-lounge-2.jpg');
      f.append('upload_batch_id', intBatchId);
      return f;
    };
    const intUpRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${interiorFolderId}/files`,
      { method: 'POST', body: buildIntFd() }
    );
    assert.equal(intUpRes.status, 201);
    assert.equal(intUpRes.data.files.length, 2);
    persistedInteriorIds = intUpRes.data.files.map((f) => f.id);
    assert.ok(intUpRes.data.files[0].file_url.includes(persistedInteriorIds[0]));
    assert.ok(intUpRes.data.files[0].storage_url.length > 0);
    assert.equal(intUpRes.data.files[0].client_id, persistedClientId);
    assert.equal(intUpRes.data.files[0].project_id, persistedProjectId);
    assert.equal(intUpRes.data.files[0].folder_id, interiorFolderId);

    // Repeat identical batch submit -> must NOT create duplicate files
    const intDupRes = await firm1.fetch(
      `/projects/${persistedProjectId}/folders/${interiorFolderId}/files`,
      { method: 'POST', body: buildIntFd() }
    );
    assert.equal(intDupRes.status, 201);
    assert.deepEqual(
      intDupRes.data.files.map((f) => f.id),
      persistedInteriorIds,
      'Repeated batch submit must return existing records without duplicates'
    );

    // Main Gallery: reject non-image (.txt) AND spoofed (.jpg containing text bytes)
    const badGalleryFd = new FormData();
    badGalleryFd.append('project_id', persistedProjectId);
    badGalleryFd.append('folder_id', exteriorFolderId);
    badGalleryFd.append('files', new Blob([Buffer.from('not-an-image')], { type: 'text/plain' }), 'notes.txt');
    const badGalRes = await firm1.fetch('/files/gallery/upload', {
      method: 'POST',
      body: badGalleryFd
    });
    assert.equal(badGalRes.status, 400, 'Main Gallery upload must reject non-image files');

    const spoofFd = new FormData();
    spoofFd.append('project_id', persistedProjectId);
    spoofFd.append('folder_id', exteriorFolderId);
    spoofFd.append('files', new Blob([Buffer.from('fake-text-pretending-to-be-jpg')], { type: 'image/jpeg' }), 'spoof.jpg');
    const spoofRes = await firm1.fetch('/files/gallery/upload', { method: 'POST', body: spoofFd });
    assert.equal(spoofRes.status, 400, 'Main Gallery upload must reject spoofed image magic bytes');

    // Main Gallery single image upload (PNG)
    const singleGalFd = new FormData();
    singleGalFd.append('project_id', persistedProjectId);
    singleGalFd.append('folder_id', exteriorFolderId);
    singleGalFd.append('upload_batch_id', 'qa-gallery-single-001');
    singleGalFd.append('files', new Blob([makePngBuf('single-gallery-png')], { type: 'image/png' }), 'single-gallery.png');
    const singleGalRes = await firm1.fetch('/files/gallery/upload', { method: 'POST', body: singleGalFd });
    assert.equal(singleGalRes.status, 201);
    assert.equal(singleGalRes.data.files.length, 1);

    // Main Gallery multiple image upload (WEBP + JPEG) + delete cleanup check
    const galFd = new FormData();
    galFd.append('project_id', persistedProjectId);
    galFd.append('folder_id', exteriorFolderId);
    galFd.append('upload_batch_id', 'qa-gallery-batch-001');
    galFd.append('files', new Blob([makeWebpBuf('gallery-webp-bytes')], { type: 'image/webp' }), 'facade-dusk.webp');
    galFd.append('files', new Blob([makeJpegBuf('gallery-delete-me')], { type: 'image/jpeg' }), 'temp-delete.jpeg');
    const galUpRes = await firm1.fetch('/files/gallery/upload', { method: 'POST', body: galFd });
    assert.equal(galUpRes.status, 201);
    assert.equal(galUpRes.data.files.length, 2);
    persistedGalleryWebpId = galUpRes.data.files[0].id;
    const galDeleteTarget = galUpRes.data.files[1];

    // Soft-delete image -> verify Recycle Bin isolation + preview + restore + permanent purge
    const physicalDeletePath = path.resolve(env.localUploadDir, galDeleteTarget.storage_key);
    assert.ok(fs.existsSync(physicalDeletePath), 'Uploaded image file should exist on disk before soft delete');
    const delImgRes = await firm1.fetch(`/files/${galDeleteTarget.id}`, { method: 'DELETE' });
    assert.equal(delImgRes.status, 200);
    assert.equal(delImgRes.data.softDeleted, true);
    assert.equal(fs.existsSync(physicalDeletePath), true, 'Soft-delete must preserve binary in storage until purged');
    const afterDelFetch = await firm1.fetch(`/files/${galDeleteTarget.id}/content`);
    assert.equal(afterDelFetch.status, 404, 'Soft-deleted image must not serve through active file URL');

    // Preview deleted item in Recycle Bin + restore to original folder
    const binList1 = await firm1.fetch(`/recycle-bin?project_id=${persistedProjectId}`);
    assert.equal(binList1.status, 200);
    assert.ok(binList1.data.items.some((it) => it.id === galDeleteTarget.id));
    const binPreview = await firm1.fetch(`/recycle-bin/${galDeleteTarget.id}/content`);
    assert.equal(binPreview.status, 200);
    const restoreRes = await firm1.fetch(`/recycle-bin/${galDeleteTarget.id}/restore`, { method: 'POST', json: {} });
    assert.equal(restoreRes.status, 200);
    const restoredContent = await firm1.fetch(`/files/${galDeleteTarget.id}/content`);
    assert.equal(restoredContent.status, 200);

    // Move back to Recycle Bin and permanently purge -> verify DB row AND disk binary removed
    await firm1.fetch(`/files/${galDeleteTarget.id}`, { method: 'DELETE' });
    const permDelRes = await firm1.fetch(`/recycle-bin/${galDeleteTarget.id}`, { method: 'DELETE' });
    assert.equal(permDelRes.status, 200);
    assert.equal(fs.existsSync(physicalDeletePath), false, 'Permanent delete must remove image binary from storage');

    // Custom Folder soft-delete recovery prompt test: delete custom folder with file -> restore requires target_folder_id
    const customFileId = customUpRes.data.files[0].id;
    const delCustomFolderRes = await firm1.fetch(`/projects/${persistedProjectId}/folders/${customFolderId}`, {
      method: 'DELETE'
    });
    assert.equal(delCustomFolderRes.status, 200);
    const missingFolderRestore = await firm1.fetch(`/recycle-bin/${customFileId}/restore`, {
      method: 'POST',
      json: {}
    });
    assert.equal(missingFolderRestore.status, 409, 'Restore without original folder must prompt for destination');
    assert.equal(missingFolderRestore.data.details?.requiresTargetFolder, true);
    const redirectedRestore = await firm1.fetch(`/recycle-bin/${customFileId}/restore`, {
      method: 'POST',
      json: { target_folder_id: furnitureFolderId }
    });
    assert.equal(redirectedRestore.status, 200);

    // Folder switching isolation check: Interior -> Exterior -> Interior
    const interiorList1 = await firm1.fetch(
      `/projects/${persistedProjectId}/files?folder_id=${interiorFolderId}`
    );
    assert.equal(interiorList1.data.files.length, 2);
    assert.ok(interiorList1.data.files.every((f) => f.folder_id === interiorFolderId));

    const exteriorList = await firm1.fetch(
      `/projects/${persistedProjectId}/files?folder_id=${exteriorFolderId}`
    );
    assert.equal(exteriorList.data.files.length, 3);
    assert.ok(exteriorList.data.files.some((f) => f.id === persistedFileId));
    assert.ok(exteriorList.data.files.some((f) => f.id === persistedGalleryWebpId));

    const interiorList2 = await firm1.fetch(
      `/projects/${persistedProjectId}/files?folder_id=${interiorFolderId}`
    );
    assert.equal(interiorList2.data.files.length, 2);

    // Project isolation: Project 2 must NOT see Project 1's file
    const proj2Files = await firm1.fetch(`/projects/${proj2Id}/files`);
    assert.equal(proj2Files.data.files.length, 0);

    // Organization isolation: Firm 2 CANNOT access Firm 1's project OR stream Firm 1's private file!
    const firm2PeekProject = await firm2.fetch(`/projects/${persistedProjectId}`);
    assert.equal(firm2PeekProject.status, 404, 'Firm 2 must not access Firm 1 project');
    const firm2PeekFile = await firm2.fetch(`/files/${persistedFileId}/content`);
    assert.equal(firm2PeekFile.status, 404, 'Firm 2 must not access Firm 1 private files');

    // Design Suggestions Module Tests (Categories + Multi-image Create + Edit + Project Link + Isolation)
    const sugCats = await firm1.fetch('/suggestions/categories');
    assert.equal(sugCats.status, 200);
    assert.ok(sugCats.data.categories.length >= 10, '10 default suggestion categories must exist');

    const customCatRes = await firm1.fetch('/suggestions/categories', {
      method: 'POST',
      json: { name: 'Courtyard Pergolas QA' }
    });
    assert.equal(customCatRes.status, 201);
    const customCatId = customCatRes.data.category.id;

    const sugFd = new FormData();
    sugFd.append('title', 'QA Modern Living Room');
    sugFd.append('category_id', customCatId);
    sugFd.append('description', 'Warm indirect lighting and natural travertine slabs.');
    sugFd.append('tags', 'Warm Lighting, Travertine');
    sugFd.append('upload_batch_id', 'qa-sug-batch-001');
    sugFd.append('images', new Blob([makeJpegBuf('sug-img-alpha')], { type: 'image/jpeg' }), 'sug-1.jpg');
    sugFd.append('images', new Blob([makeJpegBuf('sug-img-beta')], { type: 'image/jpeg' }), 'sug-2.jpg');

    const sugCreate = await firm1.fetch('/suggestions', { method: 'POST', body: sugFd });
    assert.equal(sugCreate.status, 201);
    persistedSuggestionId = sugCreate.data.suggestion.id;
    assert.equal(sugCreate.data.suggestion.images.length, 2);
    const sugImg1Id = sugCreate.data.suggestion.images[0].id;
    const sugImg2Id = sugCreate.data.suggestion.images[1].id;

    // Duplicate suggestion batch prevention
    const sugDup = await firm1.fetch('/suggestions', { method: 'POST', body: sugFd });
    assert.equal(sugDup.status, 201);
    assert.equal(sugDup.data.suggestion.id, persistedSuggestionId);

    // Reject invalid non-image suggestion upload
    const badSugFd = new FormData();
    badSugFd.append('title', 'Invalid Suggestion');
    badSugFd.append('category_id', customCatId);
    badSugFd.append('images', new Blob([Buffer.from('not-an-image')], { type: 'text/plain' }), 'bad.txt');
    const badSugRes = await firm1.fetch('/suggestions', { method: 'POST', body: badSugFd });
    assert.equal(badSugRes.status, 400);

    // Stream suggestion image as Firm 1 (200) vs Firm 2 (404 isolation!)
    const sugImgStream1 = await firm1.fetch(`/suggestions/images/${sugImg1Id}/content`);
    assert.equal(sugImgStream1.status, 200);
    const sugImgStream2 = await firm2.fetch(`/suggestions/images/${sugImg1Id}/content`);
    assert.equal(sugImgStream2.status, 404, 'Firm 2 must not stream Firm 1 suggestion images');

    const firm2Sugs = await firm2.fetch('/suggestions');
    assert.equal(firm2Sugs.data.suggestions.length, 0, 'Firm 2 must not see Firm 1 suggestions');

    // Edit suggestion (update title & remove second image)
    const sugEditFd = new FormData();
    sugEditFd.append('title', 'QA Modern Living Room v2');
    sugEditFd.append('remove_image_ids', JSON.stringify([sugImg2Id]));
    const sugEdit = await firm1.fetch(`/suggestions/${persistedSuggestionId}`, {
      method: 'PATCH',
      body: sugEditFd
    });
    assert.equal(sugEdit.status, 200);
    assert.equal(sugEdit.data.suggestion.title, 'QA Modern Living Room v2');
    assert.equal(sugEdit.data.suggestion.images.length, 1);

    // Associate suggestion with Client Project without duplicating files
    const assignRes = await firm1.fetch(`/suggestions/${persistedSuggestionId}/assign`, {
      method: 'POST',
      json: {
        project_id: persistedProjectId,
        status: 'Shortlisted',
        architect_notes: 'For formal living room presentation'
      }
    });
    assert.equal(assignRes.status, 201);
    const linkId = assignRes.data.link.id;

    const projSugs = await firm1.fetch(`/projects/${persistedProjectId}/suggestions`);
    assert.equal(projSugs.status, 200);
    assert.equal(projSugs.data.suggestions.length, 1);
    assert.equal(projSugs.data.suggestions[0].link_status, 'Shortlisted');

    const updProjSug = await firm1.fetch(`/projects/${persistedProjectId}/suggestions/${linkId}`, {
      method: 'PATCH',
      json: { status: 'Approved' }
    });
    assert.equal(updProjSug.status, 200);
    assert.equal(updProjSug.data.link.status, 'Approved');

    // Manual Payment Record + Receipt Upload + Edit + Delete Calculation Test
    const pFd = new FormData();
    pFd.append('project_id', persistedProjectId);
    pFd.append('payment_type', 'Advance');
    pFd.append('amount', '300000');
    pFd.append('payment_date', '2026-12-10');
    pFd.append('payment_method', 'UPI');
    pFd.append('status', 'Received');
    pFd.append('receipt', new Blob([makePdfBuf('upi-receipt-001')], { type: 'application/pdf' }), 'upi-receipt.pdf');

    const pCreate = await firm1.fetch('/payments', { method: 'POST', body: pFd });
    assert.equal(pCreate.status, 201);
    const paymentId = pCreate.data.payment.id;
    assert.ok(pCreate.data.payment.receipt_file_id, 'Uploaded payment receipt must attach to project Documents');
    const receiptStream = await firm1.fetch(`/files/${pCreate.data.payment.receipt_file_id}/content`);
    assert.equal(receiptStream.status, 200);

    let projSummary = await firm1.fetch(`/projects/${persistedProjectId}`);
    assert.equal(Number(projSummary.data.project.received_amount), 300000);
    assert.equal(Number(projSummary.data.project.pending_amount), 700000);

    // Edit payment amount from 300,000 -> 450,000
    const pEdit = await firm1.fetch(`/payments/${paymentId}`, {
      method: 'PATCH',
      json: { amount: 450000, notes: 'Edited advance installment' }
    });
    assert.equal(pEdit.status, 200);
    projSummary = await firm1.fetch(`/projects/${persistedProjectId}`);
    assert.equal(Number(projSummary.data.project.received_amount), 450000);
    assert.equal(Number(projSummary.data.project.pending_amount), 550000);

    // Delete payment -> remaining balance returns to 1,000,000
    const pDel = await firm1.fetch(`/payments/${paymentId}`, { method: 'DELETE' });
    assert.equal(pDel.status, 200);
    projSummary = await firm1.fetch(`/projects/${persistedProjectId}`);
    assert.equal(Number(projSummary.data.project.received_amount), 0);
    assert.equal(Number(projSummary.data.project.pending_amount), 1000000);

    // === FEATURE 2: CLIENT PRESENTATION MODE TESTS ===
    const candRes = await firm1.fetch(`/projects/${persistedProjectId}/presentation-candidates`);
    assert.equal(candRes.status, 200);
    assert.equal(candRes.data.project.total_amount, undefined, 'Presentation Mode must never leak project fee totals');
    assert.equal(candRes.data.project.pending_amount, undefined, 'Presentation Mode must never leak payment balances');
    assert.ok(candRes.data.slides.some((s) => s.kind === 'file'));
    assert.ok(candRes.data.slides.some((s) => s.kind === 'suggestion_image'));

    const presCreate = await firm1.fetch(`/projects/${persistedProjectId}/presentations`, {
      method: 'POST',
      json: {
        title: 'Client Formal Showcase QA',
        selected_items: candRes.data.slides.slice(0, 3).map((s) => ({ kind: s.kind, id: s.id, caption: s.caption }))
      }
    });
    assert.equal(presCreate.status, 201);
    const firm2Pres = await firm2.fetch(`/projects/${persistedProjectId}/presentations`);
    assert.equal(firm2Pres.status, 404, 'Other firms must not view Firm 1 presentations');

    // === FEATURE 3: DESIGN VERSION HISTORY TESTS ===
    const revTargetId = persistedInteriorIds[0];
    const rev2Fd = new FormData();
    rev2Fd.append('file', new Blob([makeJpegBuf('interior-img-v2-lighting')], { type: 'image/jpeg' }), 'interior-living-v2.jpg');
    rev2Fd.append('revision_label', 'Updated Lighting');
    rev2Fd.append('description', 'Added perimeter cove LED strips');
    const rev2Res = await firm1.fetch(`/files/${revTargetId}/revisions`, { method: 'POST', body: rev2Fd });
    assert.equal(rev2Res.status, 201);
    const rev2Id = rev2Res.data.revision.id;

    const rev3Fd = new FormData();
    rev3Fd.append('file', new Blob([makeJpegBuf('interior-img-v3-furniture')], { type: 'image/jpeg' }), 'interior-living-v3.jpg');
    rev3Fd.append('revision_label', 'Furniture Modification');
    const rev3Res = await firm1.fetch(`/files/${revTargetId}/revisions`, { method: 'POST', body: rev3Fd });
    assert.equal(rev3Res.status, 201);

    const revList = await firm1.fetch(`/files/${revTargetId}/revisions`);
    assert.equal(revList.status, 200);
    assert.equal(revList.data.revisions.length, 3, 'v1 Original, v2 Updated Lighting, and v3 must all be stored');
    const rev1 = revList.data.revisions.find((r) => r.version_number === 1);
    assert.ok(rev1);

    // Approve v2
    const appRevRes = await firm1.fetch(`/files/${revTargetId}/revisions/${rev2Id}/approve`, {
      method: 'PATCH',
      json: { is_approved: true }
    });
    assert.equal(appRevRes.status, 200);
    assert.equal(appRevRes.data.revision.is_approved, true);

    // Restore v1 as current WITHOUT deleting v2 or v3
    const restRev1Res = await firm1.fetch(`/files/${revTargetId}/revisions/${rev1.id}/restore`, {
      method: 'POST'
    });
    assert.equal(restRev1Res.status, 200);
    const revListAfterRestore = await firm1.fetch(`/files/${revTargetId}/revisions`);
    assert.equal(revListAfterRestore.data.revisions.length, 3, 'Restoring v1 must preserve all later revisions');
    const v1Content = await firm1.fetch(`/files/${revTargetId}/revisions/${rev1.id}/content`);
    assert.deepEqual(Buffer.from(v1Content.data), makeJpegBuf('interior-img-1'));

    // === FEATURE 4: SMART GALLERY, TAGS, FAVORITES & PAGINATION ===
    const tagUpdateRes = await firm1.fetch(`/files/${persistedGalleryWebpId}`, {
      method: 'PATCH',
      json: {
        tags: ['Marble Flooring', 'Warm Lighting'],
        is_favorite: true
      }
    });
    assert.equal(tagUpdateRes.status, 200);
    const smartSearchByRev = await firm1.fetch(`/files/gallery?search=Updated Lighting`);
    assert.equal(smartSearchByRev.status, 200);
    assert.ok(smartSearchByRev.data.images.some((i) => i.id === revTargetId), 'Smart search must match revision labels');
    const smartTagFav = await firm1.fetch(`/files/gallery?tag=Marble Flooring&favorite_only=1&sort=name_asc&page=1&limit=10`);
    assert.equal(smartTagFav.status, 200);
    assert.ok(smartTagFav.data.images.some((i) => i.id === persistedGalleryWebpId));
    assert.ok(smartTagFav.data.pagination.total >= 1);

    // === FEATURE 5: PDF PROJECT REPORT GENERATOR ===
    const pdfNoFinRes = await firm1.fetch(`/projects/${persistedProjectId}/report-pdf`, {
      method: 'POST',
      json: {
        includeOverview: true,
        includeNotes: true,
        includeMilestones: true,
        includePhotos: true,
        includeSuggestions: true,
        includeRevisions: true,
        includeFinancials: false
      }
    });
    assert.equal(pdfNoFinRes.status, 200);
    assert.equal(pdfNoFinRes.headers.get('content-type'), 'application/pdf');
    const pdfBuf1 = Buffer.from(pdfNoFinRes.data);
    assert.ok(pdfBuf1.subarray(0, 5).toString('ascii') === '%PDF-', 'Report output must be valid PDF bytes');

    const pdfWithFinRes = await firm1.fetch(`/projects/${persistedProjectId}/report-pdf`, {
      method: 'POST',
      json: {
        includeOverview: true,
        includePhotos: true,
        includeFinancials: true
      }
    });
    assert.equal(pdfWithFinRes.status, 200);
    assert.ok(Buffer.from(pdfWithFinRes.data).subarray(0, 5).toString('ascii') === '%PDF-');

    // === FEATURE 8: PROJECT TIMELINE STATUSES, REMINDERS & NOTIFICATIONS ===
    const statusDelayed = await firm1.fetch(`/projects/${persistedProjectId}`, {
      method: 'PATCH',
      json: { status: 'Delayed' }
    });
    assert.equal(statusDelayed.status, 200);
    assert.equal(statusDelayed.data.project.status, 'Delayed');

    const todayStr = new Date().toISOString().slice(0, 10);
    const remTodayRes = await firm1.fetch('/reminders', {
      method: 'POST',
      json: {
        project_id: persistedProjectId,
        title: 'Client Lighting Sample Review',
        due_date: todayStr,
        due_time: '15:30',
        priority: 'High'
      }
    });
    assert.equal(remTodayRes.status, 201);

    const remOverdueRes = await firm1.fetch('/reminders', {
      method: 'POST',
      json: {
        project_id: persistedProjectId,
        title: 'Overdue Structural Sign-Off',
        due_date: '2020-01-10',
        due_time: '10:00',
        priority: 'Urgent'
      }
    });
    assert.equal(remOverdueRes.status, 201);

    const dashAfterRem = await firm1.fetch('/dashboard/overview');
    assert.equal(dashAfterRem.status, 200);
    assert.ok(dashAfterRem.data.todayReminders.some((r) => r.id === remTodayRes.data.reminder.id));
    assert.ok(dashAfterRem.data.overdueTasks.some((t) => t.id === remOverdueRes.data.reminder.id));
    assert.ok(dashAfterRem.data.unreadNotificationsCount > 0);

    const notifsRes = await firm1.fetch('/reminders/notifications');
    assert.equal(notifsRes.status, 200);
    assert.ok(notifsRes.data.notifications.length > 0);
    await firm1.fetch('/reminders/notifications/read-all', { method: 'POST' });

    // === FEATURE 6: STORAGE MANAGER & VERIFIED BACKUP / RESTORE ===
    const storageOv = await firm1.fetch('/storage/overview');
    assert.equal(storageOv.status, 200);
    assert.ok(storageOv.data.metrics.totalUsedBytes > 0);
    assert.ok(storageOv.data.projectUsage.some((p) => p.project_id === persistedProjectId));

    const backupRes = await firm1.fetch('/storage/backups', {
      method: 'POST',
      json: { backup_name: 'QA-Full-Backup', backup_type: 'full' }
    });
    assert.equal(backupRes.status, 201);
    const qaBackupId = backupRes.data.backup.id;
    assert.equal(backupRes.data.backup.status, 'completed');
    assert.ok(backupRes.data.backup.checksum_sha256.length === 64);
    assert.ok(backupRes.data.backup.file_count >= 1);

    const backupDl = await firm1.fetch(`/storage/backups/${qaBackupId}/download`);
    assert.equal(backupDl.status, 200);
    const tarGzBuf = Buffer.from(backupDl.data);
    assert.equal(tarGzBuf[0], 0x1f);
    assert.equal(tarGzBuf[1], 0x8b, 'Downloaded backup archive must be valid gzip (.tar.gz)');

    // Safe restore test: soft-delete & perm-delete singleGalRes image, restore from backup, verify binary revived!
    const reviveTarget = singleGalRes.data.files[0];
    const revivePath = path.resolve(env.localUploadDir, reviveTarget.storage_key);
    await firm1.fetch(`/files/${reviveTarget.id}`, { method: 'DELETE' });
    await firm1.fetch(`/recycle-bin/${reviveTarget.id}`, { method: 'DELETE' });
    assert.equal(fs.existsSync(revivePath), false);

    const restoreBackupRes = await firm1.fetch(`/storage/backups/${qaBackupId}/restore`, {
      method: 'POST'
    });
    assert.equal(restoreBackupRes.status, 200);
    assert.equal(fs.existsSync(revivePath), true, 'Backup restore must revive deleted binary');
    const revivedStream = await firm1.fetch(`/files/${reviveTarget.id}/content`);
    assert.equal(revivedStream.status, 200);

    // Clean up temporary QA backup archive
    const delBackupRes = await firm1.fetch(`/storage/backups/${qaBackupId}`, { method: 'DELETE' });
    assert.equal(delBackupRes.status, 200);
  } finally {
    // Shut down Server Instance 1 & DB pool completely to simulate application restart!
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
  }

  // === PHASE 2: Restart Application & Verify Session + File Persistence ===
  const restarted = await startTempServer();
  const firm1AfterRestart = createClient(restarted.apiUrl);
  firm1AfterRestart.setCookie(firm1SavedCookie);

  try {
    // Auth session MUST persist across server restart
    const meAfterRestart = await firm1AfterRestart.fetch('/auth/me');
    assert.equal(meAfterRestart.status, 200, 'Session must persist after server restart');

    // Uploaded files (Exterior + Interior) MUST remain accessible with identical bytes after restart
    const fileAfterRestart = await firm1AfterRestart.fetch(`/files/${persistedFileId}/content`);
    assert.equal(fileAfterRestart.status, 200, 'Uploaded Exterior image must persist after restart');
    assert.deepEqual(
      Buffer.from(fileAfterRestart.data),
      makePngBuf('persistent-architectural-render')
    );

    const interiorAfterRestart = await firm1AfterRestart.fetch(
      `/files/${persistedInteriorIds[0]}/content`
    );
    assert.equal(interiorAfterRestart.status, 200, 'Uploaded Interior image must persist after restart');
    assert.deepEqual(Buffer.from(interiorAfterRestart.data), makeJpegBuf('interior-img-1'));

    const revisionsAfterRestart = await firm1AfterRestart.fetch(
      `/files/${persistedInteriorIds[0]}/revisions`
    );
    assert.equal(revisionsAfterRestart.status, 200);
    assert.equal(revisionsAfterRestart.data.revisions.length, 3, 'All design revisions must persist across restart');

    // Logout, log back in fresh, and confirm Main Gallery WEBP image persists in Gallery & downloads cleanly
    await firm1AfterRestart.fetch('/auth/logout', { method: 'POST' });
    firm1AfterRestart.setCookie('');
    const freshLogin = await firm1AfterRestart.fetch('/auth/login', {
      method: 'POST',
      json: { email: env.seedAdmin.email, password: env.seedAdmin.password }
    });
    assert.equal(freshLogin.status, 200);

    const galleryAfterRelogin = await firm1AfterRestart.fetch(
      `/files/gallery?project_id=${persistedProjectId}`
    );
    assert.equal(galleryAfterRelogin.status, 200);
    assert.ok(
      galleryAfterRelogin.data.images.some((img) => img.id === persistedGalleryWebpId),
      'Main Gallery uploaded WEBP must persist across logout, login, and server restart'
    );
    const webpStream = await firm1AfterRestart.fetch(`/files/${persistedGalleryWebpId}/content?download=1`);
    assert.equal(webpStream.status, 200);
    assert.ok(webpStream.headers.get('content-disposition').startsWith('attachment'));
    assert.deepEqual(Buffer.from(webpStream.data), makeWebpBuf('gallery-webp-bytes'));

    // Delete test suggestion cleanly and confirm deletion + zero leftover temp staging files
    const delSugRes = await firm1AfterRestart.fetch(`/suggestions/${persistedSuggestionId}`, {
      method: 'DELETE'
    });
    assert.equal(delSugRes.status, 200);

    // === PERMANENT DATA RETENTION: soft delete, Recycle Bin restore, explicit permanent delete ===
    {
      const rc = await firm1AfterRestart.fetch('/clients', {
        method: 'POST',
        json: {
          full_name: 'Retention QA Client',
          phone: '+91 90000 77777',
          email: 'retention@client.local',
          project_name: 'Retention Villa',
          project_location: 'Pune',
          start_date: '2026-12-01',
          expected_completion_date: '2027-06-01',
          project_status: 'Designing',
          total_amount: 250000
        }
      });
      assert.equal(rc.status, 201);
      const rClientId = rc.data.client.id;
      const rProjectId = rc.data.project.id;

      const rFolders = await firm1AfterRestart.fetch(`/projects/${rProjectId}/folders`);
      const rFolderId = rFolders.data.folders[0].id;
      const rFd = new FormData();
      rFd.append('files', new Blob([makePdfBuf('retention-plan')], { type: 'application/pdf' }), 'retention-plan.pdf');
      const rUp = await firm1AfterRestart.fetch(`/projects/${rProjectId}/folders/${rFolderId}/files`, { method: 'POST', body: rFd });
      assert.equal(rUp.status, 201);
      const rFileId = rUp.data.files[0].id;
      assert.equal((await firm1AfterRestart.fetch(`/files/${rFileId}/content`)).status, 200);

      // Archived record: milestone delete -> archive -> restore -> delete -> permanent delete
      const rMs = await firm1AfterRestart.fetch(`/projects/${rProjectId}/milestones`, {
        method: 'POST',
        json: { title: 'Retention Milestone', due_date: '2027-01-15' }
      });
      assert.equal(rMs.status, 201);
      const rMsId = rMs.data.milestone.id;
      assert.equal((await firm1AfterRestart.fetch(`/milestones/${rMsId}`, { method: 'DELETE' })).status, 200);
      let rBin = await firm1AfterRestart.fetch('/recycle-bin');
      const rMsRec = rBin.data.records.find((r) => r.entity_id === rMsId);
      assert.ok(rMsRec, 'Deleted milestone must appear in Recycle Bin records');
      assert.equal((await firm1AfterRestart.fetch(`/recycle-bin/records/${rMsRec.id}/restore`, { method: 'POST' })).status, 200);
      rBin = await firm1AfterRestart.fetch('/recycle-bin');
      assert.equal(rBin.data.records.some((r) => r.entity_id === rMsId), false);
      await firm1AfterRestart.fetch(`/milestones/${rMsId}`, { method: 'DELETE' });
      rBin = await firm1AfterRestart.fetch('/recycle-bin');
      const rMsRec2 = rBin.data.records.find((r) => r.entity_id === rMsId);
      assert.equal((await firm1AfterRestart.fetch(`/recycle-bin/records/${rMsRec2.id}`, { method: 'DELETE' })).status, 200);

      // Project delete impact + soft delete
      const impact = await firm1AfterRestart.fetch(`/projects/${rProjectId}/delete-impact`);
      assert.equal(impact.status, 200);
      assert.equal(impact.data.impact.files, 1);
      const delProj = await firm1AfterRestart.fetch(`/projects/${rProjectId}`, { method: 'DELETE' });
      assert.equal(delProj.status, 200);
      assert.equal(delProj.data.recoverable, true);
      const projListAfter = await firm1AfterRestart.fetch('/projects');
      assert.equal(projListAfter.data.projects.some((p) => p.id === rProjectId), false, 'Trashed project must be hidden');
      assert.equal((await firm1AfterRestart.fetch(`/files/${rFileId}/content`)).status, 404, 'Files of trashed project must be hidden');
      rBin = await firm1AfterRestart.fetch('/recycle-bin');
      assert.ok(rBin.data.projects.some((p) => p.id === rProjectId), 'Trashed project must be listed in Recycle Bin');

      // Restore project -> data and file return
      assert.equal((await firm1AfterRestart.fetch(`/recycle-bin/projects/${rProjectId}/restore`, { method: 'POST' })).status, 200);
      assert.equal((await firm1AfterRestart.fetch(`/files/${rFileId}/content`)).status, 200, 'Restored project file must be readable again');

      // Delete again and permanently delete
      await firm1AfterRestart.fetch(`/projects/${rProjectId}`, { method: 'DELETE' });
      const permProj = await firm1AfterRestart.fetch(`/recycle-bin/projects/${rProjectId}`, { method: 'DELETE' });
      assert.equal(permProj.status, 200);
      assert.equal(permProj.data.deletedFiles, 1);
      rBin = await firm1AfterRestart.fetch('/recycle-bin');
      assert.equal(rBin.data.projects.some((p) => p.id === rProjectId), false);
      assert.equal((await firm1AfterRestart.fetch(`/files/${rFileId}/content`)).status, 404);

      // Client delete impact + soft delete + restore + permanent delete
      const cImpact = await firm1AfterRestart.fetch(`/clients/${rClientId}/delete-impact`);
      assert.equal(cImpact.status, 200);
      assert.equal((await firm1AfterRestart.fetch(`/clients/${rClientId}`, { method: 'DELETE' })).status, 200);
      const clientListAfter = await firm1AfterRestart.fetch('/clients');
      assert.equal(clientListAfter.data.clients.some((c) => c.id === rClientId), false);
      rBin = await firm1AfterRestart.fetch('/recycle-bin');
      assert.ok(rBin.data.clients.some((c) => c.id === rClientId));
      assert.equal((await firm1AfterRestart.fetch(`/recycle-bin/clients/${rClientId}/restore`, { method: 'POST' })).status, 200);
      const clientListRestored = await firm1AfterRestart.fetch('/clients');
      assert.ok(clientListRestored.data.clients.some((c) => c.id === rClientId), 'Restored client must be visible again');
      await firm1AfterRestart.fetch(`/clients/${rClientId}`, { method: 'DELETE' });
      const permClient = await firm1AfterRestart.fetch(`/recycle-bin/clients/${rClientId}`, { method: 'DELETE' });
      assert.equal(permClient.status, 200);
      const clientListGone = await firm1AfterRestart.fetch('/clients');
      assert.equal(clientListGone.data.clients.some((c) => c.id === rClientId), false);
    }

    // 10. Auth Config, Email Templates, Email Verification, Team Invitations & Strict RBAC
    const authConfigRes = await firm1AfterRestart.fetch('/auth/config');
    assert.equal(authConfigRes.status, 200);
    assert.equal(authConfigRes.data.architectOnly, true);
    assert.equal(authConfigRes.data.publicSignupEnabled, false);
    assert.equal(JSON.stringify(authConfigRes.data).includes('SERVICE_ROLE'), false);

    // Verify luxury HTML template rendering for Resend emails
    const previewHtml = renderArchitectEmailTemplate({
      headline: 'Studio Security Notice',
      greeting: 'Hello Ar. QA,',
      introParagraphs: ['Testing ArchitectERP luxury email branding.'],
      ctaLabel: 'Open ArchitectERP',
      ctaUrl: 'https://architecterp.example/verify-email?token=demo123'
    });
    assert.ok(previewHtml.includes('#090909'), 'Email template must use dark obsidian background');
    assert.ok(previewHtml.includes('#D8B875'), 'Email template must use champagne gold accent');
    assert.ok(previewHtml.includes('https://architecterp.example/verify-email?token=demo123'));

    // Re-authenticate as Firm 2 Studio Owner to test Verification, Staff Invites, and RBAC
    const firm2Owner = createClient(restarted.apiUrl);
    const f2Login = await firm2Owner.fetch('/auth/login', {
      method: 'POST',
      json: { email: 'ananya.verify@meridian.local', password: 'UpdatedPassword456' }
    });
    assert.equal(f2Login.status, 200);
    assert.equal(f2Login.data.user.permissions.canManageUsers, true);
    assert.equal(f2Login.data.user.permissions.canAccessFinancials, true);

    // Trigger & confirm Email Verification for Firm 2 owner
    const resendVerifyRes = await firm2Owner.fetch('/auth/resend-verification', {
      method: 'POST',
      json: { email: 'ananya.verify@meridian.local' }
    });
    assert.equal(resendVerifyRes.status, 200);
    assert.ok(resendVerifyRes.data.devVerifyToken, 'Dev verification token should be returned when preview enabled');
    const verifyEmailRes = await firm2Owner.fetch('/auth/verify-email', {
      method: 'POST',
      json: { token: resendVerifyRes.data.devVerifyToken }
    });
    assert.equal(verifyEmailRes.status, 200);

    const f2MeAfterVerify = await firm2Owner.fetch('/auth/me');
    assert.equal(f2MeAfterVerify.data.user.email_verified, true, 'User email_verified must update in DB');

    // Invite internal Architect Staff member in Firm 2 (password confirmation mismatch must fail)
    const badInviteRes = await firm2Owner.fetch('/settings/team', {
      method: 'POST',
      json: {
        full_name: 'Ar. Staff QA',
        email: 'staff.qa@meridian.local',
        password: 'StaffPass123',
        confirm_password: 'MismatchPass999',
        role: 'Architect'
      }
    });
    assert.equal(badInviteRes.status, 400);

    const staffInviteRes = await firm2Owner.fetch('/settings/team', {
      method: 'POST',
      json: {
        full_name: 'Ar. Staff QA',
        email: 'staff.qa@meridian.local',
        password: 'StaffPass123',
        confirm_password: 'StaffPass123',
        role: 'Architect'
      }
    });
    assert.equal(staffInviteRes.status, 201);
    const staffUserId = staffInviteRes.data.user.id;

    // Resend staff invite + inspect email_logs audit trail
    const resendInviteRes = await firm2Owner.fetch(`/settings/team/${staffUserId}/resend-invite`, {
      method: 'POST'
    });
    assert.equal(resendInviteRes.status, 200);

    const settingsAuditRes = await firm2Owner.fetch('/settings');
    assert.equal(settingsAuditRes.status, 200);
    assert.ok(Array.isArray(settingsAuditRes.data.emailLogs) && settingsAuditRes.data.emailLogs.length >= 2);
    assert.ok(settingsAuditRes.data.system.supabase, 'Settings must report Supabase config status safely');
    assert.ok(settingsAuditRes.data.system.email, 'Settings must report Resend email config status safely');

    // Sign in as Firm 2 Architect Staff and test strict RBAC enforcement
    const firm2Staff = createClient(restarted.apiUrl);
    const staffLoginRes = await firm2Staff.fetch('/auth/login', {
      method: 'POST',
      json: { email: 'staff.qa@meridian.local', password: 'StaffPass123' }
    });
    assert.equal(staffLoginRes.status, 200);
    assert.equal(staffLoginRes.data.user.permissions.canAccessFinancials, false);
    assert.equal(staffLoginRes.data.user.permissions.canManageUsers, false);
    assert.equal(staffLoginRes.data.user.permissions.canDeleteRecords, false);

    // Staff must be blocked from financial endpoints, team management, studio updates, CSV exports, and backups
    assert.equal((await firm2Staff.fetch('/payments')).status, 403, 'Staff must not access payments ledger');
    assert.equal((await firm2Staff.fetch('/reports/export')).status, 403, 'Staff must not export financial CSV');
    assert.equal((await firm2Staff.fetch('/settings/team', { method: 'POST', json: {} })).status, 403);
    assert.equal((await firm2Staff.fetch('/settings/studio', { method: 'PATCH', json: {} })).status, 403);
    assert.equal((await firm2Staff.fetch('/storage/backups', { method: 'POST', json: {} })).status, 403);
    assert.equal((await firm2Staff.fetch('/recycle-bin', { method: 'DELETE' })).status, 403);

    // Staff dashboard and reports must have financial amounts redacted
    const staffDashRes = await firm2Staff.fetch('/dashboard/overview');
    assert.equal(staffDashRes.status, 200);
    assert.equal(staffDashRes.data.stats.total_project_value, null, 'Dashboard financials must be redacted for Staff');
    assert.equal(staffDashRes.data.recentPayments.length, 0, 'Recent payments must be redacted for Staff');

    // Staff CAN browse projects/clients cleanly
    assert.equal((await firm2Staff.fetch('/clients')).status, 200);
    assert.equal((await firm2Staff.fetch('/projects')).status, 200);

    // Owner updates staff role cleanly (Administrator cannot create/modify Owner; Owner can promote/demote)
    const updateRoleRes = await firm2Owner.fetch(`/settings/team/${staffUserId}/role`, {
      method: 'PATCH',
      json: { role: 'Administrator' }
    });
    assert.equal(updateRoleRes.status, 200);
    assert.equal(updateRoleRes.data.user.role, 'Administrator');

    // Signed URL endpoint parity + organization isolation
    const signedUrlRes = await firm1AfterRestart.fetch(`/files/${persistedFileId}/signed-url`);
    assert.equal(signedUrlRes.status, 200);
    assert.equal(signedUrlRes.data.signedUrl, `/api/files/${persistedFileId}/content`);
    assert.equal(signedUrlRes.data.expiresInSeconds, 120);
    const firm2SignedUrlRes = await firm2Owner.fetch(`/files/${persistedFileId}/signed-url`);
    assert.equal(firm2SignedUrlRes.status, 404, 'Firm 2 must not obtain signed URL for Firm 1 file');

    // Verify settings singleUserMode flag when ALLOWED_LOGIN_EMAIL is unset
    assert.equal(settingsAuditRes.data.system.singleUserMode, false);

    // Clean up temporary verification staging files check
    const tmpDir = path.join(env.localUploadDir, '.tmp');
    if (fs.existsSync(tmpDir)) {
      const leftoverTmp = fs.readdirSync(tmpDir);
      assert.equal(leftoverTmp.length, 0, 'Temporary Multer staging directory must have zero leaked files');
    }

    // === PHASE 3: Single-Email Lockdown, Rate Limiting, Production Config & USTAR/PAX Round-Trip ===
    const prevAllowedEmail = env.allowedLoginEmail;
    try {
      env.allowedLoginEmail = env.seedAdmin.email.toLowerCase();
      resetRateLimitStore();

      const lockedConfig = await firm1AfterRestart.fetch('/auth/config');
      assert.equal(lockedConfig.status, 200);
      assert.equal(lockedConfig.data.singleUserMode, true);

      const lockedSettings = await firm1AfterRestart.fetch('/settings');
      assert.equal(lockedSettings.status, 200);
      assert.equal(lockedSettings.data.system.singleUserMode, true);

      const lockedLoginDeny = await createClient(restarted.apiUrl).fetch('/auth/login', {
        method: 'POST',
        json: { email: 'ananya.verify@meridian.local', password: 'UpdatedPassword456' }
      });
      assert.equal(lockedLoginDeny.status, 403, 'Non-matching email login must be rejected with 403');

      const lockedRegDeny = await createClient(restarted.apiUrl).fetch('/auth/register-firm', {
        method: 'POST',
        json: {
          authorization_code: env.firmRegistrationKey,
          firm_name: 'Blocked Firm',
          full_name: 'Blocked Owner',
          email: 'blocked@firm.local',
          password: 'Password123'
        }
      });
      assert.equal(lockedRegDeny.status, 403, 'register-firm must return 403 in single-user mode');

      const lockedForgotDeny = await createClient(restarted.apiUrl).fetch('/auth/forgot-password', {
        method: 'POST',
        json: { email: 'ananya.verify@meridian.local' }
      });
      assert.equal(lockedForgotDeny.status, 403, 'forgot-password must return 403 for non-matching email');

      const lockedResendDeny = await createClient(restarted.apiUrl).fetch('/auth/resend-verification', {
        method: 'POST',
        json: { email: 'ananya.verify@meridian.local' }
      });
      assert.equal(lockedResendDeny.status, 403, 'resend-verification must return 403 for non-matching email');

      const lockedTeamInviteDeny = await firm1AfterRestart.fetch('/settings/team', {
        method: 'POST',
        json: {
          full_name: 'Unauthorized Staff',
          email: 'other.staff@studio.local',
          password: 'Password123',
          role: 'Architect'
        }
      });
      assert.equal(lockedTeamInviteDeny.status, 403, 'Team invitations must return 403 in single-user mode');

      const lockedProfileEmailDeny = await firm1AfterRestart.fetch('/auth/profile', {
        method: 'PATCH',
        json: {
          full_name: env.seedAdmin.name,
          email: 'changed@studio.local'
        }
      });
      assert.equal(lockedProfileEmailDeny.status, 403, 'Profile email change away from ALLOWED_LOGIN_EMAIL must return 403');

      const lockedMiddlewareDeny = await firm2Owner.fetch('/clients');
      assert.equal(lockedMiddlewareDeny.status, 403, 'requireAuth must reject non-matching session with 403');

      const allowedOwnerLogin = await createClient(restarted.apiUrl).fetch('/auth/login', {
        method: 'POST',
        json: { email: env.seedAdmin.email, password: env.seedAdmin.password }
      });
      assert.equal(allowedOwnerLogin.status, 200, 'Allowed studio owner email must still sign in');

      // Supabase recovery token rejection check
      const badSupaReset = await createClient(restarted.apiUrl).fetch('/auth/reset-password', {
        method: 'POST',
        json: {
          supabase_access_token: 'invalid.jwt.token',
          new_password: 'NewPassword123',
          confirm_password: 'NewPassword123'
        }
      });
      assert.equal(badSupaReset.status, 403, 'Invalid supabase_access_token must be rejected with 403');

      // Rate limiter tests (login: 25, sensitive: 15)
      resetRateLimitStore();
      const rlClient = createClient(restarted.apiUrl);
      for (let i = 0; i < 25; i++) {
        const res = await rlClient.fetch('/auth/login', {
          method: 'POST',
          json: { email: env.seedAdmin.email, password: 'WrongPasswordCheck' }
        });
        assert.notEqual(res.status, 429, `Login attempt ${i + 1} within limit must not 429`);
        assert.equal(res.headers.get('x-ratelimit-limit'), '25');
      }
      const loginLimitHit = await rlClient.fetch('/auth/login', {
        method: 'POST',
        json: { email: env.seedAdmin.email, password: 'WrongPasswordCheck' }
      });
      assert.equal(loginLimitHit.status, 429, '26th login attempt must trigger 429 rate limit');
      assert.ok(Number(loginLimitHit.headers.get('retry-after')) >= 1);
      assert.equal(loginLimitHit.headers.get('x-ratelimit-remaining'), '0');

      for (let i = 0; i < 15; i++) {
        const res = await rlClient.fetch('/auth/forgot-password', {
          method: 'POST',
          json: { email: env.seedAdmin.email }
        });
        assert.notEqual(res.status, 429, `Forgot-password attempt ${i + 1} within limit must not 429`);
        assert.equal(res.headers.get('x-ratelimit-limit'), '15');
      }
      const sensitiveLimitHit = await rlClient.fetch('/auth/forgot-password', {
        method: 'POST',
        json: { email: env.seedAdmin.email }
      });
      assert.equal(sensitiveLimitHit.status, 429, '16th forgot-password attempt must trigger 429 rate limit');
    } finally {
      env.allowedLoginEmail = prevAllowedEmail;
      resetRateLimitStore();
    }

    // Production secret guard unit assertions
    assert.doesNotThrow(() =>
      validateProductionConfig({
        nodeEnv: 'development',
        jwtSecret: 'short',
        firmRegistrationKey: 'ARCHI-FIRM-2026',
        seedAdmin: { password: 'Studio@2026' }
      })
    );
    assert.throws(() =>
      validateProductionConfig({
        nodeEnv: 'production',
        jwtSecret: 'dev-only-architect-erp-secret-change-me',
        firmRegistrationKey: 'STRONG-KEY-123456',
        seedAdmin: { password: 'StrongSeedPassword!99' }
      })
    );
    assert.throws(() =>
      validateProductionConfig({
        nodeEnv: 'production',
        jwtSecret: 'a'.repeat(64),
        firmRegistrationKey: 'REPLACE_WITH_PRIVATE_STUDIO_KEY',
        seedAdmin: { password: 'StrongSeedPassword!99' }
      })
    );
    assert.throws(() =>
      validateProductionConfig({
        nodeEnv: 'production',
        jwtSecret: 'a'.repeat(64),
        firmRegistrationKey: 'STRONG-KEY-123456',
        seedAdmin: { password: 'ReplaceWithStrongPassword123!' }
      })
    );
    assert.doesNotThrow(() =>
      validateProductionConfig({
        nodeEnv: 'production',
        jwtSecret: 'a'.repeat(64),
        firmRegistrationKey: 'STRONG-KEY-123456',
        seedAdmin: { password: 'StrongSeedPassword!99' }
      })
    );

    // USTAR/PAX > 170-char path round-trip test
    const tarSrcDir = path.join(testRoot, 'tar-src');
    const tarOutDir = path.join(testRoot, 'tar-out');
    const longRelPath =
      'files/firms/11111111-1111-4111-8111-111111111111/projects/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/44444444-4444-4444-8444-444444444444-ground-floor-working-drawing-A101.pdf';
    assert.ok(longRelPath.length > 170);
    const longFilePayload = makePdfBuf('pax-roundtrip-long-path');
    fs.mkdirSync(path.dirname(path.join(tarSrcDir, longRelPath)), { recursive: true });
    fs.writeFileSync(path.join(tarSrcDir, longRelPath), longFilePayload);

    const longSingleSegmentRel = `files/${'architectural-blueprint-segment-'.repeat(4)}sheet-01.pdf`;
    assert.ok(longSingleSegmentRel.length > 120);
    fs.writeFileSync(path.join(tarSrcDir, longSingleSegmentRel), makePdfBuf('pax-long-segment'));

    const tarGzBuf = await buildBackupTarGzBuffer(tarSrcDir);
    await extractBackupTarGzBuffer(tarGzBuf, tarOutDir);
    assert.deepEqual(
      fs.readFileSync(path.join(tarOutDir, longRelPath)),
      longFilePayload,
      'PAX backup tar.gz round-trip must preserve > 170-char nested paths losslessly'
    );
    assert.deepEqual(
      fs.readFileSync(path.join(tarOutDir, longSingleSegmentRel)),
      makePdfBuf('pax-long-segment'),
      'PAX backup tar.gz round-trip must preserve > 100-char single filename segments'
    );

    console.log(
      'ALL MULTI-FIRM ISOLATION, SHARED UPLOAD, PARTIAL BATCH, DESIGN SUGGESTIONS, PAYMENT RECEIPTS, RESTART PERSISTENCE, EMAIL TEMPLATES, RBAC, SINGLE-EMAIL LOCKDOWN, RATE LIMIT, PRODUCTION GUARD & PAX BACKUP CHECKS PASSED!'
    );
  } finally {
    // Clean up temporary verification data
    if (persistedClientId) {
      await firm1AfterRestart.fetch(`/clients/${persistedClientId}`, { method: 'DELETE' }).catch(() => { });
    }
    await query(`DELETE FROM suggestion_categories WHERE name = 'Courtyard Pergolas QA'`).catch(() => { });
    if (firm2Id) {
      await query('DELETE FROM firms WHERE id = $1', [firm2Id]).catch(() => { });
    }
    await new Promise((resolve) => restarted.server.close(resolve));
    await closeDb();
  }
}

runVerification()
  .catch((err) => {
    console.error('Verification failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(testRoot, { recursive: true, force: true });
  });
