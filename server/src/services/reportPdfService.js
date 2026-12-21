import PDFDocument from 'pdfkit';
import { query } from '../db/index.js';
import { getStorageProviderByName } from './storage/index.js';

const COLORS = {
  bg: '#0B0B0B',
  surface: '#141414',
  card: '#181818',
  gold: '#D8B875',
  goldMuted: '#9F7E44',
  border: '#5E4927',
  text: '#F5F1E8',
  textSoft: '#B7B0A5',
  green: '#34C27F',
  amber: '#E09F3E',
  red: '#D46262'
};

function fmtDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtMoney(amount, symbol = 'Rs. ') {
  const num = Number(amount || 0);
  const safeSym = symbol === '₹' ? 'Rs. ' : symbol; // Standard PDF Helvetica renders Rs. cleanly without glyph missing boxes
  return `${safeSym}${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(num))}`;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function isPdfKitEmbeddableImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return false;
  // JPEG (FF D8 FF) or PNG (89 50 4E 47)
  const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  return isJpg || isPng;
}

async function loadImageBufferForPdf(fileRow) {
  try {
    let storageProvider = fileRow.storage_provider;
    let storageKey = fileRow.storage_key;
    let metaRecord = fileRow;

    if (fileRow.active_revision_id && fileRow.rev_storage_key) {
      storageProvider = fileRow.rev_storage_provider || storageProvider;
      storageKey = fileRow.rev_storage_key;
      metaRecord = { ...fileRow, storage_url: fileRow.rev_storage_url || fileRow.storage_url };
    }

    const storage = getStorageProviderByName(storageProvider);
    const streamInfo = await storage.getFileStream(storageKey, metaRecord);
    const buf = await streamToBuffer(streamInfo.stream);
    if (isPdfKitEmbeddableImage(buf)) {
      return buf;
    }
    return null;
  } catch {
    return null;
  }
}

function paintDarkPage(doc) {
  doc.rect(0, 0, doc.page.width, doc.page.height).fill(COLORS.bg);
  doc
    .lineWidth(0.75)
    .strokeColor(COLORS.border)
    .rect(22, 22, doc.page.width - 44, doc.page.height - 44)
    .stroke();
}

function drawSectionBanner(doc, title, subtitle) {
  const x = 42;
  const y = 42;
  const w = doc.page.width - 84;
  doc.roundedRect(x, y, w, 44, 6).fillAndStroke(COLORS.surface, COLORS.border);
  doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(13).text(title, x + 14, y + 9, { width: w - 28 });
  if (subtitle) {
    doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8.5).text(subtitle, x + 14, y + 26, { width: w - 28 });
  }
  doc.y = y + 58;
}

/**
 * Generates an executive multi-page black-and-gold ArchitectERP PDF dossier for a single project.
 * Strictly reads real PostgreSQL data & stored project photographs. Financial section appears ONLY when requested.
 */
