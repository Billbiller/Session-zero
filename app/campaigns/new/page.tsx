"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CAMPAIGN_SETTING_TAGS,
  CAMPAIGN_SETTING_TAG_LABELS,
  CAMPAIGN_STRUCTURES,
  CAMPAIGN_STRUCTURE_LABELS,
  CAMPAIGN_TONE_TAGS,
  CAMPAIGN_TONE_TAG_LABELS,
  CONTENT_WARNING_TAGS,
  CONTENT_WARNING_TAG_LABELS,
  PLATFORM_TAGS,
  PLATFORM_TAG_LABELS,
  RULES_STRICTNESS_LEVELS,
  RULES_STRICTNESS_LABELS,
  SAFETY_TOOL_TAGS,
  SAFETY_TOOL_TAG_LABELS,
  SESSION_FORMATS,
  SESSION_FORMAT_LABELS,
  VISUAL_STYLES,
  VISUAL_STYLE_LABELS,
  type CampaignContentWarningTag,
  type CampaignPlatformTag,
  type CampaignSafetyToolTag,
  type CampaignSettingTag,
  type CampaignStructure,
  type CampaignToneTag,
  type GameplayPillar,
  type RulesStrictness,
  type SessionFormat,
  type VisualStyle,
} from "@/lib/types";
import GameplayFocusRanker from "@/components/GameplayFocusRanker";

