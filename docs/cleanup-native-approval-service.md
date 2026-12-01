# Removing the native Approval Service from a Mac

Flagridge no longer has a native Approval Service, an OS broker, a LaunchDaemon, a `_flagridgeapproval` account, WebAuthn enrollment or a `.pkg` installer. Approvals are given by you in the MCP client (`docs/user-approval.md`).

Nothing in the repositories installs, uses or needs any of this, and **no Flagridge tool runs anything below**: these are the commands for you to run, one at a time, only if you started installing the service on your Mac. Every `sudo` line is yours to read first. Read each check before the removal that follows it.

Where the first installation attempt stopped (account check refused a correct account), the installer may have left: the account and group `_flagridgeapproval` (UID/GID in the 200s), the unpacked files under `/Library/Application Support/Flagridge/ApprovalService`, the log directory, a package receipt, the staging copy of the package and possibly a LaunchDaemon plist. The service was **not** registered with launchd in that run, so there is normally no process to stop.

## 1. See what is there (no changes)

```bash
launchctl print system/co.flagridge.approval-service 2>&1 | head -3
```
`Could not find service` means it is not loaded.

```bash
ls -la "/Library/LaunchDaemons/co.flagridge.approval-service.plist" "/Library/Application Support/Flagridge" "/private/var/log/flagridge-approval" /private/var/root/flagridge-staging 2>&1
```

```bash
dscl . -read /Users/_flagridgeapproval UniqueID PrimaryGroupID UserShell IsHidden 2>&1; dscl . -read /Groups/_flagridgeapproval PrimaryGroupID 2>&1
```

```bash
pkgutil --pkgs | grep -i flagridge
```
The receipt identifier is `co.flagridge.approval-service`.

## 2. Keep anything you might want (optional)

The state directory holds a signing key, operator enrollments and an approval ledger that nothing uses any more. If you want a record of them before they are deleted, make a root-only copy:

```bash
sudo tar -C "/Library/Application Support/Flagridge" -czf "$HOME/flagridge-approval-service-backup.tgz" ApprovalService && sudo chown "$USER" "$HOME/flagridge-approval-service-backup.tgz" && chmod 600 "$HOME/flagridge-approval-service-backup.tgz"
```
It contains a private key: store it somewhere safe or delete it when you no longer need it.

## 3. Stop it, if it was ever loaded

```bash
sudo launchctl bootout system "/Library/LaunchDaemons/co.flagridge.approval-service.plist"
```
Fails harmlessly with `No such process` when it is not loaded.

## 4. Remove the files

```bash
sudo rm -f "/Library/LaunchDaemons/co.flagridge.approval-service.plist"
```

```bash
sudo rm -rf "/Library/Application Support/Flagridge/ApprovalService"
```

```bash
sudo rm -rf "/private/var/log/flagridge-approval"
```

The parent folder `/Library/Application Support/Flagridge` belongs to the service only. Remove it if it is now empty:

```bash
sudo rmdir "/Library/Application Support/Flagridge" 2>&1
```

The staged copy of the package and your unpacked inspection copy:

```bash
sudo rm -rf /private/var/root/flagridge-staging /tmp/flagridge-pkg-inspect
```

## 5. Remove the service account

Only the account `_flagridgeapproval` that you saw in step 1 with a shell of `/usr/bin/false`:

```bash
sudo dscl . -delete /Users/_flagridgeapproval
```

```bash
sudo dscl . -delete /Groups/_flagridgeapproval
```

## 6. Forget the package receipt

```bash
sudo pkgutil --forget co.flagridge.approval-service
```

## 7. Check that nothing is left

```bash
dscl . -read /Users/_flagridgeapproval 2>&1 | head -1; dscl . -read /Groups/_flagridgeapproval 2>&1 | head -1
```
Both must say the record was not found (`eDSRecordNotFound`).

```bash
ls "/Library/LaunchDaemons" | grep -i flagridge; ls "/Library/Application Support" | grep -i flagridge; ls /private/var/log | grep -i flagridge; pkgutil --pkgs | grep -i flagridge
```
Nothing should be printed.

## 8. Settings that no longer exist

- The Claude Desktop extension settings *Security mode*, *Approval broker shared folder*, *Approval trust anchor*, *Approval ledger path* and *Operator approval page URL* are gone. As of 0.1.0-alpha.49.2 the extension has no approval settings at all: approval happens only in the client's own dialog. Extension values you entered earlier are ignored.
- Environment variables `FLAGRIDGE_SECURITY_MODE`, `FLAGRIDGE_BROKER_*`, `FLAGRIDGE_APPROVAL_SERVICE_ENDPOINT`, `FLAGRIDGE_APPROVAL_PUBLIC_KEY*`, `FLAGRIDGE_APPROVAL_LEDGER`, `FLAGRIDGE_OPERATOR_URL` are no longer read. Remove them from your shell profile and from any `.env` you wrote.
- Any browser bookmark for `http://localhost:8780` (the old operator page) can go; nothing listens there now.
- The repository folder `.flagridge/approvals/` can hold files from the old stored-approval flow (for example `harness-*.json`) or from the first version of the decision log (`decisions.jsonl`); they authorize nothing and can be deleted. The decision journal now lives outside the repository, in `~/.flagridge/decisions/`.
