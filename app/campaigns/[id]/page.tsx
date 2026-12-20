import { notFound } from "next/navigation";
import Link from "next/link";
import { getCampaign, approvedHeadcount, listRelatedCampaigns } from "@/lib/campaigns";
import { getCurrentUser } from "@/lib/currentUser";
import { getUserById } from "@/lib/auth";
import { hasPrivateAccess, isSiteAdmin } from "@/lib/access";
import { listRequests } from "@/lib/memberships";
import { getNotes } from "@/lib/partyNotes";
import { listEntriesWithKudos } from "@/lib/sessionLog";
import { computeScheduleStatus } from "@/lib/schedule";
import { checkAndFireSessionReminder } from "@/lib/sessionReminders";
import { listCharactersForCampaign, getCampaignChronicle } from "@/lib/characters";
import { getUnreadCampaignMessageCount } from "@/lib/campaignMessages";
import db from "@/lib/db";
import {
  CAMPAIGN_SETTING_TAG_LABELS,
  CAMPAIGN_STRUCTURE_LABELS,
  CAMPAIGN_TONE_TAG_LABELS,
  CONTENT_WARNING_TAG_LABELS,
  DANGER_LEVEL_LABELS,
  GAMEPLAY_PILLAR_LABELS,
  PLATFORM_TAG_LABELS,
  RULES_STRICTNESS_LABELS,
  SAFETY_TOOL_TAG_LABELS,
  SESSION_FORMAT_LABELS,
  VISUAL_STYLE_LABELS,
  type Membership,
  type User,
} from "@/lib/types";

