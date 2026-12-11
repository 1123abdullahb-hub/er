# WhatsApp Communities Module - Consolidated Specification

**Scope:** Feature 18 / UC-18A through UC-18D
**Status:** Reference implementation baseline

## 1. Actor catalogue

| ID | Actor | Responsibility |
|---|---|---|
| ACT-07 | Community Admin | Links groups, manages community membership, and moderates the community |
| ACT-06 | Community Member | Joins, exits, views masks, and responds to events |
| ACT-11 | Platform Services | Graph API, Signal, VoIP, push, contacts, moderation, and database services |
| ACT-02 | Account Owner | Creates the community from an eligible consumer account |

## 2. Use cases

### UC-18A - Create community

**Preconditions:** The actor uses a consumer account and supplies a valid community name.
**Main flow:** Validate account type and name, generate a community ID and invite token, provision Announcement and General spaces, persist the owner, and provision the Signal Sender Key.
**Postconditions:** One active community, one owner, and two default spaces exist.

### UC-18B - Link existing group

**Preconditions:** Actor is a community admin and also an admin of the target group.
**Main flow:** Validate linked-group count, pending requests, security lock, and limits; persist the link; synchronize WhatsApp Graph.
**Postconditions:** The group is linked to the community.

### UC-18C - Schedule and manage events

**Preconditions:** Group exists and disappearing messages are disabled.
**Main flow:** Validate description and call-link horizon, save the event, and notify GOING/MAYBE respondents after edits or cancellation.

### UC-18D - Exit, report, remove, and deactivate

**Main flow:** Enforce rejoin cooldown, optionally enqueue a last-five-messages abuse report, remove membership/cascade it, and require original-owner confirmation for permanent deactivation.

## 3. Deterministic business rules

| Rule | Deterministic constraint |
|---|---|
| BR-01 | Only `CONSUMER` accounts may create communities |
| BR-02 | Community name is required and at most 100 characters |
| BR-03 | A community may contain at most 100 linked groups |
| BR-04 | Community membership is capped at 2,000 members |
| BR-05 | Announcement and General spaces are capped at 1,024/1,024 members |
| BR-06 | A community may have at most 20 admins |
| BR-07 | Event descriptions are at most 2,048 characters |
| BR-08 | Call links cannot be scheduled more than 365 days ahead |
| BR-09 | Abuse reports contain at most the last five messages |
| BR-10 | Second exit: 24 hours; subsequent exit: 3^(n-2) days, capped at 81 days |
| BR-11 | Phone numbers are unmasked only for self, admins, saved contacts, or shared-subgroup members |
| BR-12 | Deactivation requires both confirmation steps and original creator ownership |
| BR-13 | A sub-group owner cannot be cascaded out of the community while owning a linked group |

## 4. Agile user stories

1. **US-18A-01:** As an account owner, I can create a consumer community.
2. **US-18A-02:** As a community owner, I receive valid Announcement and General spaces.
3. **US-18B-01:** As a community admin, I can link a group for which I am also an admin.
4. **US-18B-02:** As the system, I reject locked or pending-request groups.
5. **US-18B-03:** As the system, I enforce the 100-linked-group limit.
6. **US-18C-01:** As a group user, I can schedule an event.
7. **US-18C-02:** As an event creator, I can add an optional VoIP link.
8. **US-18C-03:** As an event creator, I can edit or cancel the event.
9. **US-18C-04:** As an attendee, I receive notifications after edits/cancellations.
10. **US-18D-01:** As a member, I can exit silently.
11. **US-18D-02:** As a member, I can report abuse with my last five messages.
12. **US-18D-03:** As the system, I apply deterministic rejoin cooldowns.
13. **US-18D-04:** As an admin, I can remove eligible members.
14. **US-18D-05:** As the original owner, I can permanently deactivate with two confirmations.

## 5. BDD acceptance criteria

