import type { JiraIssueLite, JiraProvider } from "./provider.js";
import {
  isSupersededFlags,
  loadIssueScopeFlags,
  parseHistoricalSupersededBy,
  type IssueScopeFlags,
} from "./managed-scope.js";

const BA_SECTION =
  /User Story|Acceptance Criteria|Requirement IDs|Business context/i;
const HANDOFF_STORIES = /Flagridge BA handoff ready\.\s*Stories:\s*([A-Z][A-Z0-9]+-\d+(?:\s*,\s*[A-Z][A-Z0-9]+-\d+)*)/i;
const REQ_ID = /\b((?:REQ|FR|E\d+-FR)\b[-A-Z0-9]*)/gi;

export function descriptionText(description: unknown): string {
  if (typeof description === "string") return description;
  return JSON.stringify(description ?? "");
}

export function looksLikeFlagridgeBaStory(issue: JiraIssueLite): boolean {
  if (issue.properties?.["flagridge.managed"] === true) return true;
  if (issue.properties?.["flagridge.role"] === "ba") return true;
  if (typeof issue.properties?.["flagridge.artifactId"] === "string") return true;
  const text = `${issue.summary}\n${descriptionText(issue.description)}`;
  return BA_SECTION.test(text);
}

export function extractRequirementIds(issue: JiraIssueLite): string[] {
  const fromProp = issue.properties?.["flagridge.requirementIds"];
  if (Array.isArray(fromProp)) return fromProp.map(String);
  const text = descriptionText(issue.description);
  const ids = [...text.matchAll(REQ_ID)].map((m) => m[1]);
  return [...new Set(ids)];
}

export function extractLogicalId(
  epicKey: string,
  issue: JiraIssueLite,
): string {
  const aid = issue.properties?.["flagridge.artifactId"];
  if (typeof aid === "string" && aid.startsWith(`ba:${epicKey}:`)) {
    return aid.slice(`ba:${epicKey}:`.length);
  }
  if (typeof aid === "string" && aid.startsWith(`story:${epicKey}:`)) {
    return aid.slice(`story:${epicKey}:`.length);
  }
  const req = extractRequirementIds(issue)[0];
  if (req) return req;
  return "story-core";
}

export async function parseEpicHandoffStoryKeys(
  provider: JiraProvider,
  epicKey: string,
): Promise<string[]> {
  const comments = await provider.getComments(epicKey);
  const keys: string[] = [];
  for (const c of comments) {
    const text = descriptionText(c.body);
    const m = text.match(HANDOFF_STORIES);
    if (!m?.[1]) continue;
    for (const k of m[1].split(",")) keys.push(k.trim());
  }
  return [...new Set(keys)];
}

export type LegacyAdoption =
  | {
      status: "adopted";
      canonicalKey: string;
      supersededKeys: string[];
      logicalId: string;
      confidence: "metadata" | "handoff+structure" | "structure";
    }
  | { status: "none" }
  | { status: "conflict"; candidates: string[]; reason: "MIGRATION_CONFLICT" };

export async function adoptLegacyStories(opts: {
  provider: JiraProvider;
  epicKey: string;
  flags: IssueScopeFlags[];
  children: JiraIssueLite[];
}): Promise<LegacyAdoption> {
  const byKey = new Map(opts.children.map((c) => [c.key, c]));
  const flagged = new Map(opts.flags.map((f) => [f.key, f]));
  const metadataResolved = opts.flags.some(
    (f) => Boolean(f.artifactId) && !isSupersededFlags(f),
  );
  const handoffKeys = metadataResolved
    ? []
    : await parseEpicHandoffStoryKeys(opts.provider, opts.epicKey);

  const superseded = opts.flags.filter((f) => isSupersededFlags(f));
  const active = opts.flags.filter(
    (f) =>
      !isSupersededFlags(f) &&
      f.semanticType !== "epic" &&
      f.key !== opts.epicKey,
  );

  const flagridgeShaped = active.filter((f) => {
    const issue = byKey.get(f.key);
    return issue ? looksLikeFlagridgeBaStory(issue) : false;
  });

  if (handoffKeys.length === 1) {
    const canonical = handoffKeys[0]!;
    const issue = byKey.get(canonical);
    const flagsFor = flagged.get(canonical);
    if (
      issue &&
      looksLikeFlagridgeBaStory(issue) &&
      (!flagsFor || !isSupersededFlags(flagsFor))
    ) {
      return {
        status: "adopted",
        canonicalKey: canonical,
        supersededKeys: superseded.map((s) => s.key),
        logicalId: extractLogicalId(opts.epicKey, issue),
        confidence: "handoff+structure",
      };
    }
  }

  if (flagridgeShaped.length > 1) {
    const ids = new Set(
      flagridgeShaped.map((p) => p.artifactId).filter((x): x is string => Boolean(x)),
    );
    if (!(ids.size === 1 && flagridgeShaped.every((p) => p.artifactId))) {
      return {
        status: "conflict",
        candidates: flagridgeShaped.map((p) => p.key),
        reason: "MIGRATION_CONFLICT",
      };
    }
  }

  if (flagridgeShaped.length === 1) {
    const canonical = flagridgeShaped[0]!;
    const issue = byKey.get(canonical.key)!;
    const meta =
      typeof issue.properties?.["flagridge.artifactId"] === "string"
        ? "metadata"
        : "structure";
    return {
      status: "adopted",
      canonicalKey: canonical.key,
      supersededKeys: [
        ...new Set([
          ...superseded.map((s) => s.key),
          ...active
            .filter((a) => a.key !== canonical.key)
            .filter((a) => parseHistoricalSupersededBy(a.summary) === canonical.key)
            .map((a) => a.key),
        ]),
      ],
      logicalId: extractLogicalId(opts.epicKey, issue),
      confidence: meta,
    };
  }

  return { status: "none" };
}

export async function hydrateFlags(
  provider: JiraProvider,
  children: JiraIssueLite[],
): Promise<IssueScopeFlags[]> {
  const out: IssueScopeFlags[] = [];
  for (const c of children) {
    out.push(await loadIssueScopeFlags(provider, c));
  }
  return out;
}
