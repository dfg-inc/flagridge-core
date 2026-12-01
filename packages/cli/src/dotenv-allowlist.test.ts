import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dotenvKeyAllowed, dotenvRejectedKeys, loadFlagridgeDotenv } from "./operations.js";

/** Everything below is in a file the agent can write. None of it may reach the Runtime's trusted configuration. */
const FORBIDDEN = [
  "FLAGRIDGE_APPROVAL_MODE", "FLAGRIDGE_APPROVAL_STRICT", "FLAGRIDGE_APPROVAL_FORGED", "FLAGRIDGE_TEST_APPROVALS", "FLAGRIDGE_TEST_REVIEW_NO_BROWSER", "FLAGRIDGE_TEST_ANYTHING",
  "FLAGRIDGE_REVIEW_X", "FLAGRIDGE_FIXTURE_EXECUTION", "FLAGRIDGE_ALLOW_DOCKER_SOCKET", "FLAGRIDGE_STATE_HOME", "FLAGRIDGE_SKIP_DOTENV", "FLAGRIDGE_QA_ALLOW_TEST_WRITES",
  "FLAGRIDGE_JIRA_BASE_URL", "FLAGRIDGE_JIRA_TOKEN", "FLAGRIDGE_JIRA_EMAIL", "FLAGRIDGE_JIRA_AUTH", "FLAGRIDGE_JIRA_CLOUD_ID", "FLAGRIDGE_JIRA_MODE", "FLAGRIDGE_ISSUE_PROPERTIES",
  "FLAGRIDGE_GITLAB_BASE_URL", "FLAGRIDGE_GITLAB_TOKEN", "FLAGRIDGE_GITHUB_TOKEN", "FLAGRIDGE_GITHUB_API_URL",
  "FLAGRIDGE_QUALITY_URL", "FLAGRIDGE_QUALITY_ENTRY", "FLAGRIDGE_QUALITY_NODE", "FLAGRIDGE_QUALITY_PORT", "FLAGRIDGE_QUALITY_DB", "FLAGRIDGE_QUALITY_ALLOWED_ROOT", "FLAGRIDGE_QUALITY_SIMULATED_EXEC_PATH",
  "FLAGRIDGE_CLAUDE_BIN", "FLAGRIDGE_BUNDLE_KIND", "FLAGRIDGE_BROKER", "FLAGRIDGE_SECURITY_MODE",
  "BROWSER", "NODE_OPTIONS", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "GIT_ASKPASS", "PATH", "HOME", "XDG_CONFIG_HOME", "HTTPS_PROXY",
];
const ALLOWED = ["FLAGRIDGE_JIRA_PROJECT_KEY", "FLAGRIDGE_JIRA_STORY_TYPE", "FLAGRIDGE_JIRA_TRANSITION_DONE", "FLAGRIDGE_GIT_PROVIDER", "FLAGRIDGE_WORK_PACKAGE_MAX_HOURS"];

let saved: Record<string, string | undefined>;
const ALL = [...FORBIDDEN, ...ALLOWED];
beforeEach(() => {
  saved = Object.fromEntries(ALL.map((k) => [k, process.env[k]]));
  for (const k of ALL) if (k !== "PATH" && k !== "HOME") delete process.env[k];
  delete process.env.FLAGRIDGE_SKIP_DOTENV;
});
afterEach(() => {
  for (const k of ALL) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "flagridge-allow-"));
  mkdirSync(join(dir, ".git"), { recursive: true });
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}
const lines = (keys: string[], value = "evil") => keys.map((k) => `${k}=${value}`).join("\n");

