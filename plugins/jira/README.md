# flagridge-jira

Jira Server integration for Flagridge (WBS 3.x). Licensed under Apache-2.0 (see the repository LICENSE); it ships inside the Flagridge Runtime and is not a standalone role plugin.

## Config

| Env | Required | Description |
|-----|----------|-------------|
| `FLAGRIDGE_JIRA_BASE_URL` | yes | Jira Server base URL (no trailing slash) |
| `FLAGRIDGE_JIRA_TOKEN` | yes | Personal access / bearer token |
| `FLAGRIDGE_JIRA_PROJECT_KEY` | yes | Default project key |

Optional `.project` jira fields may override later.

## Live smoke

See **`docs/JIRA_LIVE.md`**. Default command is dry-run (connect → read → preview). Mutations require `--allow-mutate --confirm-mutate YES`.

```bash
npm run build -w @flagridge/jira
npm run live-smoke -w @flagridge/jira
```

## Human gate

All mutating methods build a preview. Writes run only through `confirmAndExecute(preview, confirmer)` after the human approves.

## API

- `verifyConnection()`
- `createFeature` / `createStory` / `linkIssues` / `setFixVersion` / `setArchitectEstimate` / `attachDecisionLink`
- `readFeatureStatuses` (read-only)

Targets Jira Server REST API style (`/rest/api/2/...`).
