# OCI Companion 3.3 security design

This document describes the shipped implementation, not an independent security certification.

## Threat model and boundaries

Protect credential confidentiality and integrity when an attacker obtains browser-profile files,
selected team JSON files or encrypted exports without the vault password or live session key.
No application backend, telemetry, Chrome Sync or remote code is introduced. Oracle receives
selected login fields through its normal HTTPS page. PC local-file synchronization remains external; optional OneDrive transport reads the encrypted original directly from Microsoft Graph.

An unlocked compromised device/extension, malicious code with access to the login page DOM,
OS swap or memory dumps, clipboard history, weak/reused passwords, authorized team members,
old plaintext backups and authenticated old-file replay are outside this guarantee. Vault lock
does not log out OCI. Password/code co-storage still reduces MFA-factor independence.

## Envelope and cryptographic operations

`lib/vault-crypto.js` uses browser Web Crypto only. Envelope `oci-companion-vault`, version1,
contains a random UUID, fixed algorithm identifiers, PBKDF2-HMAC-SHA-256 parameters,
16-byte random salt, encrypted32-byte random data key, and encrypted normalized account or CLI catalog JSON.
PBKDF2 uses600,000 iterations; parsing accepts600,000–2,000,000 to prevent downgrade and
unbounded work. New passwords require12+ characters, maximum512; long unique passphrases
are recommended. There is no server verifier, recovery secret or password cache.

Both data-key wrapping and profile encryption use AES-256-GCM with fresh random12-byte IVs
and128-bit authentication tags. AAD canonically binds format/version/vaultID/purpose/KDF.
Envelope shape, base64 canonical form, algorithms and size are strictly checked before KDF.
Inner data retains the512KiB/300-profile limits; envelope input is bounded to1MiB.
Unknown encrypted formats never fall back to legacy parsing.

Password change creates a fresh data key, salt and vaultID and reencrypts the whole payload.
Rewrapping the old data key alone would let someone holding an old file/password decrypt
future files. Old credentials and past versions nevertheless remain usable until separately
revoked at OCI and access to shared storage is withdrawn.

## Key lifecycle and plaintext

Personal ciphertext is stored in `chrome.storage.local.personalVault`; team ciphertext is in
the selected file. The independent CLI catalog uses another encrypted selected file and a separate IndexedDB handle slot. File handles remain in IndexedDB. No clear password or unwrapped key is
stored in local/sync storage, IndexedDB, exports, URLs or installer backups.

Unwrapped data keys are kept in **chrome.storage.session**, which Chrome documents as
in-memory, and are restricted to TRUSTED_CONTEXTS. This deliberately survives MV3 worker
suspension without an offscreen keepalive or persistent key cache. The password is used only
to derive a nonextractable wrapping CryptoKey and cleared from UI fields after the attempt.
JavaScript garbage collection and OS memory erasure are not claimed to be controllable.

The UI keeps decrypted records/drafts only while unlocked. Login jobs keep one selected
profile in session memory for at most3minutes. Each vault key has a fixed14-hour deadline from
an explicit authenticated unlock, never extended by interaction. The alarm tracks the earliest
live deadline; expiry removes that vault's key/jobs/status without extending or locking other
vaults. Access checks enforce deadlines even if alarms are delayed. Browser restart/reload/update,
explicit Alt+L/lock and supported device locked events clear all keys sooner. Ordinary idle does
not lock. Device lock delivery is platform/browser-dependent and not a substitute for a tested
OS lock policy. A session epoch invalidates
pending KDF results, stale editors and queued job writes. A mutex serializes key/deadline operations;
commit guards prevent a completed KDF from reinstalling a key after lock. START and bulk-write requests are also bound to their originating vaultID/unlock epoch, so a queued request cannot regain authority after a later unlock.

Lock scrubs customer list/detail DOM, inputs and staged data, removes keys/job/status/identity
cache, and sends cancellation to tracked content drivers. The engine checks cancellation
through asynchronous validation and before submit; fields already delivered to Oracle's DOM
cannot be recalled. Learned identity bindings and last-used metadata are memory-only; old
persistent metadata is removed on update. Content scripts cannot read local/session stores
and receive stage fields only after current document/origin/window checks. Every CLAIM also
rereads the encrypted source, binding and normalized selected-profile fingerprint, stopping
when credentials, file password/key or the source change.

