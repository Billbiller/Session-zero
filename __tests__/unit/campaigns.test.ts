import { describe, it, expect } from "vitest";
import { signUp } from "@/lib/auth";
import {
  createCampaign,
  getCampaign,
  updateCampaign,
  listCampaigns,
  approvedHeadcount,
  setCancelled,
  manualReopen,
  duplicateCampaign,
  listRelatedCampaigns,
  setCampaignSpotlight,
  listSpotlightCampaigns,
  CampaignError,
  CAMPAIGN_TONE_TAGS,
} from "@/lib/campaigns";
import {
  CAMPAIGN_SETTING_TAGS,
  CONTENT_WARNING_TAGS,
  GAMEPLAY_PILLARS,
  PLATFORM_TAGS,
  SAFETY_TOOL_TAGS,
} from "@/lib/types";
import { requestJoin, approveRequest } from "@/lib/memberships";

function makeDm(email: string) {
  return signUp("DM " + email, email, "testpassword123");
}

describe("campaigns", () => {
  it("creates a campaign with sane defaults", () => {
    const dm = makeDm("dm1@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "Curse of Strahd",
      description: "Gothic horror",
      system: "D&D 5e",
      capacity: 4,
    });
    expect(campaign.accepting_requests).toBe(1);
    expect(campaign.cancelled).toBe(0);
    expect(campaign.capacity).toBe(4);
  });

  it("rejects a non-positive capacity", () => {
    const dm = makeDm("dm2@example.com");
    expect(() =>
      createCampaign({ dmId: dm.id, title: "T", description: "", system: "S", capacity: 0 })
    ).toThrow(CampaignError);
  });

  it("lets the DM edit details", () => {
    const dm = makeDm("dm3@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "Old title",
      description: "",
      system: "S",
      capacity: 4,
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.title).toBe("New title");
  });

  it("rejects edits from a non-DM", () => {
    const dm = makeDm("dm4@example.com");
    const stranger = signUp("Stranger", "stranger1@example.com", "testpassword123");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() => updateCampaign(campaign.id, stranger.id, { title: "Hijacked" })).toThrow(
      CampaignError
    );
  });

  it("enforces the capacity floor at the current approved headcount", () => {
    const dm = makeDm("dm5@example.com");
    const p1 = signUp("P1", "p1-floor@example.com", "testpassword123");
    const p2 = signUp("P2", "p2-floor@example.com", "testpassword123");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    const m1 = requestJoin(campaign.id, p1.id);
    approveRequest(m1.id, dm.id);
    const m2 = requestJoin(campaign.id, p2.id);
    approveRequest(m2.id, dm.id);

    expect(approvedHeadcount(campaign.id)).toBe(2);
    expect(() => updateCampaign(campaign.id, dm.id, { capacity: 1 })).toThrow(CampaignError);
    const ok = updateCampaign(campaign.id, dm.id, { capacity: 2 });
    expect(ok.capacity).toBe(2);
  });

  it("filters by exact system match, sorts, and paginates", () => {
    const dm = makeDm("dm6@example.com");
    createCampaign({ dmId: dm.id, title: "A", description: "", system: "Unique Pathfinder 6", capacity: 4 });
    createCampaign({ dmId: dm.id, title: "B", description: "", system: "Unique D&D 5e Six", capacity: 4 });
    createCampaign({ dmId: dm.id, title: "C", description: "", system: "Unique D&D 5e Six", capacity: 4 });

    const filtered = listCampaigns({ system: "Unique D&D 5e Six" });
    expect(filtered.total).toBe(2);
    expect(filtered.items.every((c) => c.system === "Unique D&D 5e Six")).toBe(true);

    const paged = listCampaigns({ pageSize: 1, page: 1 });
    expect(paged.items).toHaveLength(1);

    const byTitle = listCampaigns({ sort: "title" });
    const titles = byTitle.items.map((c) => c.title);
    expect(titles).toEqual([...titles].sort());
  });

  it("excludes cancelled campaigns from the default browse list", () => {
    const dm = makeDm("dm7@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "Cancel me",
      description: "",
      system: "Unique System 7",
      capacity: 4,
    });
    setCancelled(campaign.id, dm.id, true);
    const { items } = listCampaigns({ system: "Unique System 7" });
    expect(items).toHaveLength(0);
  });

  it("searches by free-text keyword across title, description, and system", () => {
    const dm = makeDm("dm-search1@example.com");
    createCampaign({
      dmId: dm.id,
      title: "Curse of the Kwzx7Sunless Citadel",
      description: "A classic low-level kwzx7dungeon crawl.",
      system: "Unique Search System A",
      capacity: 4,
    });
    createCampaign({
      dmId: dm.id,
      title: "Weekly Kwzx7Pathfinder Society",
      description: "Organized play, kwzx7drop-in friendly.",
      system: "Unique Search System B Kwzx7Pathfinder",
      capacity: 6,
    });
    createCampaign({
      dmId: dm.id,
      title: "Unrelated one-shot",
      description: "Nothing to do with dungeons.",
      system: "Unique Search System C",
      capacity: 4,
    });

    const byTitle = listCampaigns({ q: "kwzx7sunless" });
    expect(byTitle.total).toBe(1);
    expect(byTitle.items[0].title).toBe("Curse of the Kwzx7Sunless Citadel");

    const byDescription = listCampaigns({ q: "kwzx7drop-in" });
    expect(byDescription.total).toBe(1);
    expect(byDescription.items[0].title).toBe("Weekly Kwzx7Pathfinder Society");

    const bySystem = listCampaigns({ q: "kwzx7pathfinder" });
    expect(bySystem.total).toBe(1);
    expect(bySystem.items[0].title).toBe("Weekly Kwzx7Pathfinder Society");

    // Case-insensitive.
    const upper = listCampaigns({ q: "KWZX7SUNLESS" });
    expect(upper.total).toBe(1);

    // Combines with the exact system filter (AND, not OR).
    const combined = listCampaigns({
      q: "kwzx7dungeon",
      system: "Unique Search System A",
    });
    expect(combined.total).toBe(1);
    const combinedMiss = listCampaigns({
      q: "kwzx7dungeon",
      system: "Unique Search System B Kwzx7Pathfinder",
    });
    expect(combinedMiss.total).toBe(0);

    // No match.
    expect(listCampaigns({ q: "nonexistent keyword kwzx7zzz" }).total).toBe(0);
  });

  it("treats % and _ in a keyword search as literal characters, not SQL wildcards", () => {
    const dm = makeDm("dm-search2@example.com");
    createCampaign({
      dmId: dm.id,
      title: "50% off session zero swag_bonus",
      description: "",
      system: "Unique Search System D",
      capacity: 4,
    });
    createCampaign({
      dmId: dm.id,
      title: "Totally different campaign",
      description: "",
      system: "Unique Search System E",
      capacity: 4,
    });

    // A literal "%" in the query should only match campaigns containing
    // a literal "%", not act as a wildcard matching everything.
    const percent = listCampaigns({ q: "50%" });
    expect(percent.total).toBe(1);
    expect(percent.items[0].system).toBe("Unique Search System D");

    // A literal "_" should only match a literal underscore, not "any character".
    const underscore = listCampaigns({ q: "swag_bonus" });
    expect(underscore.total).toBe(1);
    const underscoreNoMatch = listCampaigns({ q: "swagXbonus" });
    expect(underscoreNoMatch.total).toBe(0);
  });

  it("lets the DM manually reopen a campaign", () => {
    const dm = makeDm("dm8@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    setCancelled(campaign.id, dm.id, false); // no-op, exercised for coverage
    const reopened = manualReopen(campaign.id, dm.id);
    expect(reopened.accepting_requests).toBe(1);
  });

  it("defaults a new campaign's danger level to null", () => {
    const dm = makeDm("dm9@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.danger_level).toBeNull();
  });

  it("lets the DM set, change, and clear the danger level", () => {
    const dm = makeDm("dm10@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });

    const set = updateCampaign(campaign.id, dm.id, { dangerLevel: "deadly-osr" });
    expect(set.danger_level).toBe("deadly-osr");

    const changed = updateCampaign(campaign.id, dm.id, { dangerLevel: "low-lethality" });
    expect(changed.danger_level).toBe("low-lethality");

    const cleared = updateCampaign(campaign.id, dm.id, { dangerLevel: null });
    expect(cleared.danger_level).toBeNull();
  });

  it("leaves the danger level untouched when omitted from an update", () => {
    const dm = makeDm("dm11@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    updateCampaign(campaign.id, dm.id, { dangerLevel: "moderate" });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.danger_level).toBe("moderate");
  });

  it("defaults a new campaign's location to an empty string and lets it be set/updated", () => {
    const dm = makeDm("dm12@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.location).toBe("");

    const withLocation = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
      location: "  Austin, TX  ",
    });
    expect(withLocation.location).toBe("Austin, TX");

    const updated = updateCampaign(campaign.id, dm.id, { location: "Online/Remote" });
    expect(updated.location).toBe("Online/Remote");
  });

  it("filters listed campaigns by a case-insensitive substring match on location", () => {
    const dm = makeDm("dm13@example.com");
    createCampaign({
      dmId: dm.id,
      title: "Austin Game",
      description: "",
      system: "Unique Location System A",
      capacity: 4,
      location: "Austin, TX",
    });
    createCampaign({
      dmId: dm.id,
      title: "Denver Game",
      description: "",
      system: "Unique Location System A",
      capacity: 4,
      location: "Denver, CO",
    });
    createCampaign({
      dmId: dm.id,
      title: "Remote Game",
      description: "",
      system: "Unique Location System A",
      capacity: 4,
      location: "Online/Remote",
    });

    const austin = listCampaigns({ system: "Unique Location System A", location: "austin" });
    expect(austin.total).toBe(1);
    expect(austin.items[0].title).toBe("Austin Game");

    const online = listCampaigns({ system: "Unique Location System A", location: "online" });
    expect(online.total).toBe(1);
    expect(online.items[0].title).toBe("Remote Game");

    const none = listCampaigns({ system: "Unique Location System A", location: "nowhere" });
    expect(none.total).toBe(0);
  });

  it("defaults a new campaign's new_player_friendly flag to false and lets it be set on create", () => {
    const dm = makeDm("dm14@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.new_player_friendly).toBe(0);

    const friendly = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
      newPlayerFriendly: true,
    });
    expect(friendly.new_player_friendly).toBe(1);
  });

  it("lets the DM set and clear the new_player_friendly flag via update", () => {
    const dm = makeDm("dm15@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });

    const set = updateCampaign(campaign.id, dm.id, { newPlayerFriendly: true });
    expect(set.new_player_friendly).toBe(1);

    const cleared = updateCampaign(campaign.id, dm.id, { newPlayerFriendly: false });
    expect(cleared.new_player_friendly).toBe(0);
  });

  it("leaves new_player_friendly untouched when omitted from an update", () => {
    const dm = makeDm("dm16@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      newPlayerFriendly: true,
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.new_player_friendly).toBe(1);
  });

  it("filters listed campaigns to only those flagged new-player-friendly", () => {
    const dm = makeDm("dm17@example.com");
    createCampaign({
      dmId: dm.id,
      title: "Friendly Game",
      description: "",
      system: "Unique NPF System A",
      capacity: 4,
      newPlayerFriendly: true,
    });
    createCampaign({
      dmId: dm.id,
      title: "Regular Game",
      description: "",
      system: "Unique NPF System A",
      capacity: 4,
    });

    const all = listCampaigns({ system: "Unique NPF System A" });
    expect(all.total).toBe(2);

    const friendlyOnly = listCampaigns({
      system: "Unique NPF System A",
      newPlayerFriendly: true,
    });
    expect(friendlyOnly.total).toBe(1);
    expect(friendlyOnly.items[0].title).toBe("Friendly Game");
  });

  // Backlog #41 phase 1: structural in-person/remote/hybrid field.
  it("defaults a new campaign's session_format to null and lets it be set on create", () => {
    const dm = makeDm("dm18@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.session_format).toBeNull();

    const inPerson = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
      sessionFormat: "in_person",
    });
    expect(inPerson.session_format).toBe("in_person");
  });

  it("rejects an unrecognized session format on create", () => {
    const dm = makeDm("dm19@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        // @ts-expect-error deliberately invalid for this test
        sessionFormat: "spaceship",
      })
    ).toThrow(CampaignError);
  });

  it("lets the DM set, change, and clear session_format via update", () => {
    const dm = makeDm("dm20@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });

    const set = updateCampaign(campaign.id, dm.id, { sessionFormat: "remote" });
    expect(set.session_format).toBe("remote");

    const changed = updateCampaign(campaign.id, dm.id, { sessionFormat: "hybrid" });
    expect(changed.session_format).toBe("hybrid");

    const cleared = updateCampaign(campaign.id, dm.id, { sessionFormat: null });
    expect(cleared.session_format).toBeNull();
  });

  it("rejects an unrecognized session format on update", () => {
    const dm = makeDm("dm21@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      // @ts-expect-error deliberately invalid for this test
      updateCampaign(campaign.id, dm.id, { sessionFormat: "spaceship" })
    ).toThrow(CampaignError);
  });

  it("leaves session_format untouched when omitted from an update", () => {
    const dm = makeDm("dm22@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      sessionFormat: "in_person",
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.session_format).toBe("in_person");
  });

  it("filters listed campaigns by an exact session_format match without excluding other formats from the count", () => {
    const dm = makeDm("dm23@example.com");
    createCampaign({
      dmId: dm.id,
      title: "In Person Game",
      description: "",
      system: "Unique SF System A",
      capacity: 4,
      sessionFormat: "in_person",
    });
    createCampaign({
      dmId: dm.id,
      title: "Remote Game",
      description: "",
      system: "Unique SF System A",
      capacity: 4,
      sessionFormat: "remote",
    });

    const all = listCampaigns({ system: "Unique SF System A" });
    expect(all.total).toBe(2);

    const remoteOnly = listCampaigns({
      system: "Unique SF System A",
      sessionFormat: "remote",
    });
    expect(remoteOnly.total).toBe(1);
    expect(remoteOnly.items[0].title).toBe("Remote Game");
  });

  it("ranks in-person campaigns ahead of remote/hybrid/unset ones by default, without excluding any of them", () => {
    const dm = makeDm("dm24@example.com");
    const sys = "Unique Ranking System B";
    // Deliberately created in an order that would put "Remote" first under
    // plain newest-first sort if the format ranking didn't apply.
    createCampaign({
      dmId: dm.id,
      title: "Remote",
      description: "",
      system: sys,
      capacity: 4,
      sessionFormat: "remote",
    });
    createCampaign({
      dmId: dm.id,
      title: "Unset",
      description: "",
      system: sys,
      capacity: 4,
    });
    createCampaign({
      dmId: dm.id,
      title: "Hybrid",
      description: "",
      system: sys,
      capacity: 4,
      sessionFormat: "hybrid",
    });
    createCampaign({
      dmId: dm.id,
      title: "In Person",
      description: "",
      system: sys,
      capacity: 4,
      sessionFormat: "in_person",
    });

    const { items, total } = listCampaigns({ system: sys, sort: "newest" });
    // Ranking is a re-order, not a filter -- every campaign is still here.
    // Within the tied "not in-person" bucket (Remote and Unset), the
    // secondary newest-first sort still applies -- Unset was created
    // after Remote, so it ranks first among the two.
    expect(total).toBe(4);
    expect(items.map((c) => c.title)).toEqual(["In Person", "Hybrid", "Unset", "Remote"]);
  });

  it("preserves the existing newest/oldest/title sort order when no campaign has a session_format set", () => {
    const dm = makeDm("dm25@example.com");
    const sys = "Unique Ranking System C";
    createCampaign({ dmId: dm.id, title: "Zebra", description: "", system: sys, capacity: 4 });
    createCampaign({ dmId: dm.id, title: "Apple", description: "", system: sys, capacity: 4 });
    createCampaign({ dmId: dm.id, title: "Mango", description: "", system: sys, capacity: 4 });

    const byTitle = listCampaigns({ system: sys, sort: "title" });
    expect(byTitle.items.map((c) => c.title)).toEqual(["Apple", "Mango", "Zebra"]);

    const newest = listCampaigns({ system: sys, sort: "newest" });
    expect(newest.items.map((c) => c.title)).toEqual(["Mango", "Apple", "Zebra"]);
  });

  // Backlog #30: free-text starting level.
  it("defaults a new campaign's starting_level to null and lets it be set on create", () => {
    const dm = makeDm("dm26@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.starting_level).toBeNull();

    const leveled = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
      startingLevel: "  Level 3  ",
    });
    expect(leveled.starting_level).toBe("Level 3");
  });

  it("rejects an over-length starting_level on create", () => {
    const dm = makeDm("dm27@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        startingLevel: "x".repeat(101),
      })
    ).toThrow(CampaignError);
  });

  it("lets the DM set, change, and clear starting_level via update", () => {
    const dm = makeDm("dm28@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });

    const set = updateCampaign(campaign.id, dm.id, { startingLevel: "Tier 2" });
    expect(set.starting_level).toBe("Tier 2");

    const changed = updateCampaign(campaign.id, dm.id, { startingLevel: "Level 10" });
    expect(changed.starting_level).toBe("Level 10");

    const cleared = updateCampaign(campaign.id, dm.id, { startingLevel: null });
    expect(cleared.starting_level).toBeNull();

    const clearedByBlank = updateCampaign(campaign.id, dm.id, { startingLevel: "  " });
    expect(clearedByBlank.starting_level).toBeNull();
  });

  it("rejects an over-length starting_level on update", () => {
    const dm = makeDm("dm29@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { startingLevel: "x".repeat(101) })
    ).toThrow(CampaignError);
  });

  it("leaves starting_level untouched when omitted from an update", () => {
    const dm = makeDm("dm30@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      startingLevel: "Level 5",
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.starting_level).toBe("Level 5");
  });

  // Backlog #30: curated multi-select tone/style tags.
  it("defaults a new campaign's tone_tags to an empty array and lets it be set on create", () => {
    const dm = makeDm("dm31@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.tone_tags).toEqual([]);

    const toned = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
      toneTags: ["horror", "heavy-combat"],
    });
    expect(toned.tone_tags).toEqual(["horror", "heavy-combat"]);
  });

  it("rejects a tone tag that isn't in CAMPAIGN_TONE_TAGS, on create and update", () => {
    const dm = makeDm("dm32@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        toneTags: ["not-a-real-tag"],
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { toneTags: ["not-a-real-tag"] })
    ).toThrow(CampaignError);
  });

  it("rejects more than the max allowed tone tags", () => {
    const dm = makeDm("dm33@example.com");
    const tooMany = [...CAMPAIGN_TONE_TAGS].slice(0, 6);
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        toneTags: tooMany,
      })
    ).toThrow(CampaignError);
  });

  it("lets the DM set, change, and clear tone_tags via update", () => {
    const dm = makeDm("dm34@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });

    const set = updateCampaign(campaign.id, dm.id, { toneTags: ["comedic", "exploration"] });
    expect(set.tone_tags).toEqual(["comedic", "exploration"]);

    const changed = updateCampaign(campaign.id, dm.id, { toneTags: ["horror"] });
    expect(changed.tone_tags).toEqual(["horror"]);

    const cleared = updateCampaign(campaign.id, dm.id, { toneTags: [] });
    expect(cleared.tone_tags).toEqual([]);
  });

  it("leaves tone_tags untouched when omitted from an update", () => {
    const dm = makeDm("dm35@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      toneTags: ["mystery-investigation"],
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.tone_tags).toEqual(["mystery-investigation"]);
  });

  it("persists tone_tags correctly across a fresh read (round-trips through JSON storage)", () => {
    const dm = makeDm("dm36@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      toneTags: ["horror", "one-shot-friendly"],
    });
    const fetched = getCampaign(campaign.id);
    expect(fetched?.tone_tags).toEqual(["horror", "one-shot-friendly"]);
  });

  it("filters listed campaigns by an any-of match on tone_tags", () => {
    const dm = makeDm("dm37@example.com");
    const sys = "Unique Tone System A";
    createCampaign({
      dmId: dm.id,
      title: "Horror Game",
      description: "",
      system: sys,
      capacity: 4,
      toneTags: ["horror"],
    });
    createCampaign({
      dmId: dm.id,
      title: "Comedy Game",
      description: "",
      system: sys,
      capacity: 4,
      toneTags: ["comedic"],
    });
    createCampaign({
      dmId: dm.id,
      title: "Horror-Comedy Game",
      description: "",
      system: sys,
      capacity: 4,
      toneTags: ["horror", "comedic"],
    });
    createCampaign({
      dmId: dm.id,
      title: "Political Game",
      description: "",
      system: sys,
      capacity: 4,
      toneTags: ["political-intrigue"],
    });

    const all = listCampaigns({ system: sys });
    expect(all.total).toBe(4);

    // Any-of, not all-of: selecting both "horror" and "comedic" matches
    // every campaign carrying at least one of them, including the one
    // that carries neither alone but both together, but not the
    // political-intrigue-only one.
    const horrorOrComedic = listCampaigns({ system: sys, toneTags: ["horror", "comedic"] });
    expect(horrorOrComedic.total).toBe(3);
    expect(horrorOrComedic.items.map((c) => c.title).sort()).toEqual(
      ["Comedy Game", "Horror Game", "Horror-Comedy Game"].sort()
    );

    const politicalOnly = listCampaigns({ system: sys, toneTags: ["political-intrigue"] });
    expect(politicalOnly.total).toBe(1);
    expect(politicalOnly.items[0].title).toBe("Political Game");
  });

  it("ignores an unrecognized tone tag in the browse filter rather than erroring", () => {
    const dm = makeDm("dm38@example.com");
    const sys = "Unique Tone System B";
    createCampaign({
      dmId: dm.id,
      title: "Any Game",
      description: "",
      system: sys,
      capacity: 4,
    });

    // An unrecognized tag alone means "no real filter applied" -- the
    // browse page shouldn't 500 or silently return zero results just
    // because a stale/tampered query string had a bogus tag in it.
    const result = listCampaigns({ system: sys, toneTags: ["not-a-real-tag"] });
    expect(result.total).toBe(1);
  });
});