import DmControls from "@/components/DmControls";
import JoinLeaveControls from "@/components/JoinLeaveControls";
import RequestsPanel from "@/components/RequestsPanel";
import RosterPanel from "@/components/RosterPanel";
import RelatedCampaignsPanel from "@/components/RelatedCampaignsPanel";
import SpotlightToggle from "@/components/SpotlightToggle";
import ScheduleForm from "@/components/ScheduleForm";
import UpcomingSessionsPreview from "@/components/UpcomingSessionsPreview";
import PartyCompositionPreview from "@/components/PartyCompositionPreview";
import PartyNotesPanel from "@/components/PartyNotesPanel";
import CampaignChatPanel from "@/components/CampaignChatPanel";
import SessionRsvpPanel from "@/components/SessionRsvpPanel";
import ResourceVaultPanel from "@/components/ResourceVaultPanel";
import InitiativeTrackerPanel from "@/components/InitiativeTrackerPanel";
import NpcNotesPanel from "@/components/NpcNotesPanel";
import SessionLogPanel from "@/components/SessionLogPanel";
import CharacterSummary from "@/components/CharacterSummary";
import RatingsPanel from "@/components/RatingsPanel";
import CampaignRatingPanel from "@/components/CampaignRatingPanel";
import Section from "@/components/Section";
import SubRequestPanel from "@/components/SubRequestPanel";

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const campaign = getCampaign(id);
  if (!campaign) notFound();

  const viewer = await getCurrentUser();
  const dm = getUserById(campaign.dm_id);
  const isDm = viewer?.id === campaign.dm_id;
  // Backlog #68: site admins get a home-page spotlight toggle below.
  const viewerIsAdmin = viewer ? isSiteAdmin(viewer.id) : false;
  const access = hasPrivateAccess(viewer?.id ?? null, id);
  const headcount = approvedHeadcount(id);

  const membership = viewer
    ? ((db
        .prepare(
          `SELECT * FROM memberships WHERE campaign_id = ? AND user_id = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(id, viewer.id) as Membership | undefined) ?? null)
    : null;

  const approvedMembers = (
    db
      .prepare(
        `SELECT users.* FROM memberships
         JOIN users ON users.id = memberships.user_id
         WHERE memberships.campaign_id = ? AND memberships.status = 'approved'
         ORDER BY memberships.created_at ASC`
      )
      .all(id) as User[]
  );
  const campaignCharacters = listCharactersForCampaign(id);
  // Backlog #67: sibling/original campaigns from the same duplication
  // lineage (backlog #47), if any -- see RelatedCampaignsPanel's own doc
  // comment for why this is public rather than gated by hasPrivateAccess.
  const relatedCampaigns = listRelatedCampaigns(id);
  const chronicle = getCampaignChronicle(id);

  // Backlog #35: lazy reminder trigger #2 -- the campaign's own detail
  // page is exactly the "real user activity" this app's no-worker
  // reminder design piggybacks on (see checkAndFireSessionReminder's doc
  // comment). Scoped to just this campaign + this viewer; the broader
  // sweep across every campaign the user has access to lives on
  // GET /api/notifications instead.
  if (viewer && access) {
    checkAndFireSessionReminder(id, viewer.id);
  }

  // Backlog #45: a one-time server-side snapshot of this viewer's unread
  // table-chat count for *this* campaign, taken before CampaignChatPanel's
  // own client-side GET runs (that GET immediately marks the thread read --
  // see lib/campaignMessages.ts's markCampaignChatRead -- so a client-side
  // "unread" badge here could never stay accurate). Shown as a simple
  // "N new" next to the panel's own heading; see CampaignChatPanel.
  const chatUnreadCount = viewer && access ? getUnreadCampaignMessageCount(id, viewer.id) : 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">
          {campaign.title}
          {campaign.cancelled && (
            <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-sm font-normal text-red-700 dark:bg-red-900 dark:text-red-200">
              Cancelled
            </span>
          )}
        </h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          {campaign.system} &middot; DM:{" "}
          {dm ? (
            <Link href={`/players/${dm.id}`} className="underline">
              {dm.display_name}
            </Link>
          ) : (
            "Unknown"
          )}{" "}
          &middot; {headcount}/{campaign.capacity} players
          {campaign.location && <> &middot; {campaign.location}</>}
          {campaign.starting_level && (
            <>
              {" "}
              &middot; Starting level:{" "}
              <span className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20">
                {campaign.starting_level}
              </span>
            </>
          )}
          {campaign.session_format && (
            <>
              {" "}
              &middot;{" "}
              <span className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20">
                {SESSION_FORMAT_LABELS[campaign.session_format]}
              </span>
            </>
          )}
          {campaign.danger_level && (
            <>
              {" "}
              &middot;{" "}
              <span
                className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20"
                title="A heads-up from the DM, not a scoreboard."
              >
                {DANGER_LEVEL_LABELS[campaign.danger_level]}
              </span>
            </>
          )}
          {!!campaign.new_player_friendly && (
            <>
              {" "}
              &middot;{" "}
              <span
                className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20"
                title="The DM has flagged this table as welcoming to someone new to tabletop gaming."
              >
                New-player friendly
              </span>
            </>
          )}
          {campaign.tone_tags.map((tag) => (
            <span
              key={tag}
              className="ml-2 inline-block rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20"
            >
              {CAMPAIGN_TONE_TAG_LABELS[tag]}
            </span>
          ))}
          {campaign.setting_tags.map((tag) => (
            <span
              key={tag}
              className="ml-2 inline-block rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20"
            >
              {CAMPAIGN_SETTING_TAG_LABELS[tag]}
            </span>
          ))}
          {campaign.structure && (
            <>
              {" "}
              &middot;{" "}
              <span className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20">
                {CAMPAIGN_STRUCTURE_LABELS[campaign.structure]}
              </span>
            </>
          )}
          {campaign.rules_strictness && (
            <>
              {" "}
              &middot;{" "}
              <span className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20">
                {RULES_STRICTNESS_LABELS[campaign.rules_strictness]}
              </span>
            </>
          )}
          {campaign.visual_style && (
            <>
              {" "}
              &middot;{" "}
              <span className="rounded-full border border-black/20 px-2 py-0.5 text-xs dark:border-white/20">
                {VISUAL_STYLE_LABELS[campaign.visual_style]}
              </span>
            </>
          )}
        </p>
        {campaign.gameplay_focus.length > 0 && (
          <p className="mt-1 text-xs text-black/60 dark:text-white/60">
            Focus: {campaign.gameplay_focus.map((p) => GAMEPLAY_PILLAR_LABELS[p]).join(" > ")}
          </p>
        )}
        {/* Backlog #72: same "own short line, not folded into the tag
            pill list above" shape as the content-warnings/safety-tools
            lines below -- shown whenever the DM has declared at least
            one platform/tool, regardless of session_format (an
            in-person table can still note it uses a VTT for maps). */}
        {campaign.platform_tags.length > 0 && (
          <p className="mt-2 text-xs">
            <span className="font-medium">Platforms / tools used:</span>{" "}
            {campaign.platform_tags.map((tag) => PLATFORM_TAG_LABELS[tag]).join(", ")}
          </p>
        )}
        {/* Backlog #69: kept visually separate from the mood/style pill
            line above -- these are safety disclosures a prospective
            player should be able to spot at a glance, not just another
            style tag mixed into a long inline list. */}
        {campaign.content_warning_tags.length > 0 && (
          <p className="mt-2 text-xs">
            <span className="font-medium">Content warnings:</span>{" "}
            {campaign.content_warning_tags
              .map((tag) => CONTENT_WARNING_TAG_LABELS[tag])
              .join(", ")}
          </p>
        )}
        {campaign.safety_tool_tags.length > 0 && (
          <p className="mt-1 text-xs">
            <span className="font-medium">Safety tools used:</span>{" "}
            {campaign.safety_tool_tags.map((tag) => SAFETY_TOOL_TAG_LABELS[tag]).join(", ")}
          </p>
        )}
        {campaign.description && <p className="mt-2 text-sm">{campaign.description}</p>}
      </div>

      {/* Backlog #70: deliberately public, outside the hasPrivateAccess
          gate below -- a prospective (not-yet-approved) viewer is exactly
          who this is for. */}
      <UpcomingSessionsPreview
        nextSessionAt={campaign.next_session_at}
        recurrence={campaign.recurrence}
      />

      {/* Backlog #71: same "deliberately public, outside hasPrivateAccess"
          shape as UpcomingSessionsPreview above -- shown only while the
          campaign is genuinely open to a prospective joiner (accepting
          requests and not cancelled, mirroring SpotlightToggle's own
          "eligible" condition below); PartyCompositionPreview itself
          renders nothing when there's no active linked character with a
          usable archetype to show. */}
      {!campaign.cancelled && !!campaign.accepting_requests && (
        <PartyCompositionPreview characters={campaignCharacters} />
      )}

      <CampaignRatingPanel campaignId={id} />

      <JoinLeaveControls
        campaignId={id}
        signedIn={!!viewer}
        isDm={isDm}
        membershipStatus={membership?.status ?? null}
        acceptingRequests={!!campaign.accepting_requests}
        cancelled={!!campaign.cancelled}
      />

      {isDm && <DmControls campaign={campaign} />}

      {viewerIsAdmin && (
        <SpotlightToggle
          campaignId={id}
          spotlighted={!!campaign.spotlighted_at}
          eligible={!campaign.cancelled && !!campaign.accepting_requests}
        />
      )}

      {isDm && (
        <>
          <InitiativeTrackerPanel campaignId={id} />
          <NpcNotesPanel campaignId={id} />
        </>
      )}

      {isDm && (
        <RequestsPanel
          campaignId={id}
          requests={
            listRequests(id, "pending").map((m) => ({
              ...m,
              user: getUserById(m.user_id),
            })) as (Membership & { user: { display_name: string } | null })[]
          }
        />
      )}

      <RosterPanel dm={dm} members={approvedMembers} />

      <RelatedCampaignsPanel related={relatedCampaigns} />

      <Section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">Characters at this table</h2>
          {access && (
            <Link href="/profile" className="text-sm underline">
              Manage your characters
            </Link>
          )}
        </div>
        {chronicle.total > 0 && (
          <p className="mb-2 text-xs text-black/60 dark:text-white/60">
            Chronicle: {chronicle.total} character{chronicle.total === 1 ? "" : "s"} passed through
            {chronicle.active > 0 && ` · ${chronicle.active} still adventuring`}
            {chronicle.retired > 0 && ` · ${chronicle.retired} retired`}
            {chronicle.fallen > 0 && ` · ${chronicle.fallen} fallen`}
          </p>
        )}
        <ul className="flex flex-col gap-3 text-sm">
          {campaignCharacters.map((c) => {
            const pilot = c.temp_pilot_user_id ? getUserById(c.temp_pilot_user_id) : null;
            return (
              <li key={c.id} className="border-t border-black/10 pt-3 first:border-t-0 first:pt-0 dark:border-white/10">
                <CharacterSummary
                  character={c}
                  pilotName={pilot?.display_name ?? null}
                  canEndSub={isDm || c.user_id === viewer?.id}
                />
              </li>
            );
          })}
          {campaignCharacters.length === 0 && (
            <li className="text-black/60 dark:text-white/60">
              No characters linked to this campaign yet.
            </li>
          )}
        </ul>
      </Section>

      <RatingsPanel campaignId={id} signedIn={!!viewer} />

      <SubRequestPanel
        campaignId={id}
        viewerId={viewer?.id ?? null}
        isDm={isDm}
        canPost={access}
        myCharacters={
          viewer
            ? campaignCharacters
                .filter((c) => c.user_id === viewer.id)
                .map((c) => ({ id: c.id, name: c.name }))
            : []
        }
        campaignLocation={campaign.location}
      />

      {access && (
        <>
          <ScheduleForm
            campaignId={id}
            isDm={isDm}
            nextSessionAt={campaign.next_session_at}
            recurrence={campaign.recurrence}
            status={computeScheduleStatus(campaign.next_session_at)}
          />
          {campaign.next_session_at && <SessionRsvpPanel campaignId={id} viewerId={viewer?.id ?? null} />}
          <CampaignChatPanel campaignId={id} viewerId={viewer?.id ?? null} initialUnreadCount={chatUnreadCount} />
          <ResourceVaultPanel campaignId={id} viewerId={viewer?.id ?? null} isDm={isDm} />
          <PartyNotesPanel campaignId={id} initialContent={getNotes(id).content} />
          <SessionLogPanel
            campaignId={id}
            isDm={isDm}
            entries={listEntriesWithKudos(id, viewer?.id ?? null)}
            viewerId={viewer?.id ?? null}
            partyMembers={approvedMembers.map((m) => ({ id: m.id, display_name: m.display_name }))}
          />
        </>
      )}
    </div>
  );
}
