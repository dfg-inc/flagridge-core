import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { repositoryKey, securityStateHome, securityStateInsideRepository } from "./user-approval.js";

/**
 * The workflow event log: what called which tool, when, how long it took and how it ended, under one trace ID per Work Item.
 *
 * It is for diagnosis (why did the process stop, what was the last call), for recovery to know where a run was, and for a
 * dashboard to read. It is never evidence: nothing in Flagridge reads it to decide whether an action may run, whether an
 * acceptance counts, or what the user approved (that is the decision journal and the ledger, user-approval.ts). It lives
 * next to them, outside the repository, so a program that writes the repository cannot rewrite it, and every line carries
 * the hash of the line before it, so an edit or a deletion shows up when the log is read. A program running as the user can
 * still write the file (see securityStateHome); the chain makes that visible, it does not prevent it.
 *
 * A record holds no argument values, no tool output and no credentials: only the tool name, the workflow action name, the
 * role, the outcome status, an error code and the duration. Every free-text field is checked against a fixed shape before it
 * is written.
 */
export const WORKFLOW_EVENT_VERSION = 1;
export type WorkflowEventStatus = "ok" | "error" | "blocked";

export type WorkflowEvent = {
  v: typeof WORKFLOW_EVENT_VERSION;
  /** 1 for the first line of a file; each line adds one. */
  seq: number;
  at: string;
  /** 32 hex characters, the same for every call on one Work Item. */
  traceId: string;
  /** 16 hex characters, one per tool call. */
  callId: string;
  workItemId: string | null;
  tool: string;
  role: string;
  /** The workflow action name (record-decision, verify-stories), when the call had one. */
  action: string | null;
  status: WorkflowEventStatus;
  /** The envelope error code of a failed or blocked call. */
  code: string | null;
  durationMs: number;
  /** sha256 (hex) of the previous line as written; 64 zeros for the first. */
  prev: string;
};

export type WorkflowEventInput = {
  tool: string;
  role: string;
  status: WorkflowEventStatus;
  durationMs: number;
  workItemId?: string | null;
  action?: string | null;
  code?: string | null;
  traceId?: string;
  callId?: string;
  now?: Date;
};

const ZERO = "0".repeat(64);
const WORK_ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TOOL = /^[A-Za-z0-9_.:-]{1,100}$/;
const ROLE = /^[a-z][a-z0-9_-]{0,31}$/;
const ACTION = /^[a-z][a-z0-9-]{0,63}$/;
const CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const TRACE_ID = /^[0-9a-f]{32}$/;
const CALL_ID = /^[0-9a-f]{16}$/;
/** A log is capped: past this size new events are dropped (the log is a diagnostic aid, not a record that must be complete). */
export const MAX_EVENT_FILE_BYTES = 8 * 1024 * 1024;
const LOCK_STALE_MS = 10_000;

const sha = (raw: string): string => createHash("sha256").update(raw, "utf8").digest("hex");
export const newTraceId = (): string => randomBytes(16).toString("hex");
export const newCallId = (): string => randomBytes(8).toString("hex");

/** The file name for a Work Item. An id that is not a plain identifier never reaches the file system as a path. */
function fileName(workItemId: string | null | undefined): string {
  if (!workItemId) return "_no-work-item";
  return WORK_ITEM_ID.test(workItemId) ? workItemId : `_invalid-${sha(workItemId).slice(0, 12)}`;
}

/** `<security state home>/events/<repository key>/<work item id>.jsonl`, keyed by the repository's identity like the decision journal. */
export function workflowEventsPath(repo: string, workItemId: string | null | undefined): string {
  return join(securityStateHome(), "events", repositoryKey(repo), `${fileName(workItemId)}.jsonl`);
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** One writer at a time per file, so two processes cannot both append after the same line and fork the chain. */
function withLock<T>(path: string, run: () => T): T | null {
  const lock = `${path}.lock`;
  let fd: number | undefined;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true });
      } catch {
        /* the lock went away: try again */
      }
      sleep(25);
    }
  }
  if (fd === undefined) return null;
  try {
    return run();
  } finally {
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}

function lastLine(raw: string): { text: string; event: WorkflowEvent } | null {
  const lines = raw.split("\n").filter((line) => line.length > 0);
  const text = lines[lines.length - 1];
  if (text === undefined) return null;
  const event = parseEvent(text);
  return event ? { text, event } : null;
}

function parseEvent(text: string): WorkflowEvent | null {
  try {
    const value = JSON.parse(text) as Partial<WorkflowEvent>;
    if (
      value.v !== WORKFLOW_EVENT_VERSION ||
      typeof value.seq !== "number" ||
      typeof value.at !== "string" ||
      typeof value.traceId !== "string" ||
      !TRACE_ID.test(value.traceId) ||
      typeof value.callId !== "string" ||
      typeof value.tool !== "string" ||
      typeof value.prev !== "string"
    ) {
      return null;
    }
    return value as WorkflowEvent;
  } catch {
    return null;
  }
}

