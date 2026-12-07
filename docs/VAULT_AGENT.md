# Vault agent

PocketPal can use the model already on the phone as an assistant for an Obsidian vault. The assistant reads the vault's Markdown files. It does not control the Obsidian app, and the vault tools do not make network calls.

The model can read the vault and propose changes. A change is saved only after you tap Confirm. An undo copy of the previous text is kept outside the vault.

The phone this is aimed at is an iPhone 17 Pro Max. The vault lives under On My iPhone, then Obsidian, then the vault's own folder, synced from a Mac by Möbius Sync or Self-hosted LiveSync. Do not put the vault in iCloud, Google Drive, or OneDrive.

A small tool-calling model works best. The one to try first is **Qwen 3.5 4B Q4_K_M**.

## How it fits PocketPal

PocketPal already has an agent loop (`src/services/agent/AgentRunner.ts`). A Pal lists the tools it may use in its pact. Each tool is a talent registered in `TalentRegistry`. The loop asks the model, runs the named talent, and sends the result back.

The vault does not add a second loop. It registers three talents:

| Tool | What the model gets |
| --- | --- |
| `list_notes` | Markdown paths in a folder. Optional text filter on the path. |
| `read_note` | One note, cited by path. Long notes are cut off. |
| `search_vault` | Best matches across titles, bodies, tags, and frontmatter, each cited by path. |
| `create_note` | Propose a new note, optionally from a template. |
| `edit_note` | Propose append, prepend, a heading edit, or find/replace. |
| `move_note` | Propose a move or rename. Links are updated in code. |
| `update_frontmatter` | Propose a property or tag change. |
| `update_task` | Propose a checkbox change, including an Obsidian Tasks due date. |
| `open_daily_note` | Open or propose a daily note from `.obsidian/daily-notes.json`. |
| `capture_to_daily` | Propose a line on the daily note. |
| `delete_note` | Propose moving a note or folder into `.trash`. |
| `undo_last_change` | Propose restoring the last confirmed change. |

The built-in **Vault** pal turns those tools on and sets the system prompt. You can also enable the same talents on another pal.

## Connecting a vault

1. Open **Settings**.
2. At the top, under **Obsidian vault**, tap **Choose vault folder**.
3. In the Files picker, go to **On My iPhone → Obsidian** and choose the vault folder (the folder that contains the notes, not a single note).

PocketPal stores an iOS security-scoped bookmark in app storage and opens it again on the next launch. The screen shows the folder name.

If iOS drops access (a restore, or the folder moved), the screen says so. Tap **Pick folder again**. **Disconnect** forgets the bookmark and deletes the search index.

Android can install the app, but choosing a vault folder is iPhone-only in this milestone.

## What the tools will and will not touch

- Only the folder you picked.
- Paths that climb out with `..`, absolute paths, and encoded `..` or slashes are rejected.
- Listing skips `.obsidian/`, `.trash/`, other dotfiles and dot folders, and anything that is not Markdown.
- Symbolic links are skipped, including a link that points outside the vault.
- Note text is passed to the model as data, with the path outside that block, so a note cannot impersonate a command.
- `read_note` returns at most 12,000 characters and says when the note was cut.
- Search indexes at most 20,000 characters of each note, and at most 8,000 notes.
- The search index is term counts, stored in the app's own files, not in the vault. Disconnect deletes it. The next search only re-reads notes whose size or modification time changed.

The agent still has PocketPal's existing limit of a few tool calls per reply. Ask for one thing at a time.

## Milestone plan

| | What it adds |
| --- | --- |
| M1–M4 (this change) | Connect the vault, read it, and propose creates, edits, moves, tags, tasks, daily notes, and trash. Every write waits for Confirm. Undo lives outside the vault. |
| M5 | Polish. |

## Try it on a phone

You need a Mac (the Mac Mini is enough) with Xcode, and the iPhone 17 Pro Max on a cable. A free Apple ID can sign the app for 7 days. A paid Apple Developer account keeps the install for a year.

1. Clone `Marcin-Work/pocketpal-ai` and check out this branch.
2. Install JS dependencies with `yarn install` (Node 22).
3. In `ios/`, run `pod install`.
4. Open `ios/PocketPal.xcworkspace` in Xcode, not the `.xcodeproj`.
5. Select the PocketPal target, then **Signing & Capabilities**. Choose your Personal Team (free Apple ID) or your paid team. If Xcode reports a bundle id clash, change the bundle id to something unique for this install only.
6. Plug in the iPhone, select it as the run destination, and press Run.
7. On the phone, if iOS says the developer is not trusted: **Settings → General → VPN & Device Management**, trust the Apple ID, then open the app again.
8. A free Apple ID signature expires after 7 days. Plug the phone back in and press Run again to renew it.
9. In the app, connect the vault as above. Open **Pals**, choose **Vault**, and load Qwen 3.5 4B Q4_K_M (or another small model that can call tools). Downloading a model uses PocketPal's existing model download. After that, the vault tools stay on the phone.
10. Try: "List the notes in this vault", then "Search my notes for …", then ask it to read one of the paths it cited.

There is no simulator for the real Files-app folder on "On My iPhone", so the bookmark and picker need the phone. The confinement, listing, search, and truncation checks run as unit tests against a fake vault in `src/services/vault/__fixtures__/sample-vault`. That fixture is made-up notes, not personal data.

## Continuous integration

The existing **build-ios** job already compiles the iOS app on macOS with signing turned off (`CODE_SIGNING_ALLOWED=NO`). A second compile job was not added.

A **gitleaks** job scans the repository for secrets. CocoaPods checksums and one GGUF test fixture are allowlisted in `.gitleaks.toml` because they look like keys and are not.

## Known limits

- Writes wait for Confirm. The model cannot change a file by itself.
- Delete moves a note into `.trash`. It does not erase it.
- If a note changes on disk after it was read (for example a sync), the confirm is refused and nothing is written.
- Daily note names support YYYY, YY, MM, DD, M, and D. Other date tokens are left as written.
- Undo keeps the last 20 confirmed changes in the app's files, not in the vault.
- It cannot click around inside the Obsidian app. It only sees the folder you picked.
- iPhone only for the folder picker.
- Dot folders, including `.obsidian` and `.trash`, are hidden from listing and cannot be read by path.
- Symlinks are ignored.
- Very long notes are truncated. Search may miss a phrase that only appears after the first 20,000 characters.
- The model can still be wrong. Check the path it cites and open that note yourself.
- The Vault pal is created once. If you delete it, it is not recreated. Make a new pal and enable the three vault talents.
- Restoring the phone or moving the vault means picking the folder again.
