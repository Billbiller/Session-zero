import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCampaign, updateCampaign, approvedHeadcount } from "@/lib/campaigns";
import { hasPrivateAccess } from "@/lib/access";
import { getCurrentUser } from "@/lib/currentUser";
import { getUserById } from "@/lib/auth";
import { requireUser, errorResponse } from "@/lib/apiHelpers";
import db from "@/lib/db";
import {
  CAMPAIGN_SETTING_TAGS,
  CAMPAIGN_STRUCTURES,
  CAMPAIGN_TONE_TAGS,
  CONTENT_WARNING_TAGS,
  DANGER_LEVELS,
  GAMEPLAY_PILLARS,
  PLATFORM_TAGS,
  RULES_STRICTNESS_LEVELS,
  SAFETY_TOOL_TAGS,
  SESSION_FORMATS,
  VISUAL_STYLES,
  type Membership,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const campaign = getCampaign(id);
  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }
  const viewer = await getCurrentUser();
  const dm = getUserById(campaign.dm_id);
  const isDm = viewer?.id === campaign.dm_id;
  const membership = viewer
    ? (db
        .prepare(
          `SELECT * FROM memberships WHERE campaign_id = ? AND user_id = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(id, viewer.id) as Membership | undefined) ?? null
    : null;
  const access = hasPrivateAccess(viewer?.id ?? null, id);

  return NextResponse.json({
    campaign,
    dm: dm ? { id: dm.id, display_name: dm.display_name } : null,
    isDm,
    viewerMembershipStatus: membership?.status ?? null,
    hasPrivateAccess: access,
    approvedHeadcount: approvedHeadcount(id),
  });
}

const updateSchema = z.object({
  title: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  system: z.string().trim().min(1).optional(),
  capacity: z.number().int().min(1).optional(),
  // undefined = leave unchanged; null = clear; a recognized level = set it.
  dangerLevel: z.enum(DANGER_LEVELS).nullable().optional(),
  location: z.string().trim().max(200).optional(),
  newPlayerFriendly: z.boolean().optional(),
  // undefined = leave unchanged; null = clear; a recognized format = set it.
  sessionFormat: z.enum(SESSION_FORMATS).nullable().optional(),
  // undefined = leave unchanged; null/empty string = clear; free text = set it.
  startingLevel: z.string().trim().max(100).nullable().optional(),
  // undefined = leave unchanged; a provided array replaces the whole list.
  toneTags: z.array(z.enum(CAMPAIGN_TONE_TAGS)).max(5).optional(),
  settingTags: z.array(z.enum(CAMPAIGN_SETTING_TAGS)).max(3).optional(),
  // Empty array = clear the ranking back to unset; a full 3-item
  // permutation = set it -- validateGameplayFocus enforces "empty or
  // full" server-side.
  gameplayFocus: z.array(z.enum(GAMEPLAY_PILLARS)).max(3).optional(),
  // undefined = leave unchanged; null = clear; a recognized structure = set it.
  structure: z.enum(CAMPAIGN_STRUCTURES).nullable().optional(),
  // undefined = leave unchanged; null = clear; a recognized value = set it.
  rulesStrictness: z.enum(RULES_STRICTNESS_LEVELS).nullable().optional(),
  visualStyle: z.enum(VISUAL_STYLES).nullable().optional(),
  // undefined = leave unchanged; a provided array replaces the whole list.
  contentWarningTags: z.array(z.enum(CONTENT_WARNING_TAGS)).max(CONTENT_WARNING_TAGS.length).optional(),
  safetyToolTags: z.array(z.enum(SAFETY_TOOL_TAGS)).max(SAFETY_TOOL_TAGS.length).optional(),
  platformTags: z.array(z.enum(PLATFORM_TAGS)).max(PLATFORM_TAGS.length).optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;

  const json = await request.json().catch(() => null);
  const parsed = updateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 }
    );
  }
  try {
    const campaign = updateCampaign(id, auth.user.id, parsed.data);
    return NextResponse.json({ campaign });
  } catch (err) {
    return errorResponse(err);
  }
}
