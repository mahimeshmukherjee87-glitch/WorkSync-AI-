import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { getServerConfig } from '../config/env.js';
import { emailService } from './emailService.js';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import { WorkspaceMember, type WorkspaceRole } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';
import {
  canAssignInvitationRole,
  canAssignMemberRole,
  canManageMemberRole,
  requireTeamManager,
  type AssignableWorkspaceRole,
} from './workspacePermissions.js';
import type { PublicUser } from './authService.js';

export interface TeamMemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: WorkspaceRole;
  joinedAt: Date;
}

export interface TeamInvitationDto {
  id: string;
  workspaceId: string;
  email: string;
  invitedBy: { id: string; name: string };
  role: AssignableWorkspaceRole;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
  deliveryErrorCode: 'EMAIL_DELIVERY_FAILED' | null;
  expiresAt: Date;
  sentAt: Date | null;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  revokedAt: Date | null;
  resendCount: number;
  lastResentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TeamPage<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface InvitationPreviewDto {
  status: TeamInvitationDto['status'];
  workspaceId: string;
  workspaceName: string;
  workspaceAvailable: boolean;
  email: string;
  emailHint: string;
  role: AssignableWorkspaceRole;
  inviterName: string;
  expiresAt: Date;
}

export interface WorkspaceInvitationEmailInput {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: AssignableWorkspaceRole;
  invitationUrl: string;
  expiresInHours: number;
}

export interface WorkspaceInvitationEmailSender {
  sendWorkspaceInvitationEmail(input: WorkspaceInvitationEmailInput): Promise<'accepted'>;
}

interface WorkspaceTeamServiceOptions {
  emailSender?: WorkspaceInvitationEmailSender;
  clientUrl?: string;
  invitationExpiryHours?: number;
  resendCooldownSeconds?: number;
  now?: () => Date;
}

interface WorkspaceRow {
  _id: Types.ObjectId;
  name: string;
  ownerId: Types.ObjectId;
  status: 'ACTIVE' | 'DELETED';
}

interface InvitationRow {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  email: string;
  invitedBy: Types.ObjectId;
  role: AssignableWorkspaceRole;
  tokenDigest: string;
  status: TeamInvitationDto['status'];
  deliveryStatus: TeamInvitationDto['deliveryStatus'];
  deliveryErrorCode: TeamInvitationDto['deliveryErrorCode'];
  expiresAt: Date;
  sentAt: Date | null;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  revokedAt: Date | null;
  resendCount: number;
  lastResentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ACTIVE_ACTOR_ROLES: readonly WorkspaceRole[] = ['OWNER', 'ADMIN'];
const DEFAULT_EXPIRY_HOURS = 24;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 300;

function safeTransactionError(error: unknown, message: string, code: string): ApiError {
  if (error instanceof ApiError) return error;
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { code?: number; codeName?: string; message?: string };
    if (
      candidate.code === 20 ||
      candidate.codeName === 'IllegalOperation' ||
      /transactions? (?:are|is) not supported|transaction numbers are only allowed|replica set.*required/i.test(
        candidate.message ?? '',
      )
    ) {
      return new ApiError(
        503,
        'This action requires MongoDB transactions.',
        undefined,
        'TRANSACTIONS_UNAVAILABLE',
      );
    }
    if (candidate.code === 11000) {
      return new ApiError(
        409,
        'A conflicting team record already exists.',
        undefined,
        'TEAM_RECORD_CONFLICT',
      );
    }
  }
  return new ApiError(500, message, undefined, code);
}

async function inTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  message: string,
  code: string,
): Promise<T> {
  let session: ClientSession;
  try {
    session = await mongoose.startSession();
  } catch (error) {
    throw safeTransactionError(error, message, code);
  }
  try {
    let result: T | undefined;
    let completed = false;
    await session.withTransaction(async () => {
      completed = false;
      result = await operation(session);
      completed = true;
    });
    if (!completed) throw new ApiError(500, message, undefined, code);
    return result as T;
  } catch (error) {
    throw safeTransactionError(error, message, code);
  } finally {
    await session.endSession().catch(() => undefined);
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function tokenDigest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function validToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

function emailHint(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return 'an invited email address';
  return `${local.slice(0, 1)}${'*'.repeat(Math.min(6, Math.max(2, local.length - 1)))}@${domain}`;
}

async function activeWorkspace(
  workspaceId: Types.ObjectId,
  session?: ClientSession,
): Promise<WorkspaceRow> {
  let query = Workspace.findOne({ _id: workspaceId, status: 'ACTIVE' }).select(
    '_id name ownerId status',
  );
  if (session) query = query.session(session);
  const workspace = await query.lean();
  if (!workspace) throw new ApiError(404, 'Workspace not found.', undefined, 'WORKSPACE_NOT_FOUND');

  let ownerQuery = WorkspaceMember.findOne({
    workspaceId,
    userId: workspace.ownerId,
    role: 'OWNER',
    status: 'ACTIVE',
  }).select('_id');
  if (session) ownerQuery = ownerQuery.session(session);
  if (!(await ownerQuery.lean())) {
    throw new ApiError(
      503,
      'Workspace ownership information is inconsistent.',
      undefined,
      'WORKSPACE_OWNERSHIP_INCONSISTENT',
    );
  }
  return workspace as unknown as WorkspaceRow;
}

async function acquireActorRole(
  workspaceId: Types.ObjectId,
  userId: Types.ObjectId,
  session: ClientSession,
): Promise<WorkspaceRole> {
  const membership = await WorkspaceMember.findOneAndUpdate(
    { workspaceId, userId, status: 'ACTIVE', role: { $in: [...ACTIVE_ACTOR_ROLES] } },
    { $inc: { authorizationVersion: 1 } },
    { returnDocument: 'after', session },
  )
    .select('role')
    .lean();
  if (!membership)
    throw new ApiError(404, 'Workspace not found.', undefined, 'WORKSPACE_NOT_FOUND');
  if (membership.role === 'OWNER') {
    const workspace = await Workspace.findOne({ _id: workspaceId, status: 'ACTIVE' })
      .select('ownerId')
      .session(session)
      .lean();
    if (!workspace || String(workspace.ownerId) !== String(userId)) {
      throw new ApiError(403, 'Workspace access is unavailable.', undefined, 'WORKSPACE_FORBIDDEN');
    }
  }
  return membership.role as WorkspaceRole;
}

function canManageTarget(
  actorRole: WorkspaceRole,
  targetRole: WorkspaceRole,
  actorId: string,
  targetUserId: string,
): boolean {
  return (
    actorId !== targetUserId && canManageMemberRole(actorRole, targetRole) && targetRole !== 'OWNER'
  );
}

export function createWorkspaceTeamService(options: WorkspaceTeamServiceOptions = {}) {
  const config = getServerConfig();
  const emailSender = options.emailSender ?? emailService;
  const now = options.now ?? (() => new Date());
  const expiryHours =
    options.invitationExpiryHours ?? config.INVITATION_EXPIRY_HOURS ?? DEFAULT_EXPIRY_HOURS;
  const cooldownSeconds =
    options.resendCooldownSeconds ??
    config.INVITATION_RESEND_COOLDOWN_SECONDS ??
    DEFAULT_RESEND_COOLDOWN_SECONDS;
  const baseClientUrl = (options.clientUrl ?? config.CLIENT_URL).split(',')[0]!.trim();

  function invitationUrl(token: string): string {
    const url = new URL('/invitations/accept', baseClientUrl);
    url.hash = token;
    return url.toString();
  }

  async function findInvitationDto(
    workspaceId: Types.ObjectId,
    invitationId: Types.ObjectId,
  ): Promise<TeamInvitationDto> {
    const invitation = (await WorkspaceInvitation.findOne({ _id: invitationId, workspaceId })
      .select('-tokenDigest')
      .lean()) as unknown as InvitationRow | null;
    if (!invitation)
      throw new ApiError(404, 'Invitation not found.', undefined, 'INVITATION_NOT_FOUND');
    const inviter = await User.findById(invitation.invitedBy).select('name').lean();
    return {
      id: String(invitation._id),
      workspaceId: String(invitation.workspaceId),
      email: invitation.email,
      invitedBy: { id: String(invitation.invitedBy), name: inviter?.name ?? 'Workspace teammate' },
      role: invitation.role,
      status: invitation.status,
      deliveryStatus: invitation.deliveryStatus,
      deliveryErrorCode: invitation.deliveryErrorCode,
      expiresAt: invitation.expiresAt,
      sentAt: invitation.sentAt,
      acceptedAt: invitation.acceptedAt,
      declinedAt: invitation.declinedAt,
      revokedAt: invitation.revokedAt,
      resendCount: invitation.resendCount,
      lastResentAt: invitation.lastResentAt,
      createdAt: invitation.createdAt,
      updatedAt: invitation.updatedAt,
    };
  }

  async function deliverInvitation(
    id: Types.ObjectId,
    workspaceId: Types.ObjectId,
    digest: string,
    input: WorkspaceInvitationEmailInput,
  ): Promise<void> {
    let accepted = false;
    try {
      await emailSender.sendWorkspaceInvitationEmail(input);
      accepted = true;
    } catch {
      accepted = false;
    }
    const deliveredAt = now();
    const update = await WorkspaceInvitation.updateOne(
      { _id: id, workspaceId, tokenDigest: digest, status: 'PENDING' },
      {
        $set: accepted
          ? { deliveryStatus: 'SENT', deliveryErrorCode: null, sentAt: deliveredAt }
          : { deliveryStatus: 'FAILED', deliveryErrorCode: 'EMAIL_DELIVERY_FAILED' },
      },
    );
    if (update.matchedCount !== 1) {
      throw new ApiError(
        409,
        'This invitation changed before delivery completed.',
        undefined,
        'INVITATION_CHANGED',
      );
    }
    if (!accepted) {
      throw new ApiError(
        503,
        'The invitation was saved, but its email could not be delivered. Retry after the resend cooldown.',
        undefined,
        'INVITATION_EMAIL_FAILED',
      );
    }
  }

  return {
    async listMembers(
      workspaceIdValue: string,
      actorIdValue: string,
      page: number,
      limit: number,
    ): Promise<TeamPage<TeamMemberDto>> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const workspace = await activeWorkspace(workspaceId);
      const actor = await WorkspaceMember.findOne({
        workspaceId,
        userId: actorId,
        status: 'ACTIVE',
      })
        .select('role')
        .lean();
      if (!actor) throw new ApiError(404, 'Workspace not found.', undefined, 'WORKSPACE_NOT_FOUND');
      if (actor.role === 'OWNER' && String(workspace.ownerId) !== actorIdValue) {
        throw new ApiError(
          403,
          'Workspace access is unavailable.',
          undefined,
          'WORKSPACE_FORBIDDEN',
        );
      }
      const filter = { workspaceId, status: 'ACTIVE' as const };
      const [members, total] = await Promise.all([
        WorkspaceMember.find(filter)
          .sort({ joinedAt: 1, _id: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        WorkspaceMember.countDocuments(filter),
      ]);
      const users = await User.find({ _id: { $in: members.map((member) => member.userId) } })
        .select('name email avatar')
        .lean();
      const byId = new Map(users.map((user) => [String(user._id), user]));
      const items = members.map((member) => {
        const user = byId.get(String(member.userId));
        if (!user) {
          throw new ApiError(
            503,
            'Team member data is temporarily unavailable.',
            undefined,
            'TEAM_MEMBER_DATA_UNAVAILABLE',
          );
        }
        return {
          id: String(member._id),
          userId: String(member.userId),
          name: user.name,
          email: user.email,
          avatar: user.avatar ?? null,
          role: member.role,
          joinedAt: member.joinedAt,
        };
      });
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },

    async listInvitations(
      workspaceIdValue: string,
      actorIdValue: string,
      page: number,
      limit: number,
    ): Promise<TeamPage<TeamInvitationDto>> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const workspace = await activeWorkspace(workspaceId);
      const actor = await WorkspaceMember.findOne({
        workspaceId,
        userId: actorId,
        status: 'ACTIVE',
      })
        .select('role')
        .lean();
      if (!actor) throw new ApiError(404, 'Workspace not found.', undefined, 'WORKSPACE_NOT_FOUND');
      if (actor.role === 'OWNER' && String(workspace.ownerId) !== actorIdValue) {
        throw new ApiError(
          403,
          'Workspace access is unavailable.',
          undefined,
          'WORKSPACE_FORBIDDEN',
        );
      }
      requireTeamManager(actor.role as WorkspaceRole);
      const time = now();
      const [invitations, total] = await Promise.all([
        WorkspaceInvitation.find({ workspaceId })
          .select('-tokenDigest')
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        WorkspaceInvitation.countDocuments({ workspaceId }),
      ]);
      const inviterIds = [
        ...new Set(invitations.map((invitation) => String(invitation.invitedBy))),
      ];
      const inviters = await User.find({ _id: { $in: inviterIds } })
        .select('name')
        .lean();
      const names = new Map(inviters.map((user) => [String(user._id), user.name]));
      const items = invitations.map((invitation) => ({
        id: String(invitation._id),
        workspaceId: String(invitation.workspaceId),
        email: invitation.email,
        invitedBy: {
          id: String(invitation.invitedBy),
          name: names.get(String(invitation.invitedBy)) ?? 'Workspace teammate',
        },
        role: invitation.role,
        status:
          invitation.status === 'PENDING' && invitation.expiresAt <= time
            ? 'EXPIRED'
            : invitation.status,
        deliveryStatus: invitation.deliveryStatus,
        deliveryErrorCode: invitation.deliveryErrorCode,
        expiresAt: invitation.expiresAt,
        sentAt: invitation.sentAt,
        acceptedAt: invitation.acceptedAt,
        declinedAt: invitation.declinedAt,
        revokedAt: invitation.revokedAt,
        resendCount: invitation.resendCount,
        lastResentAt: invitation.lastResentAt,
        createdAt: invitation.createdAt,
        updatedAt: invitation.updatedAt,
      })) as TeamInvitationDto[];
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },

    async createInvitation(
      workspaceIdValue: string,
      actorIdValue: string,
      recipientEmail: string,
      role: AssignableWorkspaceRole,
    ): Promise<TeamInvitationDto> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const email = normalizeEmail(recipientEmail);
      const time = now();
      const token = randomBytes(32).toString('base64url');
      const digest = tokenDigest(token);
      const created = await inTransaction(
        async (session) => {
          const workspace = await activeWorkspace(workspaceId, session);
          const actorRole = await acquireActorRole(workspaceId, actorId, session);
          requireTeamManager(actorRole);
          if (!canAssignInvitationRole(actorRole, role)) {
            throw new ApiError(
              403,
              'You cannot invite a member with this role.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          await WorkspaceInvitation.updateMany(
            { workspaceId, email, status: 'PENDING', expiresAt: { $lte: time } },
            { $set: { status: 'EXPIRED' } },
            { session },
          );
          const existingUser = await User.findOne({ email }).select('_id').session(session).lean();
          if (
            existingUser &&
            (await WorkspaceMember.exists({
              workspaceId,
              userId: existingUser._id,
              status: 'ACTIVE',
            }).session(session))
          ) {
            throw new ApiError(
              409,
              'This person is already an active workspace member.',
              undefined,
              'ALREADY_A_MEMBER',
            );
          }
          const duplicate = await WorkspaceInvitation.exists({
            workspaceId,
            email,
            status: 'PENDING',
          }).session(session);
          if (duplicate) {
            throw new ApiError(
              409,
              'A pending invitation already exists for this email.',
              undefined,
              'INVITATION_ALREADY_PENDING',
            );
          }
          const inviter = await User.findById(actorId).select('name').session(session).lean();
          if (!inviter)
            throw new ApiError(404, 'Workspace not found.', undefined, 'WORKSPACE_NOT_FOUND');
          const [invitation] = await WorkspaceInvitation.create(
            [
              {
                workspaceId,
                email,
                invitedBy: actorId,
                role,
                tokenDigest: digest,
                status: 'PENDING',
                expiresAt: new Date(time.getTime() + expiryHours * 60 * 60 * 1000),
                lastDeliveryAttemptAt: time,
                deliveryStatus: 'PENDING',
              },
            ],
            { session },
          );
          return {
            id: invitation!._id,
            token,
            workspaceName: workspace.name,
            inviterName: inviter.name,
          };
        },
        'Unable to create invitation.',
        'INVITATION_CREATE_FAILED',
      );

      await deliverInvitation(created.id, workspaceId, digest, {
        to: email,
        workspaceName: created.workspaceName,
        inviterName: created.inviterName,
        role,
        invitationUrl: invitationUrl(created.token),
        expiresInHours: expiryHours,
      });
      return findInvitationDto(workspaceId, created.id);
    },

    async resendInvitation(
      workspaceIdValue: string,
      actorIdValue: string,
      invitationIdValue: string,
    ): Promise<TeamInvitationDto> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const invitationId = new Types.ObjectId(invitationIdValue);
      const time = now();
      const token = randomBytes(32).toString('base64url');
      const digest = tokenDigest(token);
      const resent = await inTransaction(
        async (session) => {
          const workspace = await activeWorkspace(workspaceId, session);
          const actorRole = await acquireActorRole(workspaceId, actorId, session);
          requireTeamManager(actorRole);
          const invitation = (await WorkspaceInvitation.findOne({ _id: invitationId, workspaceId })
            .select('+tokenDigest')
            .session(session)
            .lean()) as unknown as InvitationRow | null;
          if (!invitation)
            throw new ApiError(404, 'Invitation not found.', undefined, 'INVITATION_NOT_FOUND');
          if (!canAssignInvitationRole(actorRole, invitation.role)) {
            throw new ApiError(
              403,
              'You cannot manage this invitation.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          if (invitation.status === 'EXPIRED') return null;
          if (invitation.status !== 'PENDING') {
            throw new ApiError(
              409,
              'Only pending invitations can be resent.',
              undefined,
              'INVITATION_NOT_PENDING',
            );
          }
          if (invitation.expiresAt <= time) {
            const expired = await WorkspaceInvitation.updateOne(
              {
                _id: invitationId,
                workspaceId,
                status: 'PENDING',
                tokenDigest: invitation.tokenDigest,
                expiresAt: { $lte: time },
              },
              { $set: { status: 'EXPIRED' } },
              { session },
            );
            if (expired.modifiedCount !== 1) {
              throw new ApiError(
                409,
                'This invitation changed before it could be resent.',
                undefined,
                'INVITATION_CHANGED',
              );
            }
            return null;
          }
          const lastAttempt = invitation.lastResentAt ?? invitation.sentAt ?? invitation.createdAt;
          const retryAt = lastAttempt.getTime() + cooldownSeconds * 1000;
          if (time.getTime() < retryAt) {
            throw new ApiError(
              429,
              'Please wait before resending this invitation.',
              undefined,
              'INVITATION_RESEND_COOLDOWN',
            );
          }
          const update = await WorkspaceInvitation.updateOne(
            {
              _id: invitationId,
              workspaceId,
              status: 'PENDING',
              tokenDigest: invitation.tokenDigest,
              expiresAt: { $gt: time },
            },
            {
              $set: {
                tokenDigest: digest,
                expiresAt: new Date(time.getTime() + expiryHours * 60 * 60 * 1000),
                deliveryStatus: 'PENDING',
                deliveryErrorCode: null,
                lastResentAt: time,
                lastDeliveryAttemptAt: time,
                sentAt: null,
              },
              $inc: { resendCount: 1 },
            },
            { session },
          );
          if (update.modifiedCount !== 1) {
            throw new ApiError(
              409,
              'This invitation changed before it could be resent.',
              undefined,
              'INVITATION_CHANGED',
            );
          }
          const inviter = await User.findById(invitation.invitedBy)
            .select('name')
            .session(session)
            .lean();
          return {
            token,
            role: invitation.role,
            email: invitation.email,
            workspaceName: workspace.name,
            inviterName: inviter?.name ?? 'Workspace teammate',
          };
        },
        'Unable to resend invitation.',
        'INVITATION_RESEND_FAILED',
      );
      if (!resent) {
        throw new ApiError(410, 'This invitation has expired.', undefined, 'INVITATION_EXPIRED');
      }

      await deliverInvitation(invitationId, workspaceId, digest, {
        to: resent.email,
        workspaceName: resent.workspaceName,
        inviterName: resent.inviterName,
        role: resent.role,
        invitationUrl: invitationUrl(resent.token),
        expiresInHours: expiryHours,
      });
      return findInvitationDto(workspaceId, invitationId);
    },

    async revokeInvitation(
      workspaceIdValue: string,
      actorIdValue: string,
      invitationIdValue: string,
    ): Promise<void> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const invitationId = new Types.ObjectId(invitationIdValue);
      const time = now();
      const outcome = await inTransaction(
        async (session) => {
          await activeWorkspace(workspaceId, session);
          const actorRole = await acquireActorRole(workspaceId, actorId, session);
          requireTeamManager(actorRole);
          const invitation = (await WorkspaceInvitation.findOne({ _id: invitationId, workspaceId })
            .select('+tokenDigest')
            .session(session)
            .lean()) as unknown as InvitationRow | null;
          if (!invitation)
            throw new ApiError(404, 'Invitation not found.', undefined, 'INVITATION_NOT_FOUND');
          if (!canAssignInvitationRole(actorRole, invitation.role)) {
            throw new ApiError(
              403,
              'You cannot manage this invitation.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          if (invitation.status === 'EXPIRED') {
            return 'expired' as const;
          }
          if (invitation.status !== 'PENDING') {
            throw new ApiError(
              409,
              'Only pending invitations can be revoked.',
              undefined,
              'INVITATION_NOT_PENDING',
            );
          }
          if (invitation.expiresAt <= time) {
            const expired = await WorkspaceInvitation.updateOne(
              {
                _id: invitationId,
                workspaceId,
                status: 'PENDING',
                tokenDigest: invitation.tokenDigest,
                expiresAt: { $lte: time },
              },
              { $set: { status: 'EXPIRED' } },
              { session },
            );
            if (expired.modifiedCount !== 1) {
              throw new ApiError(
                409,
                'This invitation changed before it could be revoked.',
                undefined,
                'INVITATION_CHANGED',
              );
            }
            return 'expired' as const;
          }
          const revoked = await WorkspaceInvitation.updateOne(
            { _id: invitationId, workspaceId, status: 'PENDING' },
            { $set: { status: 'REVOKED', revokedAt: time } },
            { session },
          );
          if (revoked.modifiedCount !== 1) {
            throw new ApiError(
              409,
              'This invitation changed before it could be revoked.',
              undefined,
              'INVITATION_CHANGED',
            );
          }
          return 'revoked' as const;
        },
        'Unable to revoke invitation.',
        'INVITATION_REVOKE_FAILED',
      );
      if (outcome === 'expired') {
        throw new ApiError(410, 'This invitation has expired.', undefined, 'INVITATION_EXPIRED');
      }
    },

    async updateMemberRole(
      workspaceIdValue: string,
      actorIdValue: string,
      memberIdValue: string,
      targetRole: WorkspaceRole,
    ): Promise<TeamMemberDto> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const memberId = new Types.ObjectId(memberIdValue);
      const changed = await inTransaction(
        async (session) => {
          const workspace = await activeWorkspace(workspaceId, session);
          const actorRole = await acquireActorRole(workspaceId, actorId, session);
          requireTeamManager(actorRole);
          const member = await WorkspaceMember.findOne({
            _id: memberId,
            workspaceId,
            status: 'ACTIVE',
          })
            .session(session)
            .lean();
          if (!member)
            throw new ApiError(404, 'Workspace member not found.', undefined, 'MEMBER_NOT_FOUND');
          if (
            String(member.userId) === String(workspace.ownerId) ||
            !canManageTarget(actorRole, member.role, String(actorId), String(member.userId))
          ) {
            throw new ApiError(
              403,
              'You cannot change this member role.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          if (!canAssignMemberRole(actorRole, member.role, targetRole)) {
            throw new ApiError(
              403,
              'You cannot assign this role.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          const updated = await WorkspaceMember.findOneAndUpdate(
            { _id: memberId, workspaceId, status: 'ACTIVE', role: member.role },
            { $set: { role: targetRole }, $inc: { authorizationVersion: 1 } },
            { returnDocument: 'after', session },
          ).lean();
          if (!updated)
            throw new ApiError(
              409,
              'This membership changed. Refresh and try again.',
              undefined,
              'MEMBERSHIP_CHANGED',
            );
          return updated;
        },
        'Unable to update member role.',
        'MEMBER_ROLE_UPDATE_FAILED',
      );
      const user = await User.findById(changed.userId).select('name email avatar').lean();
      if (!user)
        throw new ApiError(
          503,
          'Team member data is temporarily unavailable.',
          undefined,
          'TEAM_MEMBER_DATA_UNAVAILABLE',
        );
      return {
        id: String(changed._id),
        userId: String(changed.userId),
        name: user.name,
        email: user.email,
        avatar: user.avatar ?? null,
        role: changed.role,
        joinedAt: changed.joinedAt,
      };
    },

    async removeMember(
      workspaceIdValue: string,
      actorIdValue: string,
      memberIdValue: string,
    ): Promise<void> {
      const workspaceId = new Types.ObjectId(workspaceIdValue);
      const actorId = new Types.ObjectId(actorIdValue);
      const memberId = new Types.ObjectId(memberIdValue);
      await inTransaction(
        async (session) => {
          const workspace = await activeWorkspace(workspaceId, session);
          const actorRole = await acquireActorRole(workspaceId, actorId, session);
          requireTeamManager(actorRole);
          const member = await WorkspaceMember.findOne({
            _id: memberId,
            workspaceId,
            status: 'ACTIVE',
          })
            .session(session)
            .lean();
          if (!member)
            throw new ApiError(404, 'Workspace member not found.', undefined, 'MEMBER_NOT_FOUND');
          if (
            String(member.userId) === String(workspace.ownerId) ||
            !canManageTarget(actorRole, member.role, String(actorId), String(member.userId))
          ) {
            throw new ApiError(
              403,
              'You cannot remove this member.',
              undefined,
              'WORKSPACE_ROLE_FORBIDDEN',
            );
          }
          const result = await WorkspaceMember.updateOne(
            { _id: memberId, workspaceId, status: 'ACTIVE', role: member.role },
            { $set: { status: 'REMOVED' }, $inc: { authorizationVersion: 1 } },
            { session },
          );
          if (result.modifiedCount !== 1) {
            throw new ApiError(
              409,
              'This membership changed. Refresh and try again.',
              undefined,
              'MEMBERSHIP_CHANGED',
            );
          }
        },
        'Unable to remove workspace member.',
        'MEMBER_REMOVE_FAILED',
      );
    },

    async previewInvitation(token: string): Promise<InvitationPreviewDto> {
      if (!validToken(token))
        throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
      const digest = tokenDigest(token);
      const time = now();
      const invitation = (await WorkspaceInvitation.findOne({ tokenDigest: digest })
        .select('+tokenDigest')
        .lean()) as unknown as InvitationRow | null;
      if (!invitation)
        throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
      const [workspace, inviter] = await Promise.all([
        Workspace.findById(invitation.workspaceId).select('name status').lean(),
        User.findById(invitation.invitedBy).select('name').lean(),
      ]);
      return {
        status:
          invitation.status === 'PENDING' && invitation.expiresAt <= time
            ? 'EXPIRED'
            : invitation.status,
        workspaceId: String(invitation.workspaceId),
        workspaceName: workspace?.name ?? 'Unavailable workspace',
        workspaceAvailable: workspace?.status === 'ACTIVE',
        email: invitation.email,
        emailHint: emailHint(invitation.email),
        role: invitation.role,
        inviterName: inviter?.name ?? 'A workspace teammate',
        expiresAt: invitation.expiresAt,
      };
    },

    async acceptInvitation(
      token: string,
      user: PublicUser,
    ): Promise<{ workspaceId: string; workspaceName: string }> {
      if (!user.isEmailVerified)
        throw new ApiError(
          401,
          'Email verification is required.',
          undefined,
          'EMAIL_VERIFICATION_REQUIRED',
        );
      if (!validToken(token))
        throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
      const digest = tokenDigest(token);
      const outcome = await inTransaction(
        async (session) => {
          const invitation = (await WorkspaceInvitation.findOne({ tokenDigest: digest })
            .select('+tokenDigest')
            .session(session)
            .lean()) as unknown as InvitationRow | null;
          if (!invitation)
            throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
          if (normalizeEmail(user.email) !== invitation.email) {
            throw new ApiError(
              403,
              'Sign in with the verified email address that received this invitation.',
              undefined,
              'INVITATION_EMAIL_MISMATCH',
            );
          }
          if (invitation.status !== 'PENDING') {
            if (invitation.status === 'EXPIRED') {
              throw new ApiError(
                410,
                'This invitation has expired.',
                undefined,
                'INVITATION_EXPIRED',
              );
            }
            throw new ApiError(
              409,
              `This invitation is ${invitation.status.toLowerCase()}.`,
              undefined,
              `INVITATION_${invitation.status}`,
            );
          }
          const time = now();
          if (invitation.expiresAt <= time) {
            const expired = await WorkspaceInvitation.updateOne(
              {
                _id: invitation._id,
                tokenDigest: digest,
                status: 'PENDING',
                expiresAt: { $lte: time },
              },
              { $set: { status: 'EXPIRED' } },
              { session },
            );
            if (expired.modifiedCount !== 1) {
              throw new ApiError(
                409,
                'This invitation changed before it could be accepted.',
                undefined,
                'INVITATION_CHANGED',
              );
            }
            return { expired: true as const };
          }
          const workspace = await activeWorkspace(invitation.workspaceId, session);
          const existing = await WorkspaceMember.findOne({
            workspaceId: invitation.workspaceId,
            userId: new Types.ObjectId(user.id),
          })
            .session(session)
            .lean();
          if (existing?.status === 'ACTIVE') {
            throw new ApiError(
              409,
              'You already belong to this workspace.',
              undefined,
              'ALREADY_A_MEMBER',
            );
          }
          if (existing) {
            const reactivated = await WorkspaceMember.updateOne(
              { _id: existing._id, status: 'REMOVED' },
              {
                $set: { status: 'ACTIVE', role: invitation.role, joinedAt: time },
                $inc: { authorizationVersion: 1 },
              },
              { session },
            );
            if (reactivated.modifiedCount !== 1) {
              throw new ApiError(
                409,
                'This membership changed. Retry the invitation.',
                undefined,
                'MEMBERSHIP_CHANGED',
              );
            }
          } else {
            await WorkspaceMember.create(
              [
                {
                  workspaceId: invitation.workspaceId,
                  userId: new Types.ObjectId(user.id),
                  role: invitation.role,
                  status: 'ACTIVE',
                  joinedAt: time,
                },
              ],
              { session },
            );
          }
          const consumed = await WorkspaceInvitation.updateOne(
            {
              _id: invitation._id,
              tokenDigest: digest,
              status: 'PENDING',
              expiresAt: { $gt: time },
            },
            { $set: { status: 'ACCEPTED', acceptedAt: time } },
            { session },
          );
          if (consumed.modifiedCount !== 1) {
            throw new ApiError(
              409,
              'This invitation was already used or changed.',
              undefined,
              'INVITATION_ALREADY_USED',
            );
          }
          return {
            expired: false as const,
            workspaceId: String(workspace._id),
            workspaceName: workspace.name,
          };
        },
        'Unable to accept invitation.',
        'INVITATION_ACCEPT_FAILED',
      );
      if (outcome.expired) {
        throw new ApiError(410, 'This invitation has expired.', undefined, 'INVITATION_EXPIRED');
      }
      return { workspaceId: outcome.workspaceId, workspaceName: outcome.workspaceName };
    },

    async declineInvitation(token: string, user: PublicUser): Promise<void> {
      if (!user.isEmailVerified)
        throw new ApiError(
          401,
          'Email verification is required.',
          undefined,
          'EMAIL_VERIFICATION_REQUIRED',
        );
      if (!validToken(token))
        throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
      const digest = tokenDigest(token);
      const outcome = await inTransaction(
        async (session) => {
          const invitation = (await WorkspaceInvitation.findOne({ tokenDigest: digest })
            .select('+tokenDigest')
            .session(session)
            .lean()) as unknown as InvitationRow | null;
          if (!invitation)
            throw new ApiError(404, 'Invitation link is invalid.', undefined, 'INVITATION_INVALID');
          if (normalizeEmail(user.email) !== invitation.email) {
            throw new ApiError(
              403,
              'Sign in with the verified email address that received this invitation.',
              undefined,
              'INVITATION_EMAIL_MISMATCH',
            );
          }
          if (invitation.status !== 'PENDING') {
            if (invitation.status === 'EXPIRED') {
              throw new ApiError(
                410,
                'This invitation has expired.',
                undefined,
                'INVITATION_EXPIRED',
              );
            }
            throw new ApiError(
              409,
              `This invitation is ${invitation.status.toLowerCase()}.`,
              undefined,
              `INVITATION_${invitation.status}`,
            );
          }
          const time = now();
          if (invitation.expiresAt <= time) {
            const expired = await WorkspaceInvitation.updateOne(
              {
                _id: invitation._id,
                tokenDigest: digest,
                status: 'PENDING',
                expiresAt: { $lte: time },
              },
              { $set: { status: 'EXPIRED' } },
              { session },
            );
            if (expired.modifiedCount !== 1) {
              throw new ApiError(
                409,
                'This invitation changed before it could be declined.',
                undefined,
                'INVITATION_CHANGED',
              );
            }
            return 'expired' as const;
          }
          const declined = await WorkspaceInvitation.updateOne(
            {
              _id: invitation._id,
              status: 'PENDING',
              tokenDigest: digest,
              expiresAt: { $gt: time },
            },
            { $set: { status: 'DECLINED', declinedAt: time } },
            { session },
          );
          if (declined.modifiedCount !== 1) {
            throw new ApiError(
              409,
              'This invitation was already used or changed.',
              undefined,
              'INVITATION_ALREADY_USED',
            );
          }
          return 'declined' as const;
        },
        'Unable to decline invitation.',
        'INVITATION_DECLINE_FAILED',
      );
      if (outcome === 'expired') {
        throw new ApiError(410, 'This invitation has expired.', undefined, 'INVITATION_EXPIRED');
      }
    },
  };
}

export const workspaceTeamService = createWorkspaceTeamService();
export type WorkspaceTeamService = ReturnType<typeof createWorkspaceTeamService>;