/**
 * Append one event. Never throws: a failure to log must not fail the tool call, so the result is null when the event was not
 * written (no place for the state, the state home is inside the repository, the file is full, the lock could not be taken, the
 * disk refused). Like the journal and the ledger it is never written where the repository's own contents can edit it.
 */
export function recordWorkflowEvent(repo: string, input: WorkflowEventInput): WorkflowEvent | null {
  try {
    if (securityStateInsideRepository(repo)) return null;
    const workItemId = input.workItemId ?? null;
    const path = workflowEventsPath(repo, workItemId);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    return withLock(path, () => {
      const raw = existsSync(path) ? readFileSync(path, "utf8") : "";
      if (Buffer.byteLength(raw, "utf8") > MAX_EVENT_FILE_BYTES) return null;
      const last = lastLine(raw);
      const traceId =
        input.traceId && TRACE_ID.test(input.traceId)
          ? input.traceId
          : workItemId && last
            ? last.event.traceId
            : newTraceId();
      const event: WorkflowEvent = {
        v: WORKFLOW_EVENT_VERSION,
        seq: last ? last.event.seq + 1 : 1,
        at: (input.now ?? new Date()).toISOString(),
        traceId,
        callId: input.callId && CALL_ID.test(input.callId) ? input.callId : newCallId(),
        workItemId: workItemId && WORK_ITEM_ID.test(workItemId) ? workItemId : null,
        tool: TOOL.test(input.tool) ? input.tool : "_invalid",
        role: ROLE.test(input.role) ? input.role : "_invalid",
        action: input.action && ACTION.test(input.action) ? input.action : null,
        status: input.status,
        code: input.code && CODE.test(input.code) ? input.code : null,
        durationMs: Math.max(0, Math.round(Number.isFinite(input.durationMs) ? input.durationMs : 0)),
        prev: last ? sha(last.text) : ZERO,
      };
      const fd = openSync(path, "a", 0o600);
      try {
        writeSync(fd, `${JSON.stringify(event)}\n`);
      } finally {
        closeSync(fd);
      }
      try {
        chmodSync(path, 0o600);
      } catch {
        /* best effort on file systems without modes */
      }
      return event;
    });
  } catch {
    return null;
  }
}

export type WorkflowEventLog = {
  path: string;
  events: WorkflowEvent[];
  /** Whether every line follows the one before it (sequence number and hash). false is evidence of an edit, a deletion or a fork. */
  chain: { ok: boolean; checked: number; brokenAtSeq?: number; reason?: string };
  /** Lines that are not a valid event. */
  malformed: number;
  /** True when the filter or the limit left out lines that exist. */
  truncated: boolean;
  /** Set when the log was not read: Flagridge's state home would be inside the repository, where the repository can edit it. */
  unavailable?: string;
};

/**
 * Read a Work Item's log and check its chain. `traceId` keeps only that trace; `limit` keeps the newest events (default 200,
 * at most 1000). The chain is always checked over the whole file, whatever the filter.
 */
export function readWorkflowEvents(
  repo: string,
  workItemId: string | null | undefined,
  options: { traceId?: string; limit?: number } = {},
): WorkflowEventLog {
  const path = workflowEventsPath(repo, workItemId);
  const log: WorkflowEventLog = { path, events: [], chain: { ok: true, checked: 0 }, malformed: 0, truncated: false };
  const inside = securityStateInsideRepository(repo);
  if (inside) return { ...log, unavailable: `the state home (${inside}) is inside the repository, where the repository's own contents can edit it` };
  if (!existsSync(path)) return log;
  const lines = readFileSync(path, "utf8").split("\n").filter((line) => line.length > 0);
  let previousText: string | undefined;
  let previousSeq = 0;
  const all: WorkflowEvent[] = [];
  for (const text of lines) {
    const event = parseEvent(text);
    if (!event) {
      log.malformed += 1;
      log.chain = { ok: false, checked: log.chain.checked, reason: "a line is not a valid event" };
      previousText = text;
      continue;
    }
    log.chain.checked += 1;
    const expectedPrev = previousText === undefined ? ZERO : sha(previousText);
    if (log.chain.ok && (event.prev !== expectedPrev || event.seq !== previousSeq + 1)) {
      log.chain = {
        ok: false,
        checked: log.chain.checked,
        brokenAtSeq: event.seq,
        reason: event.seq !== previousSeq + 1 ? "the sequence number does not follow the line before" : "the hash of the line before does not match",
      };
    }
    previousText = text;
    previousSeq = event.seq;
    all.push(event);
  }
  const filtered = options.traceId ? all.filter((event) => event.traceId === options.traceId) : all;
  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? 200)), 1000);
  log.events = filtered.slice(-limit);
  log.truncated = log.events.length < all.length;
  return log;
}
