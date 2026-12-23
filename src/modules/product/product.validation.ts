import { z } from 'zod';

import {
  ALLOWED_PRODUCT_FILE_EXTENSIONS,
  MAX_PRODUCT_FILE_SIZE_BYTES,
  PRODUCT_CATEGORIES,
} from './product.constants.js';

// File upload permission request validation.
export const uploadIntentSchema = z
  .object({
    fileName: z.string().trim().min(1).max(180),

    contentType: z.string().trim().min(1).max(120),

    sizeBytes: z
      .number()
      .int()
      .positive()
      .max(MAX_PRODUCT_FILE_SIZE_BYTES, 'Maximum product file size is 45 MB.'),
  })
  .strict()
  .superRefine((data, context) => {
    const extension = data.fileName.split('.').pop()?.toLowerCase();

    if (
      !extension ||
      !ALLOWED_PRODUCT_FILE_EXTENSIONS.includes(
        extension as (typeof ALLOWED_PRODUCT_FILE_EXTENSIONS)[number],
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['fileName'],
        message: 'This product file format is not supported.',
      });
    }
  });

// Uploaded product file information.
const productFileSchema = z
  .object({
    storageKey: z.string().trim().min(1).max(500),

    originalName: z.string().trim().min(1).max(180),

    contentType: z.string().trim().min(1).max(120),

    sizeBytes: z.number().int().positive().max(MAX_PRODUCT_FILE_SIZE_BYTES),
  })
  .strict();

// Create product validation.
export const createProductSchema = z
  .object({
    name: z.string().trim().min(3).max(100),

    category: z.enum(PRODUCT_CATEGORIES),

    shortDescription: z.string().trim().min(10).max(200),

    description: z.string().trim().min(20).max(10000),

    thumbnailUrl: z.string().url(),

    previewImages: z.array(z.string().url()).max(8).default([]),

    file: productFileSchema,

    regularPrice: z.number().finite().positive().max(1000000),

    discountPrice: z.number().finite().positive().max(1000000).optional(),

    tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  })
  .strict()
  .superRefine((data, context) => {
    if (data.discountPrice !== undefined && data.discountPrice >= data.regularPrice) {
      context.addIssue({
        code: 'custom',
        path: ['discountPrice'],
        message: 'Discount price must be lower than regular price.',
      });
    }

    if (data.tags.length !== new Set(data.tags).size) {
      context.addIssue({
        code: 'custom',
        path: ['tags'],
        message: 'Duplicate tags are not allowed.',
      });
    }
  });

export type UploadIntentInput = z.infer<typeof uploadIntentSchema>;

export type CreateProductInput = z.infer<typeof createProductSchema>;
