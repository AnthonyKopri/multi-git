# Changelog

All notable changes to Multi-Git Client are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

<!--
Add changes here under the headings Added, Changed, Deprecated, Removed, Fixed,
or Security. Remove empty headings when preparing a release.
-->

### Changed

- **Archives are read with tar 8.1.12**, up from 8.1.10. When the system stores
  only part of a write, unpacking now writes the rest instead of leaving it out.
  Multi-Git uses tar when it installs or updates the terminal edition.

### Fixed

- **You can see the new files in a stash.** The app stashes files Git does not
  track yet, but **See what this stash holds** left them out, so a stash of only
  new files looked empty. They are now listed, and filtering stashes by path
  finds them. This needs Git 2.32 or later.
- **A partial stash that fails leaves your staged changes alone.** When Git
  refused to make the stash, for example because no name and email are set, what
  you had staged was replaced by the lines you chose to stash.
- **Bisect counts only the commits it still has to check.** The number of steps
  and commits left was worked out from the whole history, so it was far too high
  in a long one.
- **Commit search looks for the text you type.** Brackets and dots were read as a
  pattern, so `[WIP]` matched nearly every commit. This applies to the author
  field too. When the text is also the start of a commit hash, **Load more** no
  longer skips one match or repeats another.
- **Files with accents, emoji or non-Latin letters in their name work.** Git
  prints such a name as codes unless `core.quotePath` is turned off, and the app
  used the codes as the name: `café.txt` was listed as `caf\303\251.txt` and
  could not be staged, compared or discarded by itself. Names are now decoded in
  every file list. Staging some lines of a new file with such a name no longer
  adds a file with a garbled name instead.
- **Safety Net keeps a copy of those files too.** "Discard all" could not find
  them by the coded name, so it discarded them without a copy to bring back.
- **Deleted comments show up in the diff.** A removed line that starts with
  `-- `, which is how SQL, Lua and Haskell write a comment, was taken for part of
  the diff's header and left out, and the line numbers below it were wrong. The
  same went for an added line that starts with `++ `. The empty extra line at the
  end of a diff is gone.
- **Staging single lines works in two more cases:** a line added below a last
  line that has no newline, and any file when `diff.noprefix` is set. Git refused
  both.
- **A renamed file is listed correctly when both names contain a space.** The new
  name started with a stray quote, so the file could not be unstaged.
- **"Use HEAD" and "Use Incoming" no longer lose text in the conflict window.**
  When one branch had deleted the lines, its side of the conflict is empty. The
  buttons then read on into the next conflict and removed everything in between,
  and the result looked clean. Each conflict is now resolved on its own. With
  `merge.conflictStyle` set to `diff3` or `zdiff3`, the common ancestor no longer
  stays in the file as part of your side.
- **The conflict window only saves a file it has loaded.** Pressing **Save & Mark
  Resolved** while the file was loading, or after loading failed, wrote the
  message on screen into your file and staged it. The buttons now wait for the
  file. Opening another file quickly can no longer show the first one's text
  under the second one's name.
- **Saving a resolved conflict keeps Windows line endings.** Every line of the
  file was changed to end in LF.
- **Restore and Undo say that uncommitted changes are lost too.** With the branch
  still checked out, both are a hard reset, which also discards what you changed
  in tracked files and did not commit. The question only mentioned commits, and
  no recovery point keeps those changes. It now says so and suggests committing
  or stashing them first. The terminal edition's question for Restore does too.
- **The security policy names the right version.** It still said that only 1.0.x
  gets security fixes. It now points to the latest release, whatever its number.
- **The README matches the app again.** It said that macOS and Linux builds are
  not published yet, and that switching accounts only offers to change the commit
  author. All three platforms have builds, and the key and the author change
  together. If the repository is already set up for another account, Multi-Git
  asks first and lets you keep its author.

## [6.0.6] - 2026-12-27

### Fixed

- **Safety Net brings back deleted branches and dropped stashes.** Both were
  recorded, but nothing in the Recovery window returned them. "Restore" reset
  the branch you were on instead, which took newer commits off it, and "Create a
  branch" and "Copy the equivalent git command" used that branch's commit rather
  than the deleted one's. These rows now offer **Bring back**. A branch is
  created again under its own name at the commit it had, branches deleted
  together come back together or one at a time, and a stash goes back into the
  list. The branch you are on and your files stay as they are, and a branch that
  has taken the name since is never overwritten. Recovery points recorded by
  earlier versions work too, and the terminal edition has the same action. The
  questions asked before dropping a stash or force-deleting a branch no longer
  say that the work is lost for good.
- **Deleted work can be brought back for as long as its recovery point lasts,
  however old it is.** Git cleans up by itself every now and then, and it spares
  what nothing uses any more for two weeks from the day it was made, not from the
  day it was deleted. A branch or stash from last month could be gone an hour
  after you deleted it, while its row still said that it expires in 14 days. Git
  now keeps the commits of a recovery point until the point expires or you remove
  it. They use disk space until then, and they do not show up in the history, in
  search, in the branch lists, in `git log --all` or in a push. Points recorded
  by earlier versions are covered from the first time Multi-Git lists them, as far
  as Git still has their commits. The question asked before removing a point used
  to say that the commits stay. It now says that Git can delete them afterwards,
  and whether another point still keeps the same ones.
- **Undoable Operations no longer lists deleted branches and dropped stashes.**
  Undoing one there was the same reset, and returned nothing.
- **Deleting a branch or dropping a stash is recorded on a new branch without
  commits too.** Nothing was saved there before.
- **Restore and Undo only move the branch the operation ran on.** Both hard-reset
  whichever branch was checked out. If you merged into `main`, switched to another
  branch and then undid the merge, `main` stayed merged and the other branch lost
  its commits and files instead. Restore even reported that `main` was restored.
  Now `main` goes back, and the branch you are on, the index and your files stay
  as they are. The question and the answer name the branch that moves, in the
  terminal edition too. A branch that another worktree has checked out is refused
  and left alone, and undoing something done on a detached `HEAD` never moves a
  branch. Undo records a recovery point before it moves a branch you are not on.
  With the branch still checked out, both work as before.
- **Undoing an operation leaves the entries of other branches in the list.** Every
  newer entry used to go, whichever branch it belonged to.
- **Safety Net brings back removed remotes and pruned branches.** Both offered
  the same reset as deleted branches did. A pruned branch is now listed by name
  and comes back as a local branch, because a remote-tracking one would only be
  pruned again. Removing a remote now records its address, its settings and its
  remote-tracking branches, and **Bring back** adds all of that again and has the
  local branches that followed it follow it again. A sign-in or a token in the
  address is never written down, and the question before it is added says so.
  Branches pruned by earlier versions come back too. Those versions did not
  record a removed remote's address, so its row leads to Repository → Remotes.
- **A branch that a fetch removes can be brought back too.** Fetching, by hand, in
  the background or for a whole group, drops the remote branches that are gone on
  the server. Somebody else's branch that you only knew as `origin/topic` was then
  gone without a trace. It now gets a row in Safety Net and comes back as a local
  branch, also after a fetch that failed or was cancelled halfway, and after a pull
  where Git is set to prune. Branches whose changes are in another branch leave no
  row, whether they were merged, rebased or squashed. Git's own clean-up, which can
  follow a fetch and could delete such a branch's commits at once, now waits until
  they are recorded.
- **Safety Net no longer offers a reset after a submodule was deinitialized or
  all changes were discarded.** It returned nothing there either, and took newer
  commits off the branch. These rows now lead to what does bring the work back:
  Repository → Submodules, and Recently Discarded while it still has the files.
- **Undoable Operations no longer lists removed remotes, pruned branches,
  submodules or bulk discards** either, for the same reason.
- **Deleting an unmerged branch leaves one recovery point instead of two.** Git
  refuses at first, and that refusal was recorded as a deletion. A submodule that
  is not deinitialized because it has changes, a prune that finds nothing stale
  and a remote that does not exist no longer leave a point either.
- **Auto-Select Rules match SSH addresses.** A rule written the way the app
  suggests, such as `github.com/acme/`, never matched
  `git@github.com:acme/web.git`, because that address has a colon where the rule
  has a slash. Opening such a repository did not select its account, and pushing
  it with another account raised no warning. One rule now covers the HTTPS,
  `git@host:owner/repo` and `ssh://` forms of an address, whether it is written
  with a slash or a colon.
- **Auto-Select Rules match whole names.** `github.com/acme` also picked its
  account for `github.com/acme-labs`. If you relied on that, add a rule for each
  owner. A repository that already got the wrong account this way keeps it until
  you choose another one.
- **Push asks about the account when the commit email differs too.** The email
  used to hide the question, so a repository that had kept another commit
  identity was pushed with an account its rules do not pick, without a word.
- **Interactive Rebase shows which commit each row is about.** The action menu
  filled the whole row and left the commit's name and short hash no room. Long
  names now end in an ellipsis, and the buttons that move a commit stay in the
  row.

### Security

- **The Terminal Log no longer shows a sign-in in an address.** A remote such as
  `https://name:token@host/repo.git` was logged with its token when it was added,
  changed or cloned, and Git's own messages could repeat it. It is now shown as
  `https://***@host/repo.git`, and Git is still given the full address. The same
  goes for `backend.log`, where the background process writes failed requests on
  disk. If you added a token this way and shared either log, replace the token.
- **A cloned folder is no longer named after a token.** That happened without a
  folder name and with an address that ends at the host, as in
  `https://name:token@host`.

## [6.0.5] - 2026-12-26

### Changed

- **The MCP server uses version 2.6.0 of the MCP library**, up from 2.5.0. The
  new parts of the library are experimental extensions that Multi-Git does not
  turn on, so its MCP server works as before.
- **Archives are read with tar 8.1.10**, up from 8.1.9. Multi-Git uses tar when
  it installs or updates the terminal edition.

### Fixed

- **Saving an identity or signing settings works when Git lists them twice.** If
  a repository's Git configuration held two names, emails or signing settings,
  setting the committer identity, changing commit signing or choosing an SSH
  profile with an email failed with an error. Multi-Git now replaces every copy,
  as 6.0.4 already did for SSH keys and remotes. The same goes for your global
  name and email.

### Security

