import { z } from 'zod';

const workspaceNameSchema = z.string().trim().min(2).max(80);
const workspaceDescriptionSchema = z.string().trim().max(500);

export const createWorkspaceSchema = z
  .object({
    name: workspaceNameSchema,
    description: workspaceDescriptionSchema.optional().default(''),
  })
  .strict();

export const updateWorkspaceSchema = z
  .object({
    name: workspaceNameSchema.optional(),
    description: workspaceDescriptionSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Provide a name or description to update');

export const workspaceIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid workspace ID');

export const workspacePaginationSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