## Migration, sharing and exports

Legacy data is never automatically displayed for use. A leftover personal plaintext list must
be protected before opening a team source. Personal migration writes verified ciphertext,
reads/decrypts it, then removes `profiles`; an interruption can temporarily retain both forms.
The next authenticated unlock verifies exact equality before cleanup; divergent copies stop
without deleting either. Unsupported/corrupt input does not create an empty replacement.

Team migration requests actual browser write permission within the submit gesture, performs
revision/binding checks, writes through createWritable and verifies readback before success.
No automatic plaintext backup is created. Previously authenticated encrypted team bindings
are marked with nonsensitive local pins so a plaintext/empty downgrade is rejected. Pins do
not prevent replay of an older valid encrypted file. Existing user backups/OneDrive history
and disk remnants are not securely erased; operators must manage and rotate exposed secrets.

Team files use a separately chosen shared password. All holders can decrypt all entries;
there is no per-user authorization, audit service, remote wipe or distributed revocation.
Existing write serialization/revision checks protect local concurrent changes and preserve
newer data, but are not a cross-PC lock or proof of OneDrive upload completion.

Exports are authenticated encrypted envelopes. Import requires an unlocked destination and,
for encrypted input, its source password. Legacy JSON import is explicit and warns that the
original stays plaintext. Templates contain placeholders only. Native file/host permissions
remain user-controlled. CSP/packaging integrity is defense in depth, not proof against all
exfiltration or supply-chain compromise.

## Account schema and independent CLI file

The encrypted envelope/version/KDF remain compatible with2.x. Account payload schema2 adds
folders and folder references inside authenticated ciphertext. Reading schema1 is supported;
editing in3.0 writes schema2. All team members must upgrade before shared-file editing because
older clients cannot open schema2. Import validates folder references; moves retain credentials
and existing domains. Secret whitespace and leading zeroes remain opaque through TSV parsing.

CLI catalogs have an authenticated `kind: cli` payload and their own selected file/connection/key.
Account and CLI source kinds are checked before writes; choosing the wrong file cannot convert
or overwrite it. File CAS, binding checks, downgrade pins, bounded parsing and fresh readback
apply to CLI writes too. Runtime input values are memory-only, not persisted as CLI defaults.
Folder defaults and explicit custom-command defaults intentionally persist in encrypted files.

The extension only generates/copies Linux Bash. It does not hold an OCI API key or authenticate
an OCI CLI profile, call a resource API, execute a subprocess or start a local helper. Generated
scripts inherit Cloud Shell authentication; optional local profile/region flags are quoted array
arguments. Runtime resource lookup uses full compartment paths, exact names, all result pages
and uniqueness checks; no first-result fallback. User values are single-quoted assignments,
never eval or unescaped template substitution. Shared macro lookups run once per script. Builtin
commands are read-only. Custom Bash is executable user code: it is visibly labeled and previewable,
not claimed safe/read-only. Macro references compare revision plus normalized command snapshots
(excluding only folder metadata), requiring review after actual command changes. These checks
prevent accidental stale references, not malicious authorized file authors. Clipboard history and
terminal execution are outside the vault; no password/Bypass/master-key bindings are provided.

## CLI workspace and appearance isolation (3.0.1)

CLI appearance uses an independent `appearanceBySource.cli` record and starts with a mint
accent, rather than inheriting personal/team or legacy backgrounds. Color, brightness, photo
and transparency are browser-local UI preferences outside encrypted files. `uiWorkspace`
remembers the last account/CLI view without account names or runtime input. CLI settings expose
only appearance, its file manager and CLI help. First-run CLI does not create/select an account
vault. CLI source reads/writes do not consult account settings; background account refreshes
are skipped while CLI is active. Account-only key expiry scrubs only account drafts/dialogs;
manual/global lock, browser restart and device-lock policy still apply to every vault.

## Evidence and sources

Web Crypto vectors and negative tests include independently generated Python cryptography
AESGCM/hashlib fixtures in both directions, not just a self-roundtrip. Browser integration uses
synthetic credentials, real encrypted storage/handles and controlled lock races. Disposable
per-file permission records model native consent; actual customer OS/OneDrive/Android and
physical device-lock behavior are separate verification boundaries.

