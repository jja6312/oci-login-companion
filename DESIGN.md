# OCI Companion interface

Refinement of the user's approved Proton-style vault, not a redesign. Operate mode. The user's explicit screenshot and configurable colors take priority over generic palette preferences.

IBM Plex Sans with system Korean fallback. Existing dark surfaces #191825/#1c1b2a/#232235, accent default#a477ff, optional light mode. Keep two-column popup, search field, tenancy-first rows, credential/bypass detail and one login action. Customer alias is a basic edit field, a row subline and searchable; tenancy remains primary to distinguish accounts.

A44px utility row below search holds bulk registration left and six round theme swatches right. These change the same appearance value as settings and are keyboard-focusable buttons with pressed state. Popup remains780x580; reduce interior spacing to keep login and hint visible.

Bulk registration uses one focused dialog because it holds multiline credentials that must be reviewed before saving. Six parallel columns on wide desktop, three at popup/tablet widths, two on small tablet and one at390px. Required tenancy/user/password/code; alias/domain optional. Visible row counts, masked secret textareas, nonsecret table review, persistent footer save/cancel. No remote fonts, illustrative customer data, marketing claims or new brand assets.

Verification: real extension in disposable Linux Chromium; review780x580 popup, desktop1200, tablet768 and phone390. Example.invalid accounts and clearly fictional customer aliases only. Windows/Brave hardware shortcut UI and actual customer OCI are separate unverified boundaries.

Empty personal state: remove the mark, heading, paragraph and left-side add/import instruction. Only the existing Add account action with Alt+N remains. Preserve the other controls and approved layout.

1.2.2: keep the approved layout. Add one diagnostic-copy action in the existing account menu, and put the version beside the existing sidebar wordmark. Support-only details stay out of the normal login path.

1.3: preserve the approved vault. Storage settings expose file selection/new file and explicit team editing permission. Data settings have separate personal/team selectors above import/export. Use existing controls, no new panels or dashboard chrome. Describe local file reads and writes accurately; never label a local save as completed cloud synchronization. Keep dialogs scrollable at780x580 and390px. Team deletion/save names the shared file scope; import conflicts retain the draft and offer latest-list review. A connected empty editable team file uses the existing Add account action without onboarding prose.

1.3.1: keep the exact approved vault. Remove the file-kind select and native path/helper controls. File selection/new team file and the edit checkbox remain. When browser APIs are unavailable, show a compact actionable Brave setup message in the same settings panel; hide it entirely when supported. Keep permission and error states explicit, popup/390px scrollable.

1.3.2: preserve the approved vault. Expected permission expiry has an inline filename, one primary Team file open action and a short native Always-permission hint, not an error toast telling users to reconfigure. Unknown account count uses an em dash. Focus the restore action for keyboard use. Keep the normal personal empty state and connected team layout unchanged.

1.3.3: first-run setup is a compact existing-style modal with Local storage / Team shared file, then New file / Existing file and Back. No marketing heading, credential duplication or new visual system. Keep choices keyboard accessible and scrollable at390px. Remove the team edit checkbox and its hint from storage settings; browser permission actions remain where needed. Completed/legacy users see their existing vault. Historical checkbox requirements above are superseded.

1.3.4: preserve the vault. Add Prisma as the third installation-guide selector and reveal a concise policy notice, labeling existing pictures as Chromium examples. Missing/blocked file picker help names Prisma administrator policy and Brave setup separately; no new vault controls or browser-choice onboarding. Keep the existing dialog scroll behavior at780/390px.

1.3.5: preserve the vault. The storage primary action reads 파일 접근 허용 및 저장 위치 적용 for a team file and retains 저장 위치 적용 for local mode. Remove the separate permission button. Let the action row wrap at narrow widths. After successful explicit open/apply, put keyboard focus in tenancy search; never move it on a periodic refresh or underneath a modal.

1.3.9: preserve the approved vault. Show Alt+1 personal / Alt+2 team in the existing sidebar footer, with the same muted shortcut styling. Place a small Enter hint directly below the Team file open button, separate from its loading label. Keyboard switch/recovery focus returns to tenancy search on success; native permission denial remains actionable and no dialog draft is discarded.

2.0 preserves this approved Operate vault. Add one small topbar lock action (Alt+L), an inline create/migrate/unlock form in the existing empty detail, and a 금고 settings tab. The locked state hides account names and all credential/draft DOM, disables credential actions, focuses the password, and returns to tenancy search after Enter unlock. Confirm a new password; show wrong-password/corruption errors without overwriting data. Keep recovery copy about unrecoverable password loss and the5minute memory session concise. Existing file-access consent and cryptographic unlock are distinct steps. At390px, collapse the empty locked sidebar height; use the same accent/typography, no new brand/marketing.

2.1 preserves the vault. Quick swatches apply only to the current personal/team source. Appearance settings name the active source, add local Photo select/Remove, thumbnail and a0–100% photo-transparency slider with numeric output. The photo is a cover background layer; opaque controls and credential cards and subtle backing behind headings keep text legible. Keep780x580 and390px scroll behavior, native keyboard controls, local-only notice, recoverable decode/quota errors, and reduce-motion/forced-colors support. Do not add stock imagery or publish user photos.

3.0 implements the approved2026-12-01 prototype in the existing Proton-derived surfaces.31px one-line account rows; accessible folder headers/counts, breadcrumb, preserved expansion after clearing search. Domains are basic selects/custom inputs. Bulk has7columns with frozen headers, rectangular selection/paste and bounded scrolling. Visible Account/CLI tabs supplement Alt+1/2/3. CLI uses the same two-column structure, required input form, compact macro steps, optional execution settings, script preview and a sticky Alt+C copy action. CLI file/password/editor workflows use existing focused dialogs. Preserve780px popup/390px options, personal/team appearance and empty-state restraint.

3.0.1 preserves the approved visual layout and gives CLI an independent default mint accent. Quick palette labels the active scope; shared settings become CLI settings with only Screen/CLI file/Help. CLI photos have one opaque reading surface for labels/context to retain4.5:1 contrast. First-run offers CLI alongside local/team, and the last CLI view reopens directly. Transitioning controls are disabled until the target scope is ready so a palette click cannot write to the previous scope.

3.0.2 preserves the CLI layout. File-access recovery is named CLI (not team) and shows Enter in the existing button. Successful explicit recovery focuses the password; periodic/manual unchanged-gate refresh never replaces the form or moves focus. Retain both new-password fields/caret until real file/lock transition. Denial stays retryable without automatic reprompt.
