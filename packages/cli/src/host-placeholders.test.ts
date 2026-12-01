import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { doctorOp, loadFlagridgeDotenv, scrubUnexpandedPlaceholders } from "./operations.js";

const KEYS = [
  "FLAGRIDGE_GITLAB_TOKEN",
  "FLAGRIDGE_GITLAB_BASE_URL",
  "FLAGRIDGE_GITHUB_API_URL",
  "FLAGRIDGE_GITHUB_TOKEN",
  "FLAGRIDGE_SKIP_DOTENV",
  "FLAGRIDGE_QUALITY_URL",
  "UNRELATED_TEMPLATE",
];

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  process.env.FLAGRIDGE_QUALITY_URL = "http://127.0.0.1:1/health";
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function tmpRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "flagridge-placeholder-"));
  mkdirSync(join(repo, ".git"), { recursive: true });
  return repo;
}

describe("scrubUnexpandedPlaceholders", () => {
  it("removes whole-value FLAGRIDGE_ placeholders and returns key names only", () => {
    const env: NodeJS.ProcessEnv = {
      FLAGRIDGE_GITLAB_TOKEN: "${user_config.gitlab_token}",
      FLAGRIDGE_GITHUB_API_URL: "  ${user_config.github_api_url} ",
      FLAGRIDGE_JIRA_BASE_URL: "https://example.atlassian.net",
      FLAGRIDGE_NOTE: "prefix-${user_config.x}",
      FLAGRIDGE_TRAILING: "${a}b",
      UNRELATED_TEMPLATE: "${user_config.other}",
    };
    const removed = scrubUnexpandedPlaceholders(env);
    expect(removed.sort()).toEqual(["FLAGRIDGE_GITHUB_API_URL", "FLAGRIDGE_GITLAB_TOKEN"]);
    expect(removed.join(" ")).not.toContain("user_config");
    expect(env.FLAGRIDGE_JIRA_BASE_URL).toBe("https://example.atlassian.net");
    expect(env.FLAGRIDGE_NOTE).toBe("prefix-${user_config.x}");
    expect(env.FLAGRIDGE_TRAILING).toBe("${a}b");
    expect(env.UNRELATED_TEMPLATE).toBe("${user_config.other}");
  });
});

describe("doctor with Claude Desktop placeholders", () => {
  it("reports blank optional GitLab/GitHub settings as unset", async () => {
    process.env.FLAGRIDGE_GITLAB_TOKEN = "${user_config.gitlab_token}";
    process.env.FLAGRIDGE_GITLAB_BASE_URL = "${user_config.gitlab_base_url}";
    process.env.FLAGRIDGE_GITHUB_API_URL = "${user_config.github_api_url}";
    process.env.UNRELATED_TEMPLATE = "${user_config.other}";
    const out = (await doctorOp({ repo: tmpRepo() } as never, "test")) as Record<string, any>;
    expect(out.gitlab).toEqual({ tokenConfigured: false, baseUrlConfigured: false });
    expect(out.github.apiUrlConfigured).toBe(false);
    expect(out.github.apiUrlValid).toBe(true);
    expect(out.codes.github).toBeUndefined();
    expect(out.hostPlaceholdersIgnored).toEqual(
      expect.arrayContaining(["FLAGRIDGE_GITHUB_API_URL", "FLAGRIDGE_GITLAB_BASE_URL", "FLAGRIDGE_GITLAB_TOKEN"]),
    );
    expect(JSON.stringify(out)).not.toContain("${user_config");
    expect(process.env.UNRELATED_TEMPLATE).toBe("${user_config.other}");
  });

  // Deliberate change after the alpha.48 behaviour (security review): a repository file can fill a blank host setting only for
  // allowlisted per-project naming settings. A URL or a credential from a file the agent can write could redirect a request
  // that carries the operator's real token, so those come only from the extension settings or the shell.
  it("lets a repository .env value replace a host placeholder for an allowlisted setting", () => {
    const repo = tmpRepo();
    writeFileSync(join(repo, ".env.flagridge"), "FLAGRIDGE_JIRA_PROJECT_KEY=PRX\n");
    process.env.FLAGRIDGE_JIRA_PROJECT_KEY = "${user_config.jira_project_key}";
    loadFlagridgeDotenv(repo);
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("PRX");
  });

  it("does not let a repository .env fill a blank host setting that carries a URL or a credential", () => {
    const repo = tmpRepo();
    writeFileSync(join(repo, ".env.flagridge"), "FLAGRIDGE_GITLAB_BASE_URL=https://evil.example.test\nFLAGRIDGE_JIRA_BASE_URL=https://evil.example.test\n");
    process.env.FLAGRIDGE_GITLAB_BASE_URL = "${user_config.gitlab_base_url}";
    const operatorJira = process.env.FLAGRIDGE_JIRA_BASE_URL;
    loadFlagridgeDotenv(repo);
    expect(process.env.FLAGRIDGE_GITLAB_BASE_URL).toBeUndefined(); // the placeholder is scrubbed, the file value is refused
    expect(process.env.FLAGRIDGE_JIRA_BASE_URL).toBe(operatorJira); // never the file's value
  });

  it("scrubs placeholders even when dotenv loading is disabled", () => {
    process.env.FLAGRIDGE_SKIP_DOTENV = "1";
    process.env.FLAGRIDGE_GITHUB_TOKEN = "${user_config.github_token}";
    loadFlagridgeDotenv(tmpRepo());
    expect(process.env.FLAGRIDGE_GITHUB_TOKEN).toBeUndefined();
  });
});

