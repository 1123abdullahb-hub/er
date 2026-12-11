import { v4 as uuidv4 } from 'uuid';
import type {
  CommunityAggregate,
  CommunityEvent,
  ICommunityRepository,
  ICommunityService,
  IEventScheduler,
  IGroupLinkingService,
  IMembershipPolicy,
  IPushNotificationGateway,
  ISignalProtocolE2EE,
  IWhatsAppGraphCloudAPI,
  IWebRTCVoIPGateway,
} from './types.js';

export class WhatsAppCommunityManager
  implements ICommunityService, IGroupLinkingService
{
  constructor(
    private readonly repo: ICommunityRepository,
    private readonly policy: IMembershipPolicy,
    private readonly graphApi: IWhatsAppGraphCloudAPI,
    private readonly signalE2ee: ISignalProtocolE2EE
  ) {}

  async createCommunity(
    creatorId: string,
    accountType: 'CONSUMER' | 'BUSINESS',
    phoneNumber: string,
    name: string,
    description?: string,
    iconUrl?: string
  ): Promise<CommunityAggregate> {
    if (accountType !== 'CONSUMER') {
      throw new Error('Communities can only be created from a consumer WhatsApp account.');
    }
    if (!name || name.trim().length === 0 || name.length > 100) {
      throw new Error('Community name is required and must be <= 100 characters.');
    }

    const communityId = uuidv4();
    const inviteLink = await this.graphApi.generateInviteToken(communityId);
    const aggregate: CommunityAggregate = {
      communityId,
      name: name.trim(),
      description: description ?? '',
      iconUrl: iconUrl ?? '',
      state: 'ACTIVE',
      inviteLink,
      announcementChatId: uuidv4(),
      generalChatId: uuidv4(),
    };

    await this.repo.saveNewCommunityTransaction(aggregate, creatorId, phoneNumber);
    await this.signalE2ee.provisionSenderKeyGroup(
      aggregate.announcementChatId,
      [creatorId]
    );
    return aggregate;
  }

  async linkExistingGroup(
    adminId: string,
    communityId: string,
    groupId: string
  ): Promise<void> {
    if (!(await this.policy.canManageCommunity(adminId, communityId))) {
      throw new Error('Only Community Admins can link groups directly.');
    }
    if ((await this.repo.countLinkedGroups(communityId)) >= 100) {
      throw new Error('Maximum limit of 100 linked groups reached.');
    }
    const group = await this.repo.findSubGroupById(groupId);
    if (!group.adminIds.includes(adminId)) {
      throw new Error('Actor must also be an admin of the target group.');
    }
    if (
      group.hasPendingRequests ||
      (group.securityLockedUntil && group.securityLockedUntil > new Date())
    ) {
      throw new Error('Group has pending requests or an active 24-hour security lock.');
    }

    await this.repo.upsertGroupLink(communityId, groupId, 'LINKED', adminId);
    await this.graphApi.syncGroupGraph(communityId, groupId, 'LINK');
  }

  async exitCommunity(
    userId: string,
    communityId: string,
    reportAbuse: boolean
  ): Promise<void> {
    if (reportAbuse) {
      const lastFiveMessages = await this.repo.fetchLastMessages(communityId, 5);
      await this.repo.enqueueSafetyReportOutbox({
        outboxId: uuidv4(),
        communityId,
        reporterUserId: userId,
        payloadSnapshot: lastFiveMessages,
        syncStatus: 'QUEUED',
      });
    }

    const history = await this.repo.findMemberCooldown(communityId, userId);
    const nextExitCount = (history?.exitCount ?? 0) + 1;
    let cooldownUntil: Date | null = null;
    if (nextExitCount >= 2) {
      const days = Math.min(81, Math.pow(3, nextExitCount - 2));
      cooldownUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    }

    await this.repo.removeMemberFromCommunityAndAllGroups(communityId, userId);
    await this.repo.updateMemberCooldown(
      communityId,
      userId,
      nextExitCount,
      cooldownUntil
    );
  }

  async deactivateCommunity(
    ownerId: string,
    communityId: string,
    confirmStep1: boolean,
    confirmStep2: boolean
  ): Promise<void> {
    const member = await this.repo.findMember(communityId, ownerId);
    if (!member?.isCreatorOwner) {
      throw new Error('Only the original Community Owner can deactivate the community.');
    }
    if (!confirmStep1 || !confirmStep2) {
      throw new Error('Two-step confirmation is required for permanent deactivation.');
    }
    await this.repo.deactivateAndUnlinkAllGroups(communityId);
  }
}

export class GroupEventManager implements IEventScheduler {
  constructor(
    private readonly repo: ICommunityRepository,
    private readonly voipGateway: IWebRTCVoIPGateway,
    private readonly pushGateway: IPushNotificationGateway
  ) {}

  async createEvent(
    creatorId: string,
    groupId: string,
    title: string,
    startTime: Date,
    description?: string,
    includeCallLink = false
  ): Promise<CommunityEvent> {
    if (!title || title.trim().length === 0) {
      throw new Error('Event title is required.');
    }
    const group = await this.repo.findSubGroupById(groupId);
    if (group.disappearingMsgs) {
      throw new Error('Events cannot be created in groups with disappearing messages enabled.');
    }
    if (description && description.length > 2048) {
      throw new Error('Event description cannot exceed 2,048 characters.');
    }

    const eventId = uuidv4();
    const callLink = includeCallLink
      ? await this.voipGateway.createScheduledCallLink(eventId, startTime)
      : undefined;
    const event: CommunityEvent = {
      eventId,
      groupId,
      creatorUserId: creatorId,
      title,
      description: description ?? '',
      startTime,
      callLink,
      isCancelled: false,
    };
    await this.repo.saveEvent(event);
    return event;
  }

  async editOrCancelEvent(
    creatorId: string,
    eventId: string,
    action: 'EDIT' | 'CANCEL',
    newTitle?: string
  ): Promise<void> {
    const event = await this.repo.findEventById(eventId);
    if (event.creatorUserId !== creatorId) {
      throw new Error('Only the original event creator can edit or cancel this event.');
    }
    if (action === 'CANCEL') {
      await this.repo.markEventCancelled(eventId);
    } else if (newTitle) {
      await this.repo.updateEventTitle(eventId, newTitle);
    }

    const interestedUserIds = await this.repo.findRsvpUserIds(eventId, [
      'GOING',
      'MAYBE',
    ]);
    await this.pushGateway.notifyRsvpRespondents(
      eventId,
      interestedUserIds,
      action === 'CANCEL'
        ? `Event "${event.title}" was cancelled.`
        : `Event "${newTitle}" was updated.`
    );
  }
}