export default function NewCampaignPage() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [system, setSystem] = useState("");
  const [capacity, setCapacity] = useState(4);
  const [location, setLocation] = useState("");
  const [newPlayerFriendly, setNewPlayerFriendly] = useState(false);
  const [sessionFormat, setSessionFormat] = useState<SessionFormat | "">("");
  const [startingLevel, setStartingLevel] = useState("");
  const [toneTags, setToneTags] = useState<CampaignToneTag[]>([]);
  const [settingTags, setSettingTags] = useState<CampaignSettingTag[]>([]);
  const [structure, setStructure] = useState<CampaignStructure | "">("");
  const [rulesStrictness, setRulesStrictness] = useState<RulesStrictness | "">("");
  const [visualStyle, setVisualStyle] = useState<VisualStyle | "">("");
  const [gameplayFocus, setGameplayFocus] = useState<GameplayPillar[]>([]);
  const [contentWarningTags, setContentWarningTags] = useState<CampaignContentWarningTag[]>([]);
  const [safetyToolTags, setSafetyToolTags] = useState<CampaignSafetyToolTag[]>([]);
  const [platformTags, setPlatformTags] = useState<CampaignPlatformTag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  function toggleToneTag(tag: CampaignToneTag) {
    setToneTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]
    );
  }

  function toggleSettingTag(tag: CampaignSettingTag) {
    setSettingTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]
    );
  }

  function toggleContentWarningTag(tag: CampaignContentWarningTag) {
    setContentWarningTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]
    );
  }

  function toggleSafetyToolTag(tag: CampaignSafetyToolTag) {
    setSafetyToolTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]
    );
  }

  function togglePlatformTag(tag: CampaignPlatformTag) {
    setPlatformTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        system,
        capacity,
        location,
        newPlayerFriendly,
        sessionFormat: sessionFormat || undefined,
        startingLevel: startingLevel || undefined,
        toneTags,
        settingTags,
        structure: structure || undefined,
        rulesStrictness: rulesStrictness || undefined,
        visualStyle: visualStyle || undefined,
        gameplayFocus,
        contentWarningTags,
        safetyToolTags,
        platformTags,
      }),
    });
    setSubmitting(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        router.push("/signin");
        return;
      }
      setError(data.error ?? "Something went wrong.");
      return;
    }
    router.push(`/campaigns/${data.campaign.id}`);
  }

  return (
    <div className="max-w-lg">
      <h1 className="mb-4 text-xl font-semibold">Post a campaign</h1>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Title
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          System
          <input
            required
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            placeholder="e.g. D&D 5e"
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Description
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Capacity
          <input
            required
            type="number"
            min={1}
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Location
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={200}
            placeholder="e.g. Austin, TX or Online/Remote"
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Format
          <select
            value={sessionFormat}
            onChange={(e) => setSessionFormat(e.target.value as SessionFormat | "")}
            className="w-fit rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          >
            <option value="">Not set</option>
            {SESSION_FORMATS.map((format) => (
              <option key={format} value={format}>
                {SESSION_FORMAT_LABELS[format]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>Platforms / tools used (pick any that apply)</legend>
          <div className="flex flex-wrap gap-3">
            {PLATFORM_TAGS.map((tag) => (
              <label key={tag} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={platformTags.includes(tag)}
                  onChange={() => togglePlatformTag(tag)}
                />
                {PLATFORM_TAG_LABELS[tag]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-sm">
          Starting level
          <input
            value={startingLevel}
            onChange={(e) => setStartingLevel(e.target.value)}
            maxLength={100}
            placeholder="e.g. Level 3, Tier 2, or a narrative milestone"
            className="rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          />
        </label>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>Tone / style (pick any that fit)</legend>
          <div className="flex flex-wrap gap-3">
            {CAMPAIGN_TONE_TAGS.map((tag) => (
              <label key={tag} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={toneTags.includes(tag)}
                  onChange={() => toggleToneTag(tag)}
                />
                {CAMPAIGN_TONE_TAG_LABELS[tag]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>Setting (pick any that fit)</legend>
          <div className="flex flex-wrap gap-3">
            {CAMPAIGN_SETTING_TAGS.map((tag) => (
              <label key={tag} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={settingTags.includes(tag)}
                  onChange={() => toggleSettingTag(tag)}
                />
                {CAMPAIGN_SETTING_TAG_LABELS[tag]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-sm">
          Structure
          <select
            value={structure}
            onChange={(e) => setStructure(e.target.value as CampaignStructure | "")}
            className="w-fit rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          >
            <option value="">Not set</option>
            {CAMPAIGN_STRUCTURES.map((s) => (
              <option key={s} value={s}>
                {CAMPAIGN_STRUCTURE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Rules strictness
          <select
            value={rulesStrictness}
            onChange={(e) => setRulesStrictness(e.target.value as RulesStrictness | "")}
            className="w-fit rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          >
            <option value="">Not set</option>
            {RULES_STRICTNESS_LEVELS.map((s) => (
              <option key={s} value={s}>
                {RULES_STRICTNESS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Visual style
          <select
            value={visualStyle}
            onChange={(e) => setVisualStyle(e.target.value as VisualStyle | "")}
            className="w-fit rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent"
          >
            <option value="">Not set</option>
            {VISUAL_STYLES.map((s) => (
              <option key={s} value={s}>
                {VISUAL_STYLE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <GameplayFocusRanker value={gameplayFocus} onChange={setGameplayFocus} />
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>Content warnings (pick any that apply)</legend>
          <div className="flex flex-wrap gap-3">
            {CONTENT_WARNING_TAGS.map((tag) => (
              <label key={tag} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={contentWarningTags.includes(tag)}
                  onChange={() => toggleContentWarningTag(tag)}
                />
                {CONTENT_WARNING_TAG_LABELS[tag]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>Safety tools used (pick any that apply)</legend>
          <div className="flex flex-wrap gap-3">
            {SAFETY_TOOL_TAGS.map((tag) => (
              <label key={tag} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={safetyToolTags.includes(tag)}
                  onChange={() => toggleSafetyToolTag(tag)}
                />
                {SAFETY_TOOL_TAG_LABELS[tag]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={newPlayerFriendly}
            onChange={(e) => setNewPlayerFriendly(e.target.checked)}
          />
          New-player friendly (welcoming to someone new to tabletop gaming)
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {submitting ? "Posting..." : "Post campaign"}
        </button>
      </form>
    </div>
  );
}