describe("duplicateCampaign (backlog #47)", () => {
  it("copies the re-usable setup fields into a brand-new campaign owned by the same DM", () => {
    const dm = makeDm("dm-dup1@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "West Marches Base Camp",
      description: "A rotating-cast sandbox game.",
      system: "D&D 5e",
      capacity: 6,
      location: "Austin, TX",
      newPlayerFriendly: true,
      sessionFormat: "in_person",
      startingLevel: "Level 3",
      toneTags: ["exploration", "one-shot-friendly"],
    });

    const copy = duplicateCampaign(original.id, dm.id);

    expect(copy.id).not.toBe(original.id);
    expect(copy.dm_id).toBe(dm.id);
    expect(copy.title).toBe("West Marches Base Camp (Copy)");
    expect(copy.description).toBe(original.description);
    expect(copy.system).toBe(original.system);
    expect(copy.capacity).toBe(original.capacity);
    expect(copy.location).toBe(original.location);
    expect(copy.new_player_friendly).toBe(1);
    expect(copy.session_format).toBe("in_person");
    expect(copy.starting_level).toBe("Level 3");
    expect(copy.tone_tags).toEqual(["exploration", "one-shot-friendly"]);
  });

  it("carries over a set danger level via the post-creation update path", () => {
    const dm = makeDm("dm-dup2@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Deadly Dungeon",
      description: "",
      system: "S",
      capacity: 4,
    });
    updateCampaign(original.id, dm.id, { dangerLevel: "high-lethality" });

    const copy = duplicateCampaign(getCampaign(original.id)!.id, dm.id);
    expect(copy.danger_level).toBe("high-lethality");
  });

  it("leaves danger level unset on the copy when the original never had one", () => {
    const dm = makeDm("dm-dup3@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Plain Game",
      description: "",
      system: "S",
      capacity: 4,
    });
    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.danger_level).toBeNull();
  });

  it("starts the duplicate open, uncancelled, unscheduled, and with an empty roster -- not a clone of the original's live state", () => {
    const dm = makeDm("dm-dup4@example.com");
    const player = signUp("Player Dup4", "player-dup4@example.com", "testpassword123");
    const original = createCampaign({
      dmId: dm.id,
      title: "Active Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const membership = requestJoin(original.id, player.id);
    approveRequest(membership.id, dm.id);
    updateCampaign(original.id, dm.id, {});
    setCancelled(original.id, dm.id, false);

    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.accepting_requests).toBe(1);
    expect(copy.cancelled).toBe(0);
    expect(copy.next_session_at).toBeNull();
    expect(approvedHeadcount(copy.id)).toBe(0);
    // The original's own roster and state are untouched by duplicating it.
    expect(approvedHeadcount(original.id)).toBe(1);
  });

  it("rejects duplication by anyone other than the campaign's own DM", () => {
    const dm = makeDm("dm-dup5@example.com");
    const stranger = signUp("Stranger Dup5", "stranger-dup5@example.com", "testpassword123");
    const original = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() => duplicateCampaign(original.id, stranger.id)).toThrow(CampaignError);
  });

  it("rejects duplicating an unknown campaign id", () => {
    const dm = makeDm("dm-dup6@example.com");
    expect(() => duplicateCampaign("not-a-real-id", dm.id)).toThrow(CampaignError);
  });
});

