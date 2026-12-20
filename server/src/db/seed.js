import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { query, withTransaction } from './index.js';
import { env } from '../config/env.js';
import { DEFAULT_PROJECT_FOLDERS } from '../config/constants.js';
import { buildAvatarInitials, hashPassword } from '../utils/crypto.js';
import { getStorageProvider } from '../services/storage/index.js';
import { generateArchitecturalPdfBuffer } from '../utils/sampleAssets.js';
import { ensureDefaultSuggestionCategories } from '../controllers/suggestionController.js';

function isoDaysOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function seedDesignSuggestionsIfEmpty() {
  if (!env.enableDemoSeed && env.nodeEnv !== 'test') {
    return { seeded: false, skipped: true };
  }
  const firmsRes = await query('SELECT id FROM firms ORDER BY created_at ASC LIMIT 1');
  const firm = firmsRes.rows[0];
  if (!firm) return;

  await ensureDefaultSuggestionCategories(firm.id);

  const existingSug = await query('SELECT COUNT(*)::int AS cnt FROM design_suggestions WHERE firm_id = $1', [
    firm.id
  ]);
  if ((existingSug.rows[0]?.cnt || 0) > 0) return;

  const adminRes = await query(
    'SELECT id FROM users WHERE firm_id = $1 ORDER BY created_at ASC LIMIT 1',
    [firm.id]
  );
  const adminId = adminRes.rows[0]?.id || null;

  const catsRes = await query('SELECT id, slug FROM suggestion_categories WHERE firm_id = $1', [
    firm.id
  ]);
  const catBySlug = new Map(catsRes.rows.map((c) => [c.slug, c.id]));

  const projectsRes = await query(
    'SELECT id, client_id, name FROM projects WHERE firm_id = $1 ORDER BY created_at ASC',
    [firm.id]
  );
  const villaProj = projectsRes.rows.find((p) => p.name.includes('Sharma')) || projectsRes.rows[0];
  const penthouseProj = projectsRes.rows.find((p) => p.name.includes('Penthouse')) || projectsRes.rows[1];

  const storage = getStorageProvider();
  const configuredSeedDir = path.join(env.localUploadDir, 'seed');
  const repoSeedDir = path.join(env.paths.serverRoot, 'uploads', 'seed');
  const seedImagesDir = fs.existsSync(configuredSeedDir) ? configuredSeedDir : repoSeedDir;

  const suggestionsSeed = [
    {
      categorySlug: 'interior_ideas',
      title: 'Modern Luxury Living Room',
      description:
        'Modern living room featuring warm linear cove lighting, honed stone backdrop, smoked oak paneling, and curated bouclé seating.',
      tags: ['Warm Lighting', 'Obsidian & Oak', 'Minimalist Luxury'],
      images: ['luxury-interior.jpg', 'materials-palette.jpg'],
      assignTo: villaProj
        ? {
            project: villaProj,
            status: 'Shortlisted',
            notes: 'Recommended for ground floor formal living pavilion.'
          }
        : null
    },
    {
      categorySlug: 'exterior_ideas',
      title: 'Cantilevered Dusk Pool Facade',
      description:
        'Tropical modernist exterior with thin cantilevered concrete roof overhangs, indirect champagne-gold soffit lighting, and infinity reflection pool.',
      tags: ['Cantilever', 'Pool Deck', 'Evening Illumination'],
      images: ['villa-exterior.jpg', 'courtyard-elevation.jpg'],
      assignTo: villaProj
        ? {
            project: villaProj,
            status: 'Approved',
            notes: 'Client approved facade mood direction for Alibaug villa.'
          }
        : null
    },
    {
      categorySlug: 'furniture_ideas',
      title: 'Sculptural Smoked Walnut Dining Suite',
      description:
        'Custom monolithic walnut dining table anchored with brushed brass plinths, paired with cognac leather chairs and linear pendant luminaire.',
      tags: ['Bespoke Joinery', 'Brushed Brass', 'Dining'],
      images: ['furniture-dining.jpg'],
      assignTo: penthouseProj
        ? {
            project: penthouseProj,
            status: 'Suggested',
            notes: 'Proposed dining ensemble for sea-facing deck dining.'
          }
        : null
    },
    {
      categorySlug: 'materials_finishes',
      title: 'Travertine, Walnut & Champagne Brass Palette',
      description:
        'Cohesive tactile palette combining honed Italian travertine, brushed brass architectural hardware, smoked walnut veneer, and natural linen.',
      tags: ['Travertine', 'Brass Hardware', 'Neutral Palette'],
      images: ['materials-palette.jpg'],
      assignTo: null
    }
  ];

  await withTransaction(async (tx) => {
    for (const item of suggestionsSeed) {
      const catId = catBySlug.get(item.categorySlug);
      if (!catId) continue;
      const suggestionId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO design_suggestions (id, firm_id, category_id, title, description, tags, created_by)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
        [
          suggestionId,
          firm.id,
          catId,
          item.title,
          item.description,
          JSON.stringify(item.tags),
          adminId
        ]
      );

      for (let idx = 0; idx < item.images.length; idx++) {
        const imgName = item.images[idx];
        const imgPath = path.join(seedImagesDir, imgName);
        if (!fs.existsSync(imgPath)) continue;
        const buffer = await fs.promises.readFile(imgPath);
        const stored = await storage.saveFile({
          buffer,
          originalName: imgName,
          mimeType: 'image/jpeg',
          firmId: firm.id,
          scopeSegments: ['suggestions', suggestionId]
        });

        await tx.query(
          `INSERT INTO suggestion_images
           (firm_id, suggestion_id, original_name, storage_key, storage_provider, storage_url, storage_meta, mime_type, file_size, sort_order, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'image/jpeg', $8, $9, $10)`,
          [
            firm.id,
            suggestionId,
            imgName,
            stored.storageKey,
            stored.storageProvider,
            stored.storageUrl || '',
            JSON.stringify(stored.storageMeta || {}),
            stored.size,
            idx + 1,
            adminId
          ]
        );
      }

      if (item.assignTo?.project) {
        await tx.query(
          `INSERT INTO project_suggestions
           (firm_id, client_id, project_id, suggestion_id, status, architect_notes, assigned_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (project_id, suggestion_id) DO NOTHING`,
          [
            firm.id,
            item.assignTo.project.client_id,
            item.assignTo.project.id,
            suggestionId,
            item.assignTo.status,
            item.assignTo.notes,
            adminId
          ]
        );
      }
    }
  });
}

