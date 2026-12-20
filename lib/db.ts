import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";

function resolveDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH;
  if (configured) return configured;
  return path.join(process.cwd(), "data", "session-zero.db");
}

const dbPath = resolveDbPath();
const dir = path.dirname(dbPath);
if (dir && dir !== ".") {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL DEFAULT '',
  -- Backlog #48: a plain site-wide admin flag -- no roles table, just a
  -- boolean, matching this backlog item's own "narrow first pass" scope.
  -- Granted automatically at signup when the new account's normalized
  -- email matches the ADMIN_EMAIL environment variable (see lib/auth.ts's
  -- signUp() and lib/db.ts's own "Tooling notes" convention for
  -- SQLITE_DB_PATH) -- there is no UI to grant/revoke this later, since
  -- that's a distinctly bigger admin-management feature this pass
  -- doesn't attempt.
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  dm_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  system TEXT NOT NULL,
  capacity INTEGER NOT NULL,
  accepting_requests INTEGER NOT NULL DEFAULT 1,
  cancelled INTEGER NOT NULL DEFAULT 0,
  next_session_at TEXT,
  -- Backlog #70 (competitive research vs. StartPlaying.games): optional
  -- weekly/biweekly cadence paired with next_session_at -- see
  -- lib/types.ts's Campaign.recurrence doc comment. No CHECK constraint
  -- here (SQLite ALTER TABLE ADD COLUMN can't add one to an existing
  -- table, same limitation noted for duplicated_from_id's FK above);
  -- validated application-side in lib/schedule.ts's updateSchedule.
  recurrence TEXT,
  danger_level TEXT CHECK (danger_level IS NULL OR danger_level IN ('low-lethality','moderate','high-lethality','deadly-osr')),
  location TEXT NOT NULL DEFAULT '',
  -- Backlog #40: DM-set, player-visible flag echoing the prototype's "New
  -- player friendly" tag -- a heads-up filter in the same spirit as
  -- danger_level (a heads-up, not a scoreboard), not an authoritative
  -- rating of the table. See lib/types.ts's own doc comment on the
  -- Campaign type for the full framing.
  new_player_friendly INTEGER NOT NULL DEFAULT 0,
  -- Backlog #41 phase 1: structural in-person/remote/hybrid flag, distinct
  -- from the free-text location column above -- see lib/types.ts's
  -- SESSION_FORMATS doc comment for the full reasoning. Null (unset) is
  -- the default, same as danger_level.
  session_format TEXT CHECK (session_format IS NULL OR session_format IN ('in_person','remote','hybrid')),
  -- Backlog #72 (competitive research vs. StartPlaying.games): curated
  -- multi-select of platforms/tools this table uses (voice/video, VTT,
  -- digital sheet provider), JSON-encoded -- see lib/types.ts's
  -- PLATFORM_TAGS/Campaign.platform_tags doc comments. Same
  -- JSON-array-column/parse-on-read shape as tone_tags/
  -- content_warning_tags/safety_tool_tags above.
  platform_tags TEXT NOT NULL DEFAULT '[]',
  -- Backlog #30: free-text starting level/rank -- see lib/types.ts's
  -- Campaign.starting_level doc comment for why this is text, not an
  -- integer. Null means the DM hasn't said.
  starting_level TEXT,
  -- Backlog #30: curated multi-select tone/style tags, JSON-encoded --
  -- see lib/types.ts's CAMPAIGN_TONE_TAGS/Campaign.tone_tags doc comments
  -- for the closed-vocabulary-but-multi-select reasoning, and
  -- lib/campaigns.ts's rowToCampaign for the parse-on-read convention
  -- already established by ratings.tags/campaign_ratings.tags.
  tone_tags TEXT NOT NULL DEFAULT '[]',
  -- Backlog #64 (owner-requested, live session): the rest of the
  -- DM-defined "what kind of table is this" questionnaire -- see
  -- lib/types.ts's CAMPAIGN_SETTING_TAGS/GAMEPLAY_PILLARS/
  -- CAMPAIGN_STRUCTURES doc comments. setting_tags and gameplay_focus
  -- are JSON-encoded arrays (same tone_tags convention above); structure
  -- is a plain nullable CHECK-constrained enum column (same
  -- danger_level/session_format convention).
  setting_tags TEXT NOT NULL DEFAULT '[]',
  gameplay_focus TEXT NOT NULL DEFAULT '[]',
  structure TEXT CHECK (structure IS NULL OR structure IN ('linear','sandbox','episodic')),
  -- Backlog #74 (competitive research vs. StartPlaying.games): a second
  -- play-style axis alongside structure above -- see lib/types.ts's
  -- RULES_STRICTNESS_LEVELS/VISUAL_STYLES doc comments. Same nullable,
  -- CHECK-constrained enum column convention as structure/danger_level/
  -- session_format.
  rules_strictness TEXT CHECK (rules_strictness IS NULL OR rules_strictness IN ('rules-as-written','rule-of-cool')),
  visual_style TEXT CHECK (visual_style IS NULL OR visual_style IN ('theater-of-mind','maps-and-tokens')),
  -- Backlog #69 (competitive research vs. StartPlaying.games): DM-declared
  -- content advisories and named safety-tool frameworks, JSON-encoded --
  -- see lib/types.ts's CONTENT_WARNING_TAGS/SAFETY_TOOL_TAGS doc comments.
  -- Same JSON-array-column/parse-on-read shape as tone_tags/setting_tags
  -- above.
  content_warning_tags TEXT NOT NULL DEFAULT '[]',
  safety_tool_tags TEXT NOT NULL DEFAULT '[]',
  -- Backlog #67 (competitive research vs. StartPlaying.games): set once,
  -- at duplication time, by duplicateCampaign (backlog #47) -- never
  -- updated afterward. Points at the *ultimate* original a lineage of
  -- duplicates descends from (flat, not a parent-chain): if a copy is
  -- itself duplicated again, the new copy's duplicated_from_id is set to
  -- the same root id, not the immediate copy's own id, so every campaign
  -- in a lineage group can be found with one query regardless of how many
  -- times it's been re-duplicated. Null for any campaign not created via
  -- duplicateCampaign (i.e. every campaign created before this column
  -- existed, and every campaign created directly through /campaigns/new).
  -- See lib/campaigns.ts's listRelatedCampaigns for the read side.
  duplicated_from_id TEXT REFERENCES campaigns(id),
  -- Backlog #68 (competitive research vs. StartPlaying.games): set by a
  -- site admin (backlog #48, users.is_admin) to feature this campaign in
  -- the home page's "Spotlight" section; null = not spotlighted. A
  -- timestamp rather than a 0/1 flag so it doubles as the ordering key
  -- (most recently spotlighted first) -- see lib/campaigns.ts's
  -- setCampaignSpotlight/listSpotlightCampaigns.
  spotlighted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','declined','left')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memberships_campaign ON memberships(campaign_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  campaign_id TEXT REFERENCES campaigns(id),
  -- Backlog #31 (direct messaging): an optional second subject for a
  -- notification that isn't campaign-shaped -- e.g. "X sent you a
  -- message" links to /messages/<related_user_id>, not a campaign. Null
  -- for every notification type that predates this (they all link via
  -- campaign_id instead, or don't link anywhere).
  related_user_id TEXT REFERENCES users(id),
  -- Backlog #43 (board reply notifications): a third link target, for a
  -- board_reply notification -- links to /boards/<slug>/<id> once the
  -- thread's own board_slug is looked up at read time (see lib/types.ts's
  -- Notification doc comment). Null for every notification type that
  -- predates this.
  related_thread_id TEXT REFERENCES board_threads(id),
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  PRIMARY KEY (user_id, type)
);

CREATE TABLE IF NOT EXISTS session_log_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_log_campaign ON session_log_entries(campaign_id);

CREATE TABLE IF NOT EXISTS session_log_kudos (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES session_log_entries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (entry_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_session_log_kudos_entry ON session_log_kudos(entry_id);

CREATE TABLE IF NOT EXISTS party_notes (
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id),
  content TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  bio TEXT NOT NULL DEFAULT '',
  preferred_systems TEXT NOT NULL DEFAULT '',
  availability TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  -- Backlog #40: a "new to tabletop" self-flag, echoing the prototype's
  -- "New player friendly" tag from the other side of the table -- lets a
  -- brand-new player signal that on their own profile, distinct from
  -- campaigns.new_player_friendly (a DM's flag on their own campaign).
  new_to_tabletop INTEGER NOT NULL DEFAULT 0,
  -- Backlog #41 phase 1: a player's own in-person/remote/either preference,
  -- symmetric with campaigns.session_format above but a distinct, smaller
  -- enum (see lib/types.ts's SessionFormatPreference doc comment) since a
  -- preference isn't shaped like a table's actual format. Null (unset) is
  -- the default.
  session_format_preference TEXT CHECK (session_format_preference IS NULL OR session_format_preference IN ('in_person','remote','either')),
  -- Backlog #64 (owner-requested, live session): the player-side "types
  -- of games they enjoy most" half of the questionnaire, reusing the
  -- exact same columns/vocabularies as the campaign side above -- see
  -- lib/types.ts's Profile.tone_tags doc comment for the full framing.
  tone_tags TEXT NOT NULL DEFAULT '[]',
  setting_tags TEXT NOT NULL DEFAULT '[]',
  gameplay_focus_preference TEXT NOT NULL DEFAULT '[]',
  structure_preference TEXT CHECK (structure_preference IS NULL OR structure_preference IN ('linear','sandbox','episodic')),
  -- Backlog #74: player-side preferences mirroring campaigns.
  -- rules_strictness/visual_style above.
  rules_strictness_preference TEXT CHECK (rules_strictness_preference IS NULL OR rules_strictness_preference IN ('rules-as-written','rule-of-cool')),
  visual_style_preference TEXT CHECK (visual_style_preference IS NULL OR visual_style_preference IN ('theater-of-mind','maps-and-tokens')),
  danger_level_preference TEXT CHECK (danger_level_preference IS NULL OR danger_level_preference IN ('low-lethality','moderate','high-lethality','deadly-osr')),
  -- Backlog #75 (competitive research vs. StartPlaying.games): a small,
  -- curated, self-declared set of DM credential/specialty badges -- see
  -- lib/types.ts's DM_BADGE_TAGS/Profile.dm_badges doc comments. Same
  -- JSON-in-TEXT-column/parse-on-read shape as tone_tags/setting_tags
  -- above.
  dm_badges TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  campaign_id TEXT REFERENCES campaigns(id),
  name TEXT NOT NULL,
  archetype TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  backstory TEXT NOT NULL DEFAULT '',
  avatar_emoji TEXT NOT NULL DEFAULT '🎲',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired','fallen')),
  epilogue TEXT NOT NULL DEFAULT '',
  portrait_data_url TEXT,
  -- Backlog #56: the full 5e stat block, JSON-encoded (see lib/types.ts's
  -- Sheet5e / lib/sheet5e.ts's validateSheet5e). Null for a character not
  -- carrying one (every non-5e character, plus a 5e-linked one that
  -- hasn't filled theirs in yet).
  sheet_5e TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_characters_user ON characters(user_id);
CREATE INDEX IF NOT EXISTS idx_characters_campaign ON characters(campaign_id);

CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  rater_id TEXT NOT NULL REFERENCES users(id),
  ratee_id TEXT NOT NULL REFERENCES users(id),
  ratee_role TEXT NOT NULL CHECK (ratee_role IN ('dm','player')),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags TEXT NOT NULL DEFAULT '[]',
  -- Backlog #65: an optional free-text review alongside stars/tags.
  -- Additive -- the tag system is unchanged.
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (campaign_id, rater_id, ratee_id)
);

CREATE INDEX IF NOT EXISTS idx_ratings_ratee ON ratings(ratee_id);
CREATE INDEX IF NOT EXISTS idx_ratings_campaign ON ratings(campaign_id);

-- Backlog #28: rating the campaign itself (not just DM/players) -- a
-- separate table from ratings rather than relaxing that table's
-- ratee_id (which REFERENCES users(id)) to sometimes point at a
-- campaigns.id instead. One rating per (campaign, rater), upsertable,
-- same convention as person-to-person ratings. Only a current-or-former
-- approved member may rate (not the DM, not a stranger) -- see
-- lib/campaignRatings.ts.
CREATE TABLE IF NOT EXISTS campaign_ratings (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  rater_id TEXT NOT NULL REFERENCES users(id),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (campaign_id, rater_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_ratings_campaign ON campaign_ratings(campaign_id);

-- Phase 1 of backlog #27 (recurring weekly availability): a user marks
-- which day/time-of-day blocks they're generally free, as a structured
-- complement to profiles.availability's free text. day_of_week is 0=Monday
-- .. 6=Sunday, an app-level display-order index unrelated to
-- Date.prototype.getDay() (which is 0=Sunday) -- deliberately so, since
-- this is a recurring weekly pattern, not tied to any specific date. No
-- timezone is stored; treated as the user's own local week. The
-- search/matching layer that would compare two users' grids is explicitly
-- deferred to a later phase.
-- Backlog #27 phase 1's named-block grid. Superseded by backlog #57's
-- hour-based availability_hours table below -- kept here, unused by any
-- application code going forward, rather than dropped, matching this
-- app's never-drop-a-table-or-column convention (see e.g. the free-text
-- Profile.availability column, kept alongside the structured grid it was
-- eventually joined by). A pre-existing database's own rows here are
-- simply never read again; nothing depends on this table anymore.
CREATE TABLE IF NOT EXISTS availability_slots (
  user_id TEXT NOT NULL REFERENCES users(id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  block TEXT NOT NULL CHECK (block IN ('morning','afternoon','evening','night')),
  PRIMARY KEY (user_id, day_of_week, block)
);

-- Backlog #57: replaces availability_slots' coarse named blocks with a
-- specific clock hour per cell (0-23, the profile owner's own local
-- time -- see the doc comment on AvailabilitySlot in lib/types.ts for
-- the timezone judgment call). Same recurring-weekly-pattern shape and
-- full-replace-on-save semantics as the table it replaces.
CREATE TABLE IF NOT EXISTS availability_hours (
  user_id TEXT NOT NULL REFERENCES users(id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  hour INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
  PRIMARY KEY (user_id, day_of_week, hour)
);

-- Phase 1 of backlog #20 (substitute player workflow): a campaign member
-- posts "looking for a sub" for an upcoming session, and any signed-in
-- user can browse open requests app-wide and volunteer. Explicitly NOT
-- phase 2/3 -- there's no three-way approval state machine and no
-- temporary character-custody/guardrail enforcement yet. A request just
-- tracks open/filled/cancelled, and volunteering just expresses interest;
-- the requester or DM picks a volunteer manually and marks the request
-- filled outside this system for now.
CREATE TABLE IF NOT EXISTS sub_requests (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  requester_id TEXT NOT NULL REFERENCES users(id),
  -- Nullable: a request only enters the phase-2 approval workflow
  -- (owner/DM sign-off, temporary custody) when it names the specific
  -- character that needs a sub. A characterless request (e.g. "need
  -- help running NPCs") stays a phase-1-only request, marked
  -- filled/cancelled directly with no owner or custody to hand off.
  character_id TEXT REFERENCES characters(id),
  note TEXT NOT NULL DEFAULT '',
  -- Backlog #29: nullable ISO-8601 timestamp for the specific session this
  -- sub is needed for, mirroring campaigns.next_session_at -- see
  -- lib/schedule.ts's computeScheduleStatus(), reused as-is here to derive
  -- an upcoming/past-due status for this date too. Null means the
  -- requester didn't give a specific date/time (only the free-text note).
  needed_at TEXT,
  -- Backlog #29: a per-request override of the campaign's own location
  -- field. Null (the common case) means "use the campaign's location" --
  -- most campaigns already have one, and a sub only needs a different
  -- value for something like a one-off at a different table/venue than
  -- usual. Only set when the requester explicitly types an override.
  location TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','filled','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_requests_campaign ON sub_requests(campaign_id);
CREATE INDEX IF NOT EXISTS idx_sub_requests_status ON sub_requests(status);

CREATE TABLE IF NOT EXISTS sub_volunteers (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES sub_requests(id),
  volunteer_id TEXT NOT NULL REFERENCES users(id),
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (request_id, volunteer_id)
);

CREATE INDEX IF NOT EXISTS idx_sub_volunteers_request ON sub_volunteers(request_id);

-- Phase 2 of backlog #20: once a request (that names a character) has
-- volunteers, the requester or DM picks one to move forward as a
-- "placement". A placement needs both the character owner (always the
-- request's own requester, since a request can only name a character
-- the requester owns -- see lib/subRequests.ts) and the campaign's DM to
-- approve before it's "confirmed" and temporary custody transfers (see
-- characters.temp_pilot_user_id below). Per an explicit product decision
-- (2026-09-06), the rest of the active party is notified but is NOT a
-- blocking approval gate -- "the table" is informational only, not a
-- third vote, to keep this state machine bounded. Either approver can
-- decline, which ends the placement (the request stays open for a new
-- placement to be created); the requester/DM can also cancel a pending
-- placement outright (e.g. the volunteer backed out).
CREATE TABLE IF NOT EXISTS sub_placements (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES sub_requests(id),
  volunteer_id TEXT NOT NULL REFERENCES users(id),
  guardrails_note TEXT NOT NULL DEFAULT '',
  owner_approved INTEGER NOT NULL DEFAULT 0,
  dm_approved INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','declined','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_placements_request ON sub_placements(request_id);

-- Backlog #31: 1:1 direct messaging. A "conversation" is not its own
-- entity/row -- it's simply the unique unordered pair of
-- (sender_id, recipient_id) values across a user's messages, computed at
-- query time in lib/messages.ts rather than tracked as a separate table.
-- Any signed-in user may message any other signed-in user (matching this
-- app's existing openness -- campaign browsing, the sub-request pool,
-- etc. have no prerequisite-relationship gate either); see
-- lib/messages.ts for the full reasoning. "read" is from the recipient's
-- perspective only, same shape as notifications.read.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id),
  recipient_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_recipient ON messages(recipient_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);

-- Backlog #32: table group chat -- a group thread per campaign's active
-- party, separate from 1:1 direct messages (backlog #31's own
-- pairwise messages table above) and separate from party_notes (a
-- persistent shared document, not a conversation history). Reuses the
-- same (sender, body, created_at) message shape as #31, scoped to a
-- campaign instead of a user pair. Access is the same hasPrivateAccess
-- boundary already gating party notes/session log (DM + approved
-- active members) -- see lib/campaignMessages.ts. Unlike messages.read
-- (per-recipient, per-message), a group thread's "have I read this"
-- state is naturally per-user-per-thread, not per-message -- see
-- campaign_message_reads below.
CREATE TABLE IF NOT EXISTS campaign_messages (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaign_messages_campaign ON campaign_messages(campaign_id);

-- One row per (campaign, user) tracking when that user last opened the
-- campaign's group chat. Used both to compute a per-user unread count
-- and to decide whether a fresh chat message should fire a notification
-- (see lib/campaignMessages.ts's sendCampaignMessage -- only the first
-- unread message since a user's last visit notifies them, not every
-- message, to avoid the noise a naive per-message fan-out would cause).
CREATE TABLE IF NOT EXISTS campaign_message_reads (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  last_read_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);

-- Backlog #33: DM dashboard basics -- initiative tracker. A per-campaign
-- ordered list of combatant entries the DM adds/reorders/removes during
-- a session. This is session-local *working* state, not a permanent
-- historical record -- like party_notes, it persists as "current state"
-- between requests/sessions until the DM explicitly clears it (there's
-- no automatic reset tied to a session boundary, since this app has no
-- discrete "session" entity to reset against). order_index is
-- maintained by the app itself via explicit move-up/move-down actions,
-- independent of the initiative value on each entry -- the DM decides
-- the actual running order by hand (useful for tie-breaking or
-- reflecting an on-the-fly reorder mid-combat); initiative is just a
-- number recorded on each entry, not an auto-sort key. hp is a free-text
-- field (e.g. "18/24") rather than a bare integer, matching how loosely
-- this app already treats similar "current status" free text elsewhere
-- (e.g. Character.epilogue) -- some tables track temp HP/conditions
-- inline as text rather than a bare number. DM-only access (see
-- lib/initiativeTracker.ts) -- a prep/running tool for the DM's eyes,
-- explicitly NOT shared with players, unlike party notes/session log.
CREATE TABLE IF NOT EXISTS initiative_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  initiative REAL NOT NULL,
  hp TEXT,
  notes TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_initiative_entries_campaign ON initiative_entries(campaign_id);

-- Backlog #33: DM dashboard basics -- NPC quick-notes. A lightweight
-- per-campaign list of NPC name + free-text notes -- the exact
-- name+notes-pair shape the backlog line itself called for, rather than
-- inventing a separate "quick notes" concept on top of it. DM-only
-- access (see lib/npcNotes.ts), same "prep tool, not party-visible"
-- reasoning as initiative_entries above.
CREATE TABLE IF NOT EXISTS npc_notes (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_npc_notes_campaign ON npc_notes(campaign_id);

-- Backlog #34, phase 1: resource vault -- per-campaign uploads (maps,
-- handouts, homebrew notes). Follows the same base64-data:-URL-in-SQLite
-- pattern already established for character portraits (#26), but with a
-- broader allowed file-type set (images, PDF, and plain text -- not just
-- images) and a larger size cap justified in lib/campaignResources.ts.
-- Visible to the campaign's active party -- hasPrivateAccess (DM +
-- approved active members), the same boundary already gating party
-- notes/session log/table chat, since a DM's homebrew prep isn't meant
-- to be public. Phase 2 (a cross-community library browsable by system)
-- is explicitly out of scope here -- see the backlog entry and
-- claude/progress.md for the reasoning.
CREATE TABLE IF NOT EXISTS campaign_resources (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  uploader_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  data_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaign_resources_campaign ON campaign_resources(campaign_id);

-- Backlog #35: session RSVP + reminders. A member's confirm/decline for
-- the campaign's *current* next_session_at value -- there is no session_at
-- column here on purpose. An RSVP has no independent identity of its own
-- once the scheduled date it was answering has changed, so a reschedule
-- clears every row for the campaign (see lib/schedule.ts's updateSchedule)
-- rather than leaving stale answers attached to a date that no longer
-- means anything. One row per (campaign, user); no row = no response yet.
-- Access is the same hasPrivateAccess boundary as party notes/schedule/
-- chat (DM + approved active members) -- see lib/sessionRsvps.ts.
CREATE TABLE IF NOT EXISTS session_rsvps (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  response TEXT NOT NULL CHECK (response IN ('confirmed','declined')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);

-- Backlog #35: tracks which (campaign, user, next_session_at value)
-- combinations have already had a session_reminder notification fired,
-- so the lazy check-on-activity trigger (see lib/sessionReminders.ts)
-- never sends a duplicate for the same scheduled date. Keyed by
-- session_at itself rather than relying on a reset-on-reschedule like
-- session_rsvps above -- a reschedule naturally produces a new
-- session_at value, so old rows for a since-changed date simply stop
-- matching rather than needing to be cleared; they're left in place as
-- a harmless audit trail (dead rows can't cause a duplicate reminder
-- for the *current* date).
CREATE TABLE IF NOT EXISTS session_reminders_sent (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  session_at TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id, session_at)
);

-- Backlog #37: lightweight community discussion boards -- the concrete
-- first slice of backlog #25 (clubs/curated community lists). A fixed,
-- curated set of topic boards (board_slug, constrained by CHECK to the
-- app-level BOARD_TOPICS const in lib/types.ts -- there is no user-created
-- board), not campaign-scoped. Browsing is public; posting requires
-- sign-in (see lib/boards.ts). "Light moderation" for this pass means
-- self-moderation only -- a thread/reply's own author can delete it, with
-- no admin/reporting system yet.
CREATE TABLE IF NOT EXISTS board_threads (
  id TEXT PRIMARY KEY,
  board_slug TEXT NOT NULL CHECK (board_slug IN ('new-player-questions','homebrew-showcase','lfg-advice','local-meetups')),
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_board_threads_board ON board_threads(board_slug);

-- Flat replies -- a reply always belongs to a thread directly, never to
-- another reply (no nesting, matching backlog #37's own "keep it simple"
-- framing).
CREATE TABLE IF NOT EXISTS board_replies (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES board_threads(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_board_replies_thread ON board_replies(thread_id);

-- Backlog #48: lightweight site-admin moderation for discussion boards --
-- the concrete gap backlog #37's own session log entry flagged twice
-- ("no admin/reporting system of any kind"). Any signed-in user may
-- report a thread or reply once each (a second report from the same
-- reporter on the same target is rejected, not upserted -- matching
-- lib/follows.ts's "already following" duplicate-relationship
-- convention rather than sub_requests' volunteer-message-update
-- convention, since a report has no mutable content worth updating).
-- Exactly one of thread_id/reply_id is set per report, never both/
-- neither -- a report always targets one specific post, and a reply's
-- own report is independent of its parent thread's. reporter_id has no
-- UNIQUE constraint on its own; the two partial unique indexes below
-- enforce "once per (reporter, thread)" and "once per (reporter, reply)"
-- separately, since SQLite's CHECK constraint above already guarantees
-- the two are mutually exclusive per row. An admin browses
-- lib/boards.ts's listReportedContent(), sorted by report count.
CREATE TABLE IF NOT EXISTS board_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  thread_id TEXT REFERENCES board_threads(id),
  reply_id TEXT REFERENCES board_replies(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((thread_id IS NOT NULL AND reply_id IS NULL) OR (thread_id IS NULL AND reply_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_board_reports_unique_thread ON board_reports(reporter_id, thread_id) WHERE thread_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_board_reports_unique_reply ON board_reports(reporter_id, reply_id) WHERE reply_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_board_reports_thread ON board_reports(thread_id);
CREATE INDEX IF NOT EXISTS idx_board_reports_reply ON board_reports(reply_id);

-- Backlog #38: opt-in following + a lightweight public activity feed.
-- Judgment call on who can follow whom (the backlog line's own text says
-- "players/DMs you've actually played with"): any signed-in user may
-- follow any other signed-in user, with NO shared-campaign-membership
-- gate enforced -- matching the exact same openness precedent already
-- established for direct messaging (backlog #31, see lib/messages.ts's
-- own doc comment) and for starting a board thread/volunteering for a
-- sub (#37/#20), rather than inventing a new "you must have actually
-- played together" restriction unique to this one relationship. The
-- backlog phrase describes the *expected* use case (you follow people
-- from your own tables), not a hard technical gate this app enforces
-- anywhere else for a comparable relationship -- and a real gate would
-- need to walk shared (including past 'left') campaign membership for
-- privacy benefit that doesn't actually exist here, since everything a
-- followed user's feed events surface is already fully public on their
-- own /players/[id] page regardless of who follows them. See
-- lib/follows.ts and claude/progress.md's dated session log entry for
-- the full reasoning.
CREATE TABLE IF NOT EXISTS follows (
  id TEXT PRIMARY KEY,
  follower_id TEXT NOT NULL REFERENCES users(id),
  followed_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (follower_id, followed_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
CREATE INDEX IF NOT EXISTS idx_follows_followed ON follows(followed_id);

-- Backlog #59: a mutual friend relationship layered on top of the
-- existing one-way follow (#38) and open 1:1 messaging (#31). A single
-- row represents either a pending request (requester_id -> addressee_id,
-- not yet acted on) or an accepted friendship (direction no longer
-- meaningful once accepted, but requester_id/addressee_id are kept as
-- the original request direction rather than normalized/duplicated --
-- lib/friends.ts always queries both directions). The UNIQUE constraint
-- is intentionally directional (requester_id, addressee_id), not on an
-- unordered pair, because lib/friends.ts enforces "at most one row
-- between any two users, in either direction" itself before insert --
-- see its own doc comment for why a DB-level constraint can't express
-- that symmetric rule directly. Declining or cancelling a pending
-- request deletes the row outright (matching lib/follows.ts's
-- unfollow() "just remove the relationship" precedent) rather than
-- keeping a 'declined' status the way memberships does, since a
-- friendship has no equivalent of a campaign's own capacity/history
-- that would make re-requesting later meaningfully different from a
-- first request.
CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id),
  addressee_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (requester_id, addressee_id)
);

CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships(requester_id);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id);

-- The feed itself: a small, explicit event log written at the exact
-- moment a feed-worthy event happens (see lib/feed.ts's recordX
-- functions, called from lib/characters.ts/lib/memberships.ts/
-- lib/campaignRatings.ts), not derived after the fact by scanning
-- mutable rows -- a character's updated_at bumps on every edit, not
-- just a status change, so it can't double as a reliable "this is when
-- the status changed" timestamp the way an immutable per-entry table
-- like session_log_entries can be read directly.
--
-- CRITICAL PRIVACY BOUNDARY, read before adding a new event type here:
-- every event type this table can hold surfaces something that is
-- ALREADY fully public elsewhere in this app today -- a character's
-- existence/status on its owner's public /players/[id] page, or a
-- campaign's accepting_requests/rating aggregate on its own public
-- detail page. Session log entries, party notes, table chat, and DM-
-- only tools (initiative tracker/NPC notes) are deliberately never
-- written here, because those are gated behind hasPrivateAccess()/
-- isDm() (lib/access.ts) and NOT visible to a non-member follower --
-- surfacing them in a feed would leak private campaign content past an
-- author's actual audience just because they have followers, which is
-- a real regression against this app's own tested private-side
-- boundary, not a feature. This table is a browsing *view* over
-- already-public facts, never a new kind of content or a bypass of an
-- existing access check.
CREATE TABLE IF NOT EXISTS feed_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('character_created','character_status_changed','campaign_became_full','campaign_first_rated')),
  campaign_id TEXT REFERENCES campaigns(id),
  character_id TEXT REFERENCES characters(id),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feed_events_actor ON feed_events(actor_id);

-- Backlog #39: attendance-based reliability signal. Deliberately NOT
-- derived from session_rsvps (backlog #35) -- an RSVP is intent to
-- attend the *next* session, not a record that someone actually showed
-- up, and isn't even durable history: every row for a campaign is wiped
-- the moment next_session_at changes (see this file's session_rsvps
-- comment above), so there is no persisted RSVP trail left to mine after
-- the fact anyway. The only durable per-session record this app has is a
-- session_log_entries row, so honest attendance hangs off that instead:
-- the DM optionally marks, per log entry, which of the campaign's
-- currently-active non-DM party members actually showed up. No row for
-- a (entry, user) pair means "not recorded" -- never "recorded absent"
-- -- so an entry the DM never marks attendance for doesn't silently
-- count against anyone. See lib/attendance.ts for the full design and
-- claude/progress.md for the data-honesty reasoning behind this over a
-- "derive it from RSVP data" proxy.
CREATE TABLE IF NOT EXISTS session_log_attendance (
  entry_id TEXT NOT NULL REFERENCES session_log_entries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  attended INTEGER NOT NULL CHECK (attended IN (0,1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_session_log_attendance_entry ON session_log_attendance(entry_id);
CREATE INDEX IF NOT EXISTS idx_session_log_attendance_user ON session_log_attendance(user_id);
`);

// Operational fix (found and fixed 2026-12-20, nightly scheduled build,
// alongside backlog #75): every migration guard below follows the same
// "snapshot PRAGMA table_info once, then conditionally ALTER TABLE" shape
// -- safe for a single process, but Next's own "Collecting page data
// using N workers" build step imports this module concurrently from
// several worker processes sharing the same fresh database file. Each
// worker takes its own "not yet migrated" snapshot before any of them has
// run their ALTER TABLE, then they race to add the same column -- SQLite
// correctly rejects every writer after the first with "duplicate column
// name", which previously crashed the whole build/test run (confirmed via
// a clean-HEAD side-by-side test on 2026-12-20: this reproduces on main
// as of backlog #74, unrelated to any single feature). The column still
// ends up added exactly once either way, so the right fix is to treat
// that specific failure as a no-op rather than restructure every
// migration guard's locking. See ensureSeedAccountId's own matching fix
// below for the same race on the seed-account row.
function safeAddColumn(sql: string): void {
  try {
    db.exec(sql);
  } catch (err) {
    if (err instanceof Error && /duplicate column name/i.test(err.message)) {
      return;
    }
    throw err;
  }
}

// Lightweight migration for databases created before password_hash existed
// (placeholder-auth era). New databases already get the column from the
// CREATE TABLE above, so this is a no-op for them.
const userColumns = db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
if (!userColumns.some((c) => c.name === "password_hash")) {
  safeAddColumn("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''");
}

// Lightweight migration for databases created before site-admin support
// existed (backlog #48). New databases already get this column from the
// CREATE TABLE statement above. Reuses the userColumns snapshot taken
// above (captured before any ALTER TABLE on this table ran, so it
// correctly never contains this column either).
if (!userColumns.some((c) => c.name === "is_admin")) {
  safeAddColumn("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0");
}

// Lightweight migrations for databases created before character legacies
// (status/epilogue) and campaign danger levels existed (backlog #19). New
// databases already get these columns from the CREATE TABLE statements
// above, so this is a no-op for them. SQLite can't add a CHECK constraint
// via ALTER TABLE ADD COLUMN, so these two columns are left unconstrained
// at the schema level for migrated databases — validation still happens in
// lib/characters.ts and lib/campaigns.ts before any write.
const characterColumns = db.prepare("PRAGMA table_info(characters)").all() as { name: string }[];
if (!characterColumns.some((c) => c.name === "status")) {
  safeAddColumn("ALTER TABLE characters ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
}
if (!characterColumns.some((c) => c.name === "epilogue")) {
  safeAddColumn("ALTER TABLE characters ADD COLUMN epilogue TEXT NOT NULL DEFAULT ''");
}
const campaignColumns = db.prepare("PRAGMA table_info(campaigns)").all() as { name: string }[];
if (!campaignColumns.some((c) => c.name === "danger_level")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN danger_level TEXT");
}

// Lightweight migration for databases created before coarse location fields
// existed (backlog #22). New databases already get these from the CREATE
// TABLE statements above.
if (!campaignColumns.some((c) => c.name === "location")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN location TEXT NOT NULL DEFAULT ''");
}
const profileColumns = db.prepare("PRAGMA table_info(profiles)").all() as { name: string }[];
if (!profileColumns.some((c) => c.name === "location")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN location TEXT NOT NULL DEFAULT ''");
}

// Lightweight migration for databases created before character portrait
// uploads existed (backlog #26). New databases already get this column
// from the CREATE TABLE statement above. Nullable — a character with no
// uploaded portrait falls back to its curated avatar_emoji. Reuses the
// characterColumns snapshot taken above (captured before any ALTER TABLE
// in this file runs, so it correctly never contains this column either).
if (!characterColumns.some((c) => c.name === "portrait_data_url")) {
  safeAddColumn("ALTER TABLE characters ADD COLUMN portrait_data_url TEXT");
}

// Lightweight migrations for databases created before the phase-2 sub
// workflow existed (backlog #20 phase 2). New databases already get these
// columns from the CREATE TABLE statements above. temp_pilot_user_id is a
// pure display marker ("currently piloted by X for a session") set when a
// placement is confirmed and cleared by an explicit "end sub" action --
// this app has no session-duration tracking to clear it automatically.
if (!characterColumns.some((c) => c.name === "temp_pilot_user_id")) {
  safeAddColumn("ALTER TABLE characters ADD COLUMN temp_pilot_user_id TEXT");
}

// Lightweight migration for databases created before the 5e character
// sheet existed (backlog #56). New databases already get this column from
// the CREATE TABLE statement above. Nullable JSON text -- see
// lib/types.ts's Sheet5e and lib/characters.ts's rowToCharacter for the
// parse-on-read convention this reuses (matching campaigns.tone_tags/
// ratings.tags's own established pattern).
if (!characterColumns.some((c) => c.name === "sheet_5e")) {
  safeAddColumn("ALTER TABLE characters ADD COLUMN sheet_5e TEXT");
}
const subRequestColumns = db.prepare("PRAGMA table_info(sub_requests)").all() as { name: string }[];
if (!subRequestColumns.some((c) => c.name === "character_id")) {
  safeAddColumn("ALTER TABLE sub_requests ADD COLUMN character_id TEXT");
}

// Lightweight migration for databases created before direct messaging
// existed (backlog #31). New databases already get this column from the
// CREATE TABLE statement above.
const notificationColumns = db.prepare("PRAGMA table_info(notifications)").all() as { name: string }[];
if (!notificationColumns.some((c) => c.name === "related_user_id")) {
  safeAddColumn("ALTER TABLE notifications ADD COLUMN related_user_id TEXT");
}

// Lightweight migrations for databases created before new-player
// onboarding existed (backlog #40). New databases already get these
// columns from the CREATE TABLE statements above.
if (!campaignColumns.some((c) => c.name === "new_player_friendly")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN new_player_friendly INTEGER NOT NULL DEFAULT 0");
}
if (!profileColumns.some((c) => c.name === "new_to_tabletop")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN new_to_tabletop INTEGER NOT NULL DEFAULT 0");
}

// Lightweight migrations for databases created before structural
// in-person/remote/hybrid discovery existed (backlog #41 phase 1). New
// databases already get these columns from the CREATE TABLE statements
// above. SQLite can't add a CHECK constraint via ALTER TABLE ADD COLUMN,
// so these are left unconstrained at the schema level for migrated
// databases -- same caveat as danger_level above; validation still
// happens in lib/campaigns.ts/lib/profiles.ts before any write.
if (!campaignColumns.some((c) => c.name === "session_format")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN session_format TEXT");
}
if (!profileColumns.some((c) => c.name === "session_format_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN session_format_preference TEXT");
}

// Lightweight migrations for databases created before sub requests carried
// a specific date/time and location (backlog #29). New databases already
// get these columns from the CREATE TABLE statement above. Reuses the
// subRequestColumns snapshot taken above (captured before any ALTER TABLE
// on this table ran, so it correctly never contains these columns either).
if (!subRequestColumns.some((c) => c.name === "needed_at")) {
  safeAddColumn("ALTER TABLE sub_requests ADD COLUMN needed_at TEXT");
}
if (!subRequestColumns.some((c) => c.name === "location")) {
  safeAddColumn("ALTER TABLE sub_requests ADD COLUMN location TEXT");
}

// Lightweight migrations for databases created before campaigns carried a
// starting level and tone tags (backlog #30). New databases already get
// these columns from the CREATE TABLE statement above. Reuses the
// campaignColumns snapshot taken above (captured before any ALTER TABLE on
// this table ran, so it correctly never contains these columns either).
if (!campaignColumns.some((c) => c.name === "starting_level")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN starting_level TEXT");
}
if (!campaignColumns.some((c) => c.name === "tone_tags")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN tone_tags TEXT NOT NULL DEFAULT '[]'");
}

// Lightweight migrations for databases created before the two-sided
// campaign/player preferences questionnaire existed (backlog #64,
// owner-requested live session). New databases already get these columns
// from the CREATE TABLE statements above. Reuses the campaignColumns/
// profileColumns snapshots taken above (captured before any ALTER TABLE
// on either table ran, so they correctly never contain these columns
// either). SQLite can't add a CHECK constraint via ALTER TABLE ADD
// COLUMN, so the two enum columns (structure/structure_preference/
// danger_level_preference) are left unconstrained at the schema level for
// migrated databases -- same caveat as danger_level/session_format
// above; validation still happens in lib/campaigns.ts/lib/profiles.ts
// before any write.
if (!campaignColumns.some((c) => c.name === "setting_tags")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN setting_tags TEXT NOT NULL DEFAULT '[]'");
}
if (!campaignColumns.some((c) => c.name === "gameplay_focus")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN gameplay_focus TEXT NOT NULL DEFAULT '[]'");
}
if (!campaignColumns.some((c) => c.name === "structure")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN structure TEXT");
}

// Lightweight migration for databases created before campaign-duplication
// lineage tracking existed (backlog #67, competitive research vs.
// StartPlaying.games). New databases already get this column from the
// CREATE TABLE statement above. Reuses the campaignColumns snapshot taken
// above. No REFERENCES constraint on the migrated column, matching how
// sub_requests.character_id/notifications.related_thread_id were migrated
// above -- SQLite's ALTER TABLE ADD COLUMN doesn't support adding a new FK
// constraint on an existing table.
if (!campaignColumns.some((c) => c.name === "duplicated_from_id")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN duplicated_from_id TEXT");
}
// Backlog #68: admin-curated home-page spotlight. New databases already
// get this column from the CREATE TABLE statement above; reuses the same
// campaignColumns snapshot.
if (!campaignColumns.some((c) => c.name === "spotlighted_at")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN spotlighted_at TEXT");
}
// Backlog #69: DM-declared content warnings and safety-tool frameworks.
// New databases already get these columns from the CREATE TABLE statement
// above; reuses the same campaignColumns snapshot.
if (!campaignColumns.some((c) => c.name === "content_warning_tags")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN content_warning_tags TEXT NOT NULL DEFAULT '[]'");
}
if (!campaignColumns.some((c) => c.name === "safety_tool_tags")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN safety_tool_tags TEXT NOT NULL DEFAULT '[]'");
}
// Backlog #70 (competitive research vs. StartPlaying.games): optional
// weekly/biweekly cadence paired with next_session_at. New databases
// already get this column from the CREATE TABLE statement above; reuses
// the same campaignColumns snapshot.
if (!campaignColumns.some((c) => c.name === "recurrence")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN recurrence TEXT");
}
// Backlog #72 (competitive research vs. StartPlaying.games): which
// platforms/tools a table uses. New databases already get this column
// from the CREATE TABLE statement above; reuses the same campaignColumns
// snapshot taken before any ALTER TABLE on this table ran.
if (!campaignColumns.some((c) => c.name === "platform_tags")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN platform_tags TEXT NOT NULL DEFAULT '[]'");
}
if (!profileColumns.some((c) => c.name === "tone_tags")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN tone_tags TEXT NOT NULL DEFAULT '[]'");
}
if (!profileColumns.some((c) => c.name === "setting_tags")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN setting_tags TEXT NOT NULL DEFAULT '[]'");
}
if (!profileColumns.some((c) => c.name === "gameplay_focus_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN gameplay_focus_preference TEXT NOT NULL DEFAULT '[]'");
}
if (!profileColumns.some((c) => c.name === "structure_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN structure_preference TEXT");
}
if (!profileColumns.some((c) => c.name === "danger_level_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN danger_level_preference TEXT");
}

// Lightweight migrations for databases created before the game-style axis
// existed (backlog #74, competitive research vs. StartPlaying.games). New
// databases already get these columns from the CREATE TABLE statements
// above. Reuses the campaignColumns/profileColumns snapshots taken
// above. SQLite can't add a CHECK constraint via ALTER TABLE ADD COLUMN,
// so these are left unconstrained at the schema level for migrated
// databases -- same caveat as structure/danger_level above; validation
// still happens in lib/campaigns.ts/lib/profiles.ts before any write.
if (!campaignColumns.some((c) => c.name === "rules_strictness")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN rules_strictness TEXT");
}
if (!campaignColumns.some((c) => c.name === "visual_style")) {
  safeAddColumn("ALTER TABLE campaigns ADD COLUMN visual_style TEXT");
}
if (!profileColumns.some((c) => c.name === "rules_strictness_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN rules_strictness_preference TEXT");
}
if (!profileColumns.some((c) => c.name === "visual_style_preference")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN visual_style_preference TEXT");
}

// Lightweight migration for databases created before DM credential/
// specialty badges existed (backlog #75, competitive research vs.
// StartPlaying.games). New databases already get this column from the
// CREATE TABLE statement above. Reuses the profileColumns snapshot
// taken above.
if (!profileColumns.some((c) => c.name === "dm_badges")) {
  safeAddColumn("ALTER TABLE profiles ADD COLUMN dm_badges TEXT NOT NULL DEFAULT '[]'");
}

// Lightweight migration for databases created before board reply
// notifications existed (backlog #43). New databases already get this
// column from the CREATE TABLE statement above. Reuses the
// notificationColumns snapshot taken above (captured before any ALTER
// TABLE on this table ran, so it correctly never contains this column
// either). No REFERENCES constraint on the migrated column, matching how
// related_user_id was migrated above -- SQLite's ALTER TABLE ADD COLUMN
// doesn't support adding a new FK constraint on an existing table.
if (!notificationColumns.some((c) => c.name === "related_thread_id")) {
  safeAddColumn("ALTER TABLE notifications ADD COLUMN related_thread_id TEXT");
}

// Lightweight migration for databases created before written free-text
// reviews existed (backlog #65, competitive research vs.
// StartPlaying.games). New databases already get this column from the
// CREATE TABLE statement above.
const ratingColumns = db.prepare("PRAGMA table_info(ratings)").all() as { name: string }[];
if (!ratingColumns.some((c) => c.name === "comment")) {
  safeAddColumn("ALTER TABLE ratings ADD COLUMN comment TEXT NOT NULL DEFAULT ''");
}

// Backlog #58 (owner-requested): seed a handful of starter threads on
// each of the four community boards (#37) so a first-time visitor finds
// something useful from day one, rather than four empty boards. "Author
// the seed content under a clearly-labeled site/staff account (not
// impersonating a real user)" per the backlog's own text -- but the
// backlog #48 admin account only exists when ADMIN_EMAIL is configured
// and someone actually signs up with it, which is true in few if any
// environments (including this sandbox), so seeding can't depend on it
// actually existing. Instead this creates its own dedicated system
// account (a real users row, clearly labeled "Session Zero Team", with a
// reserved email nobody can sign up with) purely to attribute this
// content to -- not tied to is_admin/ADMIN_EMAIL at all. The real owner
// can still remove/edit any of this content once they *are* a site admin
// themselves, via backlog #48's own "a site admin may delete any thread"
// moderation backstop (lib/boards.ts's requireAuthorOrAdmin) -- nobody
// needs to know this account's password to moderate its posts.
const SEED_ACCOUNT_EMAIL = "team@sessionzero.internal";
const SEED_ACCOUNT_DISPLAY_NAME = "Session Zero Team";

/** Returns the seed account's user id, creating the account first if this
 * is the first time this database has been initialized. The stored
 * password_hash is a real bcrypt hash of a random, never-recorded value
 * (not an empty string or placeholder) specifically so a normal sign-in
 * attempt against this email safely fails a password comparison instead
 * of risking bcrypt choking on a malformed hash -- nobody is ever meant
 * to sign in as this account. */
function ensureSeedAccountId(): string {
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(SEED_ACCOUNT_EMAIL) as
    | { id: string }
    | undefined;
  if (existing) return existing.id;

  const id = uuidv4();
  // Operational fix (2026-12-20, alongside backlog #75 -- see
  // safeAddColumn's own doc comment above for the full concurrency
  // story): under concurrent worker initialization, another process can
  // win the race and insert this same seed account between our SELECT
  // above and this INSERT, which a plain INSERT would surface as a
  // UNIQUE-constraint crash. INSERT OR IGNORE makes that race harmless --
  // whichever process gets there first wins, and every loser's insert is
  // silently skipped rather than erroring.
  db.prepare(
    `INSERT OR IGNORE INTO users (id, display_name, email, password_hash, is_admin, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    SEED_ACCOUNT_DISPLAY_NAME,
    SEED_ACCOUNT_EMAIL,
    bcrypt.hashSync(uuidv4() + uuidv4(), 10),
    new Date().toISOString()
  );
  // Re-select rather than trusting the id minted above: if another
  // process won the race, our own insert was a no-op and the real seed
  // account has a different id.
  const row = db.prepare("SELECT id FROM users WHERE email = ?").get(SEED_ACCOUNT_EMAIL) as
    | { id: string }
    | undefined;
  return row!.id;
}

// One starter thread's worth of seed content per curated board topic
// (BOARD_TOPICS in lib/types.ts), written as genuinely useful posts a
// real staff account might actually write -- not lorem-ipsum
// placeholders. Two per board, matching the backlog's own "a handful"
// framing. Deliberately just threads, no seeded replies: a handful of
// replies all coming from this same single system account would read as
// the account talking to itself, which undercuts the "not impersonating
// a real user" instruction more than it helps -- real community replies
// are what those threads are there to invite.
const SEED_THREADS: { board_slug: string; title: string; body: string }[] = [
  {
    board_slug: "new-player-questions",
    title: "New to tabletop RPGs? Start here",
    body: `Welcome! A few things that help on your first night: you don't need your own dice or a character sheet memorized -- most tables have spares, and your GM will walk you through character creation or hand you a pre-made. Bring a notebook if you like taking notes, and don't be afraid to ask "wait, what does that mean?" mid-session; everyone at the table was new once.

You'll also see the phrase "session zero" around here a lot -- it's a conversation before the campaign actually starts, where the table agrees on tone, scheduling, and any lines/veils (things nobody wants to see come up in play). It's also where this app gets its name, since matching people up for that first real conversation is the whole point.`,
  },
  {
    board_slug: "new-player-questions",
    title: "What actually happens at a first session?",
    body: `Every table runs it a little differently, but a typical first session looks like: quick introductions (in and out of character), the GM recapping the setting/premise, and then either character creation together or diving straight into play if characters were made ahead of time. It's normal for the first session to feel a little slow while everyone finds their footing -- that's not a sign anything's wrong. If a rule comes up that nobody's sure about, most tables just make a reasonable call in the moment and look it up later rather than stopping to read the rulebook at the table.`,
  },
  {
    board_slug: "homebrew-showcase",
    title: "Welcome -- share your homebrew here",
    body: `This board is for house rules, homebrew classes/subclasses, settings, and one-shots you've built for your own table. A couple of norms that keep this useful: mention which base system your homebrew modifies or extends (a house rule only makes sense in context), and keep feedback constructive -- someone posting a first draft of a subclass is looking for playtesting notes, not a takedown. Looking for a group to actually playtest something? The looking-for-group-advice board or the main campaign listings are a better fit than this one.`,
  },
  {
    board_slug: "homebrew-showcase",
    title: "Example: a simple house rule for critical fumbles",
    body: `Sharing this as an example of the kind of post that fits here. Instead of a punishing fumble table on a natural 1, we just let the GM introduce one minor, story-appropriate complication -- your torch gutters out, a nearby ally has to duck your swing, your bowstring needs re-tensioning next turn. Nothing that costs an action or damages your gear outright. It keeps a nat 1 feeling notable without turning one unlucky roll into three lost turns. Table's been using it for about a dozen sessions and nobody's complained about "gotcha" fumbles since.`,
  },
  {
    board_slug: "lfg-advice",
    title: "Writing a campaign pitch that actually fills a table",
    body: `A few things that seem to consistently help a listing get real interest: name the system and be upfront about session format (in-person, remote, or hybrid) right at the top, give a one-line tone pitch ("low-magic political intrigue," not just "fantasy"), and say what kind of players you're hoping to find (new to the system is fine, but say so explicitly if that's what you want). Long, meandering pitches tend to get skimmed past -- a tight paragraph beats three.`,
  },
  {
    board_slug: "lfg-advice",
    title: "What to do when a group falls through",
    body: `It happens to basically everyone eventually, and it's not a reflection on you as a GM or player. If you just need someone to fill in for one session rather than rebuild the whole table, the sub-request pool is worth checking before you do anything more drastic. Otherwise: it's fine to re-post the same pitch again, maybe tightened up based on what didn't land last time, and it's fine to browse open campaigns yourself instead of always being the one recruiting.`,
  },
  {
    board_slug: "local-meetups",
    title: "Finding (or starting) a local game store meetup",
    body: `Most local game stores are happy to tell you if they already host an open table night, even if it's not advertised anywhere online -- it's worth just asking next time you're in one. If nothing exists nearby, a single well-posted thread here (or a flyer at the store, if they allow it) is often enough to get one started; you don't need a fully-formed group before you post, just a place and a rough day/time to rally around.`,
  },
  {
    board_slug: "local-meetups",
    title: "Posting an in-person game? A few tips for a good listing",
    body: `For safety and comfort, it's generally better to name a neighborhood or venue type (a game store, a library room, a specific cafe) rather than a home address until you've actually met someone -- public first sessions are a reasonable default for a group of strangers. Mentioning accessibility (stairs, parking, noise level) and whether the table is beginner-friendly both save everyone a round of back-and-forth messages later.`,
  },
];

// Idempotent: only seeds once, the first time this account doesn't yet
// exist with any authored threads -- so restarting the server never
// re-seeds content a site admin has since edited or deleted on purpose.
// Exported so __tests__/unit/boardSeed.test.ts can call it directly and
// verify its content; not invoked automatically under NODE_ENV=test (see
// the guard below the definition) so it doesn't add unexpected extra
// threads/users to every other test file's own isolated database and
// throw off their own thread-count assertions (e.g. boards.test.ts's
// pagination tests, which assume the boards they use start empty).
export function seedBoardContent(): void {
  const authorId = ensureSeedAccountId();
  const alreadySeeded = db
    .prepare("SELECT COUNT(*) as count FROM board_threads WHERE author_id = ?")
    .get(authorId) as { count: number };
  if (alreadySeeded.count > 0) return;

  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO board_threads (id, board_slug, author_id, title, body, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const thread of SEED_THREADS) {
    insert.run(uuidv4(), thread.board_slug, authorId, thread.title, thread.body, now, now);
  }
}

if (process.env.NODE_ENV !== "test") {
  seedBoardContent();
}

export default db;
