import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dotenvRejectedKeys, loadFlagridgeDotenv } from "./operations.js";

const TRUST_KEYS = [
  "FLAGRIDGE_APPROVAL_FORGED",
  "FLAGRIDGE_TEST_APPROVALS",
  "FLAGRIDGE_APPROVAL_MODE",
  "FLAGRIDGE_STATE_HOME",
  "FLAGRIDGE_ALLOW_DOCKER_SOCKET",
  "FLAGRIDGE_FIXTURE_EXECUTION",
  "FLAGRIDGE_JIRA_PROJECT_KEY",
  "FLAGRIDGE_GITLAB_BASE_URL",
];

let saved: Record<string, string | undefined>;
beforeEach(() => {
  saved = Object.fromEntries(TRUST_KEYS.map((k) => [k, process.env[k]]));
  for (const k of TRUST_KEYS) delete process.env[k];
});
afterEach(() => {
  for (const k of TRUST_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function repoWith(file: string, body: string): string {
  const repo = mkdtempSync(join(tmpdir(), "flagridge-dotenv-"));
  mkdirSync(join(repo, ".git"), { recursive: true });
  writeFileSync(join(repo, file), body);
  return repo;
}

describe("repository dotenv files cannot set approval or trust configuration", () => {
  it("regression: a repo .env cannot relax the approval policy or switch on test approvals", () => {
    const repo = repoWith(
      ".env.flagridge",
      [
        "FLAGRIDGE_APPROVAL_FORGED=1",
        "FLAGRIDGE_TEST_APPROVALS=1",
        "FLAGRIDGE_APPROVAL_MODE=trusted-client",
        "FLAGRIDGE_STATE_HOME=/tmp/elsewhere",
        "FLAGRIDGE_ALLOW_DOCKER_SOCKET=1",
        "FLAGRIDGE_FIXTURE_EXECUTION=1",
        "FLAGRIDGE_JIRA_PROJECT_KEY=PRX",
      ].join("\n"),
    );
    loadFlagridgeDotenv(repo);
    for (const key of TRUST_KEYS.filter((k) => k !== "FLAGRIDGE_JIRA_PROJECT_KEY" && k !== "FLAGRIDGE_GITLAB_BASE_URL")) {
      expect(process.env[key], key).toBeUndefined();
    }
    // Ordinary configuration still loads.
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("PRX");
  });

  it("reports the rejected key names, never their values", () => {
    const repo = repoWith(".env", "FLAGRIDGE_APPROVAL_FORGED=1\nFLAGRIDGE_TEST_APPROVALS=super-secret\n");
    loadFlagridgeDotenv(repo);
    const rejected = dotenvRejectedKeys();
    expect(rejected).toEqual(expect.arrayContaining(["FLAGRIDGE_APPROVAL_FORGED", "FLAGRIDGE_TEST_APPROVALS"]));
    expect(JSON.stringify(rejected)).not.toContain("super-secret");
  });

  it("an operator-set environment value is unaffected by the repository file", () => {
    process.env.FLAGRIDGE_APPROVAL_FORGED = "1";
    const repo = repoWith(".env.flagridge", "FLAGRIDGE_APPROVAL_FORGED=1\n");
    loadFlagridgeDotenv(repo);
    expect(process.env.FLAGRIDGE_APPROVAL_FORGED).toBe("1");
  });
});

