# Multi-Git Client

**A free, open-source, local-first Git client for Windows, macOS and Linux, with multiple repositories, accounts, and SSH identities.**

[**Download for Windows, macOS and Linux →**](https://github.com/AnthonyKopri/multi-git/releases/latest) ·
[Five-minute guide](#five-minute-guide) ·
[Full feature guide](#feature-guide)

<p align="center">
  <img
    src="docs/images/multi-git-promo.gif"
    alt="A 20-second tour of Multi-Git Client: a warning before pushing with the wrong account, committing only the lines you meant, undoing a hard reset, and running three coding agents on three branches at once"
    width="720"
  >
</p>

[![Latest release](https://img.shields.io/github/v/release/AnthonyKopri/multi-git?display_name=tag&sort=semver)](https://github.com/AnthonyKopri/multi-git/releases/latest)
[![CI](https://github.com/AnthonyKopri/multi-git/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AnthonyKopri/multi-git/actions/workflows/ci.yml)
[![Platforms: Windows, macOS and Linux](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-0078d4.svg)](https://github.com/AnthonyKopri/multi-git/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## Why Multi-Git?

| Work across repositories | Work with confidence |
| --- | --- |
| **Multiple repositories and SSH identities**<br>Keep repository-specific SSH keys and commit identities separate, with origin rules and native-agent routing. | **Precision staging and richer diffs**<br>Stage, unstage, discard, or stash selected hunks and lines, with unified and side-by-side review. |
| **Worktrees and multiple windows**<br>Work on several branches at once, restore repository windows, and fetch related repository groups together. | **Visual rebase and signed history**<br>Plan interactive rebases, split commits, and sign commits or tags with SSH or GPG. |
| **Safety Net and recovery**<br>Recover checkpointed destructive operations through a durable journal alongside Git's reflog. | **GitHub PRs and Repository hub**<br>Create pull requests and manage remotes, submodules, LFS, patches, bisect sessions, notes, and housekeeping. |

## Download and Install

> [!NOTE]
> **Multi-Git is not code-signed yet.** This is an early-build limitation: the Windows and macOS downloads do not carry a developer certificate, so Windows or macOS may warn you before the app opens the first time. Signing is planned for a future release. Until then, only download Multi-Git from this repository's [official Releases page](https://github.com/AnthonyKopri/multi-git/releases/latest), and compare the file against `SHA256SUMS.txt` if you want to be sure it has not been changed. The Windows and macOS sections below explain the warning and how to continue.

### Windows: installer or portable app

Choose the installer for a normal installation, or the portable executable to run without installing.

1. Install [Git for Windows](https://git-scm.com/download/win) if `git` is not already available on your system.
2. Open the [latest Multi-Git release](https://github.com/AnthonyKopri/multi-git/releases/latest).
3. Download one of the two `.exe` files:
   - **`Multi-Git-Client-Setup-<version>.exe`** is the recommended installer and lets you choose the installation directory.
   - **`Multi-Git-Client-Portable-<version>.exe`** can be run without installation.
4. Launch **Multi-Git Client**.

Once installed, Multi-Git keeps itself current. It checks GitHub for a newer stable release shortly after launch, shows a one-time notice, and leaves an icon in the toolbar you can click at any time. Betas and prereleases are never offered. Nothing is downloaded until you choose **Download & install**, and every download is checked against the release's published SHA-256 checksum before it is allowed to run.

- The **installer** build reinstalls in the background and reopens on the new version.
- The **portable** build saves the new `.exe` next to the one you are running and opens it. Your current file is left in place, so you can go back to it by launching it again; delete it yourself when you no longer want it.

> [!IMPORTANT]
> **Windows may show a SmartScreen warning ("Windows protected your PC").** This is because early builds are not code-signed yet, and it will go away once signing is added in a later release. To continue, select **More info → Run anyway**. Only do this if the file came from this repository's official Releases page.

Each release also includes `SHA256SUMS.txt`, a plain-text list of the expected
SHA-256 fingerprint for each download. To verify a download, calculate its
fingerprint and compare it with the matching line in that file: in PowerShell on
Windows run `Get-FileHash -Algorithm SHA256 <downloaded-file>` and read `Hash`;
on macOS run `shasum -a 256 <downloaded-file>`; on Linux run
`sha256sum <downloaded-file>`.

### macOS: Apple silicon and Intel

Download `Multi-Git-Client-macOS-<version>.dmg` from the
[latest release](https://github.com/AnthonyKopri/multi-git/releases/latest), open
the disk image, and drag **Multi-Git Client** into **Applications**. The same
download supports Apple silicon and Intel Macs. Git must be installed and
available on your system.

> [!IMPORTANT]
> **macOS may say the app cannot be opened or that Apple could not verify it.** This is because early builds are not signed with an Apple Developer ID or notarized yet (they have an ad-hoc signature only), and it will be fixed once signing is added in a later release. If macOS blocks the app after you first try to open it, go to **System Settings → Privacy & Security → Open Anyway** and confirm. Only approve the app if you downloaded it from this repository's official release page. See [Apple's instructions](https://support.apple.com/en-us/102445).

The app tells you when a new release is available and opens its download page.
Install the new disk image manually to update.

### Linux: AppImage, Debian/Ubuntu, or Fedora/openSUSE

Download an **x86_64 / amd64** package from the
[latest release](https://github.com/AnthonyKopri/multi-git/releases/latest):

- **Debian, Ubuntu and Linux Mint:** install the `.deb` with `sudo apt install ./Multi-Git-Client-Linux-<version>-amd64.deb`.
- **Fedora:** install the `.rpm` with `sudo dnf install ./Multi-Git-Client-Linux-<version>-x86_64.rpm`. On **openSUSE**, use `sudo zypper install --allow-unsigned-rpm ./Multi-Git-Client-Linux-<version>-x86_64.rpm`.
- **AppImage:** install Git and FUSE 2, mark the downloaded `.AppImage` executable with `chmod +x`, then open it. On Ubuntu 24.04 and later, FUSE 2 is available as `libfuse2t64`; on Ubuntu 22.04, use `libfuse2`. The `.deb` avoids this extra FUSE requirement.

Replace `<version>` with the version you downloaded. The `.deb` and `.rpm`
packages install Git as a dependency and add the app to your applications menu.
AppImage updates are downloaded and checksum-verified inside the app; `.deb`
and `.rpm` installations open the release page so you can install the new package.
The `.rpm` is not GPG-signed yet, which is why openSUSE needs `--allow-unsigned-rpm`.

## Five-Minute Guide

The first time Multi-Git opens, it shows a guide of three short screens. Each one can be skipped, and **Settings → Setup guide** opens it again.

1. **How much do you want on screen?** The full workspace, or **Simple mode**: your changes, the history, the message box and the Commit button, with everything else one switch away in Settings.
2. **Is this computer ready?** Git, and a running SSH agent. If the agent is off, one button turns it on.
3. **Your key for GitHub.** Type your name and email and press **Create my key**. The public key is copied to your clipboard at once, **Copy public key** copies it again, the three steps for adding it on GitHub are written out beside a button that opens the right page, and **Validate key** asks GitHub who the key belongs to and tells you the account name, or what is still missing.

### 1. Open your first repository

The welcome screen offers three starting points:

- **Select Folder** opens an existing local Git repository.
- **Create** selects a folder and runs `git init` there.
- **Clone** accepts a remote URL, destination, optional folder name, and optional SSH profile. Pasting a URL works without GitHub CLI. When GitHub CLI is installed and signed in, the dialog opens with **Browse GitHub repositories** already expanded and your repositories loaded: up to 100 owned by you, or by a user or organization you name, which you can filter and select as an SSH or HTTPS URL. When it is missing, an information box offers **Install GitHub CLI** and **Check again**; when it is installed but not signed in, the browser says to run `gh auth login`. Browsing uses `gh` authentication; cloning uses the chosen SSH profile or system credentials.
  While it clones, a progress bar follows git through counting, receiving, resolving deltas, and checking out, showing the objects received, the size and speed so far, and an estimate of the time left. The estimate follows the speed of the last few seconds, so it shortens and lengthens as the connection does, and it is a guess. For a repository picked from the GitHub list it compares what has arrived with the size GitHub reports; for a pasted URL git does not say how large the download will be, so the size is guessed from how many objects have arrived, which is rougher.
- **Recent Repositories** reopens a repository you previously used.

After opening a repository, use the **Repository** section in the header to switch projects. Multi-Git remembers recent paths, but it does not move, upload, or copy those repositories.

### 2. Choose an account when needed

If your normal system SSH agent or `~/.ssh/config` already handles authentication, leave the header set to **System SSH**.

For separate work and personal keys, open **SSH Key** in the header, select **Manage SSH Profiles**, and either add an existing private key or generate a new one. Pick the profile you want for the current repository. The choice is remembered per repository.

Example setup:

| Profile | SSH key | Commit identity | Typical remote |
| --- | --- | --- | --- |
| Personal | `~/.ssh/id_ed25519_personal` | `Jane Doe <jane@example.com>` | `github.com/jane/*` |
| Work | `~/.ssh/id_ed25519_work` | `Jane Doe <jane@company.example>` | `github.com/company/*` |

Add Auto-Select Rules such as `github.com/company` → **Work** to make this automatic.

### 3. Make and commit a change

1. Open **Staging Area**.
2. Click a row under **Unstaged Changes** to stage it. Click a staged row to unstage it.
3. Use the file's **diff icon** to review its changes before committing.
4. Enter a commit message. Optionally select `feat`, `fix`, `docs`, or another template and add a scope.
5. Click **Commit**, or press `Ctrl+Enter` in the message box. On macOS, every `Ctrl` shortcut in this guide is `Cmd` instead, and the app shows it that way.
6. Click the **Push** icon in the top toolbar when you are ready to send it to origin. On a branch the remote has never seen, that button reads **Publish** instead.

The row and its action icons intentionally do different things: clicking the row toggles staging; clicking the diff icon opens **File Diff**; clicking the trash icon starts a confirmed discard.

### 4. Keep in sync

The top toolbar contains the normal remote workflow:

| Control | What it does | Git equivalent |
| --- | --- | --- |
| **Fetch** | Downloads origin refs and prunes deleted remote refs without changing your files. A pruned branch with work that is in no other branch can be brought back from [Safety Net](#safety-net). | `git fetch --prune origin` |
| **Pull** | Pulls the current branch from origin. | `git pull origin <branch>` |
| **Push** | Pushes the current branch and establishes upstream tracking. | `git push -u origin <branch>` |
| **Publish** | The same button, labelled and shaped differently while the branch has no upstream on origin yet. | `git push -u origin <branch>` |
| **Auto-pull** chip | Toggles whether a fetch that leaves this branch purely behind fast-forwards it on its own. | `git pull origin <branch>` |
| **Create pull request** | Opens the preflight, rather than sending anything immediately. | `gh pr create` |
| **SSH / HTTPS** | In the menu. Converts a compatible origin URL between GitHub-style SSH and HTTPS forms. | `git remote set-url origin …` |
| **Terminal** | The panel along the bottom, or a separate window from the menu. Every command the app runs, as it ran, with buttons to open a terminal here, and Git Bash on Windows, with this repository's SSH key. | Read-only record; the shells are yours |
| **Refresh** | In the menu, or `F5`. Reloads status, branches, history, origin, stashes, tags, and Safety Net. | Multiple read-only Git queries |

Fetch, pull, push, the pull-request button and the auto-pull chip are the five
controls in the strip itself. Everything else — repository tools, the terminal
log, refresh, the protocol chip, settings, and a dozen actions that were
previously only in the command palette — lives behind the **menu** button at
the end of it. The menu is drawn from the same list `Ctrl+K` searches, so
neither can offer something the other does not.

Ahead and behind badges appear in the branch header and on the push/pull controls. If a normal push is rejected as non-fast-forward, Multi-Git explains the risk and can retry using `--force-with-lease`; it does not silently force-push.

**Auto-pull** is off until you turn it on, and it only ever fast-forwards. After a fetch, it pulls only when every one of these holds: the branch tracks an upstream, it is behind, it has no commits of its own, HEAD is not detached, no merge or rebase is in progress, nothing is conflicted, and no tracked file has uncommitted edits. Untracked files do not block it — they are not changes to the branch, and git refuses on its own in the one case where an incoming file would land on top of one. Nothing is ever merged or rebased without you asking, and a fetch is the only thing that can trigger it, so a pull cannot set off another. While auto-pull is on, Multi-Git also fetches by itself: a few seconds after a repository opens, when you come back to the window, and every five minutes while it is in front. That fetch never asks for anything. It is skipped when the selected key would need a passphrase typed, it tells Git's credential helper not to prompt, and it waits while another sync is running. With auto-pull off, nothing is fetched until you press **Fetch**. When it is on but a condition is not met, the chip's tooltip names the one holding it back.

A branch that has no upstream yet is a different action from the pushes that follow it: it creates the branch on the remote. The Push button says **Publish** and takes a labelled pill shape while that is true, and goes back to the plain Push icon once the branch is tracking one. It stays disabled, saying why, on a branch with no commits — git has no refspec to send there. Publish only appears when there is an `origin` to publish to.

## Feature Guide

### Repositories and the main workspace

The application is organized around one active repository:

- The **Repository**, **Branch**, and **SSH Key** header sections show the active context and open quick-switch menus.
- The left column contains **Branches**, **Merge / Rebase**, **Stashes**, **Tags**, **Safety Net**, **Worktrees**, **Remotes**, **Submodules**, **LFS**, and **Groups**. Branches and Merge / Rebase are open to begin with and the rest start collapsed, so the column is a screen of headings rather than a scroll; whatever you collapse or expand is remembered from then on.
- The center contains **Staging Area**, **File Diff**, and **Workspace Explorer**.
- The right-side **History** panel shows an expandable commit graph.
- The top toolbar carries fetch, pull, push and the pull-request button, with everything else behind the menu at its end.

Use the repository dropdown to reopen recent projects, open another folder, create a repository, clone, or remove an entry from recents. Removing an entry only forgets it in Multi-Git; it does not delete the repository.

### Adjustable workspace

Drag the dividers to resize the branch sidebar, History, Workspace Explorer tree, File Diff file list, and commit box. Double-click a divider to restore its default. The left and right panels can also be collapsed from their headers and reopened from the edge of the center workspace; `Ctrl+B` toggles Branches and `Ctrl+Shift+B` toggles History. Individual sidebar sections collapse from their headings; a section you have opened or closed yourself keeps that state, in preference to the one it ships with.

Sizes and collapsed state live in browser storage. They are shared by windows in the current desktop run and persist in browser mode when it returns to the same port; a new desktop launch uses a new local origin and starts from the defaults. When the window becomes narrow, the toolbar, repository rows, commit controls, and side-panel sections reflow or scroll so their actions remain reachable.

### Creating a new repository

**New Repo** opens a setup dialog instead of only running `git init`:

- **Repository folder.** Pick or type a path. A folder that does not exist yet is created. The hint below the field reports whether the folder is empty, already a Git repository, or already contains a `LICENSE` or `.gitignore`.
- **Visibility.** Choose **Private** or **Public**. Multi-Git holds no API token, so visibility only reaches GitHub through the GitHub CLI. When `gh` is installed and signed in, tick **Create it on GitHub with this visibility** to have `gh repo create` make the remote and set `origin`; the remote is then switched to SSH to match how this app authenticates, and the first commit is pushed with the active SSH profile so nothing is left to do by hand. Without `gh`, the repository is created locally and the dialog says so.
- **License.** Pick from MIT, Apache 2.0, GPL/AGPL/LGPL 3.0, MPL 2.0, BSD 2- and 3-Clause, ISC, or the Unlicense. Templates whose text carries placeholders show **Copyright year** and **Copyright holder** fields, pre-filled from the active profile or repository identity. A `LICENSE`, `LICENCE`, or `COPYING` file that already exists is never overwritten without a confirmation.
- **.gitignore.** Choose a stack template (Node, Python, Rust, Go, Java, C/C++, .NET, Unity, Unreal, Godot), the **General** default that covers OS files, editors, and build output, or **Custom**, which writes a commented starter file and opens it in your default editor. An existing `.gitignore` also asks before being replaced.

Every new repository starts on `main`, unless your own global `init.defaultBranch` says otherwise. Git's fallback is still `master`, and the Git for Windows installer sets `init.defaultBranch` system-wide, so neither is treated as a choice you made.

**Ticking "Create it on GitHub" also commits and pushes.** The folder's contents, including files that were already there, become an **Initial commit**, and that commit is pushed to the new remote with the SSH profile this repository uses. Without a commit `git push` has no refspec to send and rejects the first push, which is why publishing has to include one. Leave the box unticked and the wizard only initialises: your files stay untracked, ready to review in the Staging Area and commit when you choose.

Every file the dialog writes, and anything it decided to keep, is reported in the Terminal panel, along with any step it could not complete — an unset commit identity or an unreachable remote is a warning, never a half-created repository.

### Staging, diffs, and commits

**Staging Area** is optimized for the daily edit-review-commit loop.

| Action | Result |
| --- | --- |
| Click an unstaged file row | Stages that file. |
| Click a staged file row | Unstages that file. |
| Click the ignore icon on an untracked file | Adds that exact path to the repository's `.gitignore`. |
| Click the diff icon | Opens a line-numbered diff with additions, deletions, and hunks. |
| Click the trash icon | Confirms before deleting/discarding; the warning can be disabled for that repository from the dialog. |
| **Stage All** / **Unstage All** | Moves the whole visible set in one action. |
| Trash icon / **Discard All** | Confirms, snapshots affected file contents, then removes working-tree changes. |
| **Wrap file names** | Wraps long paths in both staging lists. |
| **Amend last commit** | Prefills the previous message and runs `git commit --amend`; warns if the commit appears pushed. |
| **History → Undo** | Soft-resets the last commit so its content remains staged. |

The dedicated **File Diff** tab lists every modified, untracked, staged, and conflicted file. From the diff header you can stage, unstage, or discard the selected working-tree file. Diffs opened from commit history are read-only.

#### Reading the diff

| Control | What it does |
| --- | --- |
| **Split** / **Unified** | Side by side, or one column. Remembered as you move between files. |
| **Whitespace** | Show everything, ignore whitespace *changes*, or ignore whitespace entirely. |

Within a changed line, the words that actually differ are highlighted, so a
renamed variable stands out instead of the whole line looking new. Indentation
is treated as a change of its own, so re-indenting reads as re-indenting.

The whitespace setting only affects what you are shown. Staging, unstaging and
discarding always work from the full diff, so a hunk you stage while whitespace
is hidden still carries its whitespace changes rather than quietly dropping
them from the file.

**Images** are shown before and after, side by side, on a checkerboard so a
transparent PNG reads as transparent. Any other binary file reports its old and
new size, which is all Git knows about it.

#### Stashing part of a file

The same selection works for stashing: chosen lines or hunks go into a stash of
their own and everything else stays exactly as it was, staged files included.
A stash can be inspected without applying it, applied with `--index` so the
staged/unstaged split comes back as it went in, or checked out onto a new
branch when it no longer applies where you are.

The box above the stash list filters it. It searches the stash messages *and*
the files inside each stash, so "where did I put that change to config.ts" is
a question you can actually ask.

Only tracked files can be stashed piece by piece. An untracked file has no
previous version to leave behind, so it goes in whole or not at all.

#### Staging part of a file

A commit rarely matches a working session exactly, so the diff can be acted on
below file level.

| Action | Result |
| --- | --- |
| Click any added or removed line | Selects it. Click again to deselect; Space or Enter does the same from the keyboard. |
| **Stage selection** / **Unstage selection** / **Discard selection** | Applies to exactly the selected lines, and to nothing else in the file. |
| Hover a `@@` hunk header | Reveals buttons that stage, unstage, or discard that whole hunk. |
| **Clear** | Drops the selection without changing anything. |

Which buttons appear follows the diff you are looking at: an unstaged diff
offers stage and discard, a staged one offers unstage, and an untracked file
offers stage only — discarding part of a file Git has never seen has nothing
to fall back to.

Notes on how this behaves:

- Selecting only the added half of a changed line stages the addition and
  leaves the removal behind, which is the same result `git add --patch` gives
  for the same choice.
- Discarding selected lines snapshots the whole file to Safety Net first, and
  confirms unless the warning was turned off for that repository.
- If the file changes on disk between opening the diff and acting on it, the
  action is refused rather than applied to the wrong lines, and the diff
  reloads so the choice can be made again.
- Diffs over 2 MB are not rendered line by line until you ask for them with
  **Load anyway**.

The commit box supports free-form messages and optional Conventional Commit helpers:

```text
feat(auth): add SSH account auto-selection
fix(history): keep graph lanes aligned
docs: update portable installation steps
```

Enter an optional scope, then click one of `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `style`, or `perf`. The helper inserts or replaces the prefix; it never blocks a non-conventional message. The pills sit in one row that scrolls sideways, with the mouse wheel or the arrows at its edges. The **+** at the end adds a type of your own, such as `art` or `release`: lowercase letters only, 2 to 16 of them, so it can be read back as a prefix. A type you added has a small **×** to remove it.

### Creating GitHub pull requests

The pull-request button in the top toolbar opens a preflight instead of sending anything immediately. Multi-Git checks that the repository has a GitHub remote, the GitHub CLI (`gh`) is installed and signed in, the branch is not detached, the selected head contains commits the base does not, and an open pull request does not already exist.

The creator shows the target repository, base and compare branches, ahead/behind counts, changed-file count, and the commit subjects that will be included. It suggests a title from the single commit or branch name and a description from the repository's pull-request template or commit subjects, without replacing text you have already edited.

From the same form you can:

- push the compare branch first when it has not been published yet, using the active SSH profile;
- create a ready pull request or a draft;
- allow or deny maintainer edits;
- add reviewers, assignees, and labels; and
- create from a fork while targeting its upstream repository.

Creation runs through `gh`, so Multi-Git stores no GitHub token. A failed request leaves the title and description in place for retry, and if the branch was pushed before creation failed, the dialog reports that state instead of pushing it again.

### Interactive rebase

Open it from the command palette (`Ctrl+K` → "Interactive rebase"). Choose the
commit everything should sit on top of, and the commits above it are listed
oldest first — the order Git reads them.

| Action | What it does |
| --- | --- |
| **pick** | Keep the commit as it is |
| **reword** | Keep the changes, replace the message |
| **edit** | Stop there so the commit can be amended or split |
| **squash** | Fold into the commit above, keeping both messages |
| **fixup** | Fold into the commit above, discarding this message |
| **drop** | Remove the commit entirely |

Arrows reorder. **Autosquash** previews where your `fixup!` and `squash!`
commits would land before anything runs. If any of the commits are already on
the branch's upstream, the planner says how many, because rewriting those means
anyone who has pulled will have to reconcile — and the push afterwards uses
`--force-with-lease`.

When the rebase stops — for a conflict, or at an `edit` — the same window shows
which step it is on, what is conflicted, and offers Continue, Skip, Abort and
**Split this commit**. Splitting undoes the commit into your working tree with
nothing staged; stage and commit each part in turn using the line-level tools
above, then continue. The rebase survives closing the window or restarting the
app: reopening picks up exactly where it was.

A recovery point is recorded before the rebase starts, so the whole thing is
one click from being undone.

### Searching and comparing

`Ctrl+K` → "Search commits" finds commits by message or body, author, paths,
refs, and a date range. The filters are all optional and combine, so an empty
query with a path is "what touched this file" and an empty query with a date
range is "what happened last week". A search term that looks like an object
name is resolved directly, so a commit is findable by its hash even though
nothing in its message mentions it.

"Compare refs" counts both directions from the merge base, lists what is unique
to each side, and shows the changed files.

### Branch maintenance

`Ctrl+K` → "Branch maintenance" lists every local branch with what you need to
decide its fate: where it tracks and how far it has diverged, whether it is
already merged, whether anything has landed on it recently, and whether its
upstream has been deleted. "Recently" is the same number of days the
Maintenance tab uses — 60 unless you change it there — so the two windows
cannot call different branches stale. Filter to just the merged, stale or
orphaned ones, then pin, rename, re-point or select several and delete them at
once. Pinned and current branches are never selectable for deletion, a pin
follows its branch through a rename, and a bulk delete reports each branch's
outcome rather than stopping at the first one Git refuses.

**Prune remote** shows what it would remove before removing it.

### Commit signing

The **Sign** box beside the commit button signs a single commit; **Settings**
beside it configures the repository.

Choose **System** to leave it to your global Git configuration, **an SSH key**,
**a GPG key**, or **Nothing** to make sure this repository never signs whatever
the global configuration says. SSH mode offers the keys from your registered
SSH profiles. Settings are written to the repository's own Git configuration,
so a terminal in the same folder behaves identically.

Signature status appears on a commit when you open it. The wording is
deliberately careful:

| Badge | What it means |
| --- | --- |
| **Verified** | Git checked the signature against a key this repository trusts |
| **Unverified** | There is a signature and its trustworthiness cannot be established here — an untrusted or expired key, or no allowed-signers file |
| **Bad signature** | Git checked it and it does not match |
| *(no badge)* | The commit carries no signature |

That distinction matters more than it looks. Git reports a *signed* commit as
having no signature at all when it has no allowed-signers file to check it
against, which is the default state for anyone who has just turned SSH signing
on. Multi-Git checks the commit itself before saying anything is unsigned.

If signing fails, no commit is made and your changes stay staged — and the
message says so, along with what to check.

### Visual history and commit actions

**History** loads commits from all refs and draws colored branch and merge lanes. Branch and tag refs have their own line above the commit message, and each row uses only the graph width its visible lanes need. More history loads as you scroll.

Click a commit to open its detail drawer. You can:

- read the full SHA, author, date, message, and changed-file list;
- click a changed file to inspect that commit's diff;
- open up to 50 commits of per-file history with rename following;
- copy the full SHA;
- **Cherry-pick** the commit onto the current branch;
- **Revert** it by creating a new inverse commit;
- create a tag at that commit;
- **Reset to here** in `soft`, `mixed`, or `hard` mode.

Reset modes matter:

| Mode | Commits after the target | File changes after the target |
| --- | --- | --- |
| `soft` | Removed from the branch | Kept staged |
| `mixed` | Removed from the branch | Kept unstaged |
| `hard` | Removed from the branch | Discarded |

Multi-Git creates a Safety Net checkpoint before reset, but `hard` remains destructive: while the branch is still checked out, undoing the checkpoint is a hard reset too, and can discard work created afterward.

### Branches, merges, and rebases

The **Branches** panel lists local and remote refs.

- Enter a name and click the add button to create and check out a local branch.
- Click a local branch to check it out.
- Click a remote branch such as `origin/feature` to create or reuse a local tracking branch and check it out.
- Use the delete icon to run a safe `git branch -d`. If Git reports that the branch is not fully merged, Multi-Git offers a separate force-delete confirmation.
- The branch header shows the checked-out branch plus ahead/behind counts when an upstream exists.

To integrate work, select a branch under **Merge / Rebase**:

- **Merge** runs `git merge <selected-branch>` into the current branch.
- **Rebase** runs `git rebase <selected-branch>`, replaying the current branch onto it.

Both actions save a checkpoint first. If Git reports conflicts, the app switches to its conflict workflow instead of leaving you without context.

### Conflict resolution

Merge, rebase, cherry-pick, and revert can all enter the conflict workflow.

1. Open a conflicted file from **Unstaged Changes** or click **Resolve**.
2. Review the parsed conflict blocks in the editor.
3. Choose **Use HEAD (Ours)**, **Use Incoming (Theirs)**, or edit the combined result manually.
4. Click **Save & Mark Resolved** to write and stage the file.
5. Repeat until no conflicts remain.
6. Click **Continue** in the conflict banner, or **Abort** to abandon a merge/rebase.

In Git terminology, “ours” and “theirs” depend on the operation, especially during rebase, so review the resulting content rather than relying only on the labels.

### Safety Net

Safety Net adds a recovery layer around actions that are easy to regret.

**Undoable Operations** keeps up to 10 in-memory checkpoints per repository for merge, rebase, cherry-pick, revert, and reset. Clicking undo puts the branch the operation ran on back where it was. Checkpoints disappear when the backend/app restarts.

**Recovery Points** are the durable half. Before reset, rebase, merge,
cherry-pick, revert, amend, undo-commit, branch deletion, stash drop,
bulk discard, worktree removal, remote removal or prune, submodule deinitialize,
and patch apply, Multi-Git records where every ref that could move was pointing — to a file
inside the repository's own `.git`, so it survives restarting the app. The
recovery browser shows those points beside Git's own reflog, which covers
everything that happened outside Multi-Git too.

A reflog row, or a Recovery Point that is about a commit, lets you create a branch
there, which recovers work without moving anything you are standing on, or copy
the equivalent Git command. What else a Recovery Point offers depends on what the
operation did:

- **Bring back** is for something that was removed. It only ever adds: the branch
  you are on and your files stay as they are, and anything that has taken the
  name since is left alone.
  - A deleted **branch** is created again under its own name, at the commit it
    had. Branches deleted together come back together or one at a time. If a
    branch with that name exists again, Multi-Git says so and offers to bring the
    old one back under another name.
  - A dropped **stash** goes back on top of the stash list and is not applied. The
    uncommitted work of a removed worktree comes back the same way.
  - A **remote branch that was pruned** is listed by name, such as
    `origin/topic`, and comes back as the local branch `topic`. A
    remote-tracking branch would only be pruned again. Fetching removes the
    branches that are gone on the server as well, and so does a pull where Git is
    set to prune. Most of those were merged, so there is a row only for the ones
    with changes that Multi-Git finds in no other branch. It recognizes rebase and
    squash merges as well, and if it cannot tell, there is a row. Fetches you run
    in a terminal are not recorded.
  - A **removed remote** is added again with its settings and its remote-tracking
    branches, and the local branches that followed it do so again. Nothing is
    downloaded or sent. A sign-in or a token in its address is never saved, nor is
    a setting that can hold a password or a command, such as a proxy, and
    Multi-Git says what was left out before it adds the remote.
- **Restore** is for an operation that moved a branch, such as a merge, a rebase or
  a reset. It puts that branch back where it was. Restoring records a recovery
  point of its own, so undoing an undo works.
- **Another part of the app** has the way back for the rest, and the row leads
  there. A deinitialized submodule is checked out again in **Repository →
  Submodules**. The files of a bulk discard are in **Recently Discarded** for as
  long as it keeps them. A remote removed by a version that did not record its
  address has to be added again in **Repository → Remotes**.

Undo and Restore only ever move the branch the operation ran on, and the question
they ask first names it:

- **That branch is checked out:** this is a hard reset. Commits made since come off
  the branch, and uncommitted changes to tracked files are discarded.
- **Another branch is checked out by now:** only the recorded branch moves. The
  branch you are on, the index and your files stay as they are. If the recorded
  branch was deleted in the meantime, it is created again.
- **Another worktree has that branch checked out:** Multi-Git refuses and says
  where, because the files over there would stay behind.
- **No branch was checked out at the time** (a detached `HEAD`): no branch is
  moved. If `HEAD` is detached now too, it is reset. If you are on a branch,
  Multi-Git suggests creating one at the old commit instead.

Reflog rows stay read-only. Points expire after 14 days by default, and expiry
is frozen entirely while a merge or rebase is unfinished. Git's own clean-up
leaves the commits a point names alone for as long as the point lasts, however
old they are. A point lasts until it expires, until you remove it from the
journal, or until 100 newer ones have pushed it out. After that Git can delete
the commits. Until then they use disk space. A branch comes back without its
upstream setting, which Git discards when it deletes one. A deletion that Git
refuses leaves no point.

What keeps the commits is a small private reflog for each point, on a ref named
`MULTI_GIT_RECOVERY_…_HEAD` in the repository's own `.git`. It does not show up
in the history, in search, in the branch lists or in `git log --all`, and no push
sends it. Commands that look for lost work, such as `git log --reflog` and
`git fsck`, do find the commits. Two things to know:

- To get rid of something for good, such as a password that was committed by
  mistake, remove the points that name it as well. The command
  `git reflog expire --expire=now --all` clears them like every other reflog,
  but it also empties your stash list.
- Files stored with Git LFS are not covered. `git lfs prune` can delete the files
  of a deleted branch while its point still lasts.

**Recently Discarded** stores a copy of file contents before per-file or bulk discard. Copies:

- live in the operating system's temporary directory;
- expire after 24 hours;
- are capped at the 30 most recent entries per repository;
- can be restored to their original repository path from the UI.

Safety Net is a convenience layer, not a backup system. Commit or back up irreplaceable work before destructive operations.

### SSH profiles, accounts, and identities

Authentication and authorship are related in the UI but distinct in Git:

- The **SSH key** authenticates fetch, pull, push, tag push, and SSH clone operations.
- `user.name` and `user.email` determine the author recorded in new commits.

An SSH profile can carry both. When you switch a repository to a profile, its key and its commit identity are changed together. If the repository is already set up for another account, Multi-Git first shows the current setup and asks, and lets you keep a commit identity that was set for this repository. Declining that question changes neither. A custom SSH command you wrote yourself is never replaced; the question says so, and only the commit identity changes then. It also warns before committing with a mismatched identity or pushing with an account that conflicts with an Auto-Select Rule. A profile carrying no commit email says so on its row rather than letting that surface later in a commit.

The **SSH Key** dropdown names two accounts. The first is the one this repository *should* use, derived from the owner of its remote and overridable, because the owner of an organisation repository or a fork is not an account anybody authenticates as. The second is the one the host actually greets when the selected key connects, learned from a verification and then remembered per key, so the warning is instant and needs no network. A push whose two accounts disagree is blocked with an override, force pushes included — a force push as the wrong account is the worst version of this mistake, not one to wave through.

A star to the left of a profile name sets the **default account**, the one every unpinned repository falls back to. Without it that fallback is whichever repository you happened to open last.

On a machine with no repositories yet, the welcome screen carries its own **Set Up Keys** button. It reports how many key profiles exist and opens the SSH manager, going straight to the generator when there are none, so a first key can be created before the first clone.

#### Native SSH agent

The accounts menu distinguishes a working agent with no identities from a stopped, disabled, missing, or unreachable agent. Its status chip also says whether the selected profile's key is loaded.

Selecting or unlocking a profile loads that key into the machine's native SSH agent after obtaining its passphrase from the unlocked vault or a one-time prompt. This makes the same identity available to terminals, editors, and coding agents launched for the repository; in-app Git operations still have their per-operation `GIT_SSH_COMMAND` routing if the agent is unavailable.

On macOS and Linux, when no agent is reachable, **Start the SSH agent** starts one that belongs to Multi-Git. It needs no password, the app and everything it opens use it, and it ends when the app closes; an agent your desktop already provides is always used in preference. The first-run guide offers the same button.

On Windows, **Turn on the SSH agent** can set the OpenSSH Authentication Agent service to start automatically and start it now. The desktop app shows the operating-system elevation prompt because changing a disabled service needs administrator approval; browser mode only explains the manual command.

**Load all keys** puts every configured profile's key into the machine's agent in one press, rather than one repository at a time. Keys with no passphrase, and keys whose passphrase is in an unlocked vault, load without a prompt; anything still locked is listed afterwards and asked for one at a time. Unlocking the vault does the same pass automatically, since that is the moment every saved passphrase becomes available at once. Neither path changes any repository's `core.sshCommand` — loading a key is a machine-level act, and which identity a repository uses stays that repository's setting.

A key that is passphrase-protected is now detected with `ssh-keygen -y -P ''` before `ssh-add` is invoked. Without that check `ssh-add` waits on a prompt no background process can answer until it times out, which looks from the outside like the application hanging at the moment you pressed Push.

Multi-Git tracks which identities it loaded during the current session. **Unload key** removes the selected session-owned key with `ssh-add -d`; **Vault Lock** removes session-owned keys one at a time and never runs `ssh-add -D`, so pre-existing identities from other applications are not cleared.

#### Add an existing key

Open **SSH Key → Manage SSH Profiles → Add Existing Key**, then enter:

- **Profile Name / Label**, such as `Personal` or `Work`;
- **Path to Private Key**;
- optional **Commit Name** and **Commit Email**;
- optional SSH passphrase and encrypted-vault storage.

Use **Test Key** to validate the private/public key pair, then **Save Profile**. A registered profile's row carries the four actions worth a click of their own — edit it, ask the host which account its key authenticates as, copy the public key to paste into that host, and delete it — with retesting the key file, copying its path, and opening its folder behind the row's **...** menu.

#### Generate a new key

Open **Generate New Key**, choose `ed25519` or RSA, and provide a label, optional filename, commit identity, and passphrase. **Create Key + Profile** writes a uniquely named key pair under your user `.ssh` directory and registers it immediately.

The result panel can open the key folder, copy either path, or copy the public key itself. Add that public key to GitHub, GitLab, or your other Git host before testing network access. Never upload or share the private key.

#### Clone with a profile

Choose an SSH URL and the matching profile in the Clone dialog:

```text
git@github.com:owner/repository.git
```

Profiles only apply to SSH URLs. An HTTPS clone such as `https://github.com/owner/repository.git` must use the system credential flow or be changed to SSH first.

#### Auto-select profiles

An Auto-Select Rule names a host, an owner, or a single repository, and selects a profile for every repository whose origin it matches. Rules are evaluated in list order, and the first match selects its profile.

| Match text | Profile |
| --- | --- |
| `github.com/jane/` | Personal |
| `github.com/acme/` | Work |
| `gitlab.company.example` | Work |

One rule covers the HTTPS and SSH forms of an address. `github.com/acme/` matches `https://github.com/acme/web.git`, `git@github.com:acme/web.git`, and `ssh://git@github.com/acme/web.git`, and a rule written with a colon, such as `github.com:acme/`, matches the same three. Names have to match whole, so `github.com/acme` does not match `github.com/acme-labs`. Upper and lower case are the same.

Azure DevOps and Bitbucket Data Center use a different path in each of the two forms. There, add one rule for each, or use only the host name.

#### Keep `~/.ssh/config` in sync

By default, Multi-Git maintains a clearly marked block in `~/.ssh/config` for the active repository host. This makes external tools such as terminals, Git Bash on Windows, and IDEs use the same active key. Selecting **System SSH** removes Multi-Git's entry for that host.

If you manage SSH aliases or advanced host rules yourself, turn off **Keep `~/.ssh/config` in sync with the active key** in SSH Profile Manager. You can optionally remove the managed block at the same time. In-app operations still use the selected key through `GIT_SSH_COMMAND` even when config synchronization is disabled.

### Passphrase vault

The optional vault lets Multi-Git use passphrase-protected keys without asking on every operation.

1. Click **Set Up Vault** and choose a master key.
2. Add or edit an SSH profile, enter its SSH passphrase, and enable **Save passphrase in the encrypted vault**.
3. Unlock the vault once per app session when that profile is needed.
4. Click **Lock** to remove the derived decryption key from app memory and unload the SSH identities this Multi-Git session added to the native agent.

The master key is not stored and cannot be recovered. Saved passphrases are encrypted on disk with AES-256-GCM using a 256-bit key derived with `scrypt`, plus a random salt and IV. They are made available only while the vault is unlocked.

You do not have to use the vault. When a window opens on a repository whose key is locked, or when you fetch, pull or push with one, Multi-Git asks for what it needs then and there — the vault master key if the passphrase is saved, or the key's own passphrase if it is not — and offers to remember it afterwards. A passphrase you type reaches `ssh` through a short-lived askpass bridge and appears in no command line, no log, and no file unless you asked it to be saved.

Declining is remembered only for the prompts you did not ask for: a window restoring, or an external tool being launched. Pressing **Fetch**, **Pull** or **Push** always asks, because at that moment you have just asked for the thing the key is for. If the agent itself is stopped or missing rather than the key being locked, the dialog says so — a passphrase cannot start a service — and offers to run the operation anyway, which still works through the per-operation `GIT_SSH_COMMAND` routing.

### Worktrees

A worktree is a second working folder for the same repository, so two branches can be checked out at once without stashing. Remotes, history, configuration and the object store are shared; the files, the index and whatever is half-finished in them are not.

The **Worktrees** section in the sidebar lists every worktree of the open repository, with its branch, whether it is clean, and how far ahead or behind it is. Each row can open the worktree in this window or a new one, open a terminal there, launch a coding agent, or copy the path.

**Manage** opens the full manager:

- **Create** from a new branch, an existing branch, or a detached commit. The suggested folder is a sibling of the repository named `<repo>.worktrees`, and the absolute path is always shown before the button does anything. A branch already checked out elsewhere is refused, naming where.
- **Lock** with an optional reason, so Git refuses to prune or remove it — for a worktree on a removable drive, for instance. The reason is shown wherever the lock gets in the way.
- **Move** a worktree, or **Repair links** after folders were moved outside Multi-Git.
- **Prune preview** lists the worktrees Git would forget because their folders are gone. Looking never removes anything.
- **Remove** refuses a worktree that is dirty or locked. Removing one with uncommitted changes anyway requires typing its folder name. Multi-Git snapshots tracked staged and unstaged work into the shared object store first, and Safety Net can bring that snapshot back as a stash. Git cannot make one from untracked-only files; the confirmation warns that untracked files are not recoverable after forced removal.

One account per repository family: a repository and its worktrees share one `.git/config`, so they share one SSH identity. Choosing an account in any worktree sets it for all of them, which is what Git will actually do.

### Multiple windows and repository groups

**Open in a new window** gives a repository or worktree its own window with its own selection, diff and commit message. Asking twice focuses the window that already exists rather than opening a second one that would fight it for the same index lock. Window restoration is enabled by default through the `restoreWindowsOnStartup` configuration setting. In browser mode the equivalent is a named tab.

The **Groups** section collects repositories that belong together. **Fetch all** fetches every one of them with a concurrency cap, can be cancelled, and reports each repository separately — one unreachable remote does not hide the five that worked.

### Coding agents

Multi-Git can start a tool you configure in the worktree you choose. The **Coding agents** window is laid out like Settings — sections down the left, cards of rows on the right — and holds four of them.

**Your agents** is what the launch window offers. Each row says what runs, how it opens, and whether it takes a starting prompt, and carries four actions: turn off without deleting, edit, copy (for the same CLI pinned to a second model), and remove.

**Known tools** is a catalogue of the coding CLIs Multi-Git can fill in for you, with whether this machine has each one:

| Tool | Command | Tool | Command |
| --- | --- | --- | --- |
| Claude Code | `claude` | Crush | `crush` |
| Codex CLI | `codex` | Goose | `goose` |
| Gemini CLI | `gemini` | GitHub Copilot CLI | `copilot` |
| Qwen Code | `qwen` | Amp | `amp` |
| Cursor CLI | `cursor-agent` | Droid | `droid` |
| Aider | `aider` | Continue CLI | `cn` |
| Kimi CLI | `kimi` | OpenCode | `opencode` |

Every entry is listed whether or not it is installed, with a link to where it lives — a tool left out of the list only raises the question of whether it is supported. What this machine has sorts to the top, so the list reads as "yours first" without a filter to switch on. **Add** seeds an editable definition from one of them; **Add everything installed** does it for every tool found on your PATH at once. The seeded definition carries that tool's own prompt convention rather than a guess: Claude Code and Codex take the prompt as a bare first argument, Gemini and Qwen want `-i` in front of it, and several take no interactive prompt at all and are configured not to be handed one.

**Add or edit by hand** takes any executable, with its own arguments, launch mode and prompt convention; the prompt-flag field appears only for the one mode that uses one. **Launch history** records what was started, where, with which model, the task it was given, and whether it started, and can be cleared.

#### Which model

Several of these tools can be pointed at more than one model, and the launch window offers the ones its catalogue entry knows — Claude Code at Opus, Sonnet or Haiku, Codex at its GPT-5 models, Gemini and Qwen at theirs, Aider at its own model shortcuts.

The same list is how **DeepSeek**, **Kimi K2** and **GLM** are reached. Each of those providers publishes an Anthropic-compatible endpoint, so Claude Code talks to them with no change but a base URL, which the preset sets as environment rather than as an argument. Multi-Git never stores an API key: a preset that needs one names the variable to export — `ANTHROPIC_AUTH_TOKEN` for all three — and the launch passes it through from the environment you already set it in. The model-provider variables an agent inherits are an allowlist of their own, separate from the shorter one a terminal or an editor gets, and a token that addresses a git host rather than a model provider is not on it.

#### Launching

The launch window shows the folder and its branch, the account that folder will push as, a card for each agent, the models it offers, and a prompt box. Along the bottom, **What will run** carries the command line on one line; opening it adds the environment the launch gets and the window it opens in. Neither ever carries the prompt, which is passed as one argument and never appears in a command line that is displayed or logged. The prompt is kept with the launch itself so the Agents panel can show it; see below for where, and how to turn that off. Ctrl+Enter launches.

A launch sets the worktree as the working directory and passes arguments as separate values with no shell anywhere in the path. **Open in** decides where it appears: your terminal (Windows Terminal, Terminal.app, or whichever emulator this Linux desktop has), a window of its own, or a named Windows host. Your terminal is the default off Windows, because a detached process there has no console at all and an interactive agent started that way has nowhere to print. On macOS the terminal is opened through a fixed bridge script that reads the folder, the command and the environment out of two NUL-separated files beside it, so nothing from a branch name or a prompt is ever part of a string a shell parses.

Before launching, Multi-Git tries to prepare the account that worktree uses and reports its routing state; declining or failing an unlock does not block launch, so the tool may still need authentication before it can push.

What it does not do: install hooks, read the tool's session state, or claim to know what it is doing. **Launched** means the process started. Agent definitions can be managed in either mode, but no HTTP route launches one; launch is desktop IPC only.

#### The Agents panel

The **Agents** row in the side panel opens a panel listing every agent you sent out, newest first: the tool and model, the folder, the task you typed, and one of five states. **Running** means the program the launch started still exists, and nothing more; **Finished** means it has gone; **Stopped** means you ended it from here; **Did not start** carries the reason; and **Started** is what a launch says when Multi-Git could not find its program afterwards, in which case the only way to end it is to close its window. The row shows the number running without opening the panel.

**Stop**, in the desktop app, ends a running agent's program straight away, after asking. A terminal launch returns the id of the terminal rather than of the tool, so Multi-Git looks at the process table a moment after launching and takes the oldest process that was created after the launch and is the configured executable, or a script host running it. Before stopping, it reads the table again and ends the process only if both its id and its start time still match, so an id the system has since handed to something else is left alone. Like launching, stopping is desktop IPC only: no HTTP route ends a program.

The task is stored in `~/.multi-git-client-config.json`, cut to 4,000 characters, and is removed by **Clear finished**. **Settings → Worktrees and agents → Keep the task I give each agent** turns it off; a launch then records the tool and the folder only. Do not paste secrets into a task you would not want kept in that file.

### The Repository hub

The **Repository** button in the top toolbar opens one window holding the tools that act on the repository as a whole: **Remotes**, **Submodules**, **LFS**, **Patches**, **Bisect**, **Notes**, **Maintenance** and **Tools**. The sidebar keeps a short summary of the first three and jumps straight to the right tab.

**Remotes** shows more than a URL, because a remote is more than one. Fetch and push URLs are separate rows — a push URL that differs is the fork workflow, reading from upstream and writing to your own. Refspecs are shown rather than assumed, and prune says whether it was set on this remote or inherited from `fetch.prune`. **Test** reaches the remote with the account this repository uses and tells you whether a failure was the network or the key. Removing a remote or pruning its stale branches saves a recovery point first: a remote-tracking ref is the only local record that a branch existed once its remote is gone. [Safety Net](#safety-net) can then add the remote again with its branches and settings, without any sign-in that was part of its address, and bring a pruned branch back as a local one.

**Submodules** keeps two commits apart, because conflating them is what makes submodule tools dangerous. The superproject records which commit a submodule *should* be at; the submodule's working tree is at whatever you left it at. A row says which of the two is out of step rather than showing one "out of date" badge that could mean either. **Update** moves the working tree to the pinned commit — it does not change what is pinned. **Deinitialize** removes the checked-out working tree but leaves the `.gitmodules` declaration in place; uncommitted submodule contents cannot be recovered. Each submodule is acted on separately, so one whose remote is down does not hide the nine that worked.

**LFS** needs Git LFS installed; Multi-Git will not install it, and says so plainly rather than showing an empty list that reads as "no large files here". A tracked file is committed as a small pointer, and the real bytes may or may not be on this machine — the list says which, and offers to fetch the ones that are not. Every transfer previews what it would move first. Locking is optional in the LFS spec, so a server without it is reported as a fact; force-releasing someone else's lock asks first and is never a silent retry.

The tab also answers a third question the other two hide: whether `git lfs install` has been run *in this repository*. It writes four hooks that run on every pull, merge, checkout and commit whether or not a single file is tracked, and on an SSH remote those hooks ask `ssh` for an LFS token — so a repository with no large files in it can still appear to hang on a line that says Git LFS. When the hooks are there and nothing is routed through the filter, the sidebar says so and **Disable LFS here** removes them. Both directions are `--local`, so neither can reach your global configuration or change what other repositories do, and a hook whose body does not name LFS is never touched however its file is named. Removal works even on a machine where `git lfs` itself is gone, which is the case where stale hooks cost the most.

**Patches** builds one from commits, a range, or your uncommitted work, in mailbox form (which keeps each commit's author and message) or as a plain diff. **Check only** tells you whether it applies without writing anything. Applying saves a recovery point first, and a patch that would write outside the repository is refused before anything runs.

**Bisect** checks out the middle of a range and asks whether it is good or bad. Mark each step yourself, or save a test command and let its exit code decide — 0 good, 125 skip, anything else bad. The session lives in the repository, so it survives closing the app, and **Reset** works even on one left behind by a crash. Running a command is available in the desktop app only.

**Notes** attaches text to a commit afterwards. The note lives in its own ref, so writing one does not rewrite history — and does not travel with an ordinary push, which is why fetching and pushing notes are separate actions here. Commits carrying a note are marked in the history list; open one to read or edit it.

**Maintenance** is the housekeeping tab: the worktrees nobody came back to, and the branches that are already merged. It is deliberately the only place either can be cleared out in bulk.

Stale is your definition, not the app's. Three signals can be ticked — no pull request was ever opened for the branch, no remote has a copy of it, nothing has landed on it for a number of days you choose — and they either must all hold or any one is enough. The rules are saved as a setting — `settings.staleRules` in the configuration file — and the panel reads the current one back as a sentence, so what the list means is never a guess. The pull-request signal asks GitHub through `gh`; when it cannot be asked — no GitHub origin, no CLI, not signed in — the answer is *unknown* rather than *no*, which means nothing is listed on the strength of a lookup that never happened. The tab says so, and says which rule to untick.

Nothing is ever purged from a rule directly. The rules produce a list, every row carries the reasons it is on it, and only the rows you tick are removed. The main worktree, the folder this window is open on, anything locked, and anything on a pinned branch are never offered at all, and the panel names them so their absence is not a mystery. A worktree holding uncommitted work is listed but cannot be ticked until you turn on the option that includes it; doing so snapshots tracked work into the Safety Net first, and the confirmation still warns that untracked files cannot be recovered afterwards. Deleting each purged worktree's branch is on by default, but a branch Git would refuse to delete for not being merged is kept unless the confirmation's own checkbox says otherwise. A recovery point recording every branch tip is written before anything is removed, one worktree Git refuses does not stop the rest, and each outcome is reported separately.

**Delete merged branches** is the other half: every branch already contained in the default branch, which is what `origin/HEAD` points at rather than whatever happens to be checked out. Deleting them loses nothing, so they are ticked to begin with. The current branch, pinned branches, and any branch checked out in a worktree are left out, each with its reason.

**Tools** stores definitions for external diff, merge, editor, terminal, and file-manager programs. **Detect installed** fills in a definition for each tool found on your PATH, including the arguments it expects. In 3.0 the conflict resolver can launch the configured merge tool and shows the exact command for first-use approval. The other definitions can be detected and edited here but are not yet connected to launch buttons in their normal workflows. An external merge tool never marks a file resolved on your behalf: Multi-Git re-reads Git's state afterwards rather than assuming.

On Windows, the same tab can add **Open in Multi-Git** to the File Explorer right-click menu; macOS and Linux do not show this option. It writes two registry keys under your own user account — no administrator rights, no file associations — and shows you exactly which two before it writes or removes them.

### Settings

**Settings**, the gear beside the toolbar menu, holds what is true of Multi-Git whatever repository is open, as opposed to the Repository window, which is everything that acts on one repository. Several of these had no interface at all before and could only be changed by closing the app and editing `~/.multi-git-client-config.json`.

- **Look and layout** — the Dark, Light or System theme, **Simple mode**, and a button that opens the first-run guide again.
- **Syncing** — auto-pull, and whether Multi-Git keeps its managed block in `~/.ssh/config`. Turning the second off still asks whether to remove the block it already wrote.
- **What counts as a stale branch** — the same control the Maintenance tab shows, because it is the same setting; changing it in either place changes it in both.
- **Safety Net** — how many days a recovery point is kept, together with the commits it names. 0 keeps them until you remove them by hand, and an empty box changes nothing rather than being read as 0.
- **Worktrees and agents** — the folder new worktrees are suggested in. Whether the task you give each agent is kept with the launch, which is what lets the Agents panel show it; turned off, launch history keeps the command and the folder, and nothing else.
- **Application** — window restoration, the GitHub update check, and a **Check now** button for asking on demand.
- **Integrations** — check whether Git and GitHub CLI are ready. When GitHub CLI is missing, install it from the desktop app where supported or open its official installation page.

Every control writes as you change it. There is no Save button, because a settings window with one has two states — what is shown and what is stored — and no way to tell which is in force. What is shown is always what was stored: a value the server repaired, such as a stale-rule day count of zero, comes back corrected rather than staying as typed.

### The operations bar

A thin bar along the bottom of the window shows what Multi-Git is currently running: a clone, a fetch, an LFS transfer, a submodule update, a history search. Click it for the full list, with how long each has taken, a **Cancel** button for the ones that can be stopped, and copyable diagnostics with secrets already removed.

Cancelling a network operation is not the same as undoing one. If a push has already sent its objects, cancelling stops the process but the remote may have received them — the bar says so rather than claiming a clean stop.

### Workspace Explorer and blame

**Workspace Explorer** provides a collapsible tree of tracked and untracked repository files. Select a file to read its contents, then click **Show Blame** for line-by-line commit, author, and date attribution. Click a blame entry to open that commit in History.

The explorer is deliberately read-only; edit files in your normal editor and return to Staging Area to review the result.

### Stashes and tags

**Stashes** supports the complete short-term shelf workflow:

- **Stash** runs `git stash push -u`, including untracked files.
- **Apply and remove** and **apply and keep** sit on the row itself, because applying is what a stash is for.
- A **...** menu on the row holds the occasional actions, each a labelled line rather than an icon left to guess at: seeing what the stash holds, applying it with the staged files restored, starting a branch from it, and deleting it after confirmation.

The row's buttons also give their width back when the pointer is elsewhere, so a row at rest reads about 150px further into its message instead of holding space open for buttons that are not being shown. They stay reachable by keyboard, and appear on focus as they do on hover.

**Tags** lists local tags and their target commits. Use the actions beside a tag to inspect its commit, push that specific tag to origin with the active SSH profile, or delete the local tag. Create a new tag from a commit's History drawer. Deleting locally does not delete an already-pushed remote tag.

### Terminal

The **Terminal** panel runs along the bottom of the window, collapsed to its header until you open it. It is a record of what Multi-Git did, written by the part of the app that runs the commands — so each line is the real argument vector, with the working directory, the environment the app added on your behalf, the exit code and how long it took. You can copy any of them and run it yourself, because it is what ran.

One thing is left out: a sign-in in an address. `https://name:token@host/repo.git` is shown as `https://***@host/repo.git`, in the commands and in what Git printed. Git itself was given the full address, so put the sign-in back before you run such a line yourself. Where it is not clear where the sign-in ends, `***` stands for the whole address.

A single refresh runs more than forty Git commands and nearly all of them are questions, so those are folded away behind the **Reads** toggle rather than burying the command you came to look at. Lines are filtered to the repository this window has open; **All repos** shows everything, which is what you want when two windows are doing different things. The filter box searches the text.

Two buttons hand the repository to a real shell:

- **Git Bash** opens Git for Windows' shell in the repository. Shown only on Windows, and only where it is installed.
- **Terminal** opens a terminal in the repository: Windows Terminal (or PowerShell where that is not present) on Windows, Terminal on macOS, and on Linux the terminal named by `TERMINAL`, `x-terminal-emulator`, or the first installed of GNOME Terminal, Ptyxis, Console, Konsole, Xfce Terminal and others. This is where `gh` lives, since `gh` is a command rather than a shell.

Both carry the repository's SSH identity. That is the reason they exist rather than being a bookmark to the folder: Multi-Git writes `core.sshCommand` into each repository so Git finds the right key, but that setting names a bare `ssh`, and in Git Bash a bare `ssh` is the MSYS build inside Git for Windows, which cannot see the agent Multi-Git loads your keys into. Opened by hand, Git Bash asks for the passphrase of a key that is already unlocked. Opened from here, the shell is given a `GIT_SSH_COMMAND` naming the agent-capable build with the same key, so `git push` works with the right account and no prompt.

The panel is a record, not an interactive shell — you read it here and type in a real terminal. **Open in a separate window** detaches the same live stream if you would rather keep it on another monitor.

## Local Data, Privacy, And Security

Multi-Git has no required cloud account. Application state stays on your machine. Network traffic occurs when Git contacts the remotes you configured, when auto-pull is on and Multi-Git fetches origin in the background, when a window you opened asks `gh` about this repository's pull requests — the pull-request preflight and the Maintenance tab's survey both do — and, on packaged Windows, macOS and Linux builds, when the app asks GitHub whether a newer release exists.

The interface's fonts and icons ship inside the app and are not fetched from anywhere. The update check and, only while auto-pull is on, the background fetch are the only requests Multi-Git makes that you did not start. It is an unauthenticated `GET` to `api.github.com` for this project's public release list, made once about ten seconds after launch and every six hours after that. It sends no account, no repository, and no identifying information beyond what any HTTPS request carries. Nothing is downloaded until you ask for it. Set `settings.checkForUpdates` to `false` in the configuration file to turn it off entirely.

```text
~/.multi-git-client-config.json   recent repositories, profiles, rules, settings,
                                  repository groups, agent definitions and launch
                                  history, external tools and approvals, saved bisect
                                  commands, LFS/Explorer integration, and open windows
~/.multi-git-client-secrets.json  encrypted passphrases, if the vault is used
<repository>/.git/multi-git/      the durable recovery journal
<repository>/.git/MULTI_GIT_RECOVERY_*
                                  one per recovery point, with a log of the same
                                  name in .git/logs: they keep its commits
<temporary directory>/multi-git-trash/  short-lived discarded-file snapshots
browser localStorage              pane sizes and collapsed pane/section state
```

Private key files remain at the paths you choose and are not copied into the configuration file. The app stores profile metadata and key paths, while the optional secrets file stores only encrypted passphrases.

The Express backend binds to `127.0.0.1` and rejects non-localhost Host and Origin values. This matters because the API can run Git commands and access files inside the selected repository. Do not reverse-proxy or expose the backend to a network.

Several further protections apply, on the principle that a repository's contents are not trusted input — cloning someone else's repository is the app's normal workflow:

- Pages are served with a Content Security Policy whose `script-src` is `self`, so a rendering mistake cannot become script execution in a page that could otherwise drive the API.
- File reads resolve symlinks before checking containment, so a link inside a repository cannot reach a file outside it.
- Values that reach a Git or GitHub CLI argument vector are validated, and file paths are separated with `--`, so a branch, tag, or file name that looks like a command-line option is treated as data.
- Reading a public key is limited to keys registered to a profile or living under `~/.ssh`.
- The local API can invoke fixed-purpose helpers such as Git, `gh`, and OpenSSH. It may validate and store user-configured executable definitions, but it never directly executes an arbitrary command supplied by a request; desktop IPC launches saved agents and tools by id after validating their context.
- A launched tool gets an allowlisted environment, not a copy of Multi-Git's — in particular it never inherits the askpass bridge that would answer with a stored passphrase.
- Agent launch history records what was started and where, and the task you typed, on this machine only. A switch in Settings stops it keeping the task.

## Releases

See [GitHub Releases](https://github.com/AnthonyKopri/multi-git/releases) for installers, portable builds, and release notes.

The running version is in the window title — `Multi-Git Client v6.0.0` — and in
the browser tab in browser mode, so a bug report can name it without digging.

- **v6.0.0:** new interface with dark and light themes and Simple mode, a guided first-run setup with one-press SSH agent and key validation, an Agents panel with Stop, custom commit types, background fetching for auto-pull, and bundled fonts.
- **v3.0.0:** major workflow expansion with native SSH-agent management, GitHub pull-request creation, precision staging and selective stashing, richer diffs, interactive rebase, commit signing, search and branch maintenance, durable recovery, worktrees and multi-window groups, coding-agent launchers, repository-wide remotes/submodules/LFS/patches/bisect/notes, external-tool definitions and Explorer integration, cancellable operations, responsive panes, Unicode repository paths, configuration migrations, and cross-platform CI.
- **v2.2.1:** TypeScript application migration, modular server and renderer, hardened process and path handling, build fixes, dependency updates, and SSH/vault UI polish.
- **v1.0.6:** new-repository wizard, first-run SSH setup, and release tooling.
- **v1.0.5:** one-click ignore plus confirmed file discard.
- **v1.0.4:** streamlined SSH key and vault setup, UI fixes, and executable icon fixes.
- **v1.0.3:** redesigned UI/UX, pop-out Terminal Log, SSH/HTTPS origin switch, SSH config synchronization, commit history graph, and assorted UI fixes.
- **v1.0.2:** simplified Remote Sync controls.
- **v1.0.1:** made staging rows directly toggle staged state.
- **v1.0.0:** initial release.

## Project Structure

```text
multi-git/
|-- src/
|   |-- shared/         # Types describing the API, imported by both sides
|   |-- main/           # Electron lifecycle, windows, and the preload bridge
|   |-- server/
|   |   |-- index.ts    # startServer
|   |   |-- app.ts      # Express assembly and middleware order
|   |   |-- app-root.ts # Locates templates/ and static assets in every layout
|   |   |-- routes/     # One router per area of the API
|   |   |-- git/        # Runner, argument guards, and output parsers
|   |   |-- ssh/        # Profiles, keys, askpass, managed ~/.ssh/config block
|   |   |-- vault/      # Encrypted passphrase storage
|   |   |-- config/     # Cached, atomically written configuration
|   |   `-- safety-net/ # Checkpoints and the discard trash
|   `-- renderer/       # UI: state, API client, DOM helpers, and features
|-- templates/
|   |-- licenses/       # License texts from choosealicense.com
|   `-- gitignore/      # Ignore templates from github/gitignore
|-- docs/images/        # README screenshot and packaged application icon
|-- public/
|   |-- index.html      # Application shell and dialogs
|   |-- logs.js         # Terminal Log window script
|   |-- style.css       # Application styles
|   `-- logs.html       # Live Terminal Log window
|-- tests/              # Vitest: unit, integration, and pre-release checks
|-- scripts/
|   |-- build.mjs                # esbuild bundling and static asset copy
|   |-- release.js               # Local Windows build, version bump, and checksums
|   |-- test-drive.js            # Build this computer's platform to try, changing nothing
|   |-- prepare-release.js       # Version bump and changelog section for a release
|   |-- release-notes.js         # Release notes written from CHANGELOG.md
|   |-- release-assets.js        # Release filenames, labels, and checksums
|   |-- upload-release-assets.js # GitHub asset upload, run by the Release workflow
|   `-- after-pack.js            # Windows executable icon and version metadata
|-- out/                # Compiled output (generated, not committed)
|-- package.json        # Scripts, dependencies, and Electron Builder config
`-- LICENSE             # MIT license
```

The application logic is predominantly TypeScript and is compiled into `out/`; the packaging scripts and Terminal Log window retain small JavaScript modules. `public/` holds the HTML, CSS, and Terminal Log window script that are copied alongside the bundle at build time.

The UI talks to a localhost JSON API. Repository-scoped requests carry the selected path in the `x-repo-path` header, which one middleware validates; the app sends it base64-encoded, marked by `x-repo-path-encoding`, so a folder named in any script survives the trip. Git commands are executed as argument arrays with Node's `spawn`, never through a shell; values that could be read as options are validated and pathspecs are separated with `--`. A selected profile is applied per operation with `GIT_SSH_COMMAND`, and saved passphrases use a short-lived askpass bridge.

The API exposes fixed-purpose operations that may invoke Git, GitHub/OpenSSH helpers, the default file opener, or a folder picker. It can validate and store executable definitions, but does not directly execute an arbitrary command supplied by a request. User-configured agents and external tools instead go through the Electron preload bridge, which validates context and resolves saved definitions by id; saved automated-bisect commands are likewise validated as argument vectors rather than shell strings.

## Run from Source

Running from source requires [Node.js 22.12 or newer](https://nodejs.org/), npm, Git, and OpenSSH (`ssh`, `ssh-add`, and `ssh-keygen`). The GitHub CLI (`gh`) is optional unless you want Multi-Git to create GitHub repositories or pull requests, and Git LFS is optional unless you use the LFS tools.

```bash
git clone https://github.com/AnthonyKopri/multi-git.git
cd multi-git
npm install
npm run desktop
```

`npm install` does not download the Electron runtime on its own — Electron ships that as an explicit `install-electron` step rather than an install script. `npm run desktop` runs it for you when the binary is missing; `npm start` never needs it.

For browser-based development, run:

```bash
npm start
```

Then open `http://localhost:3000`. Desktop mode chooses a free local port automatically; browser mode uses `PORT` or port `3000`.

> Running from source is for development. Every [release](https://github.com/AnthonyKopri/multi-git/releases/latest) has ready-made builds for Windows, macOS and Linux.

## Developer Commands

| Command | Description |
| --- | --- |
| `npm start` | Start browser mode on `http://localhost:3000` (or `PORT`). |
| `npm run dev` | Alias for `npm start`. |
| `npm run desktop` | Start the Electron desktop app with a dynamic local port. |
| `npm test` | Type-check every source and run the Vitest suite. |
| `npm run typecheck` | Type-check without running the tests. |
| `npm run compile` | Build the TypeScript sources into `out/`. |
| `npm run test-drive` | Build this computer's platform (Windows, macOS or Linux) at the current version into `dist/`, with no prompts, to try before releasing. Name builds to limit it: `npm run test-drive -- portable`. |
| `npm run release` | Bump the version, build, and create `dist/SHA256SUMS.txt`, prompting for both targets. |
| `npm run release:installer` | Prompt for a version, then build only the installer. |
| `npm run release:portable` | Prompt for a version, then build only the portable executable. |
| `npm run release:upload` | Upload the current build to an existing GitHub release with download labels. |
| `npm run build` | Build targets configured in `package.json`. |
| `npm run build-win` | Build Windows NSIS installer and portable executable. |
| `npm run build-standalone` | Build only the portable Windows target into `dist-standalone`. |

`npm start` and `npm run desktop` compile first, so the TypeScript sources are always current; every `build` and `release` script does the same. Express serves the compiled bundle and the static assets from `out/web`.

`npm test` type-checks every source under `strict` and runs the Vitest suite: the Git output parsers, patch generation, path containment, argument guards, vault encryption, and the commit-graph layout, plus integration tests that drive the real API against throwaway repositories. Parts of the renderer are covered too — the pull-request creator and the diff pane are mounted from the real `public/index.html` under happy-dom, so a renamed element id fails the suite. Everything else in the UI is still unverified by tests, so exercise visual changes against a disposable repository as well.

See [BUILDING.md](BUILDING.md) for the full build, check, and release procedure, including both Windows artifacts and how to bump the version.

## Local API Examples

For the terminal, the `multi-git` command gives you a keyboard-driven [terminal UI](docs/terminal.md), [JSON commands](docs/agent-cli.md) for scripts and agents, and an [MCP server](docs/mcp.md) for AI agents. Enable it from **Settings → Terminal and agents**, or download the terminal edition for your system from the release page; it needs only Git. It shares one backend with the desktop app, so nothing has to be connected by hand. Native GUI regression cases are documented in [Computer Use smoke tests](docs/testing/computer-use-smoke.md).

Most users never need the API, but these examples are useful when debugging browser mode.

```bash
# Read status
curl -H "x-repo-path: /path/to/repository" \
  http://localhost:3000/api/git/status

# Stage one file
curl -X POST http://localhost:3000/api/git/stage \
  -H "Content-Type: application/json" \
  -H "x-repo-path: /path/to/repository" \
  -d '{"files":["README.md"]}'

# Commit the staged files
curl -X POST http://localhost:3000/api/git/commit \
  -H "Content-Type: application/json" \
  -H "x-repo-path: /path/to/repository" \
  -d '{"message":"docs: improve README"}'

# Read one file's diff as hunks and lines, each with an id
curl -H "x-repo-path: /path/to/repository" \
  "http://localhost:3000/api/git/diff/structured?path=README.md&source=working-tree"

# Stage only the lines whose ids came from that read
curl -X POST http://localhost:3000/api/git/diff/apply-selection \
  -H "Content-Type: application/json" \
  -H "x-repo-path: /path/to/repository" \
  -d '{"action":"stage","filePath":"README.md","lineIds":["<hunk id>:3"]}'

# Which version is running
curl http://localhost:3000/api/app-info

# Recovery points and the reflog side by side
curl -H "x-repo-path: /path/to/repository" \
  http://localhost:3000/api/git/recovery

# Bring back a branch that one of those points saw deleted. Leave "branches" out
# to bring back everything the point's operation removed: a stash included, and a
# removed remote as a remote, with its branches.
curl -X POST http://localhost:3000/api/git/recovery/bring-back \
  -H "Content-Type: application/json" \
  -H "x-repo-path: /path/to/repository" \
  -d '{"pointId":"<id from that list>","branches":["holiday-menu"]}'

# Search commits
curl -H "x-repo-path: /path/to/repository" \
  "http://localhost:3000/api/git/search/commits?query=fix&author=jane&limit=20"

# The plan an interactive rebase onto a commit would start from
curl -H "x-repo-path: /path/to/repository" \
  "http://localhost:3000/api/git/rebase/plan?onto=<commit>&autosquash=true"

# A diff with whitespace-only changes hidden
curl -H "x-repo-path: /path/to/repository" \
  "http://localhost:3000/api/git/diff/structured?path=src/app.ts&whitespace=ignore-all"

# Both versions of an image, as data URIs
curl -H "x-repo-path: /path/to/repository" \
  "http://localhost:3000/api/git/diff/blobs?path=logo.png&source=working-tree"

# Every worktree of this repository's family
curl -H "x-repo-path: /path/to/repository" \
  http://localhost:3000/api/worktrees

# The same, with dirty counts and ahead/behind (one or two Git calls each)
curl -H "x-repo-path: /path/to/repository" \
  http://localhost:3000/api/worktrees/status

# Create one on a new branch
curl -X POST http://localhost:3000/api/worktrees \
  -H "Content-Type: application/json" \
  -H "x-repo-path: /path/to/repository" \
  -d '{"targetPath":"/path/to/repository.worktrees/login","branchMode":"new","branch":"feature/login"}'

# What a prune would forget. Looking removes nothing.
curl -H "x-repo-path: /path/to/repository" \
  http://localhost:3000/api/worktrees/prune-preview

# Configured coding agents and the launch history
curl http://localhost:3000/api/agents
```

A repository path outside Latin-1 needs the encoded form the app itself uses, because an HTTP header cannot carry those bytes directly:

```bash
curl -H "x-repo-path: $(printf %s '/path/to/中文-仓库' | base64 -w0)" \
  -H "x-repo-path-encoding: base64" \
  http://localhost:3000/api/git/status
```

The API is an internal application interface rather than a versioned public contract and may change between releases.

## Troubleshooting

### Multi-Git cannot find Git

Install Git and make sure `git` is available to desktop applications through the system `PATH`, then restart Multi-Git. From PowerShell on Windows, or a terminal on macOS and Linux, verify with:

```bash
git --version
```

On Windows, install [Git for Windows](https://git-scm.com/download/win). On macOS, run `xcode-select --install` or use one of the options on [git-scm.com](https://git-scm.com/download/mac). On Linux, install the `git` package from your distribution, for example `sudo apt install git` or `sudo dnf install git`.

### Key generation or testing fails

Make sure OpenSSH supplies both `ssh` and `ssh-keygen` on `PATH`. Also confirm that the profile points to the private key, not the `.pub` file. Multi-Git's key test distinguishes missing, invalid, passphrase-protected, and valid keys.

### An SSH profile does not affect pull or push

Profiles apply only to SSH remotes. Check the **Remote protocol** row in the toolbar menu. For compatible GitHub-style remotes, click it to switch the origin to a form such as:

```text
git@github.com:owner/repository.git
```

For custom hosts or unusual remote formats, change the origin manually.

### The vault is locked

Open the **SSH Key** dropdown and unlock the vault. A profile with a stored passphrase cannot use that passphrase until the correct master key has unlocked the vault for the current session.

### The wrong account or commit author is selected

Check all three pieces separately:

1. the active **SSH Key** profile in the header;
2. the repository-local **Identity** shown in that dropdown;
3. the origin URL and any **Auto-Select Rules** in SSH Profile Manager.

Authentication decides which remote account Git uses; identity decides what name and email are written into the commit.

### Port 3000 is already in use

Desktop mode automatically chooses an available port. For browser mode, set another one. In PowerShell on Windows:

```powershell
$env:PORT = "3001"
npm start
```

On macOS and Linux:

```bash
PORT=3001 npm start
```

### A risky action needs to be undone

First check **Safety Net**. Checkpoint undo is available only during the current app/backend session, durable recovery points normally remain for 14 days and can bring back a deleted branch, a dropped stash or a removed remote, Git's reflog covers ref movement from inside and outside Multi-Git, and discarded file copies last up to 24 hours. If none contains what you need, use your backup before making more changes.

### Build output is large

That is normal for Electron applications. Generated `dist/` and `dist-standalone/` directories are ignored by Git.

## Contributing

Contributions are welcome, especially for Git edge cases, accessibility, automated tests, macOS/Linux packaging, cross-platform validation, and UI polish.

Please read the [contributing guidelines](CONTRIBUTING.md) before opening a pull request. Use the repository's issue forms for bugs and feature requests, read [SUPPORT.md](SUPPORT.md) for troubleshooting help, and report suspected vulnerabilities privately as described in [SECURITY.md](SECURITY.md). All project participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).

Before opening a pull request:

1. Run the application locally and run `npm test` (see [BUILDING.md](BUILDING.md)).
2. Exercise the changed workflow against a disposable repository, including error and conflict paths.
3. Do not commit generated builds, local configuration, keys, passphrases, or test repositories.
4. Keep the change focused and explain its user-visible behavior.
5. Update this README when buttons, requirements, storage, or workflows change.

## License

Multi-Git Client is free and open-source software released under the [MIT License](LICENSE).
