import axios from 'axios';
import { z } from 'zod';
import { api } from '@/services/api';

export const workspaceRoleSchema = z.enum(['OWNER', 'ADMIN', 'MANAGER', 'MEMBER']);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

export const workspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  ownerId: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  role: workspaceRoleSchema,
});
export type Workspace = z.infer<typeof workspaceSchema>;

const pageSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const listResponseSchema = z.object({
  success: z.literal(true),
  workspaces: z.array(workspaceSchema),
  pagination: pageSchema,
});
const workspaceResponseSchema = z.object({ success: z.literal(true), workspace: workspaceSchema });
const successResponseSchema = z.object({ success: z.literal(true) });

export interface WorkspacePage {
  workspaces: Workspace[];
  pagination: z.infer<typeof pageSchema>;
}

export class WorkspaceRequestError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'WorkspaceRequestError';
  }
}

function responseError(error: unknown, fallback: string): WorkspaceRequestError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const message =
      typeof error.response?.data?.message === 'string' ? error.response.data.message : fallback;
    return new WorkspaceRequestError(message, status);
  }
  if (error instanceof z.ZodError) {
    return new WorkspaceRequestError('The workspace service returned an unexpected response.');
  }
  return new WorkspaceRequestError(fallback);
}

export async function listWorkspaces(page = 1, limit = 20): Promise<WorkspacePage> {
  try {
    const response = await api.get<unknown>('/workspaces', { params: { page, limit } });
    const result = listResponseSchema.parse(response.data);
    return { workspaces: result.workspaces, pagination: result.pagination };
  } catch (error) {
    throw responseError(error, 'Workspaces could not be loaded.');
  }
}

export async function listAllWorkspaces(): Promise<Workspace[]> {
  const firstPage = await listWorkspaces(1, 100);
  if (firstPage.pagination.totalPages <= 1) return firstPage.workspaces;
  const workspaces = [...firstPage.workspaces];
  for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
    const result = await listWorkspaces(page, 100);
    workspaces.push(...result.workspaces);
  }
  return workspaces;
}

export async function getWorkspace(workspaceId: string): Promise<Workspace> {
  try {
    const response = await api.get<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}`);
    return workspaceResponseSchema.parse(response.data).workspace;
  } catch (error) {
    throw responseError(error, 'Workspace details could not be loaded.');
  }
}

export async function createWorkspace(input: {
  name: string;
  description: string;
}): Promise<Workspace> {
  try {
    const response = await api.post<unknown>('/workspaces', input);
    return workspaceResponseSchema.parse(response.data).workspace;
  } catch (error) {
    throw responseError(error, 'Workspace could not be created.');
  }
}

export async function updateWorkspace(
  workspaceId: string,
  input: { name?: string; description?: string },
): Promise<Workspace> {
  try {
    const response = await api.patch<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}`,
      input,
    );
    return workspaceResponseSchema.parse(response.data).workspace;
  } catch (error) {
    throw responseError(error, 'Workspace could not be updated.');
  }
}

export async function deleteWorkspace(workspaceId: string): Promise<void> {
  try {
    const response = await api.delete<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}`);
    successResponseSchema.parse(response.data);
  } catch (error) {
    throw responseError(error, 'Workspace could not be deleted.');
  }
}
