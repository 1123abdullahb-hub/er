export type MemberRole = 'MEMBER' | 'ADMIN' | 'OWNER';

export interface CommunityAggregate {
  communityId: string;
  name: string;
  description: string;
  iconUrl: string;
  state: 'ACTIVE' | 'DEACTIVATED';
  inviteLink: string;
  announcementChatId: string;
  generalChatId: string;
}

export interface CommunityMember {
  role: MemberRole;
  phoneNumber: string;
  rejoinCooldownUntil?: Date;
  exitCount?: number;
  isCreatorOwner?: boolean;
}

export interface SubGroup {
  groupId: string;
  communityId: string;
  adminIds: string[];
  hasPendingRequests: boolean;
  securityLockedUntil?: Date;
  disappearingMsgs: boolean;
  ownerUserId?: string;
}

export interface CommunityEvent {
  eventId: string;
  groupId: string;
  creatorUserId: string;
  title: string;
  description: string;
  startTime: Date;
  callLink?: string;
  isCancelled: boolean;
}

export interface OutboxReportPayload {
  outboxId: string;
  communityId: string;
  reporterUserId: string;
  payloadSnapshot: unknown[];
  syncStatus: 'QUEUED';
}

export interface EncryptedCiphertext {
  spaceId: string;
  ciphertext: string;
  keyVersion: number;
}

export interface ICommunityRepository {
  saveNewCommunityTransaction(
    community: CommunityAggregate,
    creatorId: string,
    phoneNumber: string
  ): Promise<void>;
  findMember(communityId: string, userId: string): Promise<CommunityMember | null>;
  countLinkedGroups(communityId: string): Promise<number>;
  countCommunityMembers(communityId: string): Promise<number>;
  countCommunityAdmins(communityId: string): Promise<number>;
  findSubGroupById(groupId: string): Promise<SubGroup>;
  upsertGroupLink(
    communityId: string,
    groupId: string,
    state: 'LINKED',
    adminId: string
  ): Promise<void>;
  fetchLastMessages(communityId: string, limit: number): Promise<unknown[]>;
  enqueueSafetyReportOutbox(report: OutboxReportPayload): Promise<void>;
  removeMemberFromCommunityAndAllGroups(communityId: string, userId: string): Promise<void>;
  updateMemberCooldown(
    communityId: string,
    userId: string,
    exitCount: number,
    cooldownUntil: Date | null
  ): Promise<void>;
  findMemberCooldown(
    communityId: string,
    userId: string
  ): Promise<{ exitCount: number; cooldownUntil: Date | null } | null>;
  deactivateAndUnlinkAllGroups(communityId: string): Promise<void>;
  doMembersShareLinkedGroup(
    communityId: string,
    viewerId: string,
    targetUserId: string
  ): Promise<boolean>;
  ownsAnyLinkedGroup(communityId: string, userId: string): Promise<boolean>;
  saveEvent(event: CommunityEvent): Promise<void>;
  findEventById(eventId: string): Promise<CommunityEvent>;
  markEventCancelled(eventId: string): Promise<void>;
  updateEventTitle(eventId: string, title: string): Promise<void>;
  findRsvpUserIds(eventId: string, statuses: ('GOING' | 'MAYBE')[]): Promise<string[]>;
}

export interface IMembershipPolicy {
  canManageCommunity(actorId: string, communityId: string): Promise<boolean>;
  maskPhoneNumber(viewerId: string, targetUserId: string, communityId: string): Promise<string>;
  validateRejoinCooldown(userId: string, communityId: string): Promise<void>;
  cascadeRemoveMember(actorId: string, communityId: string, targetUserId: string): Promise<void>;
}

export interface IWhatsAppGraphCloudAPI {
  generateInviteToken(communityId: string): Promise<string>;
  syncGroupGraph(communityId: string, groupId: string, action: 'LINK' | 'UNLINK'): Promise<void>;
  submitAbuseReport(outboxPayload: OutboxReportPayload): Promise<boolean>;
}

export interface ISignalProtocolE2EE {
  provisionSenderKeyGroup(spaceId: string, memberIds: string[]): Promise<void>;
  encryptBroadcast(spaceId: string, plaintext: string): Promise<EncryptedCiphertext>;
}

export interface IWebRTCVoIPGateway {
  createScheduledCallLink(eventId: string, startTime: Date): Promise<string>;
}

export interface IPushNotificationGateway {
  notifyRsvpRespondents(eventId: string, userIds: string[], message: string): Promise<void>;
}

export interface IContactsDirectorySDK {
  isSavedContact(viewerId: string, targetUserId: string): Promise<boolean>;
}

export interface ICommunityService {
  createCommunity(
    creatorId: string,
    accountType: 'CONSUMER' | 'BUSINESS',
    phoneNumber: string,
    name: string,
    description?: string,
    iconUrl?: string
  ): Promise<CommunityAggregate>;
}

export interface IGroupLinkingService {
  linkExistingGroup(adminId: string, communityId: string, groupId: string): Promise<void>;
}

export interface IEventScheduler {
  createEvent(
    creatorId: string,
    groupId: string,
    title: string,
    startTime: Date,
    description?: string,
    includeCallLink?: boolean
  ): Promise<CommunityEvent>;
  editOrCancelEvent(
    creatorId: string,
    eventId: string,
    action: 'EDIT' | 'CANCEL',
    newTitle?: string
  ): Promise<void>;
}
