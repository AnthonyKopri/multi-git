// Shapes of the on-disk configuration and of the sanitised copy sent to the
// client. Secrets never appear in either: passphrases live in the separate
// vault file, and the client only learns whether one is stored.
import type { StaleRules } from './maintenance-types';
import type { ThemeChoice } from './commit-types';

export interface SshProfile {
  id: string;
  label: string;
  /** Absolute path to the private key, with `~` already expanded. */
  privateKeyPath: string;
  /** Commit author name applied when this profile is selected. */
  userName?: string;
  /** Commit author email applied when this profile is selected. */
  userEmail?: string;
  /**
   * The account this key was last seen to authenticate as, as the host named
   * it.
   *
   * Learned from a verification rather than configured, and remembered so the
   * mismatch warning can be shown instantly and offline. A key's account does
   * not change; when it does, the next verification overwrites this.
   */
  verifiedAccount?: string;
}

/** An SSH profile as sent to the client, with vault state resolved. */
export interface ClientSshProfile extends SshProfile {
  hasSavedPassword: boolean;
}

/** Selects a profile for every origin that contains `match`; see account-rules.ts. */
export interface AccountRule {
  id: string;
  match: string;
  profileId: string;
}

export interface RepoSettings {
  /** Whether discarding a file asks for confirmation first. Defaults to true. */
  warnBeforeDelete?: boolean;
  /**
   * SSH profile this repository authenticates with. '' is the System profile.
   *
   * Server-side and per repository, unlike the older localStorage key, so a
   * second window or a fresh install of the app agrees about which account a
   * repository belongs to.
   */
  sshProfileId?: string;
  /**
   * Whether the user declined to align this repository's commit identity with
   * its account.
   *
   * Recorded so a dismissed dialog means "intentionally mixed" rather than
   * "half-applied and asked again every time".
   */
  identityOptOut?: boolean;
  /**
   * The account this repository is meant to be used with, when the remote
   * does not say.
   *
   * Normally derived: `git@github.com:akopri-familiara/site.git` states the
   * owner, and that is the account that should be authenticating. It is wrong
   * for a repository owned by an organisation, or a fork, where the owner is
   * not anybody's account — so this overrides it, and only then.
   */
  intendedAccount?: string;
  /** Branches the user pinned to the top of the list, in the order they chose. */
  pinnedBranches?: string[];
}

export interface AppSettings {
  /** Whether Multi-Git maintains its managed block in ~/.ssh/config. */
  manageSshConfig: boolean;
  /**
   * Whether a repository pin bypasses ~/.ssh/config entirely.
   *
   * Defaults to true, and wants to stay that way: without it a pinned
   * repository still offers whatever key the managed block names for the same
   * host, and the agent's ordering decides which account authenticates.
   * Turning it off restores directives a user wrote for that host by hand — a
   * ProxyJump, or Port 443 for ssh.github.com — at that cost.
   */
  isolateSshConfig?: boolean;
  /**
   * How long a Safety Net recovery point is kept, in days. 0 keeps them until
   * they are removed by hand. Absent means the built-in default.
   */
  recoveryRetentionDays?: number;
  /**
   * Whether the windows open at quit are reopened at the next launch.
   * Defaults to true; with no recorded windows the app opens one, as before.
   */
  restoreWindowsOnStartup?: boolean;
  /**
   * Folder new worktrees are suggested in. Absent means a sibling of the
   * repository named `<repo>.worktrees`.
   */
  worktreeParentDir?: string;
  /**
   * Whether a fetch that finds the branch purely behind pulls on its own.
   * Defaults to false; only ever a fast-forward. See `shouldAutoPull`.
   */
  autoPull?: boolean;
  /**
   * Whether the app asks GitHub whether a newer release exists.
   *
   * Defaults to true. This is the only request the app makes that the user did
   * not initiate, so turning it off has to be possible.
   */
  checkForUpdates?: boolean;
  /**
   * A release the user chose to skip. Suppressed until a higher one appears,
   * which happens on its own: a newer version no longer matches this string.
   */
  skippedUpdateVersion?: string;
  /**
   * What this installation means by a stale branch. Read by the Maintenance
   * tab and by the Branch Maintenance list, so the two cannot disagree.
   * Absent means the shipped defaults.
   */
  staleRules?: StaleRules;
  /**
   * Which theme to draw: dark, OLED black, light, or whichever of dark and
   * light the operating system is using. Absent means dark, the look the app
   * has always had.
   */
  theme?: ThemeChoice;
  /**
   * Draws every accent in grey: section and card colours, file status letters,
   * commit types and graph lanes. Kept apart from the theme because it goes
   * with any of them. Errors, warnings and diff lines keep their colour, since
   * that colour is the message. Defaults to false.
   */
  reducedColor?: boolean;
  /**
   * Simple mode: changes, a message, a commit button and History, with the
   * side panel and the advanced commit options out of the way. Defaults to
   * false. Nothing is disabled by it; every command stays in the menu.
   */
  simpleMode?: boolean;
  /**
   * Whether the first-run question "how do you want to work?" was answered.
   * Asked once; after that the choice lives in Settings.
   */
  experienceChosen?: boolean;
  /**
   * Commit types added beside the built-in ones, in the order they were added.
   * Lowercase letters only; see shared/commit-types.ts.
   */
  customCommitTypes?: string[];
  /**
   * Whether the task typed at launch is kept in the launch history. On unless
   * turned off; off means the Agents panel shows what ran and where, only.
   */
  keepAgentPrompts?: boolean;
  /**
   * Whether an enabled terminal edition is brought up to the copy inside the
   * desktop app after the app updates. On unless turned off. Never installs
   * it for someone who has not enabled it.
   */
  terminalFollowsApp?: boolean;
}