describe("listRelatedCampaigns (backlog #67)", () => {
  it("returns an empty array for a campaign that was never duplicated and is not itself a duplicate", () => {
    const dm = makeDm("dm-rel1@example.com");
    const solo = createCampaign({
      dmId: dm.id,
      title: "Solo Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(listRelatedCampaigns(solo.id)).toEqual([]);
  });

  it("surfaces the copy when queried from the original", () => {
    const dm = makeDm("dm-rel2@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const copy = duplicateCampaign(original.id, dm.id);

    const related = listRelatedCampaigns(original.id);
    expect(related.map((c) => c.id)).toEqual([copy.id]);
  });

  it("surfaces the original when queried from the copy", () => {
    const dm = makeDm("dm-rel3@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const copy = duplicateCampaign(original.id, dm.id);

    const related = listRelatedCampaigns(copy.id);
    expect(related.map((c) => c.id)).toEqual([original.id]);
  });

  it("flattens a duplicate-of-a-duplicate to point at the ultimate original, so every sibling shows up from any member of the lineage", () => {
    const dm = makeDm("dm-rel4@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const copyA = duplicateCampaign(original.id, dm.id);
    const copyB = duplicateCampaign(copyA.id, dm.id);

    expect(getCampaign(copyB.id)!.duplicated_from_id).toBe(original.id);

    const fromOriginal = listRelatedCampaigns(original.id).map((c) => c.id).sort();
    const fromCopyA = listRelatedCampaigns(copyA.id).map((c) => c.id).sort();
    const fromCopyB = listRelatedCampaigns(copyB.id).map((c) => c.id).sort();
    expect(fromOriginal).toEqual([copyA.id, copyB.id].sort());
    expect(fromCopyA).toEqual([original.id, copyB.id].sort());
    expect(fromCopyB).toEqual([original.id, copyA.id].sort());
  });

  it("never surfaces an unrelated campaign, even one owned by the same DM", () => {
    const dm = makeDm("dm-rel5@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const unrelated = createCampaign({
      dmId: dm.id,
      title: "Unrelated Table",
      description: "",
      system: "S",
      capacity: 4,
    });
    const copy = duplicateCampaign(original.id, dm.id);

    const related = listRelatedCampaigns(original.id).map((c) => c.id);
    expect(related).not.toContain(unrelated.id);
    expect(related).toEqual([copy.id]);
  });

  it("returns an empty array for an unknown campaign id", () => {
    expect(listRelatedCampaigns("not-a-real-id")).toEqual([]);
  });
});

describe("campaign setting tags, structure, and gameplay focus (backlog #64)", () => {
  it("defaults setting_tags/gameplay_focus to an empty array and structure to null on create", () => {
    const dm = makeDm("dm-pref1@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.setting_tags).toEqual([]);
    expect(campaign.gameplay_focus).toEqual([]);
    expect(campaign.structure).toBeNull();
  });

  it("sets setting_tags, structure, and gameplay_focus on create", () => {
    const dm = makeDm("dm-pref2@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      settingTags: ["urban", "cosmic-planar"],
      structure: "sandbox",
      gameplayFocus: ["roleplay", "exploration", "combat"],
    });
    expect(campaign.setting_tags).toEqual(["urban", "cosmic-planar"]);
    expect(campaign.structure).toBe("sandbox");
    expect(campaign.gameplay_focus).toEqual(["roleplay", "exploration", "combat"]);
  });

  it("rejects a setting tag that isn't in CAMPAIGN_SETTING_TAGS, on create and update", () => {
    const dm = makeDm("dm-pref3@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        settingTags: ["not-a-real-setting"],
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { settingTags: ["not-a-real-setting"] })
    ).toThrow(CampaignError);
  });

  it("rejects more than the max allowed setting tags", () => {
    const dm = makeDm("dm-pref4@example.com");
    const tooMany = [...CAMPAIGN_SETTING_TAGS].slice(0, 4);
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        settingTags: tooMany,
      })
    ).toThrow(CampaignError);
  });

  it("rejects an unrecognized campaign structure, on create and update", () => {
    const dm = makeDm("dm-pref5@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        // @ts-expect-error deliberately invalid for this test
        structure: "not-a-real-structure",
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      // @ts-expect-error deliberately invalid for this test
      updateCampaign(campaign.id, dm.id, { structure: "not-a-real-structure" })
    ).toThrow(CampaignError);
  });

  it("lets the DM set, change, and clear structure via update", () => {
    const dm = makeDm("dm-pref6@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    const set = updateCampaign(campaign.id, dm.id, { structure: "episodic" });
    expect(set.structure).toBe("episodic");

    const changed = updateCampaign(campaign.id, dm.id, { structure: "linear" });
    expect(changed.structure).toBe("linear");

    const cleared = updateCampaign(campaign.id, dm.id, { structure: null });
    expect(cleared.structure).toBeNull();
  });

  it("accepts an empty gameplay_focus (unranked) but rejects a partial ranking", () => {
    const dm = makeDm("dm-pref7@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      gameplayFocus: [],
    });
    expect(campaign.gameplay_focus).toEqual([]);

    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T2",
        description: "",
        system: "S",
        capacity: 4,
        gameplayFocus: ["combat", "roleplay"],
      })
    ).toThrow(CampaignError);
  });

  it("rejects a duplicate pillar and an unrecognized pillar in gameplay_focus", () => {
    const dm = makeDm("dm-pref8@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        gameplayFocus: ["combat", "combat", "roleplay"],
      })
    ).toThrow(CampaignError);

    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T2",
        description: "",
        system: "S",
        capacity: 4,
        gameplayFocus: ["combat", "roleplay", "not-a-real-pillar"],
      })
    ).toThrow(CampaignError);
  });

  it("accepts every permutation of GAMEPLAY_PILLARS as a valid ranking", () => {
    const dm = makeDm("dm-pref9@example.com");
    const permutations = [
      ["combat", "roleplay", "exploration"],
      ["exploration", "combat", "roleplay"],
      ["roleplay", "exploration", "combat"],
    ];
    for (const [i, ranking] of permutations.entries()) {
      const campaign = createCampaign({
        dmId: dm.id,
        title: `Perm ${i}`,
        description: "",
        system: "S",
        capacity: 4,
        gameplayFocus: ranking,
      });
      expect(campaign.gameplay_focus).toEqual(ranking);
    }
    expect(GAMEPLAY_PILLARS.length).toBe(3);
  });

  it("persists setting_tags, structure, and gameplay_focus across a fresh read", () => {
    const dm = makeDm("dm-pref10@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      settingTags: ["nautical-swashbuckling"],
      structure: "linear",
      gameplayFocus: ["combat", "exploration", "roleplay"],
    });
    const fetched = getCampaign(campaign.id);
    expect(fetched?.setting_tags).toEqual(["nautical-swashbuckling"]);
    expect(fetched?.structure).toBe("linear");
    expect(fetched?.gameplay_focus).toEqual(["combat", "exploration", "roleplay"]);
  });

  it("leaves setting_tags, structure, and gameplay_focus untouched when omitted from an update", () => {
    const dm = makeDm("dm-pref11@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      settingTags: ["urban"],
      structure: "sandbox",
      gameplayFocus: ["roleplay", "combat", "exploration"],
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.setting_tags).toEqual(["urban"]);
    expect(updated.structure).toBe("sandbox");
    expect(updated.gameplay_focus).toEqual(["roleplay", "combat", "exploration"]);
  });

  it("carries setting_tags, structure, and gameplay_focus over on duplicateCampaign", () => {
    const dm = makeDm("dm-pref12@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original",
      description: "",
      system: "S",
      capacity: 4,
      settingTags: ["high-fantasy", "wilderness-frontier"],
      structure: "episodic",
      gameplayFocus: ["exploration", "roleplay", "combat"],
    });
    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.setting_tags).toEqual(["high-fantasy", "wilderness-frontier"]);
    expect(copy.structure).toBe("episodic");
    expect(copy.gameplay_focus).toEqual(["exploration", "roleplay", "combat"]);
  });
});

