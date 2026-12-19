export const DEFAULT_PROJECT_FOLDERS = [
  { sortOrder: 1, name: 'Plans & Drawings', slug: 'plans_drawings', category: 'plans_drawings' },
  { sortOrder: 2, name: 'Exterior', slug: 'exterior_designs', category: 'exterior_designs' },
  { sortOrder: 3, name: 'Interior', slug: 'interior_designs', category: 'interior_designs' },
  { sortOrder: 4, name: 'Furniture', slug: 'furniture_references', category: 'furniture_references' },
  { sortOrder: 5, name: 'Tiles & Flooring', slug: 'tiles_flooring', category: 'tiles_flooring' },
  { sortOrder: 6, name: 'Color Combinations', slug: 'color_combinations', category: 'color_combinations' },
  { sortOrder: 7, name: 'Electrical', slug: 'electrical_designs', category: 'electrical_designs' },
  { sortOrder: 8, name: 'Plumbing', slug: 'plumbing_designs', category: 'plumbing_designs' },
  { sortOrder: 9, name: 'Site Photos', slug: 'site_photos', category: 'site_photos' },
  { sortOrder: 10, name: 'Documents', slug: 'documents', category: 'documents' }
];

export const PROJECT_STATUSES = [
  'Planning',
  'Designing',
  'In Progress',
  'On Hold',
  'Delayed',
  'Completed',
  'Cancelled'
];

export const REMINDER_PRIORITIES = [
  'Low',
  'Medium',
  'High',
  'Urgent'
];

export const REMINDER_STATUSES = [
  'Pending',
  'Completed',
  'Dismissed'
];

export const MILESTONE_STATUSES = [
  'Pending',
  'In Progress',
  'Completed',
  'Delayed'
];

export const DRAWING_TYPES = [
  '2D Floor Plan',
  '3D Render',
  'Elevation Design',
  'Section Drawing',
  'PDF Architectural Drawing',
  'Interior Layout',
  'Electrical Layout',
  'Plumbing Layout',
  'General Reference'
];

export const PAYMENT_TYPES = [
  'Advance',
  'Installment',
  'Milestone',
  'Final Settlement'
];

export const PAYMENT_METHODS = [
  'Bank Transfer (NEFT/RTGS)',
  'UPI',
  'Cheque',
  'Cash',
  'Card'
];

export const PAYMENT_STATUSES = [
  'Received',
  'Pending',
  'Cancelled'
];

export const DEFAULT_SUGGESTION_CATEGORIES = [
  { sortOrder: 1, name: 'Interior Ideas', slug: 'interior_ideas' },
  { sortOrder: 2, name: 'Exterior Ideas', slug: 'exterior_ideas' },
  { sortOrder: 3, name: 'Furniture Ideas', slug: 'furniture_ideas' },
  { sortOrder: 4, name: 'Tiles & Flooring', slug: 'tiles_flooring' },
  { sortOrder: 5, name: 'Color Combinations', slug: 'color_combinations' },
  { sortOrder: 6, name: 'Lighting Designs', slug: 'lighting_designs' },
  { sortOrder: 7, name: 'False Ceiling Designs', slug: 'false_ceiling_designs' },
  { sortOrder: 8, name: 'Materials & Finishes', slug: 'materials_finishes' },
  { sortOrder: 9, name: 'Bathroom Designs', slug: 'bathroom_designs' },
  { sortOrder: 10, name: 'Modular Kitchen Ideas', slug: 'modular_kitchen_ideas' }
];

export const SUGGESTION_STATUSES = [
  'Suggested',
  'Shortlisted',
  'Approved',
  'Rejected'
];

export const ALLOWED_MIME_PREFIXES = [
  'image/',
  'video/',
  'application/pdf'
];

export const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/acad',
  'application/x-acad',
  'image/vnd.dwg',
  'application/dwg',
  'application/octet-stream'
]);

export const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
  '.pdf',
  '.mp4', '.webm', '.mov',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.zip',
  '.dwg', '.dxf'
]);
