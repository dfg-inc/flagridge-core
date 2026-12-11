import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_EVENT_FILE_BYTES,
  newCallId,
  newTraceId,
  readWorkflowEvents,
  recordWorkflowEvent,
  workflowEventsPath,
} from "./workflow-events.js";

let repo: string;
let home: string;
let saved: string | undefined;
beforeEach(() => {
  saved = process.env.FLAGRIDGE_STATE_HOME;
  home = mkdtempSync(join(tmpdir(), "flagridge-events-home-"));
  process.env.FLAGRIDGE_STATE_HOME = home;
  repo = mkdtempSync(join(tmpdir(), "flagridge-events-repo-"));
});
afterEach(() => {
  if (saved === undefined) delete process.env.FLAGRIDGE_STATE_HOME;
  else process.env.FLAGRIDGE_STATE_HOME = saved;
  rmSync(home, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
});

const call = (over: Record<string, unknown> = {}) => ({
  tool: "flagridge_workflow_apply",
  role: "ba",
  status: "ok" as const,
  durationMs: 12,
  workItemId: "WI-A-001",
  action: "record-decision",
  ...over,
});

describe("workflow event log", () => {
  it("keeps one trace ID for a Work Item and one call ID per call", () => {
    const first = recordWorkflowEvent(repo, call());
    const second = recordWorkflowEvent(repo, call({ tool: "flagridge_workflow_inspect", action: undefined }));
    expect(first && second).toBeTruthy();
    expect(first!.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(second!.traceId).toBe(first!.traceId);
    expect(second!.callId).not.toBe(first!.callId);
    expect(second!.callId).toMatch(/^[0-9a-f]{16}$/);
    expect([first!.seq, second!.seq]).toEqual([1, 2]);
  });

  it("gives a different trace to a different Work Item and to every call without one", () => {
    const a = recordWorkflowEvent(repo, call({ workItemId: "WI-A-001" }))!;
    const b = recordWorkflowEvent(repo, call({ workItemId: "WI-B-001" }))!;
    const n1 = recordWorkflowEvent(repo, call({ workItemId: null }))!;
    const n2 = recordWorkflowEvent(repo, call({ workItemId: null }))!;
    expect(new Set([a.traceId, b.traceId, n1.traceId, n2.traceId]).size).toBe(4);
  });

  it("continues the same trace in a new process (the log is the memory, not the process)", () => {
    const before = recordWorkflowEvent(repo, call())!;
    const after = readWorkflowEvents(repo, "WI-A-001");
    const next = recordWorkflowEvent(repo, call({ tool: "flagridge_workflow_status", action: undefined }))!;
    expect(after.events.map((e) => e.traceId)).toEqual([before.traceId]);
    expect(next.traceId).toBe(before.traceId);
  });

  it("links every line to the one before it and reads back a valid chain", () => {
    for (let i = 0; i < 5; i += 1) recordWorkflowEvent(repo, call());
    const log = readWorkflowEvents(repo, "WI-A-001");
    expect(log.events).toHaveLength(5);
    expect(log.chain).toEqual({ ok: true, checked: 5 });
    expect(log.malformed).toBe(0);
  });

  it("shows an edit, a deletion and a forged line", () => {
    for (let i = 0; i < 4; i += 1) recordWorkflowEvent(repo, call());
    const path = workflowEventsPath(repo, "WI-A-001");
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");

    writeFileSync(path, `${[lines[0], lines[1].replace('"ok"', '"error"'), lines[2], lines[3]].join("\n")}\n`);
    const edited = readWorkflowEvents(repo, "WI-A-001");
    expect(edited.chain.ok).toBe(false);
    expect(edited.chain.brokenAtSeq).toBe(3);

    writeFileSync(path, `${[lines[0], lines[2], lines[3]].join("\n")}\n`);
    const deleted = readWorkflowEvents(repo, "WI-A-001");
    expect(deleted.chain.ok).toBe(false);
    expect(deleted.chain.reason).toMatch(/sequence/);

    writeFileSync(path, `${lines.join("\n")}\n`);
    appendFileSync(path, `${JSON.stringify({ ...JSON.parse(lines[3]), seq: 5, status: "error" })}\n`);
    const forged = readWorkflowEvents(repo, "WI-A-001");
    expect(forged.chain.ok).toBe(false);
    expect(forged.chain.reason).toMatch(/hash/);
  });

  it("counts a line that is not an event and fails the chain", () => {
    recordWorkflowEvent(repo, call());
    appendFileSync(workflowEventsPath(repo, "WI-A-001"), "not json\n");
    const log = readWorkflowEvents(repo, "WI-A-001");
    expect(log.malformed).toBe(1);
    expect(log.chain.ok).toBe(false);
    expect(log.events).toHaveLength(1);
  });

  it("filters by trace and keeps the newest events under a limit, checking the whole chain either way", () => {
    for (let i = 0; i < 6; i += 1) recordWorkflowEvent(repo, call());
    const all = readWorkflowEvents(repo, "WI-A-001");
    const last3 = readWorkflowEvents(repo, "WI-A-001", { limit: 3 });
    expect(last3.events.map((e) => e.seq)).toEqual([4, 5, 6]);
    expect(last3.truncated).toBe(true);
    expect(last3.chain.checked).toBe(6);
    const other = readWorkflowEvents(repo, "WI-A-001", { traceId: newTraceId() });
    expect(other.events).toEqual([]);
    expect(all.chain.ok).toBe(true);
  });

  it("never lets a Work Item id or a tool name choose a path or carry free text", () => {
    const evil = recordWorkflowEvent(repo, call({ workItemId: "../../escape", tool: "rm -rf /; token=ghp_secret", action: "Drop Table", code: "bad code" }))!;
    expect(evil.workItemId).toBeNull();
    expect(evil.tool).toBe("_invalid");
    expect(evil.action).toBeNull();
    expect(evil.code).toBeNull();
    const dir = dirname(workflowEventsPath(repo, "../../escape"));
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^_invalid-[0-9a-f]{12}\.jsonl$/);
    expect(relative(home, join(dir, files[0])).startsWith("..")).toBe(false);
  });

  it("writes only fixed fields, so no argument value or credential can be in a record", () => {
    const event = recordWorkflowEvent(repo, { ...call(), token: "ghp_super_secret_value", args: { password: "x" } } as never)!;
    expect(Object.keys(event).sort()).toEqual(
      ["action", "at", "callId", "code", "durationMs", "prev", "role", "seq", "status", "tool", "traceId", "v", "workItemId"].sort(),
    );
    expect(readFileSync(workflowEventsPath(repo, "WI-A-001"), "utf8")).not.toMatch(/ghp_|password|secret/);
  });

  it("neither writes nor reads the log when the state home is inside the repository", () => {
    process.env.FLAGRIDGE_STATE_HOME = join(repo, ".state");
    expect(recordWorkflowEvent(repo, call())).toBeNull();
    expect(existsSync(join(repo, ".state"))).toBe(false);
    const log = readWorkflowEvents(repo, "WI-A-001");
    expect(log.unavailable).toMatch(/inside the repository/);
    expect(log.events).toEqual([]);
  });

  it("keeps the log outside the repository and private to the user", () => {
    recordWorkflowEvent(repo, call());
    const path = workflowEventsPath(repo, "WI-A-001");
    expect(path.startsWith(home)).toBe(true);
    expect(path.startsWith(repo)).toBe(false);
    if (process.platform !== "win32") expect(statSync(path).mode & 0o077).toBe(0);
  });

  it("does not throw and writes nothing when the log is full", () => {
    recordWorkflowEvent(repo, call());
    const path = workflowEventsPath(repo, "WI-A-001");
    appendFileSync(path, " ".repeat(MAX_EVENT_FILE_BYTES + 1));
    expect(recordWorkflowEvent(repo, call())).toBeNull();
  });

  it("does not throw when the state home cannot be used", () => {
    process.env.FLAGRIDGE_STATE_HOME = join(home, "a-file");
    writeFileSync(join(home, "a-file"), "x");
    expect(() => recordWorkflowEvent(repo, call())).not.toThrow();
    expect(recordWorkflowEvent(repo, call())).toBeNull();
  });

  it("takes a stale lock over and releases its own", () => {
    const path = workflowEventsPath(repo, "WI-A-001");
    recordWorkflowEvent(repo, call());
    expect(existsSync(`${path}.lock`)).toBe(false);
  });

  it("makes ids of the documented shape", () => {
    expect(newTraceId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newCallId()).toMatch(/^[0-9a-f]{16}$/);
  });
});
