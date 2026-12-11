CREATE TABLE communities (
  community_id UUID PRIMARY KEY,
  name VARCHAR(100) NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  description VARCHAR(2048) NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL DEFAULT '',
  state VARCHAR(16) NOT NULL CHECK (state IN ('ACTIVE', 'DEACTIVATED')),
  invite_link TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE community_spaces (
  space_id UUID PRIMARY KEY,
  community_id UUID NOT NULL REFERENCES communities(community_id) ON DELETE CASCADE,
  type VARCHAR(16) NOT NULL CHECK (type IN ('ANNOUNCEMENT', 'GENERAL')),
  member_limit INTEGER NOT NULL DEFAULT 1024,
  UNIQUE (community_id, type)
);

CREATE TABLE sub_groups (
  group_id UUID PRIMARY KEY,
  community_id UUID NOT NULL REFERENCES communities(community_id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL,
  has_pending_requests BOOLEAN NOT NULL DEFAULT FALSE,
  security_locked_until TIMESTAMPTZ,
  disappearing_msgs BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE community_group_links (
  community_id UUID NOT NULL REFERENCES communities(community_id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES sub_groups(group_id) ON DELETE CASCADE,
  state VARCHAR(16) NOT NULL CHECK (state IN ('LINKED')),
  linked_by UUID NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (community_id, group_id)
);

CREATE TABLE community_members (
  community_id UUID NOT NULL REFERENCES communities(community_id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('MEMBER', 'ADMIN', 'OWNER')),
  phone_number TEXT NOT NULL,
  exit_count INTEGER NOT NULL DEFAULT 0,
  rejoin_cooldown_until TIMESTAMPTZ,
  is_creator_owner BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE community_events (
  event_id UUID PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES sub_groups(group_id) ON DELETE CASCADE,
  creator_user_id UUID NOT NULL,
  title VARCHAR(255) NOT NULL,
  description VARCHAR(2048) NOT NULL DEFAULT '',
  start_time TIMESTAMPTZ NOT NULL,
  call_link TEXT,
  is_cancelled BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE event_rsvps (
  event_id UUID NOT NULL REFERENCES community_events(event_id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  status VARCHAR(8) NOT NULL CHECK (status IN ('GOING', 'MAYBE', 'NO')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE community_reports_outbox (
  outbox_id UUID PRIMARY KEY,
  community_id UUID NOT NULL REFERENCES communities(community_id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL,
  payload_snapshot JSONB NOT NULL,
  sync_status VARCHAR(16) NOT NULL CHECK (sync_status IN ('QUEUED', 'SYNCED', 'FAILED')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_community_members_user ON community_members(user_id);
CREATE INDEX idx_community_group_links_group ON community_group_links(group_id);
CREATE INDEX idx_event_rsvps_status ON event_rsvps(event_id, status);
CREATE INDEX idx_reports_outbox_status ON community_reports_outbox(sync_status, created_at);

CREATE OR REPLACE FUNCTION enforce_community_limits()
RETURNS TRIGGER AS $$
DECLARE
  member_count INTEGER;
  admin_count INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'community_members' THEN
    SELECT COUNT(*) INTO member_count
    FROM community_members WHERE community_id = NEW.community_id;
    IF member_count >= 2000 THEN
      RAISE EXCEPTION 'Community member limit of 2,000 reached';
    END IF;

    IF NEW.role IN ('ADMIN', 'OWNER') THEN
      SELECT COUNT(*) INTO admin_count
      FROM community_members
      WHERE community_id = NEW.community_id
        AND role IN ('ADMIN', 'OWNER');
      IF admin_count >= 20 THEN
        RAISE EXCEPTION 'Community admin limit of 20 reached';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_community_member_limits
BEFORE INSERT ON community_members
FOR EACH ROW EXECUTE FUNCTION enforce_community_limits();

CREATE OR REPLACE FUNCTION enforce_linked_group_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM community_group_links
      WHERE community_id = NEW.community_id) >= 100 THEN
    RAISE EXCEPTION 'Maximum limit of 100 linked groups reached';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_linked_group_limits
BEFORE INSERT ON community_group_links
FOR EACH ROW EXECUTE FUNCTION enforce_linked_group_limit();
