import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FLAGRIDGE_TEST_APPROVALS = "1";
// decision journals go to a throwaway home, never the real one
process.env.FLAGRIDGE_STATE_HOME ??= mkdtempSync(join(tmpdir(), "flagridge-test-home-"));