| Story | Given | When | Then |
|---|---|---|---|
| US-18A-01 | a consumer account | community creation is requested | an active community and owner are persisted |
| US-18A-01 | a business account | community creation is requested | the system throws `Communities can only be created from a consumer WhatsApp account.` |
| US-18A-02 | valid creation input | creation completes | Announcement and General IDs exist |
| US-18B-01 | actor is both community and group admin | link is requested | the link is persisted and Graph sync succeeds |
| US-18B-02 | pending requests or lock is active | link is requested | linking is rejected |
| US-18B-03 | 100 groups are already linked | another link is requested | `Maximum limit of 100 linked groups reached.` is thrown |
| US-18C-01 | disappearing messages are disabled | event creation is requested | event is saved |
| US-18C-01 | disappearing messages are enabled | event creation is requested | event creation is rejected |
| US-18C-02 | call link is requested within one year | event creation completes | a call URL is included |
| US-18C-02 | call link is requested beyond one year | event creation completes | `Call links cannot be scheduled more than 1 year in advance.` is thrown |
| US-18C-03 | requester is creator | edit/cancel is requested | state changes and attendees are notified |
| US-18C-03 | requester is not creator | edit/cancel is requested | `Only the original event creator can edit or cancel this event.` is thrown |
| US-18D-01 | member exits without report | exit is processed | membership cascades silently |
| US-18D-02 | member opts to report | exit is processed | last five messages are queued exactly once |
| US-18D-03 | member has completed exit 2 | rejoin is attempted | cooldown is 24 hours |
| US-18D-03 | member is in cooldown | rejoin is requested | a cooldown exception is thrown |
| US-18D-04 | eligible admin removes member | removal is requested | member exits all linked groups |
| US-18D-04 | target owns a linked group | removal is requested | removal is rejected |
| US-18D-05 | original owner provides both confirmations | deactivation is requested | community is irreversibly deactivated |
| US-18D-05 | confirmation is missing | deactivation is requested | deactivation is rejected |

## 6. OST/FST/SST/LST views

### OST - operation sequence

1. Authenticate account and resolve actor.
2. Validate use-case preconditions.
3. Acquire repository transaction or resource lock.
4. Execute domain guard and mutation.
5. Synchronize external service.
6. Commit and return result/error.

### FST - functional state transitions

| State | Input | Guard | Next state |
|---|---|---|---|
| No Community | Create | consumer + valid name | Active |
| Group Unlinked | Link | admin + no lock + limit available | Linked |
| Event Active | Cancel | original creator | Cancelled |
| Member Active | Exit | authenticated member | Exited/Cooldown |
| Active Community | Deactivate | owner + confirmations | Deactivated |

### SST - service sequence

```text
Controller -> CommunityManager -> PolicyGuard -> Repository
CommunityManager -> GraphAdapter -> Graph API
CommunityManager -> SignalAdapter -> SenderKey Provisioning
EventManager -> PushAdapter -> FCM/APNs
PolicyGuard -> ContactsAdapter -> OS Contacts
```

### LST - deterministic pseudocode

```text
createCommunity(actor, accountType, phone, name):
  require accountType == CONSUMER
  require 1 <= trimmed(name).length <= 100
  id <- UUID
  invite <- graph.generateInviteToken(id)
  aggregate <- Community(id, name, ACTIVE, invite)
  repository.saveNewCommunityTransaction(aggregate, actor, phone)
  signal.provisionSenderKey(aggregate.announcementChatId, [actor])
  return aggregate

exitCommunity(actor, community, report):
  if report: enqueue(lastMessages(community, 5))
  member <- repository.findMember(community, actor)
  exitCount <- member.exitCount + 1
  cooldown <- exitCount >= 2
             ? min(81, 3^(exitCount-2)) days
             : null
  repository.removeMember(community, actor)
  repository.updateCooldown(...)
```

## 7. End-to-end activity swimlane

```mermaid
flowchart LR
  subgraph Member["Member / Owner"]
    A["Submit action"]
  end
  subgraph Controller["Backend Controller"]
    B["Authenticate / parse"]
  end
  subgraph Domain["Community Domain"]
    C["Validate RBAC / business rules"]
  end
  subgraph Repo["Repository"]
    D["Persist transaction"]
  end
  subgraph Platform["External Platform"]
    E["Graph / Signal / Push"]
  end
  A --> B --> C
  C -->|accepted| D
  D --> E
  C -->|rejected| F["Return typed error"]
  E --> G["Return JSON / state"]
```

## 8. Architecture

