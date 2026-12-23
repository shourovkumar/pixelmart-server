import { z } from 'zod';

export const submitSellerApplicationSchema = z
  .object({
    storeName: z
      .string()
      .trim()
      .min(3, 'Store name must contain at least 3 characters.')
      .max(80, 'Store name cannot exceed 80 characters.'),

    storeDescription: z
      .string()
      .trim()
      .min(30, 'Store description must contain at least 30 characters.')
      .max(1200, 'Store description cannot exceed 1200 characters.'),

    contactEmail: z
      .string()
      .trim()
      .email('Please provide a valid contact email.')
      .max(254)
      .optional(),

    contactPhone: z
      .string()
      .trim()
      .min(7, 'Contact phone number is too short.')
      .max(25, 'Contact phone number is too long.')
      .optional(),
  })
  .strict();

export type SubmitSellerApplicationInput = z.infer<typeof submitSellerApplicationSchema>;