- [OWASP PBKDF2 guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2)
- [AES-GCM IV and AAD](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)
- [Chrome local/session storage](https://developer.chrome.com/docs/extensions/reference/api/storage)
- [Chrome idle API](https://developer.chrome.com/docs/extensions/reference/api/idle)
- [Shared DOM boundary](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Oracle bypass expiry/use controls](https://docs.oracle.com/en-us/iaas/Content/Identity/users/generate-bypass-codes-user-accounts.htm)

## Appearance preferences in2.1

Personal/team colors and optional local photo are separate, unencrypted UI preferences in chrome.storage.local.appearanceBySource. They remain visible while the credential vault is locked and are not part of team files or encrypted exports. Do not choose a sensitive photo if it must be protected by the vault password. JPG/PNG/WebP input (10MiB maximum,40million pixels) is decoded and rasterized locally to at most1600px/1MiB WebP, stripping original file paths and metadata. Remote URLs and SVG are not accepted; no host permissions, network access or cryptographic settings are changed.

## 3.2.0 file lifetime, authentication checks and optional update traffic

Normal team login holds an extension-origin document open until its bounded login job ends. This preserves an existing one-time grant while the popup closes; it does not persist or synthesize browser permission. The hold document reads no account, ciphertext, path or key. Actual source binding/vault/epoch/authentication fields are checked before every release of stage fields, with cosmetic alias/folder/order excluded. Access/read/lock failures fail closed and have separate safe reason codes. Direct tenant URLs contain only the tenancy; they are navigation intent rather than proof of Oracle authentication. Exact broker session matching and real broker tenancy claims still gate broker secret fields.

The optional updater adds outbound, unauthenticated public GitHub GET requests to the fixed repository latest-release API and exact Install.cmd asset, with cookies omitted and no referrer. It never reads vaults. GitHub can see IP and ordinary HTTP metadata. Permission is requested from a click; checks can run every six hours after consent and can be disabled. No server, telemetry, Chrome sync or fetched script execution is introduced. Only uploaded stable exact-repository versioned CMD assets with bounded size and mandatory SHA-256 metadata are accepted. The verified byte buffer is passed to the native Downloads API; owned download ID, complete/safe state, fixed path and buffer URL hash are rechecked before an explicit click can request native open. Native danger review is not auto-accepted. A locally compromised file/Downloads DB, compromised browser, or compromised GitHub repository/release account is outside this trust boundary; a hash from the same release is not an independent publisher signature. No silent installation, process completion detection or browser grant bypass is claimed. Reload remains a separate installation-complete user action.

## Optional OneDrive transport (3.3.0)

Read [the connection and Microsoft app guide](ONEDRIVE.md) before granting access. This transport is an explicit user choice, uses the organization’s registered public app, and sends device-code/token requests only to fixed Microsoft authority endpoints. The Graph sharing-link API requires delegated Files.ReadWrite, while shipped file operations are GET-only. There is no broader-scope retry, developer backend or embedded app secret. Organization policies and consent remain native boundaries.

Encrypted source text, ETag, display name, public app/tenant IDs and drive/item IDs persist in IndexedDB. Sharing URLs and download capabilities are not saved. The encrypted cache is not an offline fallback: each read checks current metadata; denied/offline/expired/changed/malformed sources block credential release. Authenticated old-file replay remains outside the cryptographic guarantee. Mobile editing/password changes stay disabled.

Access/refresh/device tokens stay in trusted chrome.storage.session, never chrome.storage.local or IDB. A fixed14hour authorization deadline is independent of each vault key’s deadline. Expiry, global lock and browser restart remove authorization; late token responses cannot restore a cleared epoch. Optional clipboardWrite is requested only on explicit OneDrive CLI copy because network reads can outlive a transient user gesture. Clipboard/history risks remain unchanged.

Microsoft API/download origins are optional and checked against fixed allowlists. Downloads omit Bearer/cookies/referrer, reject redirects and enforce1MiB; metadata/auth are bounded64KiB. Graph uses Bearer only at graph.microsoft.com.429 establishes a session retry deadline. No OCI content scripts are registered on Microsoft hosts. No customer data was used in development or embedded in the package. Actual Entra consent, physical Android API behavior and real OneDrive files need user-environment validation.