### 4-tier view

1. Frontend: `CommunityClientViewModel`
2. Backend: `CommunityApiController`
3. Domain: `WhatsAppCommunityManager`, `GroupEventManager`, `RBACPrivacyGuardAdapter`
4. Data/platform: `ICommunityRepository`, Graph, libsignal, VoIP, push, contacts, SQLCipher

```mermaid
classDiagram
  class CommunityClientViewModel
  class CommunityApiController
  class WhatsAppCommunityManager
  class GroupEventManager
  class RBACPrivacyGuardAdapter
  class ICommunityRepository
  class WhatsAppGraphCloudAdapter
  class LibSignalE2EEAdapter
  class WebRTCVoIPAdapter
  class PushNotificationAdapter
  class ContactsDirectoryAdapter

  CommunityClientViewModel --> CommunityApiController
  CommunityApiController --> WhatsAppCommunityManager
  CommunityApiController --> GroupEventManager
  CommunityApiController --> RBACPrivacyGuardAdapter
  WhatsAppCommunityManager --> ICommunityRepository
  WhatsAppCommunityManager --> RBACPrivacyGuardAdapter
  WhatsAppCommunityManager --> WhatsAppGraphCloudAdapter
  WhatsAppCommunityManager --> LibSignalE2EEAdapter
  GroupEventManager --> ICommunityRepository
  GroupEventManager --> WebRTCVoIPAdapter
  GroupEventManager --> PushNotificationAdapter
  RBACPrivacyGuardAdapter --> ICommunityRepository
  RBACPrivacyGuardAdapter --> ContactsDirectoryAdapter
```

## 9. Domain entities

- `CommunityAggregate`
- `CommunitySpace` (`ANNOUNCEMENT` / `GENERAL`)
- `SubGroup`
- `CommunityMember`
- `CommunityAdmin`
- `CommunityEvent`
- `EventRSVP`
- `CommunityReportOutbox`

## 10. Runtime output

```json
{
  "uiState": "ACTIVE_COMMUNITY_LOADED",
  "data": {
    "communityId": "UUID",
    "name": "Community Demo",
    "description": "Runnable in-memory demo",
    "state": "ACTIVE",
    "inviteLink": "https://chat.whatsapp.com/community/<32-char-token>",
    "announcementChatId": "UUID",
    "generalChatId": "UUID"
  }
}
```

## 10.1 OST/FST/SST/LST trace matrix

| Actor | Use case | OST step | FST interface | SST transition | LST/test |
|---|---|---|---|---|---|
| ACT-07 | UC-18A | 1–2 | `WhatsAppCommunityManager.createCommunity()` | Browsing → Processing → Active | `createCommunity()` / community creation tests |
| ACT-07 | UC-18B | 3 | `WhatsAppCommunityManager.linkExistingGroup()` | Processing → PendingApproval or Active | `linkGroupToCommunity()` / TC-05 |
| ACT-06 | UC-18C | 4 | `GroupEventManager.createEvent()` | Browsing → Active | `createEvent()` / disappearing-message test |
| ACT-06 / ACT-07 | UC-18D | 4–5 | `RBACPrivacyGuardAdapter.maskPhoneNumber()` | Active → Exited / Deactivated | `validateRejoinCooldown()` / privacy tests |

## 10.2 Architecture decisions

- **ADR-01: Hierarchical community aggregate:** community metadata owns two default spaces, linked groups, and events through repository transactions.
- **ADR-02: Transactional outbox:** abuse reports and service synchronization use UUID-keyed outbox records, not direct best-effort writes.
- **ADR-03: Centralized privacy and RBAC:** all phone visibility passes through `RBACPrivacyGuardAdapter`.
- **ADR-04: Dual-plane integrations:** persistent messaging/socket state remains separate from HTTPS Graph calls and WebRTC/SRTP call media.

## 11. Security and privacy

- Tokens are server-side environment secrets only.
- Phone masking is centralized in `RBACPrivacyGuardAdapter`.
- Graph payloads use bearer authorization.
- Encrypted at rest adapters should use SQLCipher/SQLite and PostgreSQL transport encryption.
- Abuse outbox payloads should be deleted/retained according to platform retention policy.
