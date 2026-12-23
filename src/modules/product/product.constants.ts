export const PRODUCT_CATEGORIES = [
  'Website Templates',
  'UI Kits',
  'Source Code',
  'Graphics & Illustrations',
  'E-books',
  'Presentation Templates',
  'Other',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PRODUCT_STATUSES = ['pending', 'approved', 'rejected', 'archived'] as const;

export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

// Keep below the 50 MB Free-plan upload limit.
export const MAX_PRODUCT_FILE_SIZE_BYTES = 45 * 1024 * 1024;

export const ALLOWED_PRODUCT_FILE_EXTENSIONS = [
  'zip',
  'rar',
  '7z',
  'pdf',
  'psd',
  'ai',
  'eps',
  'fig',
  'sketch',
  'xd',
  'html',
  'css',
  'js',
  'ts',
  'json',
  'png',
  'jpg',
  'jpeg',
  'svg',
  'mp4',
] as const;

export const PRODUCT_FILE_SIZE_LIMIT_LABEL = '45 MB';
