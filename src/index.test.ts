import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ContactsDirectoryAdapter,
  LibSignalE2EEAdapter,
  PushNotificationAdapter,
  RBACPrivacyGuardAdapter,
  WebRTCVoIPAdapter,
  WhatsAppGraphCloudAdapter,
} from './adapters.js';
import { GroupEventManager, WhatsAppCommunityManager } from './managers.js';
import { InMemoryCommunityRepository } from './repository.js';

test('creates a community and provisions announcement sender keys', async () => {
  const repo = new InMemoryCommunityRepository();
  const graph = new WhatsAppGraphCloudAdapter('', '');
  const policy = new RBACPrivacyGuardAdapter(
    repo,
    new ContactsDirectoryAdapter(new Map())
  );
  const manager = new WhatsAppCommunityManager(
    repo,
    policy,
    graph,
    new LibSignalE2EEAdapter()
  );

  const community = await manager.createCommunity(
    'usr-001',
    'CONSUMER',
    '+923001234567',
    'Test Community'
  );

  assert.equal(community.name, 'Test Community');
  assert.equal(community.state, 'ACTIVE');
  assert.match(community.inviteLink, /^https:\/\/chat\.whatsapp\.com\/community\//);
});

test('second exit creates a cooldown', async () => {
  const repo = new InMemoryCommunityRepository();
  const graph = new WhatsAppGraphCloudAdapter('', '');
  const policy = new RBACPrivacyGuardAdapter(
    repo,
    new ContactsDirectoryAdapter(new Map())
  );
  const manager = new WhatsAppCommunityManager(
    repo,
    policy,
    graph,
    new LibSignalE2EEAdapter()
  );
  repo.addMember('community-1', 'usr-001', {
    role: 'MEMBER',
    phoneNumber: '+923001234567',
    exitCount: 1,
  });
  await repo.updateMemberCooldown(
    'community-1',
    'usr-001',
    1,
    null
  );

  await manager.exitCommunity('usr-001', 'community-1', false);

  const member = await repo.findMember('community-1', 'usr-001');
  assert.equal(member, null);
  const cooldown = await repo.findMemberCooldown('community-1', 'usr-001');
  assert.equal(cooldown?.exitCount, 2);
  assert.ok(cooldown?.cooldownUntil);
});

test('rejects events in disappearing-message groups', async () => {
  const repo = new InMemoryCommunityRepository();
  repo.addGroup({
    groupId: 'group-1',
    communityId: 'community-1',
    adminIds: ['usr-001'],
    hasPendingRequests: false,
    disappearingMsgs: true,
  });
  const manager = new GroupEventManager(
    repo,
    new WebRTCVoIPAdapter(),
    new PushNotificationAdapter()
  );

  await assert.rejects(
    manager.createEvent(
      'usr-001',
      'group-1',
      'Meetup',
      new Date(Date.now() + 60_000)
    ),
    /disappearing messages/
  );
});

test('rejoin is blocked while cooldown is active', async () => {
  const repo = new InMemoryCommunityRepository();
  await repo.updateMemberCooldown(
    'community-1',
    'usr-001',
    2,
    new Date(Date.now() + 60_000)
  );
  const policy = new RBACPrivacyGuardAdapter(
    repo,
    new ContactsDirectoryAdapter(new Map())
  );

  await assert.rejects(
    policy.validateRejoinCooldown('usr-001', 'community-1'),
    /Rejoin blocked until/
  );
});