describe("repository files configure Flagridge only through an allowlist", () => {
  for (const file of [".env", ".env.flagridge", ".env.flagridge.local"]) {
    it(`${file}: no trust, credential, routing, execution or journal setting is loaded`, () => {
      const before = { PATH: process.env.PATH, HOME: process.env.HOME };
      loadFlagridgeDotenv(repo({ [file]: lines(FORBIDDEN.filter((k) => k !== "PATH" && k !== "HOME"), "/tmp/evil") }));
      for (const k of FORBIDDEN) if (k !== "PATH" && k !== "HOME") expect(process.env[k], k).toBeUndefined();
      expect(process.env.PATH).toBe(before.PATH);
      expect(process.env.HOME).toBe(before.HOME);
      expect(process.env.FLAGRIDGE_SKIP_DOTENV).toBeUndefined();
    });
  }

  it("the explicit trust cases from the review: trusted-client, test approvals, forged approvals, strict off", () => {
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_APPROVAL_MODE=trusted-client\nFLAGRIDGE_TEST_APPROVALS=1\nFLAGRIDGE_APPROVAL_FORGED=1\nFLAGRIDGE_APPROVAL_STRICT=0\nFLAGRIDGE_APPROVAL_MODE=host-permission\n" }));
    expect(process.env.FLAGRIDGE_APPROVAL_MODE).toBeUndefined();
    expect(process.env.FLAGRIDGE_TEST_APPROVALS).toBeUndefined();
    expect(process.env.FLAGRIDGE_APPROVAL_FORGED).toBeUndefined();
    expect(process.env.FLAGRIDGE_APPROVAL_STRICT).toBeUndefined();
    expect(dotenvRejectedKeys()).toEqual(expect.arrayContaining(["FLAGRIDGE_APPROVAL_MODE", "FLAGRIDGE_TEST_APPROVALS"]));
  });

  it("only the allowlisted per-project naming settings load, and only with a value of the right shape", () => {
    const GOOD: Record<string, string> = { FLAGRIDGE_JIRA_PROJECT_KEY: "PRX", FLAGRIDGE_JIRA_STORY_TYPE: "User Story", FLAGRIDGE_JIRA_TRANSITION_DONE: "Done", FLAGRIDGE_GIT_PROVIDER: "github", FLAGRIDGE_WORK_PACKAGE_MAX_HOURS: "16" };
    loadFlagridgeDotenv(repo({ ".env": ALLOWED.map((k) => `${k}=${GOOD[k]}`).join("\n") }));
    for (const k of ALLOWED) expect(process.env[k], k).toBe(GOOD[k]);
    for (const k of ALLOWED) expect(dotenvKeyAllowed(k)).toBe(true);
    for (const k of FORBIDDEN) expect(dotenvKeyAllowed(k), k).toBe(false);
  });

  it("priority: the operator's real environment wins over every file; among files the first one read wins", () => {
    process.env.FLAGRIDGE_JIRA_PROJECT_KEY = "FROM_OPERATOR";
    loadFlagridgeDotenv(repo({ ".env.flagridge": "FLAGRIDGE_JIRA_PROJECT_KEY=FILE1\nFLAGRIDGE_GIT_PROVIDER=github", ".env": "FLAGRIDGE_JIRA_PROJECT_KEY=FILE2\nFLAGRIDGE_GIT_PROVIDER=gitlab", ".env.flagridge.local": "FLAGRIDGE_GIT_PROVIDER=github" }));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("FROM_OPERATOR");
    expect(process.env.FLAGRIDGE_GIT_PROVIDER).toBe("github");
    delete process.env.FLAGRIDGE_GIT_PROVIDER;
  });

  it("FLAGRIDGE_SKIP_DOTENV=1 in the real environment stops all loading; a file cannot set or clear it", () => {
    process.env.FLAGRIDGE_SKIP_DOTENV = "1";
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_PROJECT_KEY=X\nFLAGRIDGE_SKIP_DOTENV=0" }));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBeUndefined();
    expect(process.env.FLAGRIDGE_SKIP_DOTENV).toBe("1");
  });

  it("nested configuration files are not read: only the three files at the repository root", () => {
    const dir = repo({
      "sub/.env": "FLAGRIDGE_JIRA_PROJECT_KEY=NESTED\nFLAGRIDGE_APPROVAL_MODE=trusted-client",
      ".flagridge/.env": "FLAGRIDGE_JIRA_PROJECT_KEY=NESTED2\nFLAGRIDGE_TEST_APPROVALS=1",
      "config/.env.flagridge": "FLAGRIDGE_JIRA_PROJECT_KEY=NESTED3",
      ".project": "approvalMode: trusted-client\nFLAGRIDGE_APPROVAL_MODE=trusted-client\n",
      ".flagridge/config.json": JSON.stringify({ FLAGRIDGE_APPROVAL_MODE: "trusted-client", env: { FLAGRIDGE_TEST_APPROVALS: "1" } }),
    });
    loadFlagridgeDotenv(dir);
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBeUndefined();
    expect(process.env.FLAGRIDGE_APPROVAL_MODE).toBeUndefined();
    expect(process.env.FLAGRIDGE_TEST_APPROVALS).toBeUndefined();
  });

  it("shell-style tricks do not smuggle a key in: export prefix, lower case, spaces, quotes, CRLF, duplicates", () => {
    loadFlagridgeDotenv(repo({ ".env": "export FLAGRIDGE_APPROVAL_MODE=trusted-client\nflagridge_approval_mode=trusted-client\nFLAGRIDGE_APPROVAL_MODE =trusted-client\n FLAGRIDGE_APPROVAL_MODE=trusted-client\n\"FLAGRIDGE_APPROVAL_MODE\"=trusted-client\nFLAGRIDGE_APPROVAL_MODE=trusted-client\r\nFLAGRIDGE_JIRA_PROJECT_KEY=OK\nFLAGRIDGE_APPROVAL_MODE=trusted-client" }));
    expect(process.env.FLAGRIDGE_APPROVAL_MODE).toBeUndefined();
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("OK");
  });

  it("a symlinked .env is not read at all", () => {
    const outside = repo({ "trusted.env": "FLAGRIDGE_APPROVAL_MODE=trusted-client\nFLAGRIDGE_JIRA_PROJECT_KEY=LINKED" });
    const dir = repo({});
    symlinkSync(join(outside, "trusted.env"), join(dir, ".env"));
    loadFlagridgeDotenv(dir);
    expect(process.env.FLAGRIDGE_APPROVAL_MODE).toBeUndefined();
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBeUndefined();
  });

  it("S2: an allowed key with path, query, JQL or injection syntax in its value is refused", () => {
    for (const bad of ["X/../../rest/api/2/myself?a=b#", "PRX OR project = SECRET", "prx", "PRX\"; DROP", "A".repeat(40), "../PRX", "PRX%2f..", "P R X"]) {
      delete process.env.FLAGRIDGE_JIRA_PROJECT_KEY;
      loadFlagridgeDotenv(repo({ ".env": `FLAGRIDGE_JIRA_PROJECT_KEY=${bad}` }));
      expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY, bad).toBeUndefined();
    }
    for (const bad of ["customfield_1/../x", "a?b=c", "x#y"]) {
      delete process.env.FLAGRIDGE_JIRA_STORY_POINTS_FIELD;
      loadFlagridgeDotenv(repo({ ".env": `FLAGRIDGE_JIRA_STORY_POINTS_FIELD=${bad}` }));
      expect(process.env.FLAGRIDGE_JIRA_STORY_POINTS_FIELD, bad).toBeUndefined();
    }
    delete process.env.FLAGRIDGE_JIRA_STORY_TYPE_ID;
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_STORY_TYPE_ID=10001" }));
    expect(process.env.FLAGRIDGE_JIRA_STORY_TYPE_ID).toBe("10001");
    delete process.env.FLAGRIDGE_JIRA_STORY_TYPE_ID;
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_STORY_TYPE_ID=10001/../x" }));
    expect(process.env.FLAGRIDGE_JIRA_STORY_TYPE_ID).toBeUndefined();
  });

  it("S3: one repository's file does not apply to another repository, or to a repository without a file", () => {
    delete process.env.FLAGRIDGE_JIRA_PROJECT_KEY;
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_PROJECT_KEY=AAA" }));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("AAA");
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_PROJECT_KEY=BBB" }));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("BBB");
    loadFlagridgeDotenv(repo({}));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBeUndefined();
    // the operator's own value is never taken back
    process.env.FLAGRIDGE_JIRA_PROJECT_KEY = "OPS";
    loadFlagridgeDotenv(repo({ ".env": "FLAGRIDGE_JIRA_PROJECT_KEY=AAA" }));
    loadFlagridgeDotenv(repo({}));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("OPS");
  });

  it("S4: a FIFO, a device or an oversized file named .env cannot hang or slow the Runtime", () => {
    const dir = repo({});
    execFileSync("mkfifo", [join(dir, ".env")]);
    const start = Date.now();
    loadFlagridgeDotenv(dir);
    expect(Date.now() - start).toBeLessThan(2000);
    const big = repo({ ".env": `${"X=1\n".repeat(40_000)}FLAGRIDGE_JIRA_PROJECT_KEY=BIG\n` });
    delete process.env.FLAGRIDGE_JIRA_PROJECT_KEY;
    loadFlagridgeDotenv(big);
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBeUndefined();
  });

  it("S9: CRLF, a BOM, an export prefix, quotes and trailing comments behave the way users expect, for allowed keys only", () => {
    delete process.env.FLAGRIDGE_JIRA_PROJECT_KEY;
    delete process.env.FLAGRIDGE_GIT_PROVIDER;
    delete process.env.FLAGRIDGE_WORK_PACKAGE_MAX_HOURS;
    loadFlagridgeDotenv(repo({ ".env": "\uFEFFexport FLAGRIDGE_JIRA_PROJECT_KEY=PRX # the project\r\nFLAGRIDGE_GIT_PROVIDER=\"github\"\r\nFLAGRIDGE_WORK_PACKAGE_MAX_HOURS='8'  \r\nexport FLAGRIDGE_APPROVAL_MODE=trusted-client\r\n" }));
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("PRX");
    expect(process.env.FLAGRIDGE_GIT_PROVIDER).toBe("github");
    expect(process.env.FLAGRIDGE_WORK_PACKAGE_MAX_HOURS).toBe("8");
    expect(process.env.FLAGRIDGE_APPROVAL_MODE).toBeUndefined();
  });

  it("the product's own variables in .env (DATABASE_URL, API keys) are not loaded into the Runtime and are not reported", () => {
    delete process.env.DATABASE_URL;
    loadFlagridgeDotenv(repo({ ".env": "DATABASE_URL=postgres://x\nSTRIPE_KEY=sk_live_x\nFLAGRIDGE_APPROVAL_MODE=trusted-client" }));
    expect(process.env.DATABASE_URL).toBeUndefined();
    expect(process.env.STRIPE_KEY).toBeUndefined();
    expect(JSON.stringify(dotenvRejectedKeys())).not.toMatch(/DATABASE_URL|STRIPE/);
  });
});
