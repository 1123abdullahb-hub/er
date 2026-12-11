import type {
  CommunityAggregate,
  CommunityEvent,
  CommunityMember,
  ICommunityRepository,
  OutboxReportPayload,
  SubGroup,
} from './types.js';

export class InMemoryCommunityRepository implements ICommunityRepository {
  private communities = new Map<string, CommunityAggregate>();
  private members = new Map<string, Map<string, CommunityMember>>();
  private groups = new Map<string, SubGroup>();
  private linkedGroups = new Map<string, Set<string>>();
  private events = new Map<string, CommunityEvent>();
  private rsvps = new Map<string, Map<string, 'GOING' | 'MAYBE' | 'NO'>>();
  private cooldownRecords = new Map<string, Map<string, { exitCount: number; cooldownUntil: Date | null }>>();

  async saveNewCommunityTransaction(
    community: CommunityAggregate,
    creatorId: string,
    phoneNumber: string
  ): Promise<void> {
    this.communities.set(community.communityId, community);
    this.members.set(community.communityId, new Map([
      [creatorId, {
        role: 'OWNER',
        phoneNumber,
        isCreatorOwner: true,
        exitCount: 0,
      }],
    ]));
  }

  async findMember(
    communityId: string,
    userId: string
  ): Promise<CommunityMember | null> {
    return this.members.get(communityId)?.get(userId) ?? null;
  }

  async countLinkedGroups(communityId: string): Promise<number> {
    return this.linkedGroups.get(communityId)?.size ?? 0;
  }

  async countCommunityMembers(communityId: string): Promise<number> {
    return this.members.get(communityId)?.size ?? 0;
  }

  async countCommunityAdmins(communityId: string): Promise<number> {
    return [...(this.members.get(communityId)?.values() ?? [])]
      .filter((member) => member.role === 'ADMIN' || member.role === 'OWNER')
      .length;
  }

  async findSubGroupById(groupId: string): Promise<SubGroup> {
    const group = this.groups.get(groupId);
    if (!group) throw new Error('Linked sub-group not found.');
    return group;
  }

  async upsertGroupLink(
    communityId: string,
    groupId: string,
    _state: 'LINKED',
    _adminId: string
  ): Promise<void> {
    if (!this.linkedGroups.has(communityId)) {
      this.linkedGroups.set(communityId, new Set());
    }
    this.linkedGroups.get(communityId)!.add(groupId);
  }

  async fetchLastMessages(_communityId: string, limit: number): Promise<unknown[]> {
    return Array.from({ length: limit }, (_, index) => ({
      id: `message-${index + 1}`,
      text: `Message ${index + 1}`,
    }));
  }

  async enqueueSafetyReportOutbox(_report: OutboxReportPayload): Promise<void> {}

  async removeMemberFromCommunityAndAllGroups(
    communityId: string,
    userId: string
  ): Promise<void> {
    this.members.get(communityId)?.delete(userId);
  }

  async updateMemberCooldown(
    communityId: string,
    userId: string,
    exitCount: number,
    cooldownUntil: Date | null
  ): Promise<void> {
    if (!this.cooldownRecords.has(communityId)) {
      this.cooldownRecords.set(communityId, new Map());
    }
    this.cooldownRecords.get(communityId)!.set(userId, {
      exitCount,
      cooldownUntil,
    });
  }

  async findMemberCooldown(
    communityId: string,
    userId: string
  ): Promise<{ exitCount: number; cooldownUntil: Date | null } | null> {
    return this.cooldownRecords.get(communityId)?.get(userId) ?? null;
  }

  async deactivateAndUnlinkAllGroups(communityId: string): Promise<void> {
    const community = this.communities.get(communityId);
    if (community) community.state = 'DEACTIVATED';
    this.linkedGroups.delete(communityId);
  }

  async doMembersShareLinkedGroup(
    communityId: string,
    viewerId: string,
    targetUserId: string
  ): Promise<boolean> {
    const linked = this.linkedGroups.get(communityId);
    if (!linked) return false;
    return [...linked].some((groupId) => {
      const group = this.groups.get(groupId);
      return group?.adminIds.includes(viewerId) && group.adminIds.includes(targetUserId);
    });
  }

  async ownsAnyLinkedGroup(
    communityId: string,
    userId: string
  ): Promise<boolean> {
    return [...(this.linkedGroups.get(communityId) ?? [])].some(
      (groupId) => this.groups.get(groupId)?.ownerUserId === userId
    );
  }

  async saveEvent(event: CommunityEvent): Promise<void> {
    this.events.set(event.eventId, event);
  }

  async findEventById(eventId: string): Promise<CommunityEvent> {
    const event = this.events.get(eventId);
    if (!event) throw new Error('Event not found.');
    return event;
  }

  async markEventCancelled(eventId: string): Promise<void> {
    const event = this.events.get(eventId);
    if (event) event.isCancelled = true;
  }

  async updateEventTitle(eventId: string, title: string): Promise<void> {
    const event = this.events.get(eventId);
    if (event) event.title = title;
  }

  async findRsvpUserIds(
    eventId: string,
    statuses: ('GOING' | 'MAYBE')[]
  ): Promise<string[]> {
    return [...(this.rsvps.get(eventId) ?? new Map())]
      .filter(([, status]) => statuses.includes(status as 'GOING' | 'MAYBE'))
      .map(([userId]) => userId);
  }

  addMember(communityId: string, userId: string, member: CommunityMember): void {
    if (!this.members.has(communityId)) this.members.set(communityId, new Map());
    this.members.get(communityId)!.set(userId, member);
  }

  addGroup(group: SubGroup): void {
    this.groups.set(group.groupId, group);
  }

  addRsvp(eventId: string, userId: string, status: 'GOING' | 'MAYBE' | 'NO'): void {
    if (!this.rsvps.has(eventId)) this.rsvps.set(eventId, new Map());
    this.rsvps.get(eventId)!.set(userId, status);
  }
}