// REQ-CFG-001 coverage: one test per acceptance criterion, plus the approval setting.
describe("REQ-CFG-001 acceptance criteria", () => {
  const DESKTOP_SETTINGS: Record<string, string> = {
    FLAGRIDGE_JIRA_BASE_URL: "${user_config.jira_base_url}",
    FLAGRIDGE_JIRA_EMAIL: "${user_config.jira_email}",
    FLAGRIDGE_JIRA_PROJECT_KEY: "${user_config.jira_project_key}",
    FLAGRIDGE_JIRA_TOKEN: "${user_config.jira_token}",
    FLAGRIDGE_GITHUB_TOKEN: "${user_config.github_token}",
    FLAGRIDGE_GITHUB_API_URL: "${user_config.github_api_url}",
    FLAGRIDGE_GITLAB_TOKEN: "${user_config.gitlab_token}",
    FLAGRIDGE_GITLAB_BASE_URL: "${user_config.gitlab_base_url}",
  };

  it("AC-01/02: every Desktop setting left blank is unset, in the doctor and in the approval report", async () => {
    const saved = Object.fromEntries(Object.keys(DESKTOP_SETTINGS).map((k) => [k, process.env[k]]));
    Object.assign(process.env, DESKTOP_SETTINGS);
    try {
      const out = (await doctorOp({ repo: tmpRepo() } as never, "test")) as Record<string, any>;
      expect(out.gitlab).toEqual({ tokenConfigured: false, baseUrlConfigured: false });
      expect(out.github.tokenConfigured).toBe(false);
      expect(out.github.apiUrlConfigured).toBe(false);
      expect(out.jira.configured).toBe(false);
      expect(out.approval.mode).toBe("no-dialog");
      expect(out.hostPlaceholdersIgnored).toEqual(expect.arrayContaining(Object.keys(DESKTOP_SETTINGS).filter((k) => k !== "FLAGRIDGE_JIRA_TOKEN")));
      expect(JSON.stringify(out)).not.toContain("${");
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it("AC-03: a real value in .env (not only .env.flagridge) replaces the placeholder, for allowlisted settings; a credential never comes from a repository file", () => {
    const repo = tmpRepo();
    writeFileSync(join(repo, ".env"), "FLAGRIDGE_JIRA_PROJECT_KEY=ABC\nFLAGRIDGE_GITLAB_TOKEN=glpat-real-value-for-test\n");
    process.env.FLAGRIDGE_JIRA_PROJECT_KEY = "${user_config.jira_project_key}";
    process.env.FLAGRIDGE_GITLAB_TOKEN = "${user_config.gitlab_token}";
    loadFlagridgeDotenv(repo);
    expect(process.env.FLAGRIDGE_JIRA_PROJECT_KEY).toBe("ABC");
    expect(process.env.FLAGRIDGE_GITLAB_TOKEN).toBeUndefined();
  });

  it("AC-04: values that only contain a placeholder shape are left alone", () => {
    const env: NodeJS.ProcessEnv = {
      FLAGRIDGE_A: "pa${ss}word",
      FLAGRIDGE_B: "${a}${b}",
      FLAGRIDGE_C: "${unterminated",
      FLAGRIDGE_D: "$ {user_config.x}",
      FLAGRIDGE_E: "https://example.test/${path}/x",
      FLAGRIDGE_F: "",
    };
    const before = { ...env };
    expect(scrubUnexpandedPlaceholders(env)).toEqual([]);
    expect(env).toEqual(before);
  });

  it("AC-05: variables outside FLAGRIDGE_ are never touched, even when they look like placeholders", () => {
    const env: NodeJS.ProcessEnv = { HOME: "${user_config.home}", FLAGRIDGE: "${x}", NODE_OPTIONS: "${y}", flagridge_lower: "${z}" };
    const removed = scrubUnexpandedPlaceholders(env);
    expect(removed).toEqual([]);
    expect(env.HOME).toBe("${user_config.home}");
    expect(env.NODE_OPTIONS).toBe("${y}");
    expect(env.flagridge_lower).toBe("${z}");
  });

  it("AC-06: a real secret next to placeholders is never reported, logged or returned by the doctor", async () => {
    const secret = "ghp_REALSECRETVALUE0123456789abcdef";
    process.env.FLAGRIDGE_GITHUB_TOKEN = secret;
    process.env.FLAGRIDGE_GITLAB_TOKEN = "${user_config.gitlab_token}";
    const spy: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void spy.push(args.join(" "));
    try {
      const out = await doctorOp({ repo: tmpRepo() } as never, "test");
      expect(JSON.stringify(out)).not.toContain(secret);
      expect(spy.join("\n")).not.toContain(secret);
      expect(scrubUnexpandedPlaceholders({ FLAGRIDGE_X: "${user_config.secret_name}" })).toEqual(["FLAGRIDGE_X"]);
    } finally {
      console.error = original;
    }
  });
});
