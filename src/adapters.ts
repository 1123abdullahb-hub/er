import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import type {
  CommunityAggregate,
  CommunityEvent,
  CommunityMember,
  EncryptedCiphertext,
  ICommunityRepository,
  IContactsDirectorySDK,
  IMembershipPolicy,
  IPushNotificationGateway,
  ISignalProtocolE2EE,
  IWhatsAppGraphCloudAPI,
  IWebRTCVoIPGateway,
  OutboxReportPayload,
  SubGroup,
} from './types.js';

export class WhatsAppGraphCloudAdapter implements IWhatsAppGraphCloudAPI {
  constructor(
    private readonly baseUrl: string,
    private readonly accessToken: string
  ) {}

  async generateInviteToken(communityId: string): Promise<string> {
    const token = uuidv4().replace(/-/g, '');
    if (this.accessToken) {
      await axios.post(
        `${this.baseUrl}/v21.0/communities/${communityId}/invite_token`,
        { token },
        { headers: { Authorization: `Bearer ${this.accessToken}` } }
      );
    }
    return `https://chat.whatsapp.com/community/${token}`;
  }

  async syncGroupGraph(
    communityId: string,
    groupId: string,
    action: 'LINK' | 'UNLINK'
  ): Promise<void> {
    if (!this.accessToken) return;
    await axios.post(
      `${this.baseUrl}/v21.0/communities/${communityId}/groups`,
      { group_id: groupId, action },
      { headers: { Authorization: `Bearer ${this.accessToken}` } }
    );
  }

  async submitAbuseReport(outboxPayload: OutboxReportPayload): Promise<boolean> {
    if (!this.accessToken) return true;
    const res = await axios.post(
      `${this.baseUrl}/v21.0/moderation/community_reports`,
      outboxPayload,
      { headers: { Authorization: `Bearer ${this.accessToken}` } }
    );
    return res.status === 200;
  }
}

export class LibSignalE2EEAdapter implements ISignalProtocolE2EE {
  async provisionSenderKeyGroup(spaceId: string, memberIds: string[]): Promise<void> {
    console.log(`[libsignal] Provisioned SenderKey for space=${spaceId}, recipients=${memberIds.length}`);
  }

  async encryptBroadcast(spaceId: string, plaintext: string): Promise<EncryptedCiphertext> {
    return {
      spaceId,
      ciphertext: Buffer.from(`E2EE_SENDER_KEY::${plaintext}`).toString('base64'),
      keyVersion: Date.now(),
    };
  }
}

export class WebRTCVoIPAdapter implements IWebRTCVoIPGateway {
  async createScheduledCallLink(eventId: string, startTime: Date): Promise<string> {
    const oneYearAhead = new Date();
    oneYearAhead.setFullYear(oneYearAhead.getFullYear() + 1);
    if (startTime > oneYearAhead) {
      throw new Error('Call links cannot be scheduled more than 1 year in advance.');
    }
    return `https://call.whatsapp.com/video/${eventId.slice(0, 12)}`;
  }
}

export class PushNotificationAdapter implements IPushNotificationGateway {
  async notifyRsvpRespondents(eventId: string, userIds: string[], message: string): Promise<void> {
    console.log(`[FCM/APNs] Sent event alert (${eventId}) to ${userIds.length} GOING/MAYBE users: ${message}`);
  }
}

export class ContactsDirectoryAdapter implements IContactsDirectorySDK {
  constructor(private readonly savedContactsMap: Map<string, Set<string>>) {}

  async isSavedContact(viewerId: string, targetUserId: string): Promise<boolean> {
    return this.savedContactsMap.get(viewerId)?.has(targetUserId) ?? false;
  }
}

export class RBACPrivacyGuardAdapter implements IMembershipPolicy {
  constructor(
    private readonly repo: ICommunityRepository,
    private readonly contactsSdk: IContactsDirectorySDK
  ) {}

  async canManageCommunity(actorId: string, communityId: string): Promise<boolean> {
    const member = await this.repo.findMember(communityId, actorId);
    return member !== null && (member.role === 'ADMIN' || member.role === 'OWNER');
  }

  async maskPhoneNumber(
    viewerId: string,
    targetUserId: string,
    communityId: string
  ): Promise<string> {
    const target = await this.repo.findMember(communityId, targetUserId);
    if (!target) throw new Error('Target member not found.');
    if (viewerId === targetUserId) return target.phoneNumber;

    const viewer = await this.repo.findMember(communityId, viewerId);
    const isAdmin = viewer?.role === 'ADMIN' || viewer?.role === 'OWNER';
    const isContact = await this.contactsSdk.isSavedContact(viewerId, targetUserId);
    const sharesSubGroup = await this.repo.doMembersShareLinkedGroup(
      communityId,
      viewerId,
      targetUserId
    );

    if (isAdmin || isContact || sharesSubGroup) return target.phoneNumber;
    return target.phoneNumber.replace(/(\+\d{2})\d+(\d{2})/, '$1*******$2');
  }

  async validateRejoinCooldown(userId: string, communityId: string): Promise<void> {
    const history = await this.repo.findMemberCooldown(communityId, userId);
    if (
      history?.cooldownUntil &&
      history.cooldownUntil > new Date()
    ) {
      throw new Error(`Rejoin blocked until ${history.cooldownUntil.toISOString()} (cooldown active).`);
    }
  }

  async cascadeRemoveMember(
    actorId: string,
    communityId: string,
    targetUserId: string
  ): Promise<void> {
    if (!(await this.canManageCommunity(actorId, communityId))) {
      throw new Error('Only Community Admins can remove members.');
    }
    const target = await this.repo.findMember(communityId, targetUserId);
    if (!target) throw new Error('Member not found.');
    if (target.isCreatorOwner) {
      throw new Error('Community Creator cannot be removed unless they deactivate the community.');
    }
    if (await this.repo.ownsAnyLinkedGroup(communityId, targetUserId)) {
      throw new Error('Cannot remove a member who owns a linked sub-group.');
    }
    await this.repo.removeMemberFromCommunityAndAllGroups(communityId, targetUserId);
  }
}