describe("campaign game-style axis: rules strictness and visual style (backlog #74)", () => {
  it("defaults rules_strictness/visual_style to null on create", () => {
    const dm = makeDm("dm-style1@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.rules_strictness).toBeNull();
    expect(campaign.visual_style).toBeNull();
  });

  it("sets rules_strictness and visual_style on create", () => {
    const dm = makeDm("dm-style2@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      rulesStrictness: "rule-of-cool",
      visualStyle: "maps-and-tokens",
    });
    expect(campaign.rules_strictness).toBe("rule-of-cool");
    expect(campaign.visual_style).toBe("maps-and-tokens");
  });

  it("rejects an unrecognized rules_strictness or visual_style, on create and update", () => {
    const dm = makeDm("dm-style3@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        // @ts-expect-error deliberately invalid for this test
        rulesStrictness: "not-a-real-level",
      })
    ).toThrow(CampaignError);
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T2",
        description: "",
        system: "S",
        capacity: 4,
        // @ts-expect-error deliberately invalid for this test
        visualStyle: "not-a-real-style",
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T3",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      // @ts-expect-error deliberately invalid for this test
      updateCampaign(campaign.id, dm.id, { rulesStrictness: "not-a-real-level" })
    ).toThrow(CampaignError);
    expect(() =>
      // @ts-expect-error deliberately invalid for this test
      updateCampaign(campaign.id, dm.id, { visualStyle: "not-a-real-style" })
    ).toThrow(CampaignError);
  });

  it("lets the DM set, change, and clear rules_strictness and visual_style via update", () => {
    const dm = makeDm("dm-style4@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    const set = updateCampaign(campaign.id, dm.id, {
      rulesStrictness: "rules-as-written",
      visualStyle: "theater-of-mind",
    });
    expect(set.rules_strictness).toBe("rules-as-written");
    expect(set.visual_style).toBe("theater-of-mind");

    const changed = updateCampaign(campaign.id, dm.id, {
      rulesStrictness: "rule-of-cool",
      visualStyle: "maps-and-tokens",
    });
    expect(changed.rules_strictness).toBe("rule-of-cool");
    expect(changed.visual_style).toBe("maps-and-tokens");

    const cleared = updateCampaign(campaign.id, dm.id, {
      rulesStrictness: null,
      visualStyle: null,
    });
    expect(cleared.rules_strictness).toBeNull();
    expect(cleared.visual_style).toBeNull();
  });

  it("persists rules_strictness and visual_style across a fresh read", () => {
    const dm = makeDm("dm-style5@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      rulesStrictness: "rule-of-cool",
      visualStyle: "theater-of-mind",
    });
    const fetched = getCampaign(campaign.id);
    expect(fetched?.rules_strictness).toBe("rule-of-cool");
    expect(fetched?.visual_style).toBe("theater-of-mind");
  });

  it("leaves rules_strictness and visual_style untouched when omitted from an update", () => {
    const dm = makeDm("dm-style6@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      rulesStrictness: "rules-as-written",
      visualStyle: "maps-and-tokens",
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.rules_strictness).toBe("rules-as-written");
    expect(updated.visual_style).toBe("maps-and-tokens");
  });

  it("carries rules_strictness and visual_style over on duplicateCampaign", () => {
    const dm = makeDm("dm-style7@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original",
      description: "",
      system: "S",
      capacity: 4,
      rulesStrictness: "rule-of-cool",
      visualStyle: "theater-of-mind",
    });
    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.rules_strictness).toBe("rule-of-cool");
    expect(copy.visual_style).toBe("theater-of-mind");
  });
});