- **The desktop edition runs on Electron 45.8.2**, up from 45.7.0, with
  Chromium 156.0.8078.159 and Node.js 24.24.0. It carries Chromium security
  fixes for bugs rated critical, among them CVE-2026-121035 and CVE-2026-155242
  from [Chrome's Extended Stable notes of 15 December](https://chromereleases.googleblog.com/2026/12/extended-stable-update-for-desktop_01746129279.html)
  and [17 December](https://chromereleases.googleblog.com/2026/12/extended-stable-update-for-desktop_01884818848.html),
  plus fixes backported from ANGLE, Chromium, Dawn, PDFium, Skia and V8.
- **Archives are read with tar 8.1.9**, up from 8.1.8. On Linux and macOS, an
  archive could create a symbolic link that points outside the folder it is
  unpacked into ([GHSA-4fq2-59rh-c7cw](https://github.com/isaacs/node-tar/security/advisories/GHSA-4fq2-59rh-c7cw),
  low severity). Multi-Git uses tar when it installs or updates the terminal edition.

## [6.0.4] - 2026-12-20

### Changed

- **Archives are read with tar 8.1.8**, up from 8.1.6. Archives holding many
  files in deep folders unpack faster.
- **The terminal interface uses es-toolkit 1.54.0**, up from 1.53.2. It is a
  small helper library beneath Ink, and nothing looks or works differently.

### Fixed

- **Starting again after the background process crashed.** The app, the
  terminal and the MCP server could wait 20 seconds and then report that the
  Multi-Git backend did not start. This happened when another program had
  briefly been given the crashed process's id, which Windows does often. They
  now try again as soon as that id is free.
- **The Remotes panel reads prune settings the way Git does.** A repository that
  turned pruning off was shown as pruning when your global Git configuration
  turned it on, and `yes`, `on`, `1` or a `prune` line with no value was shown
  as off. Saving the remote's form then wrote the wrong setting into the
  repository, so a later fetch could delete remote-tracking branches you meant
  to keep, or keep ones you meant to delete. A default push remote set in the
  repository now also wins over a global one, and two remotes whose names differ
  only in capitals no longer show each other's addresses.
- **A setting listed twice in a repository's Git configuration no longer gets in
  the way.** Switching such a repository to the System SSH profile said it had
  worked while Git went on using the old key, and choosing another key, saving a
  remote's prune setting or picking the default push remote failed with an
  error. Multi-Git now replaces or removes every copy of the setting.

## [6.0.3] - 2026-12-17

### Changed

- **The desktop edition runs on Electron 45.7.0**, up from 45.6.1. It fixes
  console programs on Windows ignoring Ctrl+C when the app that started them
  was itself launched detached, and scripts loading slowly from the V8 code
  cache.
- **The MCP server uses version 2.5.0 of the MCP library**, up from 2.4.0. The
  library can now record OpenTelemetry traces and brings the
  `@opentelemetry/api` package with it. Recording is off unless an app turns it
  on, and Multi-Git does not, so nothing is collected or sent. The libraries
  beneath the local server and the terminal interface (among them router 2.3.0
  and qs 6.17.2) moved to their current compatible versions too.

### Security

- **Electron 45.7.0 carries Chromium security fixes, two of them for bugs
  rated critical.** They are buffer overflows in the graphics layer
  (CVE-2026-147933) and in barcode detection (CVE-2026-147970), both listed in
  [Chrome's release notes of 8 December](https://chromereleases.googleblog.com/2026/12/stable-channel-update-for-desktop_01009249016.html).
- **Archives are read with tar 8.1.6**, up from 8.1.5. An archive header with
  an unusual checksum could make tar list files that other programs do not see
  ([GHSA-2h56-6pjq-xv8m](https://github.com/isaacs/node-tar/security/advisories/GHSA-2h56-6pjq-xv8m),
  rated low).
- **The build tools no longer carry a vulnerable semver.** A very long, crafted
  version range could keep semver 7.7.4 busy for seconds
  ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6),
  rated medium). electron-builder asks for exactly that version, so it is now
  held to 7.8.6. semver does not ship inside Multi-Git.

## [6.0.2] - 2026-12-15

### Added

- **Nightly builds.** Each day the `nightly` branch changes, it is built and
  published as a prerelease, versioned like `6.0.2-nightly.20261215.41`, with
  every download a release has. A nightly copy updates to newer nightlies, from
  the app and from `multi-git update`. Stable copies are never offered one.
  Nightlies carry a starry version of the icon. See BUILDING.md.

### Fixed

- **Uploading a nightly build.** The upload is now told which version the
  workflow built. It used to read package.json, which on the publishing runner
  still names the last release, and stopped. A dry run now fails where the
  upload would stop.
- **The Windows executable's numeric file version** now reads the version
  itself (for example 6.0.2.0) for a version with a suffix. The suffix used to
  be read as part of the number, so `6.0.2-beta.1` became 6.0.0.1.

### Security

- **The terminal edition now unpacks its updates with tar 8.1.5**, up from
  8.1.4. In tar 8.0.0 to 8.1.4, a gzip archive whose source fails partway
  could end the whole process with an error the caller cannot catch
  ([GHSA-qxp6-2fh7-hvwj](https://github.com/isaacs/node-tar/security/advisories/GHSA-qxp6-2fh7-hvwj),
  rated high). The advisory is about archives unpacked straight from a network
  stream. `multi-git update` downloads the whole file and checks it against the
  release's SHA-256 sums before unpacking it, so this is a precaution rather
  than a hole that was open.

## [6.0.1] - 2026-12-14

### Changed

- **The desktop edition runs on Electron 45.6.1**, up from 45.3.0. It brings
  Chromium 156.0.8078.129 and Node.js 24.23.0, with the upstream security fixes
  Electron backported to ANGLE, Chromium, Dawn, FFmpeg, PDFium, Skia and V8
  along the way, and stays on the Electron 45 line the app already uses.
  Vitest (5.1.0 to 5.1.2) and resedit (3.1.0 to 3.1.1), which build and test
  the app, moved up with it.

### Security

- **The terminal edition now unpacks its updates with tar 8.** `multi-git
  update` downloads the new terminal package from this project's GitHub
  release, checks it against the release's published SHA-256 sums, and then
  unpacks it with tar, which shipped inside the app at 7.5.22. More than twenty
  advisories now cover tar 7, among them symbolic links and PAX headers that
  reach outside the extraction folder
  ([GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4),
  [GHSA-mpg7-vg3p-wc3m](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m)) and
  small archives that exhaust memory
  ([GHSA-7c32-79xj-j3jp](https://github.com/advisories/GHSA-7c32-79xj-j3jp)),
  and they are fixed only in tar 8. Multi-Git already accepted only an archive
  whose checksum matched the release, and refused links, absolute paths and `..`
  itself, so this was defence in depth rather than an open hole. tar 8.1.4 now
  ships instead.
- **The build and test tools no longer carry vulnerable cross-spawn, minimatch
  or ws.** cross-spawn 7.0.6 under electron-builder could pass injected
  arguments to a Windows command
  ([GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh),
  [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)) and
  is now 7.1.2. The minimatch that electron-builder is held to moved from
  11.0.3 to 11.0.10
  ([GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw),
  [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)),
  and the ws that the test DOM uses moved from 8.21.2 to 8.23.1
  ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)).
  None of these ship inside Multi-Git. Two build-time copies stay where they
  are, because no compatible release fixes them: electron-builder and node-gyp
  declare tar 7 and keep their own 7.5.24, the newest 7.x, to unpack Electron
  and Node.js downloads that they check against published checksums, and
  electron-builder's glob 7 never receives the `ignore` option that
  [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)
  concerns.

## [6.0.0] - 2026-11-19

### Highlights

Multi-Git 6 is a new interface and a new first day. The window has been redrawn
from the ground up, with dark, OLED black and light themes, a reduced-colour
option, and a Simple mode for people who only want to commit. Setting up a computer is now three short screens, with
the SSH agent one press away on every platform and a key you can validate
before you ever push. Agents you send out now have a panel of their own, with
the task you gave them and a Stop button. And auto-pull finally does what its
name says, without waiting for you to press Fetch.

### Upgrading from 5.x

- Your repositories, keys, vault and settings carry over; there is nothing to
  migrate.
- The setup guide appears once after updating. **Skip setup** closes it for
  good, and **Settings → Setup guide** brings it back.
- **The task you give an agent is now saved** in Multi-Git's configuration file
  so the Agents panel can show it. Earlier versions kept it nowhere. To keep the
  old behaviour, turn off **Settings → Worktrees and agents → Keep the task I
  give each agent**.
- **With auto-pull on, Multi-Git now contacts origin by itself** every few
  minutes. With it off, nothing is fetched until you press Fetch, as before.

### Added

- **A first-run guide of three short screens.** The first time Multi-Git opens
  it asks one thing at a time: whether you want the full workspace or Simple
  mode, whether this computer has what the app needs, and for a key to sign in
  to GitHub with. Every screen can be skipped, and **Settings → Setup guide**
  opens it again. If you are updating, you will see it once too; **Skip setup**
  closes it for good.
- **Making a key now ends with knowing it works.** The guide creates the key in
  one press, puts its public half on your clipboard straight away, and keeps a
  large **Copy public key** button on screen. Below it are the three steps for
  adding the key on GitHub, in plain words, a button that opens GitHub on the
  right page, and **Validate key**, which asks GitHub who the key belongs to
  and answers "Validated as *your account*", or says what is still missing.
- **The SSH agent can be turned on with one press on every platform.** The
  guide and the accounts menu both check whether an agent is running. On
  Windows, **Turn on the SSH agent** enables and starts the OpenSSH service
  behind a single administrator prompt. On macOS and Linux, where there is no
  service to switch on and no password is needed, **Start the SSH agent**
  starts one that belongs to Multi-Git and lasts until the app closes.
- **A light theme, an OLED black theme, and a choice to follow the system.**
  **Settings → Look and layout** picks Dark, OLED black, Light or Match system.
  OLED black turns the background fully off and outlines each panel with a
  hairline drawn just inside its edge, so no panel loses a side where it
  meets a scrolling column. The choice is applied before the page draws, so a light
  window does not open dark first.
- **Reduce colour.** A switch beside the theme, for any of them, that draws
  section and card colours, file status letters, commit types, branch lanes
  and the purple of buttons and selection in grey. Errors, warnings and added
  or removed lines keep their colour, because there the colour is the message.
- **The multi-git command updates with the app.** Once you have enabled the
  terminal edition, each Multi-Git update brings it up to the same version a
  few seconds after the app starts, in the background, with a note when it is
  done. A terminal already running keeps its version until you close it, a
  newer installed copy is never replaced by an older one, and nothing is
  installed for anyone who has not enabled it. **Settings → Terminal and
  agents → Update the multi-git command with the app** turns this off;
  `multi-git update` still works on its own.
- **New Repository asks which account to use.** An **Account** card lists your
  accounts and System SSH. It starts on your default account for new folders,
  or else the one this window is using, and says under the list whose name and
  email the commits will carry and which key will push. The new repository
  opens already set to that account, and the first push to GitHub unlocks that
  key, not the open repository's.
- **Simple mode.** Also under **Look and layout**: only your changes, the
  history, the message box and the Commit button stay on screen, with Stash and
  Discard beside the changes, Fetch as an icon, and Pull, Push, the menu and
  Settings in the toolbar. Nothing is removed from the app; the rest is one
  switch away.
- **An Agents panel.** The side panel's **Agents** row opens a panel listing
  every agent you sent out: which tool and model, in which folder, the task you
  typed, and whether its program is still running, has finished, was stopped,
  or never started. The row shows how many are running without opening it.
- **Stop for a running agent.** Each running agent has a **Stop** button, in
  the desktop app. Multi-Git finds the program a launch started by looking at
  the process table afterwards, and before ending it checks that the process
  with that id is still the one it found, by its start time, so a reused id
  can never end something else. When it could not find the program it says so
  and offers no button.
- **Commit types of your own.** The **+** at the end of the commit type pills
  adds a type, such as `art` or `release`, which then behaves like the
  built-in ones and can be removed again. Up to 24 are kept.

### Changed

- **A new look.** The window is redrawn around the same purple: softer rounded
  panels, pill-shaped tabs and buttons, checkboxes drawn to match, History as a
  panel of its own, and a side panel where each section is a card with its own
  colour that folds away. **Integrate** now sits above **Branches**, since the
  current branch is already one click away in the toolbar. The history graph
  keeps its lanes and the arms between them, and its branch labels take
  their lane's colour. Each card has a colour of its own, shown as a dot
  before its title and a faint tint on the row under the pointer, with no
  gradients anywhere, and the top rows of the side panel, the tabs and History
  share one line. Staging Area, File Diff and Workspace Explorer sit in one
  pill, with a highlight that slides to the view you pick. Unstaged and Staged
  have a hairline under their titles, and the toolbar has room below it. The
  "Nothing running" line at the bottom is inset like the terminal line, with
  one rounded highlight under the pointer, and opens into a card of its own.
- **Snappier, with a little give.** Colour changes take 90 ms instead of 150
  to 200, buttons, pills and tabs dip slightly when pressed and spring back,
  and sections, views, menus and dialogs ease in instead of appearing in one
  frame. Side panel sections, the branch lists and expandable details open
  and close by sliding to their height, in about a fifth of a second. Folded
  section tiles, the guide's choices and the welcome screen's actions grow
  very slightly under the pointer, and menu items lean in; file, branch and
  commit rows never move, so nothing shifts under a click. All of it stops
  when your system asks for reduced motion.
- **Local and remote branches fold separately.** Each list in Branches has its
  own heading to fold it, with a count beside it, and is remembered folded or
  open like the sections are.
- **Commit type pills carry a symbol and a colour each.** They sit below the
  Safety Net line in one row that scrolls sideways: with the mouse wheel while
  the pointer is over it, or with the arrows that appear at a faded edge.
- **Settings sits beside the menu button** in the toolbar instead of inside the
  menu.
- **New Repository asks for a parent folder and a name**, and makes the
  repository as a folder of that name inside the parent, instead of asking for
  the repository's own folder. The parent you used last is filled in next
  time, so usually only the name is left to type. A name Windows, macOS or
  Linux could not use as a folder is pointed out as you type, and the path
  that will be created is shown under it. Naming a folder that already exists
  still turns that folder into a repository, as before.
- **Git Bash and the Multi-Git command line are icons on the terminal line**
  at the bottom of the window, next to the button that opens a terminal.
- **The desktop edition runs on Electron 45.3.0**, up from 45.2.3. It brings
  Chromium 156.0.8078.96 with its security fixes, among them a use-after-free
  in libxslt, and backported fixes to GPU error handling and V8.
- **Fonts ship inside the app.** The interface no longer loads its typefaces
  and icons from Google Fonts, so it looks the same offline and makes one less
  kind of network request. The licences are in `public/fonts`.
- **The task you give an agent is now kept with the launch**, because the
  Agents panel shows it. It is stored in Multi-Git's own configuration file on
  your machine, cut to 4,000 characters, and removed when you clear the list.
  **Settings → Worktrees and agents → Keep the task I give each agent** turns
  this off, after which a launch records the tool and the folder as before.
  The command preview and the Terminal Log still never contain it.

### Fixed

- **Auto-pull now works without pressing Fetch.** It only ever acted after a
  fetch, and nothing fetched unless you did, so with the chip on a branch could
  sit behind indefinitely. While auto-pull is on, Multi-Git now fetches by
  itself shortly after a repository opens, when you come back to the window,
  and every five minutes while it is in front. That fetch never asks for
  anything: it is skipped when the selected key would need a passphrase typed,
  it tells Git's credential helper not to prompt, and it waits while another
  sync is running. A toast says when commits were brought in, and says once
  why not when something is holding it back. The rules for when a fast-forward
  is safe are unchanged.
- **Amend works with nothing staged.** Ticking **Amend** to reword the last
  commit left the button disabled until an unrelated change was staged.
- **Unticking Amend no longer empties the message box.** It removes only the
  message it filled in itself, and ticking it leaves a message you had already
  typed alone.
- **A freshly generated key shows its public key in the SSH manager.** The
  boxes meant to hold it were left empty.
- **The GitHub CLI sign-in hint no longer promises a terminal** in browser
  mode, where none can be opened.

## [5.3.4] - 2026-11-06

### Fixed

- **Switching origin between SSH and HTTPS changes the URL you actually
  stored.** Git can rewrite a remote on the fly with a `url.<base>.insteadOf`
  rule, which corporate setups and some cloud development containers use to
  send SSH remotes over HTTPS. Multi-Git read origin after that rewrite, so a
  remote saved as `git@github.com:…` showed up as HTTPS, and the protocol
  toggle then wrote an SSH URL back: the opposite of what you asked for. The
  remote inspector and the toggle now go by the URL in your repository's
  config. Which host and SSH identity a fetch or push uses is decided exactly
  as before, from the address Git will really connect to.

### Security

- **The packaging toolchain no longer carries a vulnerable minimatch.**
  electron-builder reached minimatch 9.0.9 and 10.2.6, both affected by
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), a
  denial of service through a crafted glob pattern, and no electron-builder 26
  release moves them. Both copies are now held at the patched 11.0.3. This
  only ever affected building the app, from patterns in this project's own
  configuration; nothing that ships inside Multi-Git used it.

## [5.3.3] - 2026-11-05

### Changed

- **Electron and the libraries around it moved up to newer patch and minor
  releases.** Two of these ship inside the app: Electron 45.1.0 to 45.2.3 in the
  desktop edition, and the Model Context Protocol server library 2.3.1 to 2.4.0.
  The other two build and test it: electron-builder 26.18.0 to 26.18.1 and
  Vitest 5.0.5 to 5.1.0. All four stay inside the major versions the project
  already tracks, and the full test suite and every packaged build pass on them.

### Fixed

- **The test suite no longer fails on a machine that rewrites Git URLs.** Git
  reads configuration from three places, and the fixture helper was only
  shielding the test repositories from two of them: it redirected the global
  and system config files but not the settings git takes straight from the
  environment, which override both. A cloud development container or a
  corporate workstation that routes SSH to HTTPS there, with
  `url.https://github.com/.insteadOf git@github.com:`, made a fixture report
  an HTTPS remote where the test had written an SSH one, so one test failed on
  that machine and nowhere else. Fixture repositories now ignore that channel
  too. This is a contributor-facing change; the application reads your real
  Git configuration exactly as before, and the behaviour the failing test
  covers was never broken.

## [5.3.2] - 2026-10-29

### Fixed

- **A Git setting written with no value is read the way Git reads it.** In a
  config file, `[commit] gpgsign` on its own line means "on", but Multi-Git
  read it as not set. The signing panel then said commits were not signed
  while Git went on signing them. Pull had the same problem: with `[pull]
  rebase` it predicted a merge, and once confirmed it ran `git pull
  --no-rebase`, overriding your setting. Both now follow Git's rules: no value
  means on, an empty value means off, `Yes`, `ON` and other capitalisations
  count, and so does any number other than 0. Pull also now recognises the
  other `pull.rebase` values Git accepts (`m`, `interactive` and `i`) as a
  rebase.

## [5.3.1] - 2026-10-29

### Changed

- **Refreshing a repository is about 30% faster.** A refresh runs after every
  commit, checkout and branch switch, and whenever the window comes back into
  focus. On a Windows test repository it took about 670 ms and now takes about
  470 ms, and starts 30 Git processes instead of 37. Most of the time was the
  Git LFS check: it asked for the LFS version and only then listed the LFS
  files, and both are slow to start, so it now runs them at the same time. The
  signing settings are read with two `git config` calls instead of eight. Each
  worktree's status and last commit date are read at the same time, and
  lookups of the shared Git folder that overlap now share one answer instead
  of each starting Git. What the app shows is unchanged.

### Fixed

- **A merge or rebase stopped in a linked worktree or a submodule is now
  recognised.** Git keeps that state in the worktree's own Git folder, which
  is not `.git` there, and Multi-Git only looked in `.git`. So the MERGE or
  REBASE badge did not appear. More importantly, the checks that stop **Undo
  last commit**, **Undo** and **Restore** from moving the branch in the middle
  of a merge did not stop them, and old recovery points could be cleared
  while the operation was still unfinished. All of them now find the right
  folder. Ordinary repositories behave exactly as before.

## [5.3.0] - 2026-10-29

### Fixed

- **Applying a patch larger than 1 MB works.** The Apply Patch route was
  meant to accept up to 20 MB, but the 1 MB limit every other route has was
  checked first, so a large patch failed with "Unexpected server error".
- **A request the server refuses says why.** A request body that was too
  large or not valid JSON was reported as a server error (500) and logged as a
  failure. It is now answered 413 or 400 with the reason.

### Security

- **Multi-Git now runs on Electron 45.1.0**, with Chromium 156.0.8078.49 and
  Node.js 24.22.1, up from Electron 44.4.5. Chromium has had several actively
  exploited V8 and renderer bugs this year, and the newest stable line gets
  their fixes first. It also closes the advisories against earlier 44.x
  releases: the compromised eMudhra intermediate certificates are no longer
  trusted (GHSA-jr5w-w6x2-84p9), and pointer-lock permission requests are
  attributed to the right frame (GHSA-x562-297c-g43g).
- **The terminal edition ships Node.js 24.22.2**, up from 24.18.0, which
  includes the July and October 2026 Node.js security releases (fixes in
  HTTP, HTTP/2, TLS, DNS, zlib and Brotli).
- **The terminal edition draws its screen with Ink 8**, up from Ink 7. Ink 8
  removes carriage returns, backspaces and BEL from any text it draws, which
  Ink 7 wrote as they were. Repository text such as commit subjects was
  already cleaned before display, so this is a second line of defence: a
  string that reached the screen some other way still cannot overwrite what is
  shown beside it.
- **`zod` is updated to 4.6.7.** The MCP server validates agent tool calls
  with it, and earlier versions could exhaust memory on an oversized input
  (GHSA-mrhx-c7xc-m3w5).
- **The local server no longer accepts compressed request bodies.** Nothing
  Multi-Git sends is compressed, so it now answers 415 rather than inflating
  one. That closes off the decompression bug in `body-parser`
  (GHSA-27r3-jxmh-p828), which is also updated, to 2.4.0, along with `qs`
  6.16.2 (GHSA-6pq8-jhm2-2vcw).
- **Express is updated to 5.3.0.** It now requires the patched `qs` and
  `proxy-addr` itself, where 5.2 left them to the lockfile. Multi-Git already
  shipped those versions, so this keeps a future update from resolving older
  ones rather than changing what is installed.
- **Installing the project's dependencies runs none of their install
  scripts.** The npm worms going around in 2026 spread through those scripts,
  and nothing Multi-Git depends on needs one. The setting lives in `.npmrc`,
  so it covers developer machines as well as the release builds.
- The build and test tooling is updated for its advisories as well: Vitest
  5.0.5, happy-dom 21.0.4, `undici`, and `fast-uri`. None of them are part of
  the installed app.

## [5.2.3] - 2026-10-13

### Fixed

- **Updating from the in-app popup no longer fails with "Failed to uninstall
  old application files".** The background service that Multi-Git runs from its
  install folder was meant to exit as soon as the app quit for an update, but
  each open window's live event stream made it look busy, so it kept running
  for another minute with `app.asar` open. The installer could not move that
  file, and stopped with error code 2. Open windows no longer count as work in
  progress; a running operation or another Multi-Git session still keeps the
  service alive, as before. The service that has to step aside is the one
  being replaced, so this helps from the update after this one: updating to
  this version from 5.2.2 or earlier can still stop with that message, and
  downloading the installer from the release page and running it with
  Multi-Git closed works around it.
- **Updating from the popup keeps your shortcuts.** The installer was started
  as if for a fresh install, so it deleted and recreated the desktop and Start
  menu shortcuts, which unpinned Multi-Git from the taskbar, and it closed the
  app at once instead of letting it finish quitting. It is now told that it is
  an update, as electron-builder's own updater does. This takes effect from the
  update after this one, since the version doing the updating is the one that
  starts the installer.

### Security

- **Electron is updated to 44.4.5**, which carries the security fixes
  backported from Chromium, V8, ANGLE, Dawn and PDFium since 44.3.0.
- **Dependencies with published advisories are updated.** `proxy-addr`, which
  the app's local server uses through Express, is now 2.0.8. Multi-Git does not
  trust proxy headers, so the address-spoofing advisory against 2.0.7 did not
  apply, but the patched version is the one that ships. The build and test
  tooling is updated as well: `undici`, `brace-expansion`, `source-map-js`,
  `http-cache-semantics` and `fast-uri`, none of which are part of the
  installed app.

## [5.2.2] - 2026-09-30

### Added

- **Cloning shows its progress.** The Clone dialog has a progress bar that
  follows git through counting, downloading, resolving and checking out, with
  the objects received, the size and speed so far, and a rough estimate of the
  time left. The estimate follows the speed of the last few seconds, so it
  shortens when the connection speeds up and lengthens when it slows or stalls.
  Repositories picked from your GitHub list are compared with the size GitHub
  reports for them; for a pasted URL git does not say how large the download
  will be, so the size is guessed from how many objects have arrived, which is
  rougher. It appears once there is enough to go on. The same clone is listed in
  the operations bar.

### Changed

- **The clone dialog opens with your GitHub repositories.** When the GitHub CLI
  is installed and signed in, the repository browser expands and loads your
  repositories as the dialog opens, so there is nothing to expand or load first.
  The note about the GitHub CLI is only shown when it is not installed.

## [5.2.1] - 2026-09-25

### Changed

- **History keeps commit messages readable.** Branch and tag labels use their
  own line, and graph rows reserve only the space needed for visible lanes.

### Fixed

- **GitHub CLI setup is available from Settings and the welcome screen.** When
  `gh` is missing, install it directly where supported or open its official
  installation page, then check again.

## [5.2.0] - 2026-09-20

### Added

- **Multi-Git in the terminal.** `multi-git tui` is a keyboard-driven Git
  assistant with the desktop app's workflows and safety checks: Vim-style
  keys, a `Space` menu that shows every shortcut, a `:` palette that finds
  workflows by name or by what you want, and a preview before anything
  changes a repository. See docs/terminal.md.
- **A terminal edition for every platform.** Windows, macOS and Linux, each
  for x64 and ARM64, with its own runtime: Git is the only requirement.
  `multi-git update` updates it when asked, after checking the download
  against the release checksums.
- **Enable the `multi-git` command from the desktop app.** Offered once on the
  welcome screen, and in Settings → Terminal and agents, which also repairs,
  removes and opens it. The **Multi-Git CLI** button beside **Terminal**
  opens the terminal UI on the current repository.
- **An MCP server for AI agents.** `multi-git mcp` is read-only unless started
  with `--allow-write`, never force-pushes, and asks for the user's decision
  where the desktop app would. Settings copies the configuration to paste into
  an agent. See docs/mcp.md.
- **Guided CLI commands.** `sync.fetch`, `pull`, `sync.push`, `ssh.select`,
  `remote.toggle`, auto-pull, history and operations, with the desktop app's
  checks and a JSON Schema for every command's input.

### Changed

- **One backend for the desktop app, the terminal and agents.** Repository
  locks, SSH accounts, running operations and the unlocked vault are shared,
  and the CLI needs no server address. It exits a minute after its last
  client, or immediately after desktop exit when no other clients or operations need it.
- **Auto-pull is decided once, in the backend.** Two windows, or a window and
  a terminal, fetching at the same moment pull at most once.
- **Download tables in the release notes.** One table per operating system,
  with the edition, architecture and format of each file and a direct link.
  File names are unchanged, so installed copies keep updating.

## [5.1.4] - 2026-09-19

### Fixed

- **The show button on a tag works.** It did nothing when clicked. It now
  opens the tagged commit in the commit drawer. The tag list also shows the
  commit's hash for an annotated tag, where it used to show the hash of the
  tag object.

## [5.1.3] - 2026-09-19

### Fixed

- **The buttons on worktree rows work.** Open, new window, terminal, agent,
  copy path, lock, move and remove did nothing when clicked, in both the
  sidebar and the Worktrees window, because the clicks were never passed to
  the buttons.
- **Removing a worktree says why when it fails, and offers to force it.** A
  refusal from git reached the window as "git exited with code 128", with
  git's own reason thrown away. It now opens a dialog with that reason and a
  Force remove button, and a recovery point is still saved first. A worktree
  whose uncommitted changes had not been counted yet no longer stops at an
  error. It goes on to ask for the folder name. The remove button spins while
  git works, and the worktree this window has open can no longer be removed
  from under it.

## [5.1.2] - 2026-09-19

### Changed

- **Worktrees, Rebase, Recovery, Branch Maintenance and Search open like
  Settings.** 5.1.1 made them floating panels over the window, which still left
  everything behind them clickable. Each now opens as a centred window over a
  dimmed backdrop, as wide as Settings and only as tall as what is in it, and
  the rest of the application waits until it is closed. Escape closes it, and
  Tab stays inside it. Rows in Branch Maintenance, Recovery and Rebase keep
  their text against the left edge rather than centring it in a wide window.

## [5.1.1] - 2026-09-19

### Changed

- **Worktrees, Rebase, Recovery, Branch Maintenance and Search pop out as
  panels of their own.** They used to dock down the right-hand side and take
  that width from the window, squeezing the three panes into a fourth column.
  Each now floats over the window instead: drag it by its header, resize it
  from its corner, and it reopens where and at the size it was left.
  Double-clicking the header puts it back where a new one opens. Several can be
  open at once; the one last clicked is on top, and Escape closes that one
  first.
- **The launch window can reach an agent that is not added yet.** It used to
  offer only the agents already configured, so once one was set up there was
  no way to pick a different tool without leaving it for the agents window.
  Tools this machine has installed but that are not added yet now appear after
  the configured ones — picking one adds it and selects it, with its own prompt
  convention — and a *More agents…* card opens the agents window on the known
  tools. With nothing configured but something installed, the window opens
  rather than sending you away.

## [5.1.0] - 2026-09-19

### Added

- **Coding agents know fourteen tools, and which models each one can use.**
  The known-tool list was Claude Code and Codex; it now also covers Gemini CLI,
  Qwen Code, Cursor CLI, Aider, Kimi CLI, OpenCode, Crush, Goose, GitHub
  Copilot CLI, Amp, Droid and Continue CLI, each with what it is, where it
  lives, and whether this machine has it. A seeded definition carries that
  tool's own prompt convention rather than a guess — Gemini and Qwen take `-i`
  in front of a prompt, and a tool with no interactive prompt is configured not
  to be handed one, which the previous single default got wrong for every tool
  but two.
- **A model to launch against.** Claude Code can be pointed at Opus, Sonnet or
  Haiku, Codex and Gemini and Qwen at their own models, and Aider at its model
  shortcuts. DeepSeek, Kimi K2 and GLM are reached through the same list:
  each publishes an Anthropic-compatible endpoint, so the preset sets a base URL
  as environment rather than as an argument. No API key is ever stored — a
  preset names the variable to export and the launch passes it through.
- **The launch window says what will run before it runs it.** It shows the
  folder and its branch, the account it will push as, a card per agent with the
  tool's vendor and summary, the models it offers, and a multi-line prompt box.
  *What will run* carries the command on one line and opens to show the
  environment and the window it opens in; neither ever carries the prompt, which
  is still passed as one argument and recorded nowhere. Ctrl+Enter launches, and
  the window opens on the agent that last actually started.
- **Agent management.** Definitions can be copied for a second model and turned
  off without being deleted; the known-tool browser sorts what this machine has
  to the top, filters by name or vendor and adds one tool at a time; the launch
  history records the model and can be cleared.

### Fixed

- **The SSH profile table lines up.** Its Actions cell was laid out as a flex
  box, which took it out of the table row, so its borders and background sat
  a few pixels off the rest of each row.
- **The coding agents filter box is no longer white.** Search fields had no
  styling of their own and fell back to the browser default.
- **An agent launched on macOS or Linux has a terminal to run in.** A detached
  spawn there gets no console, so an interactive tool had nowhere to print and
  nowhere to be answered. Launches now open the platform's own terminal by
  default — Terminal.app, or whichever emulator the Linux desktop has, with
  Windows Terminal and PowerShell still named explicitly on Windows. The macOS
  bridge is a fixed script reading NUL-separated files, so no folder name,
  branch name or prompt is ever part of a string a shell parses.
- **A coding agent can reach its model provider.** The launch environment is an
  allowlist, and it listed nothing a model client needs, so a tool
  authenticating by API key rather than by a file in its own configuration could
  not sign in. Agent launches now also inherit an allowlist of model-provider
  variables and the proxy settings they are useless without. Terminals, editors
  and file managers keep the shorter list, and keys that address a git host
  rather than a model provider are still refused.

### Changed

- **The SSH Profile Manager looks like Settings.** Profiles, Add a key,
  Auto-select rules and the passphrase vault are listed down the left, each a
  section of cards instead of one column where headings ran into each other.
  Keeping ~/.ssh/config in sync is a switch with its explanation beside it, and
  choosing Add Key From File or Generate Key scrolls to the form it opens.
- **Clone and New Repository group their questions.** Clone asks what, where
  and with which key in three cards; New Repository asks about the folder,
  GitHub and the starting files. Their buttons stay pinned to the bottom, so
  Clone and Create are visible however far the form scrolls. Clone no longer
  shows two contradictory sentences about the GitHub CLI: the status sits in
  the GitHub browser, as one line beside its buttons. Creating the repository
  on GitHub, and signing commits and tags by default, are switches.
- **Search, Compare and Branch Maintenance are easier to read.** The search
  fields have labels rather than placeholders alone, each list has a heading,
  and an empty list says so quietly instead of in bold. Branch Maintenance
  shows its filters as chips on their own row, apart from Prune and Delete,
  and its branch list uses the panel's full height.
- **The coding agents window looks like Settings.** It opens centred rather than
  docked, with its four sections — your agents, known tools, add or edit, launch
  history — listed down the left instead of stacked in one scrolling column.
- **Settings is laid out as a set of things you can change.** Sections are
  listed down the left and each one opens as cards of rows, with what a setting
  does on the left and its control on the right. Checkboxes are now on/off
  switches that toggle from anywhere on the row, buttons are full size, tool
  status badges carry an icon, and the Agent CLI address has a Copy button.
  The two number fields are no longer white, and the worktree folder field no
  longer overflows the window.
- **The Repository window looks like Settings.** It opens centred rather than
  docked, with all eight sections (Remotes, Submodules, LFS, Patches, Bisect,
  Notes, Maintenance and Tools) listed down the left instead of a tab strip
  that showed only half of them. Lists and forms sit in cards, headings have
  room around them, and buttons and checkboxes are larger. The stale-branch
  rules in Maintenance use the same switches as Settings.

## [5.0.3] - 2026-09-18

### Added

- **Agent CLI commands describe their effects.** The JSON help catalogue and
  dry-run output now identify local changes and remote reads or writes, so
  automation can distinguish staging, branch changes, fetch pruning and remote
  publication. The descriptions include conditional tracking configuration
  changes when creating branches or worktrees. They are policy information;
  the existing `--allow-write` gate and command execution remain unchanged.

## [5.0.2] - 2026-09-16

### Fixed

- **The welcome screen stops asking for Git Bash on macOS and Linux.** Git Bash
  only exists on Windows, but every copy listed it as missing, so "Finish
  setting up" never went away there. The Git download button also opened the
  Git for Windows page everywhere; it now opens the page for your system.
- **Cmd+Option shortcuts work on a Mac.** Option changes the character a key
  types, so fetch, pull, push and stage everything (`⌥⌘F`, `⌥⌘P`, `⌥⌘U`,
  `⌥⌘S`) never fired. Shortcuts are now matched by the key pressed.

### Changed

- **No Windows-only wording on macOS and Linux.** Shortcut hints show `⌘`, `⌥`
  and `⇧` on a Mac. The File Explorer menu section, and the Windows Terminal
  and PowerShell choices for coding agents, appear only on Windows. The SSH key
  path example matches your system, the `~/.ssh/config` setting names your
  terminal rather than Git Bash, and browser mode explains why it has no folder
  picker outside Windows.
- **Documentation for every platform.** The README gives checksum, Git install
  and port commands for macOS and Linux as well as Windows, and the agent CLI
  guide no longer assumes PowerShell.

## [5.0.1] - 2026-09-16

### Fixed

- **Terminal opens on Linux.** The Terminal buttons asked only for
  `x-terminal-emulator`, which Fedora, openSUSE and Arch do not have, and
  started it without the desktop session, so on those systems no window
  appeared. Multi-Git now tries `TERMINAL`, `x-terminal-emulator`, then GNOME
  Terminal, Ptyxis, Console, Konsole, Xfce Terminal and others, opens the
  window in the repository folder, and says so when no terminal is installed.
  Opening a worktree in VS Code or the file manager gets the same desktop
  session.

### Changed

- **Clearer notes about unsigned builds.** The README explains that Windows
  SmartScreen and macOS Gatekeeper warnings come from early builds not being
  code-signed yet, and that signing is planned. The contributing guide and bug
  report form now cover macOS and Linux as well as Windows.

## [5.0.0] - 2026-09-16

### Added

- **macOS installation guidance.** The macOS build is not signed with an
  Apple Developer ID and is not notarized. After dragging it to Applications
  and trying to open it, use **System Settings → Privacy & Security → Open
  Anyway** if macOS blocks it. Only approve a copy downloaded from this
  repository's official release page. The build uses an ad-hoc signature,
  which does not verify the developer's identity.
- **A macOS download.** Each release now carries
  `Multi-Git-Client-macOS-<version>.dmg` beside the two Windows builds: one disk
  image that runs on both Apple silicon and Intel Macs, listed in the same
  `SHA256SUMS.txt`. Before it is attached, the build mounts it, checks its
  version, architectures and signature, and launches it.
- **A Mac copy says when there is a new version.** It checks for releases the
  way the Windows builds do, and shows the same one-time notice and toolbar
  icon, but its button opens the release's page on GitHub in your browser
  instead of installing: download the disk image there and drag the app into
  Applications. It is only told about releases that have a Mac download.
  Updating in place needs the app to be signed with an Apple Developer ID,
  which it is not yet.
- **Linux downloads.** Each release now carries three Linux builds for x86_64:
  `Multi-Git-Client-Linux-<version>-x86_64.AppImage`, which runs on any
  distribution, `Multi-Git-Client-Linux-<version>-amd64.deb` for Debian,
  Ubuntu and Linux Mint, and `Multi-Git-Client-Linux-<version>-x86_64.rpm` for
  Fedora, RHEL and openSUSE. The packages install Git with the app. The
  AppImage needs FUSE 2, which Ubuntu 22.04 and later leave out; its download
  says so, and how to add it. Before they are attached, the .deb is installed
  and launched on Ubuntu, the AppImage is launched, and the packages are
  installed on clean Debian, Fedora and openSUSE systems with a check that
  nothing the app links against is left out.
- **The Linux AppImage updates itself.** It is offered new versions like the
  Windows builds are. After the download matches the release checksum, it
  replaces the AppImage file where it is, under the same name, so whatever
  you open it from opens the new version, and Multi-Git restarts on it. A copy
  installed from the .deb or .rpm shows the same notice as a Mac instead, and
  opens the release page, since those belong to the system package manager.

### Changed

- **A release fails its final check when any platform's build is missing.**
  `npm run release:verify` used to only warn about a missing macOS build, when
  only Windows copies looked for updates. Every build now has copies that look
  for their own file.
- **Releases are built by GitHub Actions.** Every build — Windows, macOS and
  Linux — now comes out of one workflow run, each on its own platform's
  runner, only once CI has passed on the commit being released. The release is
  attached and read back in full before it is published, so an installed copy
  never finds a release with a download missing.
- **The Windows build stamps its icon and version details with `resedit`.**
  It replaces `rcedit`, which npm now reports as no longer supported on every
  install. The executable's icon and properties are unchanged.

### Fixed

- **The welcome screen no longer opens stretched.** Until the icon font
  finished downloading, each icon took up the width of its name, so the
  circle behind the logo became a wide oval and the Open Folder, New Repo and
  Clone buttons ran out of the card. Icons now keep their final size from the
  first frame.

## [4.1.4] - 2026-09-12

### Changed

- **A stash row now has room for the stash.** Six icon buttons sat on every row
  of a sidebar column narrow enough that the message they belonged to was cut
  to a few words. Applying is what a stash is for, so **apply and remove** and
  **apply and keep** keep their place on the row; seeing what it holds,
  applying it with the staged files restored, branching from it, and dropping
  it moved behind a **...** menu, where each is a labelled line rather than an
  icon left to guess at. The buttons also give their width back when the
  pointer is elsewhere, so a row at rest now reads about 150px further into its
  message instead of holding space open for buttons that are not being shown.
  They stay reachable by keyboard, and appear on focus as they do on hover.

## [4.1.3] - 2026-09-11

### Fixed

- **Windows Terminal opens without the wait again.** 4.1.2 stopped sending
  programs that make their own window through PowerShell, and Windows Terminal
  is one — but it kept paying for the trip anyway, because `wt.exe` on `PATH`
  is not the program itself. It is a Store app execution alias: a zero-byte
  pointer that Windows follows when it starts a program and that cannot be
  opened as a file, so there was no header to read and it went the safe, slow
  way. The alias does record which program it starts, and that can be read
  without opening it. So the **Terminal** button, **Open a terminal here** on a
  worktree, and any agent set to run in Windows Terminal now start it directly.
  Measured on Windows 11, from the launch to a shell running in the new window:
  about 1.1s before, 0.4s now. A Store program that does need a console, such
  as `winget`, is read through its alias the same way and still gets one. An
  alias is also now taken as the program that will run, where before it was
  passed over for any same-named program further down `PATH`.

## [4.1.2] - 2026-09-10

### Fixed

- **Git Bash and external diff tools open instantly again, on Windows.** 4.1.1
  gave every visible launch a console of its own. That fixed the console
  programs which had been failing silently, and it slowed down the ones that
  never had the problem: a program which makes its own window — Git Bash,
  WinMerge, any windowed diff or merge tool — was already working, and routing
  it through PowerShell added about 0.8s of startup to a button that used to be
  instant. Which kind a program is, is written in the file. Every Windows
  executable carries a header saying whether Windows should give it a console,
  so that is now read, and only the programs which need one take the long way
  round. Measured on Windows 11: 4ms direct against 786ms through the bridge.
  Anything that cannot be read for certain — a `.cmd` shim, a Store execution
  alias such as `wt.exe`, a name that is not installed — keeps the safe path,
  because being slow costs a moment and being wrong costs the whole window.
- **An external merge tool keeps its files on a managed Windows machine.** Where
  an administrator has put PowerShell in Constrained Language Mode, which is
  common on company fleets, waiting for the tool to close did not work: that
  mode allows reading a property but refuses to call a method, and the wait was
  a method call. It failed, the launch finished early, and the temporary files a
  three-way merge had just been handed were deleted while it still had them
  open. The wait is now a cmdlet, which that mode permits.

## [4.1.1] - 2026-09-10

### Fixed

- **Install opens a terminal again, on Windows.** Pressing **Install** on the
  setup screen said a terminal window was opening and none ever did, so the
  GitHub CLI was never installed and nothing said why. Every visible launch this
  application makes was affected — the PowerShell fallback when Windows Terminal
  is absent, and any agent that is a console program. Node's `detached` becomes
  `DETACHED_PROCESS` on Windows, which does not mean "outlives us": it means the
  program inherits no console *and* is given none, so a console program exits
  before it has anywhere to write. There is no error to report, because the
  spawn succeeds. Visible launches now go through a short PowerShell that starts
  the program with a console of its own and gets out of the way. Nothing about
  the launch is built into that script — the program, its arguments and its
  folder travel as environment, so a path with a space, a quote or an ampersand
  in it is still exactly one argument.
- **A tool installed while Multi-Git is open is now found by Check again.**
  Having installed the GitHub CLI by hand, **Check again** went on reporting it
  missing however many times it was pressed, and only a restart helped. Nothing
  was wrong with the detection: a process inherits its environment once, and an
  installer that extends `PATH` writes it to the registry and announces a change
  that a running application never receives. The registry is now re-read before
  answering, and any directory `PATH` has gained is added — so the answer can
  differ from the one given a moment ago, which is the entire point of the
  button. Entries this process has of its own are kept rather than replaced.
- **A command whose output is held open by something else can no longer hang.**
  `close` fires when a program has exited *and* its output has ended, and the
  second half is not ours to guarantee: `gpg` starts `gpg-agent` and `git push`
  starts `ssh`, and a grandchild left holding the pipes keeps them open long
  after the program itself is gone. Waiting only for `close` meant the operation
  never finished at all, and the timeout could not save it — the deadline fired,
  the kill landed on something already exited, and the caller waited anyway. A
  program that has exited now gets a short grace for the last of its output and
  then reports, and a timeout kills the whole tree rather than only the program
  it started. This is why a signing check with a ten-second limit could hold a
  window for far longer than ten seconds.
- **Changing a profile's key no longer skips the wrong-account check.** The
  guard that asks the host who a key really authenticates as remembers a repository
  and profile that agreed, so it need not ask again on every push. Editing a
  profile keeps its id while allowing it to point at a different private key —
  a different account — and the remembered answer still matched, so the check
  was quietly skipped for the rest of the session. That is exactly the failure
  the guard exists to catch: a pin that looks right locally and authenticates as
  somebody else. What is remembered is now tied to the key as well as the
  profile, so a profile that no longer means what it meant is checked again on
  its own, and saving or deleting any profile clears what was remembered.
- **A profile's last known account is forgotten when its key changes.** That
  value is what lets the SSH Key dropdown warn about a wrong account instantly
  and offline. It is learned from a verification rather than configured, and
  carrying it across a key change would have gone on asserting an account the
  profile no longer authenticates as.

### Changed

- **Signing diagnostics take a runner, so they can be tested without gpg.**
  They shelled out to the real binary, which made a unit test about
  configuration depend on whether the machine had a keyring and how quickly
  `gpg-agent` starts — on a cold Windows runner, slowly enough to fail a build
  that had nothing to do with signing. The seam is the one SSH verification
  already uses.

## [4.1.0] - 2026-09-10

### Added

- **Browse GitHub repositories while cloning.** Load up to 100 repositories
  owned by your signed-in GitHub user or a named user/organization, filter by
  name or description, and select an SSH or HTTPS URL before cloning. The
  original URL-paste flow remains available without GitHub CLI. An information
  box explains browsing and offers **Install GitHub CLI** when it is missing.
- **A JSON CLI for agents.** Connect to the running app to inspect repositories
  and diffs, stage and commit, manage branches and worktrees, clone, fetch and
  push. Commands use explicit repository scope, request previews and a write
  flag. Settings shows the current connection address. The CLI is available
  from a compiled source checkout; the Windows installer does not add it to PATH.
- **CLI and Computer Use agent skills**, plus eleven native GUI smoke cases
  and a helper that prepares disposable repositories and an isolated app profile.
- **A repository now says which account it should use, and which one it really
  uses.** The SSH Key dropdown gains a block naming the account derived from the
  remote's owner — overridable, because the owner of an organisation repository
  or a fork is not an account anybody authenticates as — beside the account the
  host actually greets when that key connects. A push whose account disagrees is
  blocked with an override, force pushes included: a force push as the wrong
  account is the worst version of this mistake, not one to wave through.
- **A default account, chosen deliberately.** A star to the left of a profile
  name sets the account that every unpinned repository falls back to. Nothing
  recorded that choice before, so it was whichever repository you opened last.

### Changed

- Updated Electron to 44.2.0 and refreshed the development toolchain and lockfile.
- **Authentication and authorship are written together, or not at all.** The
  repository pin was written unconditionally while the commit identity was
  written only behind a dialog, and only if the profile carried an email — so a
  repository could authenticate as one account and commit as another, with
  nothing to reconcile them and no warning at any point. Profiles with no commit
  email now say so on the row, rather than letting it surface later in a commit.
- **Changing a repository's account shows what is already configured and asks
  before overwriting it**, including when a hand-written `core.sshCommand` will
  be left alone. Previously that last case was a silent no-op.
- **Profile rows lost five buttons.** Eight icon buttons wrapping onto two lines
  became Edit, Verify, Copy key, Delete and an overflow menu.

### Fixed

- **The account pinned to a repository now reaches the SSH agent.** The pin
  written into `core.sshCommand` named a bare `ssh`, and git prepends its own
  `usr/bin` — so it resolved to the MSYS build, which looks for an agent on a
  Unix socket, while the keys had been loaded into the Windows agent service's
  named pipe. Keys present, agent healthy, and every push outside this app
  asking for a passphrase that was already cached — or failing outright wherever
  there is no terminal to ask at, such as git-lfs, hooks and coding agents.
- **A pinned repository authenticates as the account you picked.**
  `IdentitiesOnly=yes` does not mean "only the key given with `-i`". It means
  only the identities named in the configuration *and* on the command line, so
  the managed block's own entry for the same host was offered alongside the pin
  and the agent's ordering decided the account. GitHub answered `ERROR:
  Repository not found.`, which names the wrong problem entirely and sends
  people looking for a repository they think they deleted; that message now
  carries the explanation. Pins written by earlier versions are recognised and
  migrated in place on the next profile apply.
- **The machine-wide default account no longer follows whichever repository is
  open.** Selecting a profile for one repository rewrote the catch-all entry in
  `~/.ssh/config` with that repository's key, so a push from any unpinned folder
  went out as whichever account you had looked at last.
- **Repository settings stopped discarding one another.** The config validator
  rebuilds each section from a list of fields it knows, so a setting saved here
  worked for the rest of the session and reverted on the next read.

## [4.0.0] - 2026-08-23

### Added

- **A setup step on first run.** Multi-Git runs Git for everything it does, so on
  a machine without it the app was a window with nothing behind it — and you
  found that out at the first click, as a raw error from a failed process. The
  welcome screen now checks once and says what is missing. **Install** runs the
  official package through winget in a terminal window, so you can see progress
  and answer the elevation prompt; where winget is not available it opens the
  download page instead. Nothing appears on a machine that is already set up.
- **Git is treated as required, and the GitHub CLI as optional.** Without Git,
  Open, New and Clone are disabled with a reason rather than left to fail at the
  first command. Without the GitHub CLI, everything else works and only the
  features that genuinely need it — creating a pull request, publishing a new
  repository to GitHub — are greyed out, with a tooltip saying why.
- **Settings → Git and GitHub** shows what is installed, what is signed in, and
  a **Check again** button. The welcome screen is only seen when no repository is
  open, and someone who decides to start creating pull requests six months later
  has no reason to go back there.
- **Release notes are rendered as an announcement.** They arrive from GitHub, so
  they went into the update window as plain text — which for anything longer than
  a sentence meant raw Markdown in a small monospace box, cut off at two thousand
  characters. They are now formatted, in a window with room, up to forty thousand.
  Nothing is treated as markup: every element is constructed and every string
  goes in as text, so the safety of the old approach is unchanged. Links show
  their label rather than becoming clickable, because a link from remote text is
  not a navigation this window should offer.
- **Merge and rebase now show you what they would do, and ask.** Opening a pull
  request changes nothing on your machine and got a twenty-field preflight;
  merging and rebasing rewrite your history and got a dropdown and a button. No
  preview, no confirmation, no indication of what was coming — while discarding
  a single file asked you to confirm. The risk model was the wrong way round.
  Both now show the commits that would arrive with their subjects, how many
  files they touch, whether the branch can simply move forward, and what it
  costs your own commits.
- **Pull says which kind of pull it is.** The server runs a bare
  `git pull origin <branch>`, so whether you get a fast-forward, a merge commit,
  or your commits replayed is decided by `pull.rebase` and `pull.ff` — git
  configuration this app never read and never showed. Those are read now and
  resolved before anything runs. A fast-forward proceeds without interruption,
  because it is the safest thing git does and asking every time would train
  people to click through the dialog that matters; a merge or a rebase says so
  first; and a `pull.ff=only` refusal is predicted rather than reported
  afterwards as a failure.


- **A Terminal panel in the main window.** The log lived in a pop-out you had to
  summon from a menu, which is the wrong place for the thing that tells you what
  just happened to your repository. It now sits along the bottom, collapsed to
  its header until you want it, resizable, and outside the blurred area so it
  stays readable while a dialog is asking about the failure it just recorded. The
  separate window still works and shows the same stream.
- **Open Git Bash, or a terminal, in this repository — with its SSH identity.**
  Two buttons in the Terminal panel. The point is not the shell, it is the
  identity: `core.sshCommand` is written into the repository so git finds the
  right key, but it names a bare `ssh`, and in Git Bash that is the MSYS build
  shipped inside Git for Windows, which cannot see the named-pipe agent this app
  loads keys into. The key is unlocked, sitting in the agent, and Git Bash asks
  for its passphrase anyway. The shell is now handed a `GIT_SSH_COMMAND` naming
  the agent-capable build with the same key, so `git push` there works with the
  right account and no prompt. Git Bash is offered only where it is installed.
- **Filtering in the log** — by repository, by whether a command read or changed
  anything, and by free text. Every command is recorded; a single refresh runs
  more than forty and nearly all are questions, so the queries are folded away
  behind a **Reads** toggle rather than burying the one command you came to see.
- **Copy, on any recorded command.** It copies the argument vector, which is now
  the argument vector that ran.

- **Seven windows became panels instead of covering the app.** Repository tools,
  worktrees, rebase, recovery, branch maintenance, search and agents are things
  you want open *beside* the work — but as full-screen overlays they dimmed and
  froze everything, so you could not watch a rebase and read the conflict's diff
  at the same time, or manage remotes while looking at the history that sent you
  there. They now dock down the right-hand side, resizable and remembered, with
  the rest of the window still live. The genuine questions — confirm, passphrase
  prompts, the wizards — stay modal, because a question you can ignore while
  clicking elsewhere is a worse question.
- **Seven more keyboard shortcuts, and every one of them is taught.** `Ctrl+1`,
  `Ctrl+2` and `Ctrl+3` for the three workspace tabs, `Ctrl+Shift+F` to search
  commits, and `Ctrl+Alt+F` / `Ctrl+Alt+P` / `Ctrl+Alt+U` for fetch, pull and
  push, plus `Ctrl+Alt+S` to stage everything. They are declared on the command
  itself, so the hint in the palette, the row in the menu and the key that
  actually fires are one string — which is how F5 came to be printed in a
  tooltip and bound to nothing.
- **`Ctrl+K` finds branches and repositories, not just commands.** It indexed
  forty-one verbs and nothing else, so reaching a branch meant opening a dropdown
  and reading. Type any part of the name instead — `rel40` finds `release-4.0`.

### Changed

- **Remotes, submodules and LFS have one home instead of two.** Each used to be
  an accordion in the sidebar *and* a tab in the Repository panel, with a Manage
  button bridging them — a count-and-preview in one place and the real thing in
  the other, so "where do I manage remotes?" answered "both, but only one of
  them works". The sidebar is a launcher now, and the panel owns them. Nothing
  the sidebar was the only place to say is lost: counts stay, and so do the
  warnings — LFS hooks left installed but unused run on every pull, and a
  submodule that is uninitialised or out of step is a broken build waiting to
  happen. Patches, bisect, notes and maintenance gained launchers too, having
  previously had no way in from the sidebar at all.

- **Merge and rebase say that a recovery point is taken.** They always have
  taken one, and never mentioned it. A safety net nobody knows about buys no
  confidence.
- **Fetch, pull and push report what git said.** The outcome was a toast reading
  "Push completed" while git's own summary — "Fast-forward", "3 files changed",
  the ref update — went to a log window you had to know to open. That summary is
  the informative half, and it now appears where the button was pressed.
- **The two different features called "Rebase" no longer share a name.** The
  sidebar button is **Rebase onto**, which says the direction it works in; the
  palette's is **Interactive rebase (plan commit by commit)**. They do different
  things and had the same label.
- **Merge is labelled "Merge in"**, and the section says "Bring another branch
  into this one" — the old wording left the direction to be guessed.


- **The Terminal Log shows what actually ran.** Every line describing a command
  used to be composed in the renderer from what it *meant* to do, so the log read
  like git without being it: `git add a b c` for an invocation of a different
  shape, a key path elided to a literal `...`, and no sign of the
  `-c core.longpaths=true` a Windows rebase really carries. None of it could be
  copied and run. Commands are now recorded by the server at the point they
  execute, with the real argument vector, the working directory, the environment
  this app added, the exit code and the duration.
- **Every line says which repository it came from.** Windows share one log, so
  in an app built around having several repositories open at once there was no
  way to tell whose line was whose. The panel shows this window's repository
  unless you ask for all of them.
- **Lines are sent in order, and kept if they fail.** Logging was one HTTP
  request per line, so a refresh firing fourteen parallel requests could land
  them in any order, and a request that failed dropped its line into the
  developer console where nobody would see it. They are queued, batched in the
  order they were written, and retried.

### Fixed

- **Safety Net now says when it could not protect you.** Failures to write a
  recovery point, to keep a copy of a file before discarding it, or to list the
  files a bulk discard was about to touch went only to the Electron process's
  stdout. An application that promises a safety net owes you the news when it
  does not deliver one, so these appear in the Terminal Log.

## [3.5.0] - 2026-08-23

### Fixed

- **Pushing with a locked key asks for it, every time.** An unlock check runs on
  its own when a repository opens, and pressing Push while that was still
  running joined it instead of asking a question of its own. Because the
  background check never prompts, the push was cancelled by a toast for a
  question the user was never asked. An explicit fetch, pull or push now always
  gets its own prompt.
- **"Remember this passphrase" now remembers it.** It was asked after the key had
  already been loaded, and the request to store it was answered by the branch
  that returns early because there is nothing left to load — so nothing was ever
  written to the vault while the app reported that it had been. The choice is now
  a checkbox on the passphrase prompt itself, and travels with the one request
  that can prove the passphrase before storing it. Nothing is stored unless the
  key actually opened.
- **A saved passphrase that stopped working can be corrected.** Changing a key's
  passphrase outside Multi-Git left the saved copy being retried on every launch,
  reported as a failure that typing could not fix. It is now treated as what it
  is — a rejected passphrase — so the app asks for the new one and replaces the
  stale entry.
- **Sign tags by default now signs tags.** Git honours `tag.gpgsign` only for
  annotated tags, and the tag drawer created lightweight ones, so the setting
  could never take effect through the interface that offered it.
- **A repository opened mid-rebase says so.** A rebase stopped at an `edit` step
  raises no conflict, so nothing in the window mentioned it. The rebase progress
  panel now opens by itself.
- **The Repository tools window keeps up with the repository.** Its panels are
  drawn by the features that own them and were never redrawn by a refresh, so an
  open tab kept showing whatever it held when it was opened.
- **F5 refreshes.** The Refresh row has named the key since the toolbar became a
  menu, and nothing was listening for it.
- **Escape closes the Create Pull Request window.** It listened for the key
  itself, but nothing moved focus into it, so the listener never heard one.
- **`Ctrl+K` works with Caps Lock on.**
- **Auto-pull stops in every window when it is turned off.** The setting belongs
  to the application, but each window decided from a copy read when it opened, so
  a second window carried on fast-forwarding until it was reopened.
- **A retention longer than the field allows is clamped, not ignored.** The
  Settings field offers up to 3650 days and redraws from what the server stored,
  so a larger number silently reverted to the previous value.

### Changed

- **The discard warnings describe what actually happens.** Discarding a file said
  "permanently", and discarding everything said it could not be undone. Both are
  copied into Safety Net first, and discarding everything also records a recovery
  point — it is the most recoverable destructive action in the application, and it
  was the one warning people their work was gone for good. Both now say what is
  kept, and for how long.
- **Neither the menu nor `Ctrl+K` offers what it cannot do.** With no repository
  open they listed rebase, maintenance and worktrees, which opened an empty window
  and logged a failure. Both now show only what works, from the same one list.
- **A bulk discard writes its Safety Net index once** rather than once per file,
  and no longer deletes snapshots it took moments earlier while the quota filled.

### Added

- **Check now**, in Settings, beside the update toggle. The update icon only
  appears once there is something to install, so an up-to-date app offered no way
  to ask. Shown only where a check can actually happen.
- **Every window takes focus when it opens, and Tab stays inside it.** Twelve of
  them left focus on the page behind, which is blurred and cannot be clicked, so
  reaching a control meant using the mouse first.
- **Keyboard shortcuts are shown** beside the rows that have them, in both the
  menu and `Ctrl+K`. Nothing taught them before.
- **Messages offer the fix they describe.** A push cancelled by a locked key
  carries an Unlock button that returns to the push; being told to open a
  repository first carries the folder picker.
- Windows announce themselves to screen readers, and so do the notifications the
  app reports almost every outcome through.

### Removed

- The **Keep the text of agent prompts in launch history** setting. Nothing read
  it, and nothing could: launch history is built from the command without the
  prompt, and the function that records it takes no prompt to record. The setting
  promised something the design deliberately refuses to do. Prompt text is still
  never written anywhere, which Settings now states plainly instead of offering a
  switch for it.

## [3.4.0] - 2026-08-22

### Added

- A **Settings** window, reached from the toolbar menu or `Ctrl+K`. It holds
  what is true of Multi-Git whatever repository is open: auto-pull, the
  `~/.ssh/config` sync toggle, the stale-branch rules, how long Safety Net
  recovery points are kept, the folder new worktrees are suggested in, whether
  agent prompt text is kept, window restoration, and the update check. Seven of
  those had no interface at all before and could only be changed by closing the
  app and editing `~/.multi-git-client-config.json`. Every control writes as you
  change it, and what is shown is always what was stored — a value the server
  repaired comes back corrected rather than staying as typed.
- A **menu** at the end of the toolbar, holding everything that used to be a
  sixth, seventh or eighth icon. Its rows are drawn from the same command list
  `Ctrl+K` searches, so the two cannot offer different things.

### Changed

- The toolbar is five controls instead of eight: fetch, pull, push, the
  pull-request button and the auto-pull chip, plus the update icon when there is
  news. Repository tools, the terminal log, refresh and the protocol chip moved
  into the menu — the same elements, with the same shortcuts, so `F5` still
  refreshes.
- Sidebar sections other than **Branches** and **Merge / Rebase** now start
  collapsed. Ten sections opening at once made the column a scroll before it was
  a layout. A section you have opened or closed yourself keeps that state: the
  default applies only where nothing has been remembered, and each section
  declares its own in the markup.
- `POST /api/config/settings` accepts every app setting, and validates them
  through the same code the configuration file goes through rather than a second
  copy of those rules.

## [3.3.0] - 2026-08-22

### Added

- A **Maintenance** tab in the Repository hub: purge the worktrees nobody came
  back to, with their branches, and delete every branch already merged into the
  default branch. Nothing is purged from a rule directly — the rules produce a
  list, every row carries the reasons it is on it, and only ticked rows are
  removed. A recovery point recording each branch tip is written first, one
  worktree Git refuses does not stop the rest, and every outcome is reported
  separately.
- Stale is now a definition you choose rather than a constant. Tick any of three
  signals — no pull request was ever opened for the branch, no remote has a copy
  of it, nothing has landed on it for a number of days you set — and say whether
  all of them must hold or any one is enough. It is stored as
  `settings.staleRules`, and the Branch Maintenance window reads the same
  definition, so the two can no longer disagree about which branches are stale.
  A signal that cannot be answered — the pull-request one on a repository with
  no GitHub origin, or with no `gh` signed in — counts as unknown rather than as
  true, so nothing is ever offered for deletion on the strength of a lookup that
  never happened, and the tab says which rule to untick.
- Purging a worktree that holds uncommitted changes is a separate opt-in, and
  snapshots tracked work into the Safety Net before the folder goes. Deleting a
  branch Git refuses to delete for not being merged is another, asked for in the
  confirmation itself. The main worktree, the folder the window is open on,
  anything locked, and anything on a pinned branch are never offered, and the
  panel names them rather than leaving their absence unexplained.

### Fixed

- The **Auto-pull** toggle no longer forgets itself when the app restarts. The
  setting was stored and validated correctly, but the sanitised configuration
  sent to the window left `autoPull` out, so the chip read it back as absent and
  rendered off — and nothing pulled automatically — however the configuration
  file read.

## [3.2.0] - 2026-08-21

### Added

- Check GitHub Releases for a newer version on packaged Windows builds, and
  offer to install it. The download is verified against the release's
  `SHA256SUMS.txt` before anything is put in place, and a file that does not
  match is discarded without ever being run. An installer build runs the new
  installer silently and quits; a portable build is placed beside the running
  executable. A release can be skipped, which suppresses it until a higher one
  appears. This is the only request the app makes that you did not ask for, so
  it can be turned off.
- An **Auto-pull** toggle in the toolbar. When it is on, a fetch that leaves the
  current branch purely behind fast-forwards it automatically. It is off by
  default and never merges or rebases: local commits, a dirty tree, a detached
  HEAD, or an operation in progress all hold it back, and the chip says which.
- `npm run release:ship` runs the whole release — build, commit the bump, create
  the draft, upload and verify, close the changelog, optionally publish —
  stopping before each step to ask. A step that is already done is skipped, so
  it is safe to re-run after one fails.
- `npm run release:upload` now reads the release back after uploading and
  reports each asset's size against the local file. GitHub's release editor
  shows CLI-uploaded assets as "Upload failed" however completely they
  uploaded, and deleting them on that advice breaks a working download.
- `npm run release:upload` now closes the Unreleased section: its entries move
  under a heading for the version just released, that version gains a compare
  link, and `[Unreleased]` is re-based onto the new tag. The edit is left in the
  working tree to review, `--dry-run` reports what it would do, and
  `--no-changelog` skips it.

### Fixed

- Find command-line tools on Windows the way Windows does. `gh` is not a file
  there — it is `gh.exe`, or a `gh.cmd` shim if it came from scoop or npm — and
  spawning it by bare name failed on the shim, outright since the fix for
  CVE-2024-27980. The release scripts now resolve through `PATH` and `PATHEXT`
  and run a batch shim through `cmd.exe` with each argument escaped, rather than
  turning on a shell and letting cmd re-parse every path and label.
- Use the OpenSSH build that can actually reach the agent. Windows ships two
  installs that do not share one: the System32 build talks to the OpenSSH
  Authentication Agent service over a named pipe, while the MSYS build inside
  Git for Windows looks for a Unix socket and sees no agent at all. Which one a
  bare `ssh` found was decided by PATH order, so a key loaded into the agent
  could still be asked for its passphrase on every push. Both `ssh` and
  `ssh-add` are now named explicitly.

## [3.1.3] - 2026-08-20

### Changed

- The New Repository wizard makes its initial commit only when "Create it on
  GitHub" is ticked. The commit exists so the first push has something to send,
  so a repository staying local no longer gets one and its files are left for
  the Staging Area to review.

### Removed

- The unused `POST /api/git/init` endpoint. Nothing called it, and it still
  created repositories the old way — on `master`, with no commit — so it was a
  second copy of a bug that has been fixed everywhere else.

### Fixed

- Refresh origin after a remote is added, renamed, removed, or pruned from the
  Remotes tab. Adding an origin by hand left the Publish button and the
  SSH/HTTPS chip showing the state from before until the next full refresh.

## [3.1.2] - 2026-08-20

### Added

- Show the Push button as **Publish** for a branch that has no upstream yet, so
  the push that creates a branch on the remote is visibly a different action
  from the ones after it.

### Fixed

- Make a repository created by the New Repository wizard pushable straight
  away. It now starts on `main`, commits the folder's contents, and pushes to
  the new GitHub remote, instead of leaving an unborn branch that `git push`
  rejects with "src refspec main does not match any".
- Stop new repositories being created on `master`: the Git for Windows
  installer sets `init.defaultBranch` in its system configuration, which is not
  a choice the user made, so only a global setting is honoured now.

## [3.1.1] - 2026-08-11

### Added

- Check GitHub for a newer stable release on packaged Windows builds, announce
  it once, and leave a toolbar icon that reopens the notice. Betas and
  prereleases are excluded by the release tag format itself.
- Download and install an update from inside the app. The installer build
  reinstalls silently and relaunches; the portable build saves the new
  executable beside the running one and opens it, leaving the old file in
  place. Every download is verified against the release's published SHA-256
  checksum before anything is run, and a mismatch is discarded.
- Add the `settings.checkForUpdates` configuration option to turn the update
  check off, and `settings.skippedUpdateVersion` to record a skipped release.
- Add `npm run release:verify`, which checks a published GitHub release against
  the same filters the updater applies and reports why it would be invisible.
  The mistakes that hide a release — a mistyped tag, a tag that disagrees with
  `package.json`, a draft or pre-release flag, a missing artifact or checksum
  file — otherwise fail silently.

### Fixed

- Avoid unnecessary Git LFS hooks when a repository does not use LFS.

## [3.1.0] - 2026-08-11

### Added

- Show repository-level Git LFS installation state and allow redundant local
  LFS configuration to be removed safely.
- Add a single action to load all configured SSH profile keys into the native
  SSH agent.
- Automate release artifact naming, SHA-256 checksum generation, and GitHub
  release uploads.
- Add a visual product overview to the README.

### Changed

- Explicit fetch, pull, and push operations prompt again for locked SSH keys
  and can fall back to per-command SSH routing when the native agent is not
  available.

### Fixed

- Detect passphrase-protected SSH keys before invoking `ssh-add`, preventing
  an inaccessible background prompt from appearing to hang the application.
- Improve Git LFS test coverage and command-argument assertions.

## [3.0.0] - 2026-08-10

### Added

- Add SSH-agent management, GitHub pull-request creation, precision staging,
  selective stashing, richer diffs, interactive rebase, and commit signing.
- Add repository search, branch maintenance, durable recovery, worktrees,
  multi-window groups, and coding-agent launchers.
- Add repository-wide tools for remotes, submodules, LFS, patches, bisect, and
  notes, along with external-tool definitions and Explorer integration.

### Changed

- Add cancellable operations, responsive panes, Unicode repository-path
  support, configuration migrations, and cross-platform continuous
  integration.

## [2.2.1] - 2026-08-04

### Changed

- Migrate the application to TypeScript with modular server and renderer code.
- Harden process execution and path handling, update dependencies, and improve
  SSH and vault user interfaces.

### Fixed

- Correct build and packaging issues.

## [1.0.6] - 2026-07-31

### Added

- Add the new-repository wizard, first-run SSH setup, and release tooling.

## [1.0.5] - 2026-07-11

### Added

- Add one-click ignore and confirmed file discard.

## [1.0.4] - 2026-07-10

### Changed

- Streamline SSH key and vault setup.

### Fixed

- Correct user-interface and executable-icon issues.

## [1.0.3] - 2026-07-10

### Added

- Add a pop-out terminal log, SSH/HTTPS origin switching, SSH configuration
  synchronization, and a commit-history graph.

### Changed

- Redesign the application user interface and experience.

### Fixed

- Correct assorted user-interface issues.

## [1.0.2] - 2026-07-08

### Changed

- Simplify remote synchronization controls.

## [1.0.1] - 2026-07-07

### Changed

- Make staging rows directly toggle staged state.

## [1.0.0] - 2026-07-07

### Added

- Initial release.

[Unreleased]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.6...HEAD
[6.0.6]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.5...Release_v6.0.6
[6.0.5]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.4...Release_v6.0.5
[6.0.4]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.3...Release_v6.0.4
[6.0.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.2...Release_v6.0.3
[6.0.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.1...Release_v6.0.2
[6.0.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v6.0.0...Release_v6.0.1
[6.0.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.3.4...Release_v6.0.0
[5.3.4]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.3.3...Release_v5.3.4
[5.3.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.3.2...Release_v5.3.3
[5.3.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.3.1...Release_v5.3.2
[5.3.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.3.0...Release_v5.3.1
[5.3.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.2.3...Release_v5.3.0
[5.2.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.2.2...Release_v5.2.3
[5.2.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.2.1...Release_v5.2.2
[5.2.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.2.0...Release_v5.2.1
[5.2.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.1.4...Release_v5.2.0
[5.1.4]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.1.3...Release_v5.1.4
[5.1.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.1.2...Release_v5.1.3
[5.1.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.1.1...Release_v5.1.2
[5.1.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.1.0...Release_v5.1.1
[5.1.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.0.3...Release_v5.1.0
[5.0.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.0.2...Release_v5.0.3
[5.0.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.0.1...Release_v5.0.2
[5.0.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v5.0.0...Release_v5.0.1
[5.0.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.1.4...Release_v5.0.0
[4.1.4]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.1.3...Release_v4.1.4
[4.1.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.1.2...Release_v4.1.3
[4.1.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.1.1...Release_v4.1.2
[4.1.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.1.0...Release_v4.1.1
[4.1.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v4.0.0...Release_v4.1.0
[4.0.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.5.0...Release_v4.0.0
[3.5.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.4.0...Release_v3.5.0
[3.4.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.3.0...Release_v3.4.0
[3.3.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.2.0...Release_v3.3.0
[3.2.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.1.3...Release_v3.2.0
[3.1.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.1.2...Release_v3.1.3
[3.1.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.1.1...Release_v3.1.2
[3.1.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.1.0...Release_v3.1.1
[3.1.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v3.0.0...Release_v3.1.0
[3.0.0]: https://github.com/AnthonyKopri/multi-git/compare/Release_v2.2.1...Release_v3.0.0
[2.2.1]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.6...Release_v2.2.1
[1.0.6]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.5...Release_v1.0.6
[1.0.5]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.4...Release_v1.0.5
[1.0.4]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.3...Release_v1.0.4
[1.0.3]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.2...Release_v1.0.3
[1.0.2]: https://github.com/AnthonyKopri/multi-git/compare/Release_v1.0.1...Release_v1.0.2
[1.0.1]: https://github.com/AnthonyKopri/multi-git/compare/Releases...Release_v1.0.1
[1.0.0]: https://github.com/AnthonyKopri/multi-git/releases/tag/Releases