export async function buildProjectReportPdf({
  firmId,
  projectId,
  options = {}
}) {
  const {
    includeOverview = true,
    includeNotes = true,
    includeMilestones = true,
    includePhotos = true,
    photoFolderIds = null,
    selectedFileIds = null,
    includeSuggestions = true,
    includeRevisions = true,
    includeFinancials = false
  } = options;

  const projRes = await query(
    `SELECT p.*,
            c.display_name AS client_name, c.phone AS client_phone, c.email AS client_email, c.address AS client_address,
            f.firm_name, f.tagline, f.email AS firm_email, f.phone AS firm_phone, f.address AS firm_address,
            f.currency_symbol, f.registration_number
     FROM projects p
     JOIN clients c ON c.id = p.client_id
     JOIN firms f ON f.id = p.firm_id
     WHERE p.id = $1 AND p.firm_id = $2 AND p.deleted_at IS NULL AND c.deleted_at IS NULL`,
    [projectId, firmId]
  );
  if (projRes.rowCount === 0) return null;
  const project = projRes.rows[0];

  const [milestonesRes, filesRes, revisionsRes, suggestionsRes, paymentsRes] = await Promise.all([
    includeMilestones
      ? query(
          `SELECT * FROM project_milestones
           WHERE project_id = $1 AND firm_id = $2
           ORDER BY due_date ASC, sort_order ASC`,
          [projectId, firmId]
        )
      : Promise.resolve({ rows: [] }),
    includePhotos
      ? query(
          `SELECT f.*, pf.name AS folder_name, pf.category AS folder_category,
                  dr.storage_key AS rev_storage_key, dr.storage_provider AS rev_storage_provider, dr.storage_url AS rev_storage_url
           FROM files f
           JOIN project_folders pf ON pf.id = f.folder_id
           LEFT JOIN design_revisions dr ON dr.id = f.active_revision_id
           WHERE f.project_id = $1 AND f.firm_id = $2 AND f.deleted_at IS NULL AND f.file_kind = 'image'
           ORDER BY pf.sort_order ASC, f.created_at DESC`,
          [projectId, firmId]
        )
      : Promise.resolve({ rows: [] }),
    includeRevisions
      ? query(
          `SELECT dr.*, f.original_name AS base_design_name, pf.name AS folder_name
           FROM design_revisions dr
           JOIN files f ON f.id = dr.file_id
           LEFT JOIN project_folders pf ON pf.id = f.folder_id
           WHERE dr.project_id = $1 AND dr.firm_id = $2 AND f.deleted_at IS NULL
           ORDER BY dr.created_at DESC LIMIT 24`,
          [projectId, firmId]
        )
      : Promise.resolve({ rows: [] }),
    includeSuggestions
      ? query(
          `SELECT ds.title, ds.description, sc.name AS category_name, ps.status AS link_status, ps.architect_notes,
                  (SELECT id FROM suggestion_images si WHERE si.suggestion_id = ds.id ORDER BY sort_order ASC LIMIT 1) AS cover_image_id,
                  (SELECT storage_key FROM suggestion_images si WHERE si.suggestion_id = ds.id ORDER BY sort_order ASC LIMIT 1) AS cover_storage_key,
                  (SELECT storage_provider FROM suggestion_images si WHERE si.suggestion_id = ds.id ORDER BY sort_order ASC LIMIT 1) AS cover_storage_provider,
                  (SELECT storage_url FROM suggestion_images si WHERE si.suggestion_id = ds.id ORDER BY sort_order ASC LIMIT 1) AS cover_storage_url
           FROM project_suggestions ps
           JOIN design_suggestions ds ON ds.id = ps.suggestion_id
           JOIN suggestion_categories sc ON sc.id = ds.category_id
           WHERE ps.project_id = $1 AND ps.firm_id = $2
           ORDER BY ps.created_at DESC`,
          [projectId, firmId]
        )
      : Promise.resolve({ rows: [] }),
    includeFinancials
      ? query(
          `SELECT * FROM payments
           WHERE project_id = $1 AND firm_id = $2
           ORDER BY payment_date DESC, created_at DESC`,
          [projectId, firmId]
        )
      : Promise.resolve({ rows: [] })
  ]);

  let filteredPhotos = filesRes.rows;
  if (Array.isArray(selectedFileIds) && selectedFileIds.length > 0) {
    const idSet = new Set(selectedFileIds);
    filteredPhotos = filteredPhotos.filter((f) => idSet.has(f.id));
  } else if (Array.isArray(photoFolderIds) && photoFolderIds.length > 0) {
    const folderSet = new Set(photoFolderIds);
    filteredPhotos = filteredPhotos.filter((f) => folderSet.has(f.folder_id));
  }
  filteredPhotos = filteredPhotos.slice(0, 12);

  const loadedPhotos = [];
  for (const row of filteredPhotos) {
    const buf = await loadImageBufferForPdf(row);
    loadedPhotos.push({ row, buf });
  }

  const loadedSuggestionImgs = new Map();
  for (const sug of suggestionsRes.rows.slice(0, 8)) {
    if (sug.cover_storage_key) {
      const buf = await loadImageBufferForPdf({
        storage_provider: sug.cover_storage_provider,
        storage_key: sug.cover_storage_key,
        storage_url: sug.cover_storage_url
      });
      if (buf) loadedSuggestionImgs.set(sug.title, buf);
    }
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 42,
      bufferPages: true,
      info: {
        Title: `${project.name} - Project Dossier`,
        Author: project.firm_name || 'ArchitectERP',
        Subject: `Architectural Project Report for ${project.client_name}`
      }
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), project }));
    doc.on('error', reject);

    const contentWidth = doc.page.width - 84;
    const generatedAt = fmtDate(new Date());

    // === PAGE 1: EXECUTIVE COVER & PROJECT SPECIFICATIONS ===
    paintDarkPage(doc);

    doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10).text('ARCHITECTERP · STUDIO DOSSIER', 42, 46);
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(22).text(project.firm_name || 'Architecture Studio', 42, 64, {
      width: contentWidth
    });
    if (project.tagline) {
      doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(10).text(project.tagline, 42, 92, {
        width: contentWidth
      });
    }

    doc.moveTo(42, 118).lineTo(doc.page.width - 42, 118).lineWidth(1).strokeColor(COLORS.goldMuted).stroke();

    // Hero Cover Block
    doc.roundedRect(42, 140, contentWidth, 130, 8).fillAndStroke(COLORS.surface, COLORS.gold);
    doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(9.5).text(project.project_code, 60, 158);
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(24).text(project.name, 60, 176, {
      width: contentWidth - 36
    });
    doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(11).text(`Commissioned by ${project.client_name}`, 60, 226, {
      width: contentWidth - 36
    });

    // Cover Detail Grid
    const specCards = [
      ['CLIENT NAME', project.client_name],
      ['PROJECT NAME', project.name],
      ['PROJECT LOCATION', project.location || 'TBD'],
      ['PROJECT STATUS', project.status],
      ['STARTING DATE', fmtDate(project.start_date)],
      ['EXPECTED COMPLETION', fmtDate(project.expected_completion_date)],
      ['ACTUAL COMPLETION', project.actual_completion_date ? fmtDate(project.actual_completion_date) : 'In Progress / Pending'],
      ['REPORT GENERATED', generatedAt]
    ];

    let cardY = 294;
    const halfW = (contentWidth - 14) / 2;
    for (let i = 0; i < specCards.length; i += 2) {
      const [l1, v1] = specCards[i];
      const [l2, v2] = specCards[i + 1] || ['', ''];
      doc.roundedRect(42, cardY, halfW, 52, 6).fillAndStroke(COLORS.card, COLORS.border);
      doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(8).text(l1, 54, cardY + 10);
      doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10.5).text(String(v1 || '—'), 54, cardY + 25, { width: halfW - 24 });

      if (l2) {
        const rightX = 42 + halfW + 14;
        doc.roundedRect(rightX, cardY, halfW, 52, 6).fillAndStroke(COLORS.card, COLORS.border);
        doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(8).text(l2, rightX + 12, cardY + 10);
        doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10.5).text(String(v2 || '—'), rightX + 12, cardY + 25, { width: halfW - 24 });
      }
      cardY += 62;
    }

    // Studio Contact Card at Bottom of Page 1
    doc.roundedRect(42, 690, contentWidth, 62, 6).fillAndStroke(COLORS.surface, COLORS.border);
    doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(8.5).text('PREPARED BY STUDIO', 56, 702);
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(9.5).text(
      [project.firm_name, project.firm_email, project.firm_phone, project.firm_address]
        .filter(Boolean)
        .join('  ·  '),
      56,
      718,
      { width: contentWidth - 28 }
    );

    // === PAGE 2: OVERVIEW, ARCHITECT NOTES & MILESTONES ===
    if (includeOverview || includeMilestones) {
      doc.addPage();
      paintDarkPage(doc);
      drawSectionBanner(
        doc,
        '01 · PROJECT OVERVIEW & SCHEDULE MILESTONES',
        `${project.project_code} · ${project.name}`
      );

      if (includeNotes) {
        doc.roundedRect(42, doc.y, contentWidth, 92, 6).fillAndStroke(COLORS.surface, COLORS.border);
        const boxTop = doc.y;
        doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(9).text('ARCHITECTURAL BRIEF & NOTES', 56, boxTop + 12);
        doc.fillColor(COLORS.text).font('Helvetica').fontSize(10).text(
          project.notes || 'No architectural brief notes recorded for this commission yet.',
          56,
          boxTop + 30,
          { width: contentWidth - 28, height: 52, ellipsis: true }
        );
        doc.y = boxTop + 108;
      }

      if (includeMilestones) {
        doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10.5).text('PROJECT TIMELINE & MILESTONES', 42, doc.y);
        doc.moveDown(0.5);

        const milestones = milestonesRes.rows;
        if (milestones.length === 0) {
          doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(9.5).text('No schedule milestones recorded yet.', 42, doc.y);
        } else {
          for (const ms of milestones) {
            if (doc.y > doc.page.height - 95) {
              doc.addPage();
              paintDarkPage(doc);
              drawSectionBanner(doc, '01 · PROJECT MILESTONES (CONTINUED)', project.name);
            }
            const rowTop = doc.y;
            doc.roundedRect(42, rowTop, contentWidth, 42, 5).fillAndStroke(COLORS.card, COLORS.border);
            doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(9.5).text(ms.title, 54, rowTop + 8, { width: 290 });
            doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8.2).text(
              ms.description || 'Schedule deliverable',
              54,
              rowTop + 23,
              { width: 290, lineBreak: false, ellipsis: true }
            );
            doc.fillColor(COLORS.text).font('Helvetica').fontSize(9).text(fmtDate(ms.due_date), 356, rowTop + 15, { width: 85 });
            const stColor = ms.status === 'Completed' ? COLORS.green : ms.status === 'Delayed' ? COLORS.red : COLORS.gold;
            doc.fillColor(stColor).font('Helvetica-Bold').fontSize(9).text(ms.status, 452, rowTop + 15, { width: 90, align: 'right' });
            doc.y = rowTop + 50;
          }
        }
      }
    }

    // === PAGE 3: SELECTED ARCHITECTURAL PHOTOGRAPHS ===
    if (includePhotos) {
      doc.addPage();
      paintDarkPage(doc);
      drawSectionBanner(
        doc,
        '02 · ARCHITECTURAL PHOTOGRAPHS & REFERENCES',
        `${loadedPhotos.length} selected photograph(s) from project folders`
      );

      if (loadedPhotos.length === 0) {
        doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(10).text(
          'No architectural photographs were selected or available in this project.',
          42,
          doc.y
        );
      } else {
        const colGap = 14;
        const cardW = (contentWidth - colGap) / 2;
        const cardH = 195;

        for (let i = 0; i < loadedPhotos.length; i += 2) {
          if (doc.y + cardH > doc.page.height - 65) {
            doc.addPage();
            paintDarkPage(doc);
            drawSectionBanner(doc, '02 · ARCHITECTURAL PHOTOGRAPHS (CONTINUED)', project.name);
          }
          const rowY = doc.y;
          const pair = [loadedPhotos[i], loadedPhotos[i + 1]].filter(Boolean);

          pair.forEach((item, colIdx) => {
            const cx = 42 + colIdx * (cardW + colGap);
            doc.roundedRect(cx, rowY, cardW, cardH, 6).fillAndStroke(COLORS.card, COLORS.goldMuted);

            if (item.buf) {
              try {
                doc.image(item.buf, cx + 8, rowY + 8, {
                  fit: [cardW - 16, 132],
                  align: 'center',
                  valign: 'center'
                });
              } catch {
                doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8.5).text(
                  `[Preview unavailable: ${item.row.original_name}]`,
                  cx + 12,
                  rowY + 65,
                  { width: cardW - 24, align: 'center' }
                );
              }
            } else {
              doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8.5).text(
                `${item.row.file_ext?.toUpperCase() || 'IMAGE'} Reference`,
                cx + 12,
                rowY + 65,
                { width: cardW - 24, align: 'center' }
              );
            }

            doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(8).text(
              item.row.folder_name || 'Project Folder',
              cx + 10,
              rowY + 148,
              { width: cardW - 20, ellipsis: true }
            );
            doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(9.5).text(
              item.row.original_name,
              cx + 10,
              rowY + 161,
              { width: cardW - 20, lineBreak: false, ellipsis: true }
            );
            doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8).text(
              item.row.description || item.row.drawing_type || `Uploaded ${fmtDate(item.row.created_at)}`,
              cx + 10,
              rowY + 176,
              { width: cardW - 20, lineBreak: false, ellipsis: true }
            );
          });

          doc.y = rowY + cardH + 14;
        }
      }
    }

    // === PAGE 4: DESIGN SUGGESTIONS, APPROVED REFERENCES & REVISIONS ===
    if (includeSuggestions || includeRevisions) {
      doc.addPage();
      paintDarkPage(doc);
      drawSectionBanner(
        doc,
        '03 · DESIGN SUGGESTIONS & REVISION HISTORY',
        `Curated design approvals and tracked revisions for ${project.name}`
      );

      if (includeSuggestions) {
        doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10.5).text('PROJECT DESIGN SUGGESTIONS', 42, doc.y);
        doc.moveDown(0.5);
        const sugs = suggestionsRes.rows;
        if (sugs.length === 0) {
          doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(9.5).text('No design suggestions linked to this project.', 42, doc.y);
          doc.moveDown(1);
        } else {
          for (const sug of sugs) {
            if (doc.y > doc.page.height - 110) {
              doc.addPage();
              paintDarkPage(doc);
              drawSectionBanner(doc, '03 · DESIGN SUGGESTIONS (CONTINUED)', project.name);
            }
            const top = doc.y;
            doc.roundedRect(42, top, contentWidth, 64, 5).fillAndStroke(COLORS.card, COLORS.border);
            const sugBuf = loadedSuggestionImgs.get(sug.title);
            let textX = 54;
            if (sugBuf) {
              try {
                doc.image(sugBuf, 50, top + 7, { fit: [64, 50], align: 'center', valign: 'center' });
                textX = 124;
              } catch {
                textX = 54;
              }
            }
            doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10).text(sug.title, textX, top + 10, { width: 290 });
            doc.fillColor(COLORS.gold).font('Helvetica').fontSize(8.5).text(
              `${sug.category_name} · Status: ${sug.link_status}`,
              textX,
              top + 25
            );
            doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8.2).text(
              sug.architect_notes || sug.description || '—',
              textX,
              top + 39,
              { width: contentWidth - (textX - 42) - 16, lineBreak: false, ellipsis: true }
            );
            doc.y = top + 72;
          }
        }
      }

      if (includeRevisions) {
        doc.moveDown(0.5);
        if (doc.y > doc.page.height - 110) {
          doc.addPage();
          paintDarkPage(doc);
          drawSectionBanner(doc, '03 · DESIGN REVISION HISTORY', project.name);
        }
        doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10.5).text('DESIGN VERSION REVISIONS', 42, doc.y);
        doc.moveDown(0.5);
        const revs = revisionsRes.rows;
        if (revs.length === 0) {
          doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(9.5).text('All designs are on initial Version 1.', 42, doc.y);
        } else {
          for (const rev of revs) {
            if (doc.y > doc.page.height - 85) {
              doc.addPage();
              paintDarkPage(doc);
              drawSectionBanner(doc, '03 · DESIGN REVISION HISTORY (CONTINUED)', project.name);
            }
            const top = doc.y;
            doc.roundedRect(42, top, contentWidth, 38, 5).fillAndStroke(COLORS.surface, COLORS.border);
            doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(9).text(
              `v${rev.version_number} · ${rev.revision_label || rev.original_name}`,
              54,
              top + 7,
              { width: 320 }
            );
            doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8).text(
              `${rev.folder_name || 'Folder'} · ${fmtDate(rev.created_at)} · ${rev.description || ''}`,
              54,
              top + 21,
              { width: 330, lineBreak: false, ellipsis: true }
            );
            const badges = [
              rev.is_current ? 'CURRENT' : null,
              rev.is_approved ? 'APPROVED' : null
            ].filter(Boolean).join(' · ') || 'ARCHIVE';
            doc.fillColor(rev.is_approved ? COLORS.green : rev.is_current ? COLORS.gold : COLORS.textSoft)
              .font('Helvetica-Bold')
              .fontSize(8)
              .text(badges, 392, top + 14, { width: contentWidth - 360, align: 'right' });
            doc.y = top + 45;
          }
        }
      }
    }

    // === PAGE 5: FINANCIAL SUMMARY & PAYMENTS (STRICTLY GATED BY includeFinancials) ===
    if (includeFinancials) {
      doc.addPage();
      paintDarkPage(doc);
      drawSectionBanner(
        doc,
        '04 · FINANCIAL SUMMARY & PAYMENT RECORDS',
        `Confidential fee ledger for ${project.client_name} · ${project.name}`
      );

      const payments = paymentsRes.rows;
      const totalContracted = Number(project.total_amount || 0);
      const totalReceived = payments
        .filter((p) => p.status === 'Received')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const remaining = Math.max(totalContracted - totalReceived, 0);

      const kpiW = (contentWidth - 20) / 3;
      const finKpis = [
        ['TOTAL PROJECT AMOUNT', fmtMoney(totalContracted, project.currency_symbol), COLORS.text],
        ['TOTAL RECEIVED', fmtMoney(totalReceived, project.currency_symbol), COLORS.green],
        ['REMAINING BALANCE', fmtMoney(remaining, project.currency_symbol), COLORS.gold]
      ];
      const kpiY = doc.y;
      finKpis.forEach(([lbl, val, col], idx) => {
        const kx = 42 + idx * (kpiW + 10);
        doc.roundedRect(kx, kpiY, kpiW, 56, 6).fillAndStroke(COLORS.surface, COLORS.goldMuted);
        doc.fillColor(COLORS.textSoft).font('Helvetica-Bold').fontSize(8).text(lbl, kx + 12, kpiY + 12);
        doc.fillColor(col).font('Helvetica-Bold').fontSize(13.5).text(val, kx + 12, kpiY + 28, { width: kpiW - 24 });
      });
      doc.y = kpiY + 74;

      doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10.5).text('RECORDED PAYMENT ENTRIES', 42, doc.y);
      doc.moveDown(0.5);

      if (payments.length === 0) {
        doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(9.5).text('No payment records logged for this project.', 42, doc.y);
      } else {
        for (const pay of payments) {
          if (doc.y > doc.page.height - 85) {
            doc.addPage();
            paintDarkPage(doc);
            drawSectionBanner(doc, '04 · PAYMENT RECORDS (CONTINUED)', project.name);
          }
          const top = doc.y;
          doc.roundedRect(42, top, contentWidth, 38, 5).fillAndStroke(COLORS.card, COLORS.border);
          doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(9).text(pay.receipt_number, 54, top + 7, { width: 120 });
          doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8).text(
            `${fmtDate(pay.payment_date)} · ${pay.payment_type}`,
            54,
            top + 21
          );
          doc.fillColor(COLORS.text).font('Helvetica').fontSize(8.5).text(
            `${pay.payment_method}${pay.transaction_ref ? ` · ${pay.transaction_ref}` : ''}`,
            195,
            top + 14,
            { width: 185, ellipsis: true }
          );
          doc.fillColor(pay.status === 'Received' ? COLORS.green : COLORS.amber).font('Helvetica-Bold').fontSize(8.5).text(
            pay.status,
            390,
            top + 14,
            { width: 55 }
          );
          doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(9.5).text(
            fmtMoney(pay.amount, project.currency_symbol),
            445,
            top + 13,
            { width: contentWidth - 415, align: 'right' }
          );
          doc.y = top + 45;
        }
      }
    }

    // Stamp real "Page X of Y" + Generated date footer on EVERY page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footY = doc.page.height - 40;
      doc.fillColor(COLORS.textSoft).font('Helvetica').fontSize(8).text(
        `${project.firm_name || 'ArchitectERP'}  ·  Generated ${generatedAt}`,
        42,
        footY
      );
      doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(8).text(
        `Page ${i + 1} of ${range.count}`,
        42,
        footY,
        { width: contentWidth, align: 'right' }
      );
    }

    doc.end();
  });
}