/** A user-defined set of repositories that are fetched and opened together. */
export interface RepoGroup {
  id: string;
  label: string;
  /** CSS colour for the group's dot. Validated against a small palette. */
  color?: string;
  /** Material symbol name shown beside the label. */
  icon?: string;
  /** Position in the sidebar, ascending. */
  order: number;
  /** Canonical repository identities. See src/server/config/repo-identity.ts. */
  repos: string[];
}

/**
 * An external tool Multi-Git can start in a worktree.
 *
 * Multi-Git launches it and records that the launch happened. It does not
 * install hooks, read the tool's own session state, or report what it is doing:
 * "launched" means the process started, and nothing more is claimed.
 */
/**
 * How a definition gets its window.
 *
 * `direct` spawns the tool itself, which is right for one that makes its own
 * window and wrong for one that needs a console: on macOS and Linux a detached
 * spawn has no terminal at all. `system-terminal` is the answer for those —
 * the platform's own terminal emulator, opened on the worktree, running the
 * tool. The two Windows modes name a specific host and are refused elsewhere.
 */
export type AgentTerminalMode = 'direct' | 'system-terminal' | 'windows-terminal' | 'powershell';

/** Every launch mode this build has a branch for, in the order it offers them. */
export const AGENT_TERMINAL_MODES: readonly AgentTerminalMode[] = [
  'system-terminal',
  'direct',
  'windows-terminal',
  'powershell'
];

export interface ExternalAgentDefinition {
  id: string;
  label: string;
  /** Executable name or absolute path. Never a command line. */
  executable: string;
  /** Argument vector, kept as separate values all the way to spawn. */
  args: string[];
  terminal: AgentTerminalMode;
  enabled: boolean;
  /**
   * How an initial prompt is handed over. `none` means the definition takes no
   * prompt; `argument` appends it as one more argv element; `flag` puts
   * {@link ExternalAgentDefinition.promptArgs} in front of it first, which is
   * what a tool wanting `-i <prompt>` needs.
   */
  promptMode?: 'none' | 'argument' | 'flag';
  /**
   * For `flag` mode: the argv elements that precede the prompt.
   *
   * Appended only when there is a prompt, so a launch without one does not
   * leave a dangling flag on the command line.
   */
  promptArgs?: string[];
  /**
   * Which entry in the known-agent catalogue this came from, when it came from
   * one. Carries no authority — it is how the interface finds the tool's model
   * presets and summary again, and an unknown value simply has neither.
   */
  catalogueId?: string;
  /** Extra environment for the launched process, filtered before use. */
  env?: Record<string, string>;
}

/**
 * What an external tool is for.
 *
 * Not decoration: the kind decides which placeholders a definition's arguments
 * may use, and a merge tool's `{base}` is meaningless to a file manager.
 */
export type ExternalToolKind = 'diff' | 'merge' | 'editor' | 'terminal' | 'file-manager';

export const EXTERNAL_TOOL_KINDS: readonly ExternalToolKind[] = [
  'diff',
  'merge',
  'editor',
  'terminal',
  'file-manager'
];

/**
 * A program Multi-Git will hand files or a folder to.
 *
 * Same discipline as {@link ExternalAgentDefinition}: an executable is a name
 * or a path and never a command line, and arguments stay separate strings all
 * the way to spawn. Placeholders are substituted per element, so a path with
 * spaces stays one argument.
 */
export interface ExternalToolDefinition {
  id: string;
  kind: ExternalToolKind;
  label: string;
  /** Executable name or absolute path. Never a command line. */
  executable: string;
  /**
   * Argument template. Each element may contain placeholders — `{local}`,
   * `{remote}`, `{base}`, `{merged}`, `{path}`, `{line}`, `{cwd}` — which are
   * replaced within the element rather than split on.
   */
  args: string[];
  enabled: boolean;
  /** True when this definition came from detection rather than the user. */
  detected?: boolean;
}

/**
 * A command a bisect run may execute to decide good or bad for each step.
 *
 * Stored rather than accepted per request: the HTTP surface takes an id, so
 * nothing reachable over the loopback port can name a program to run.
 */
export interface BisectCommandDefinition {
  id: string;
  label: string;
  executable: string;
  args: string[];
  /**
   * Exit code meaning "skip this commit", which git itself defines as 125.
   * Configurable because not every test runner can avoid using it.
   */
  skipExitCode?: number;
}