export async function seedDatabaseIfEmpty() {
  if (!env.enableDemoSeed && env.nodeEnv !== 'test') {
    return { seeded: false, skipped: true };
  }
  const existingFirms = await query('SELECT COUNT(*)::int AS cnt FROM firms');
  if ((existingFirms.rows[0]?.cnt || 0) > 0) {
    await seedDesignSuggestionsIfEmpty();
    return { seeded: false };
  }

  const storage = getStorageProvider();
  const configuredSeedDir = path.join(env.localUploadDir, 'seed');
  const repoSeedDir = path.join(env.paths.serverRoot, 'uploads', 'seed');
  const seedImagesDir = fs.existsSync(configuredSeedDir) ? configuredSeedDir : repoSeedDir;

  const seeded = await withTransaction(async (tx) => {
    // 1. Create Primary Architecture Firm
    const firmRes = await tx.query(
      `INSERT INTO firms (firm_name, tagline, registration_number, email, phone, address, currency_symbol, currency_code, invoice_prefix)
       VALUES ($1, $2, $3, $4, $5, $6, '₹', 'INR', 'ARC')
       RETURNING *`,
      [
        'Atelier Malhotra Architects',
        'Bespoke Residential & Commercial Architecture',
        'COA/2018/94210',
        'studio@ateliermalhotra.in',
        '+91 98200 44120',
        '402 Horizon Crest, Worli Sea Face, Mumbai 400018'
      ]
    );
    const firm = firmRes.rows[0];

    // 2. Create firm architect users
    const adminPasswordHash = await hashPassword(env.seedAdmin.password);
    const associatePasswordHash = await hashPassword('Atelier@2026');

    const adminRes = await tx.query(
      `INSERT INTO users (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, email_verified)
       VALUES ($1, $2, $3, $4, 'Principal Architect', '+91 98200 44120', $5, TRUE, TRUE)
       RETURNING *`,
      [
        firm.id,
        env.seedAdmin.name,
        env.seedAdmin.email.toLowerCase(),
        adminPasswordHash,
        buildAvatarInitials(env.seedAdmin.name)
      ]
    );
    const admin = adminRes.rows[0];

    await tx.query(
      `INSERT INTO users (firm_id, full_name, email, password_hash, role, phone, avatar_initials, is_active, email_verified)
       VALUES ($1, 'Ar. Meera Deshmukh', 'meera@studioatelier.in', $2, 'Senior Architect', '+91 98201 11840', 'MD', TRUE, TRUE)`,
      [firm.id, associatePasswordHash]
    );

    // 3. Seed realistic architecture clients, projects, 10 default folders, milestones, payments, and files
    const sampleData = [
      {
        client: {
          full_name: 'Mr. Rajesh Sharma',
          phone: '+91 98204 55190',
          email: 'rajesh.sharma@sharmaestates.in',
          address: '14 Pali Hill, Bandra West, Mumbai 400050',
          company: 'Sharma Family Trust',
          notes: 'Prefers warm travertine, smoked teak, and passive sea-breeze cross ventilation.'
        },
        project: {
          code: 'ARC-2026-001',
          name: 'Mr. Sharma – Villa Project',
          location: 'Alibaug Coastal Estate, Maharashtra',
          start_date: isoDaysOffset(-110),
          expected_completion_date: isoDaysOffset(95),
          status: 'In Progress',
          total_amount: 4500000,
          notes: '8,400 sq.ft luxury coastal villa with cantilevered courtyard and infinity pool.'
        },
        milestones: [
          { title: 'Concept & Site Topography Freeze', due_date: isoDaysOffset(-85), status: 'Completed' },
          { title: '2D Municipal & Structural Drawings', due_date: isoDaysOffset(-40), status: 'Completed' },
          { title: 'Plinth & Cantilever Slab Inspection', due_date: isoDaysOffset(12), status: 'In Progress' },
          { title: 'Interior Lighting & Furniture Finalization', due_date: isoDaysOffset(42), status: 'Pending' }
        ],
        payments: [
          {
            receipt_number: 'ARC-RCPT-2026-0001',
            payment_type: 'Advance',
            amount: 1200000,
            payment_date: isoDaysOffset(-105),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'HDFC9928174612',
            status: 'Received',
            notes: 'Booking & Concept Design Retainer'
          },
          {
            receipt_number: 'ARC-RCPT-2026-0002',
            payment_type: 'Installment',
            amount: 1500000,
            payment_date: isoDaysOffset(-48),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'HDFC9941827301',
            status: 'Received',
            notes: 'Structural Working Drawings Release'
          },
          {
            receipt_number: 'ARC-RCPT-2026-0003',
            payment_type: 'Milestone',
            amount: 650000,
            payment_date: isoDaysOffset(-12),
            payment_method: 'UPI',
            transaction_ref: 'UPI-41892044112',
            status: 'Received',
            notes: 'Exterior Facade & Landscape Freeze'
          }
        ],
        assets: [
          {
            folderSlug: 'exterior_designs',
            seedFile: 'villa-exterior.jpg',
            originalName: 'Villa-Aurelia-Dusk-Exterior-Render.jpg',
            drawingType: '3D Render',
            description: 'Dusk perspective showing cantilevered roof slab and warm cove lighting.',
            isCover: true
          },
          {
            folderSlug: 'plans_drawings',
            seedFile: 'floor-plan-2d.jpg',
            originalName: 'Sheet-A101-Ground-Floor-Plan.jpg',
            drawingType: '2D Floor Plan',
            description: 'Ground floor master layout with reflection pool courtyard (1:100).'
          },
          {
            folderSlug: 'tiles_flooring',
            seedFile: 'materials-palette.jpg',
            originalName: 'Travertine-Brass-Material-Board.jpg',
            drawingType: 'Interior Layout',
            description: 'Approved honed travertine stone, brushed brass trim, and walnut veneer.'
          },
          {
            folderSlug: 'plans_drawings',
            pdfSpec: {
              sheetNumber: 'A-101',
              title: 'GROUND FLOOR ARCHITECTURAL PLAN',
              scale: '1 : 100',
              sections: ['Pool deck setback 3.5m', 'Post-tensioned 4.2m cantilever']
            },
            originalName: 'A-101-Villa-Sharma-Working-Plan.pdf',
            drawingType: 'PDF Architectural Drawing',
            description: 'Issued GFC architectural ground floor working drawing set.'
          }
        ]
      },
      {
        client: {
          full_name: 'Aarav Mehta',
          phone: '+91 98192 77310',
          email: 'aarav.mehta@mehtacapital.com',
          address: 'Worli Sea Face Penthouse 38B, Mumbai 400018',
          company: 'Mehta Ventures',
          notes: 'Minimalist obsidian & smoked oak aesthetic with integrated Lutron lighting.'
        },
        project: {
          code: 'ARC-2026-002',
          name: 'Mehta Duplex Penthouse',
          location: 'Three Sixty West, Worli, Mumbai',
          start_date: isoDaysOffset(-75),
          expected_completion_date: isoDaysOffset(60),
          status: 'Designing',
          total_amount: 3200000,
          notes: '5,200 sq.ft sea-facing sky duplex interior architecture & bespoke millwork.'
        },
        milestones: [
          { title: 'Interior Moodboard & Material Sign-Off', due_date: isoDaysOffset(-30), status: 'Completed' },
          { title: 'Electrical & Automation Conduit Layout', due_date: isoDaysOffset(6), status: 'In Progress' },
          { title: 'Bespoke Dining & Millwork Fabrication', due_date: isoDaysOffset(34), status: 'Pending' }
        ],
        payments: [
          {
            receipt_number: 'ARC-RCPT-2026-0004',
            payment_type: 'Advance',
            amount: 1000000,
            payment_date: isoDaysOffset(-70),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'ICIC7729100344',
            status: 'Received',
            notes: 'Design Commencement Advance'
          },
          {
            receipt_number: 'ARC-RCPT-2026-0005',
            payment_type: 'Installment',
            amount: 950000,
            payment_date: isoDaysOffset(-20),
            payment_method: 'Cheque',
            transaction_ref: 'CHQ-008412',
            status: 'Received',
            notes: '3D Visualization & Electrical Package'
          }
        ],
        assets: [
          {
            folderSlug: 'interior_designs',
            seedFile: 'luxury-interior.jpg',
            originalName: 'Penthouse-Living-Obsidian-Oak.jpg',
            drawingType: '3D Render',
            description: 'Main living lounge featuring dark slate wall and smoked oak paneling.',
            isCover: true
          },
          {
            folderSlug: 'furniture_references',
            seedFile: 'furniture-dining.jpg',
            originalName: 'Bespoke-Walnut-Dining-Reference.jpg',
            drawingType: 'Interior Layout',
            description: 'Custom smoked walnut dining table with champagne-gold plinth base.'
          },
          {
            folderSlug: 'electrical_designs',
            pdfSpec: {
              sheetNumber: 'E-204',
              title: 'RCP & LUTRON LIGHTING LAYOUT',
              scale: '1 : 50',
              sections: ['2700K linear cove drivers', 'DALI dimmable track zones']
            },
            originalName: 'E-204-Penthouse-Lighting-Plan.pdf',
            drawingType: 'Electrical Layout',
            description: 'Reflected ceiling and architectural lighting circuit schematic.'
          }
        ]
      },
      {
        client: {
          full_name: 'Kavya Kapoor',
          phone: '+91 98220 61905',
          email: 'kavya@solacehospitality.in',
          address: '18 Koregaon Park, Pune 411001',
          company: 'Solace Boutique Retreats',
          notes: '12-suite boutique heritage-inspired wellness resort with courtyard pavilions.'
        },
        project: {
          code: 'ARC-2026-003',
          name: 'Solace Courtyard Resort',
          location: 'Assagao, North Goa',
          start_date: isoDaysOffset(-150),
          expected_completion_date: isoDaysOffset(22),
          status: 'In Progress',
          total_amount: 5800000,
          notes: 'Travertine stone facade, bronze screens, and rainwater courtyard spine.'
        },
        milestones: [
          { title: 'Master Plan & Elevation Approval', due_date: isoDaysOffset(-110), status: 'Completed' },
          { title: 'Bronze Screen Facade Mockup', due_date: isoDaysOffset(-10), status: 'Completed' },
          { title: 'Suite Plumbing & Spa Hydro Layout', due_date: isoDaysOffset(9), status: 'Pending' }
        ],
        payments: [
          {
            receipt_number: 'ARC-RCPT-2026-0006',
            payment_type: 'Advance',
            amount: 1800000,
            payment_date: isoDaysOffset(-145),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'AXIS881920331',
            status: 'Received',
            notes: 'Masterplan Architecture Retainer'
          },
          {
            receipt_number: 'ARC-RCPT-2026-0007',
            payment_type: 'Milestone',
            amount: 1600000,
            payment_date: isoDaysOffset(-62),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'AXIS889201442',
            status: 'Received',
            notes: 'Facade Elevation & MEP Drawings'
          }
        ],
        assets: [
          {
            folderSlug: 'exterior_designs',
            seedFile: 'courtyard-elevation.jpg',
            originalName: 'Solace-Travertine-Courtyard-Elevation.jpg',
            drawingType: 'Elevation Design',
            description: 'West courtyard elevation with travertine stone and dark bronze louvres.',
            isCover: true
          },
          {
            folderSlug: 'plans_drawings',
            pdfSpec: {
              sheetNumber: 'A-302',
              title: 'WEST FACADE SECTION & LOUVRE DETAIL',
              scale: '1 : 50',
              sections: ['Anodized bronze fins 40x120mm', 'Honed travertine dry cladding']
            },
            originalName: 'A-302-Courtyard-Elevation-Section.pdf',
            drawingType: 'Section Drawing',
            description: 'Detailed facade section drawing with bronze fin fixing assembly.'
          }
        ]
      },
      {
        client: {
          full_name: 'Vikramaditya Singh',
          phone: '+91 98111 30482',
          email: 'vsingh@jaipurheritage.org',
          address: '7 Civil Lines, Jaipur 302006',
          company: 'Rathore Estates',
          notes: 'Completed flagship residence project — zero snag handover achieved ahead of schedule.'
        },
        project: {
          code: 'ARC-2025-019',
          name: 'Singh Sandstone Residence',
          location: 'Civil Lines, Jaipur',
          start_date: isoDaysOffset(-270),
          expected_completion_date: isoDaysOffset(-25),
          actual_completion_date: isoDaysOffset(-30),
          status: 'Completed',
          total_amount: 2600000,
          notes: 'Completed bespoke residential pavilion with custom sandstone & brass detailing.'
        },
        milestones: [
          { title: 'Architectural Working Set', due_date: isoDaysOffset(-210), status: 'Completed' },
          { title: 'Final Site Handover & As-Built Docs', due_date: isoDaysOffset(-30), status: 'Completed' }
        ],
        payments: [
          {
            receipt_number: 'ARC-RCPT-2025-0018',
            payment_type: 'Advance',
            amount: 800000,
            payment_date: isoDaysOffset(-265),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'SBI551209884',
            status: 'Received',
            notes: 'Project Initiation Fee'
          },
          {
            receipt_number: 'ARC-RCPT-2026-0008',
            payment_type: 'Final Settlement',
            amount: 1800000,
            payment_date: isoDaysOffset(-32),
            payment_method: 'Bank Transfer (NEFT/RTGS)',
            transaction_ref: 'SBI559920112',
            status: 'Received',
            notes: 'Final Settlement on Handover'
          }
        ],
        assets: [
          {
            folderSlug: 'color_combinations',
            seedFile: 'materials-palette.jpg',
            originalName: 'Jaipur-Residence-Color-Material-Spec.jpg',
            drawingType: 'Interior Layout',
            description: 'Warm beige plaster, smoked walnut, and travertine tone schedule.',
            isCover: true
          }
        ]
      },
      {
        client: {
          full_name: 'Neha & Rohan Desai',
          phone: '+91 98208 19402',
          email: 'neha.desai@studio54.co.in',
          address: '12th Road, Juhu Scheme, Mumbai 400049',
          company: 'Private Residence',
          notes: 'Concept phase planning for urban contemporary townhouse renovation.'
        },
        project: {
          code: 'ARC-2026-004',
          name: 'Desai Minimalist Townhouse',
          location: 'Juhu, Mumbai',
          start_date: isoDaysOffset(-18),
          expected_completion_date: isoDaysOffset(145),
          status: 'Planning',
          total_amount: 1950000,
          notes: 'Structural reinforcement and double-height living void integration.'
        },
        milestones: [
          { title: 'Measured Site Survey & CAD Base', due_date: isoDaysOffset(4), status: 'In Progress' },
          { title: 'Concept Option A & B Presentation', due_date: isoDaysOffset(18), status: 'Pending' }
        ],
        payments: [
          {
            receipt_number: 'ARC-RCPT-2026-0009',
            payment_type: 'Advance',
            amount: 550000,
            payment_date: isoDaysOffset(-14),
            payment_method: 'UPI',
            transaction_ref: 'UPI-9182736455',
            status: 'Received',
            notes: 'Initial Architectural Concept Advance'
          }
        ],
        assets: [
          {
            folderSlug: 'furniture_references',
            seedFile: 'furniture-dining.jpg',
            originalName: 'Desai-Townhouse-Dining-Concept.jpg',
            drawingType: 'Interior Layout',
            description: 'Reference furniture direction approved during kick-off briefing.',
            isCover: true
          }
        ]
      }
    ];

    for (const item of sampleData) {
      const clientRes = await tx.query(
        `INSERT INTO clients (firm_id, full_name, phone, email, address, company, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          firm.id,
          item.client.full_name,
          item.client.phone,
          item.client.email,
          item.client.address,
          item.client.company,
          item.client.notes,
          admin.id
        ]
      );
      const client = clientRes.rows[0];

      const projRes = await tx.query(
        `INSERT INTO projects
         (firm_id, client_id, project_code, name, location, start_date, expected_completion_date, actual_completion_date, status, total_amount, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          firm.id,
          client.id,
          item.project.code,
          item.project.name,
          item.project.location,
          item.project.start_date,
          item.project.expected_completion_date,
          item.project.actual_completion_date || null,
          item.project.status,
          item.project.total_amount,
          item.project.notes,
          admin.id
        ]
      );
      const project = projRes.rows[0];

      const folderMap = new Map();
      for (const f of DEFAULT_PROJECT_FOLDERS) {
        const fRes = await tx.query(
          `INSERT INTO project_folders (firm_id, project_id, name, slug, category, sort_order, is_default)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE)
           RETURNING *`,
          [firm.id, project.id, f.name, f.slug, f.category, f.sortOrder]
        );
        folderMap.set(f.slug, fRes.rows[0]);
      }

      for (let i = 0; i < item.milestones.length; i++) {
        const ms = item.milestones[i];
        await tx.query(
          `INSERT INTO project_milestones (firm_id, project_id, title, due_date, completed_at, status, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            firm.id,
            project.id,
            ms.title,
            ms.due_date,
            ms.status === 'Completed' ? ms.due_date : null,
            ms.status,
            i + 1
          ]
        );
      }

      for (const pay of item.payments) {
        await tx.query(
          `INSERT INTO payments
           (firm_id, client_id, project_id, receipt_number, payment_type, amount, payment_date, payment_method, transaction_ref, status, notes, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            firm.id,
            client.id,
            project.id,
            pay.receipt_number,
            pay.payment_type,
            pay.amount,
            pay.payment_date,
            pay.payment_method,
            pay.transaction_ref,
            pay.status,
            pay.notes,
            admin.id
          ]
        );
      }

      let coverFileId = null;
      for (const asset of item.assets) {
        const targetFolder = folderMap.get(asset.folderSlug);
        if (!targetFolder) continue;

        let buffer;
        let mimeType;
        let ext;
        let fileKind;

        if (asset.seedFile) {
          const seedPath = path.join(seedImagesDir, asset.seedFile);
          if (!fs.existsSync(seedPath)) continue;
          buffer = await fs.promises.readFile(seedPath);
          mimeType = 'image/jpeg';
          ext = '.jpg';
          fileKind = 'image';
        } else if (asset.pdfSpec) {
          buffer = await generateArchitecturalPdfBuffer({
            ...asset.pdfSpec,
            projectName: project.name,
            clientName: client.full_name,
            location: project.location,
            architect: admin.full_name
          });
          mimeType = 'application/pdf';
          ext = '.pdf';
          fileKind = 'pdf';
        } else {
          continue;
        }

        const stored = await storage.saveFile({
          buffer,
          originalName: asset.originalName,
          mimeType,
          firmId: firm.id,
          projectId: project.id,
          folderId: targetFolder.id
        });

        const fileId = crypto.randomUUID();
        const fileRes = await tx.query(
          `INSERT INTO files
           (id, firm_id, client_id, project_id, folder_id, original_name, storage_key, storage_provider, storage_url, file_url, storage_meta, mime_type, file_ext, file_kind, file_size, drawing_type, description, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16, $17, $18)
           RETURNING id`,
          [
            fileId,
            firm.id,
            client.id,
            project.id,
            targetFolder.id,
            asset.originalName,
            stored.storageKey,
            stored.storageProvider,
            stored.storageUrl || `/api/files/${fileId}/content`,
            `/api/files/${fileId}/content`,
            JSON.stringify(stored.storageMeta || {}),
            mimeType,
            ext,
            fileKind,
            stored.size,
            asset.drawingType || '',
            asset.description || '',
            admin.id
          ]
        );

        if (asset.isCover || (!coverFileId && fileKind === 'image')) {
          coverFileId = fileRes.rows[0].id;
        }
      }

      if (coverFileId) {
        await tx.query('UPDATE projects SET cover_image_file_id = $1 WHERE id = $2', [
          coverFileId,
          project.id
        ]);
      }

      await tx.query(
        `INSERT INTO activity_logs (firm_id, user_id, user_name, action, entity_type, entity_id, project_id, client_id, summary)
         VALUES ($1, $2, $3, 'seed_project', 'project', $4, $4, $5, $6)`,
        [
          firm.id,
          admin.id,
          admin.full_name,
          project.id,
          client.id,
          `Initialized workspace "${project.name}" for ${client.full_name}`
        ]
      );
    }

    return { seeded: true };
  });

  await seedDesignSuggestionsIfEmpty();
  return seeded;
}