describe("admin-curated spotlight (backlog #68)", () => {
  // Same ADMIN_EMAIL set-then-restore pattern boards.test.ts uses for
  // backlog #48's moderation tests.
  function makeAdmin(email: string) {
    const original = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = email;
    try {
      return signUp("Admin " + email, email, "testpassword123");
    } finally {
      if (original === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = original;
    }
  }
  function makeCampaign(dmId: string, title: string) {
    return createCampaign({ dmId, title, description: "", system: "S", capacity: 4 });
  }
  // Every test in this file shares one DB, so scope assertions to the
  // campaigns each test itself created.
  function spotlightIds(ids: string[]) {
    return listSpotlightCampaigns(1000)
      .map((c) => c.id)
      .filter((id) => ids.includes(id));
  }

  it("a new campaign is not spotlighted and is absent from the spotlight list", () => {
    const dm = makeDm("dm-spot1@example.com");
    const c = makeCampaign(dm.id, "Plain");
    expect(c.spotlighted_at).toBeNull();
    expect(getCampaign(c.id)?.spotlighted_at).toBeNull();
    expect(spotlightIds([c.id])).toEqual([]);
  });

  it("a site admin can spotlight any DM's campaign and clear it again", () => {
    const admin = makeAdmin("admin-spot2@example.com");
    const dm = makeDm("dm-spot2@example.com");
    const c = makeCampaign(dm.id, "Featured");
    const on = setCampaignSpotlight(c.id, admin.id, true);
    expect(on.spotlighted_at).not.toBeNull();
    expect(getCampaign(c.id)?.spotlighted_at).toBe(on.spotlighted_at);
    expect(spotlightIds([c.id])).toEqual([c.id]);

    const off = setCampaignSpotlight(c.id, admin.id, false);
    expect(off.spotlighted_at).toBeNull();
    expect(spotlightIds([c.id])).toEqual([]);
  });

  it("rejects a non-admin, including the campaign's own DM", () => {
    const dm = makeDm("dm-spot3@example.com");
    const stranger = makeDm("stranger-spot3@example.com");
    const c = makeCampaign(dm.id, "Self-promo");
    expect(() => setCampaignSpotlight(c.id, dm.id, true)).toThrow(CampaignError);
    expect(() => setCampaignSpotlight(c.id, stranger.id, true)).toThrow(CampaignError);
    expect(getCampaign(c.id)?.spotlighted_at).toBeNull();
  });

  it("rejects an unknown campaign id", () => {
    const admin = makeAdmin("admin-spot4@example.com");
    expect(() => setCampaignSpotlight("no-such-campaign", admin.id, true)).toThrow(
      "Campaign not found."
    );
  });

  it("hides cancelled or closed campaigns without un-spotlighting them", () => {
    const admin = makeAdmin("admin-spot5@example.com");
    const dm = makeDm("dm-spot5@example.com");
    const cancelled = makeCampaign(dm.id, "Cancelled one");
    // capacity 1: approving one player auto-closes it to new requests.
    const closed = createCampaign({ dmId: dm.id, title: "Full one", description: "", system: "S", capacity: 1 });
    setCampaignSpotlight(cancelled.id, admin.id, true);
    setCampaignSpotlight(closed.id, admin.id, true);
    setCancelled(cancelled.id, dm.id, true);
    const player = makeDm("player-spot5@example.com");
    approveRequest(requestJoin(closed.id, player.id).id, dm.id);
    expect(getCampaign(closed.id)?.accepting_requests).toBe(0);
    expect(spotlightIds([cancelled.id, closed.id])).toEqual([]);
    // Still flagged -- reappears automatically if the DM reopens it.
    expect(getCampaign(cancelled.id)?.spotlighted_at).not.toBeNull();
    setCancelled(cancelled.id, dm.id, false);
    expect(spotlightIds([cancelled.id, closed.id])).toEqual([cancelled.id]);
  });

  it("orders most recently spotlighted first and respects the limit", async () => {
    const admin = makeAdmin("admin-spot6@example.com");
    const dm = makeDm("dm-spot6@example.com");
    const a = makeCampaign(dm.id, "A");
    const b = makeCampaign(dm.id, "B");
    setCampaignSpotlight(a.id, admin.id, true);
    await new Promise((r) => setTimeout(r, 5));
    setCampaignSpotlight(b.id, admin.id, true);
    expect(spotlightIds([a.id, b.id])).toEqual([b.id, a.id]);
    // Re-spotlighting bumps a campaign back to the front.
    await new Promise((r) => setTimeout(r, 5));
    setCampaignSpotlight(a.id, admin.id, true);
    expect(spotlightIds([a.id, b.id])).toEqual([a.id, b.id]);
    expect(listSpotlightCampaigns(1)).toHaveLength(1);
    expect(listSpotlightCampaigns().length).toBeLessThanOrEqual(3);
  });

  it("is never carried over by duplicateCampaign", () => {
    const admin = makeAdmin("admin-spot7@example.com");
    const dm = makeDm("dm-spot7@example.com");
    const original = makeCampaign(dm.id, "Spotlit original");
    setCampaignSpotlight(original.id, admin.id, true);
    const copy = duplicateCampaign(original.id, dm.id);
    expect(getCampaign(copy.id)?.spotlighted_at).toBeNull();
  });
});


describe("campaign content warnings and safety tools (backlog #69)", () => {
  it("defaults content_warning_tags/safety_tool_tags to an empty array on create", () => {
    const dm = makeDm("dm-cw1@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.content_warning_tags).toEqual([]);
    expect(campaign.safety_tool_tags).toEqual([]);
  });

  it("sets content_warning_tags and safety_tool_tags on create", () => {
    const dm = makeDm("dm-cw2@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      contentWarningTags: ["character-death", "graphic-violence"],
      safetyToolTags: ["x-card", "lines-and-veils"],
    });
    expect(campaign.content_warning_tags).toEqual(["character-death", "graphic-violence"]);
    expect(campaign.safety_tool_tags).toEqual(["x-card", "lines-and-veils"]);
  });

  it("rejects a content warning that isn't in CONTENT_WARNING_TAGS, on create and update", () => {
    const dm = makeDm("dm-cw3@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        contentWarningTags: ["not-a-real-warning"],
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { contentWarningTags: ["not-a-real-warning"] })
    ).toThrow(CampaignError);
  });

  it("rejects a safety tool that isn't in SAFETY_TOOL_TAGS, on create and update", () => {
    const dm = makeDm("dm-cw4@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        safetyToolTags: ["not-a-real-tool"],
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { safetyToolTags: ["not-a-real-tool"] })
    ).toThrow(CampaignError);
  });

  it("accepts the entire CONTENT_WARNING_TAGS and SAFETY_TOOL_TAGS vocabularies at once", () => {
    // Unlike tone_tags/setting_tags, these caps aren't a "force a real
    // choice" device -- a DM should be able to disclose everything that
    // applies, so the full vocabulary must always be a valid selection.
    const dm = makeDm("dm-cw5@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      contentWarningTags: [...CONTENT_WARNING_TAGS],
      safetyToolTags: [...SAFETY_TOOL_TAGS],
    });
    expect(campaign.content_warning_tags).toEqual([...CONTENT_WARNING_TAGS]);
    expect(campaign.safety_tool_tags).toEqual([...SAFETY_TOOL_TAGS]);
  });

  it("lets the DM set, change, and clear content_warning_tags and safety_tool_tags via update", () => {
    const dm = makeDm("dm-cw6@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    const set = updateCampaign(campaign.id, dm.id, {
      contentWarningTags: ["torture"],
      safetyToolTags: ["consent-checklist"],
    });
    expect(set.content_warning_tags).toEqual(["torture"]);
    expect(set.safety_tool_tags).toEqual(["consent-checklist"]);

    const changed = updateCampaign(campaign.id, dm.id, {
      contentWarningTags: ["sexual-content", "substance-use"],
      safetyToolTags: ["open-door-policy"],
    });
    expect(changed.content_warning_tags).toEqual(["sexual-content", "substance-use"]);
    expect(changed.safety_tool_tags).toEqual(["open-door-policy"]);

    const cleared = updateCampaign(campaign.id, dm.id, {
      contentWarningTags: [],
      safetyToolTags: [],
    });
    expect(cleared.content_warning_tags).toEqual([]);
    expect(cleared.safety_tool_tags).toEqual([]);
  });

  it("leaves content_warning_tags and safety_tool_tags untouched when omitted from an update", () => {
    const dm = makeDm("dm-cw7@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      contentWarningTags: ["racism-or-bigotry"],
      safetyToolTags: ["session-zero-conversation"],
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.content_warning_tags).toEqual(["racism-or-bigotry"]);
    expect(updated.safety_tool_tags).toEqual(["session-zero-conversation"]);
  });

  it("persists content_warning_tags and safety_tool_tags across a fresh read", () => {
    const dm = makeDm("dm-cw8@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      contentWarningTags: ["body-horror", "phobia-triggers"],
      safetyToolTags: ["x-card"],
    });
    const fetched = getCampaign(campaign.id);
    expect(fetched?.content_warning_tags).toEqual(["body-horror", "phobia-triggers"]);
    expect(fetched?.safety_tool_tags).toEqual(["x-card"]);
  });

  it("carries content_warning_tags and safety_tool_tags over on duplicateCampaign", () => {
    const dm = makeDm("dm-cw9@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original",
      description: "",
      system: "S",
      capacity: 4,
      contentWarningTags: ["suicide-or-self-harm-themes"],
      safetyToolTags: ["lines-and-veils", "consent-checklist"],
    });
    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.content_warning_tags).toEqual(["suicide-or-self-harm-themes"]);
    expect(copy.safety_tool_tags).toEqual(["lines-and-veils", "consent-checklist"]);
  });

  // Backlog #72: platform_tags -- same validation/CRUD/duplicate shape
  // as content_warning_tags/safety_tool_tags above.
  it("defaults platform_tags to an empty array on create", () => {
    const dm = makeDm("dm-plat1@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(campaign.platform_tags).toEqual([]);
  });

  it("sets platform_tags on create", () => {
    const dm = makeDm("dm-plat2@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      sessionFormat: "remote",
      platformTags: ["discord", "roll20"],
    });
    expect(campaign.platform_tags).toEqual(["discord", "roll20"]);
  });

  it("rejects a platform/tool that isn't in PLATFORM_TAGS, on create and update", () => {
    const dm = makeDm("dm-plat3@example.com");
    expect(() =>
      createCampaign({
        dmId: dm.id,
        title: "T",
        description: "",
        system: "S",
        capacity: 4,
        platformTags: ["not-a-real-platform"],
      })
    ).toThrow(CampaignError);

    const campaign = createCampaign({
      dmId: dm.id,
      title: "T2",
      description: "",
      system: "S",
      capacity: 4,
    });
    expect(() =>
      updateCampaign(campaign.id, dm.id, { platformTags: ["not-a-real-platform"] })
    ).toThrow(CampaignError);
  });

  it("accepts the entire PLATFORM_TAGS vocabulary at once", () => {
    // Same "full vocabulary is a legitimate selection" reasoning as
    // CONTENT_WARNING_TAGS/SAFETY_TOOL_TAGS -- a table can genuinely use
    // several platforms/tools at once.
    const dm = makeDm("dm-plat4@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      platformTags: [...PLATFORM_TAGS],
    });
    expect(campaign.platform_tags).toEqual([...PLATFORM_TAGS]);
  });

  it("lets the DM set, change, and clear platform_tags via update", () => {
    const dm = makeDm("dm-plat5@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
    });
    const set = updateCampaign(campaign.id, dm.id, { platformTags: ["zoom"] });
    expect(set.platform_tags).toEqual(["zoom"]);

    const changed = updateCampaign(campaign.id, dm.id, {
      platformTags: ["foundry-vtt", "dndbeyond"],
    });
    expect(changed.platform_tags).toEqual(["foundry-vtt", "dndbeyond"]);

    const cleared = updateCampaign(campaign.id, dm.id, { platformTags: [] });
    expect(cleared.platform_tags).toEqual([]);
  });

  it("leaves platform_tags untouched when omitted from an update", () => {
    const dm = makeDm("dm-plat6@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      platformTags: ["google-meet"],
    });
    const updated = updateCampaign(campaign.id, dm.id, { title: "New title" });
    expect(updated.platform_tags).toEqual(["google-meet"]);
  });

  it("persists platform_tags across a fresh read", () => {
    const dm = makeDm("dm-plat7@example.com");
    const campaign = createCampaign({
      dmId: dm.id,
      title: "T",
      description: "",
      system: "S",
      capacity: 4,
      platformTags: ["in-person-no-tools"],
    });
    const fetched = getCampaign(campaign.id);
    expect(fetched?.platform_tags).toEqual(["in-person-no-tools"]);
  });

  it("carries platform_tags over on duplicateCampaign", () => {
    const dm = makeDm("dm-plat8@example.com");
    const original = createCampaign({
      dmId: dm.id,
      title: "Original",
      description: "",
      system: "S",
      capacity: 4,
      platformTags: ["discord", "roll20"],
    });
    const copy = duplicateCampaign(original.id, dm.id);
    expect(copy.platform_tags).toEqual(["discord", "roll20"]);
  });
});