/** Whether the opt-in Windows Explorer entries are currently installed. */
export interface ShellIntegrationState {
  contextMenuInstalled: boolean;
}

export interface LfsSettings {
  /**
   * Whether previewing a file may download its LFS object.
   *
   * Defaults to false. An LFS object is large by definition, and opening a
   * folder is not consent to pull a gigabyte over someone's connection.
   */
  autoDownloadPreviews?: boolean;
}

/** One window to reopen at the next launch. */
export interface WindowRecord {
  /** Path of the repository or worktree the window had open. */
  repoPath: string;
  bounds?: { x: number; y: number; width: number; height: number };
  maximized?: boolean;
}

export interface WindowState {
  windows: WindowRecord[];
}

/**
 * One entry in the agent launch history.
 *
 * The task typed at launch is kept with it unless `settings.keepAgentPrompts`
 * is off, because the Agents panel exists to answer "what did I send that one
 * to do". The command preview still never contains it.
 */
export interface AgentLaunchRecord {
  /**
   * Names this launch, so the page can ask for it to be stopped without ever
   * naming a process. Absent on records written before 5.4.
   */
  id?: string;
  /** ISO 8601. */
  at: string;
  agentId: string;
  agentLabel: string;
  worktreePath: string;
  /** Whether the launch itself succeeded. Not whether the agent did anything. */
  ok: boolean;
  /** The command as it would read in the Terminal Log, already redacted. */
  commandPreview: string;
  /** The model preset the launch used, when one was chosen. */
  modelId?: string;
  modelLabel?: string;
  /** What the launcher returned. Often a stub that has already exited. */
  pid?: number;
  error?: string;
  /** The task typed into the launch window, when one was and it is kept. */
  prompt?: string;
  /**
   * The process this launch turned out to be, found in the process table just
   * afterwards. The creation time is stored with the id because ids are
   * reused: the two together are what Stop checks before it ends anything.
   */
  tracked?: { pid: number; startedAt: number };
  /** ISO 8601. When the process was first seen to be gone, or was stopped. */
  endedAt?: string;
  /** True when it ended because Stop was pressed here. */
  stopped?: boolean;
}

export interface AppConfig {
  /**
   * Schema version of the file on disk. 0 is any file written before
   * versioning existed; see src/server/config/migrations.ts.
   */
  configVersion: number;
  recentRepos: string[];
  sshProfiles: SshProfile[];
  accountRules: AccountRule[];
  /**
   * Keyed by canonical repository identity, not by the path the user typed.
   * See src/server/config/repo-identity.ts.
   */
  repoSettings: Record<string, RepoSettings>;
  settings?: Partial<AppSettings>;
  /**
   * The account that unpinned repositories and external tools fall back to.
   *
   * The only input to the catch-all `Host <host>` entry in ~/.ssh/config.
   * Previously that entry was rewritten by whichever repository was open, so
   * "the default account" silently became whichever one was looked at last.
   * Set only by an explicit action.
   */
  defaultAccountProfileId?: string;
  /** Host to key path, the source of truth the ~/.ssh/config block is rendered from. */
  sshConfigHosts?: Record<string, string>;
  repoGroups?: RepoGroup[];
  externalAgents?: ExternalAgentDefinition[];
  windowState?: WindowState;
  /** Newest first, capped. See MAX_AGENT_LAUNCHES. */
  agentLaunches?: AgentLaunchRecord[];
  externalTools?: ExternalToolDefinition[];
  /**
   * Tool kinds whose definition the user has confirmed.
   *
   * Detection fills in definitions from what is on the machine, which is a
   * guess about both the program and its argument template. The first time a
   * kind is actually used the guess is shown and confirmed; this records that
   * it was, so it is asked once rather than every time.
   */
  toolsConfirmed?: Partial<Record<ExternalToolKind, boolean>>;
  bisectCommands?: BisectCommandDefinition[];
  shellIntegration?: ShellIntegrationState;
  lfs?: LfsSettings;
  /**
   * Sections written by a newer build than this one. Preserved untouched so a
   * downgrade does not discard them.
   */
  [unknownSection: string]: unknown;
}

export interface VaultStatus {
  hasVault: boolean;
  unlocked: boolean;
}

/** The payload GET /api/config returns. */
export interface ClientConfig {
  recentRepos: string[];
  sshProfiles: ClientSshProfile[];
  accountRules: AccountRule[];
  repoSettings: Record<string, RepoSettings>;
  vaultStatus: VaultStatus;
  /** Profile id, or empty when no default account has been chosen. */
  defaultAccountProfileId: string;
  settings: AppSettings;
  repoGroups: RepoGroup[];
  externalAgents: ExternalAgentDefinition[];
  agentLaunches: AgentLaunchRecord[];
  externalTools: ExternalToolDefinition[];
  toolsConfirmed: Partial<Record<ExternalToolKind, boolean>>;
  bisectCommands: BisectCommandDefinition[];
  shellIntegration: ShellIntegrationState;
  lfs: LfsSettings;
}
