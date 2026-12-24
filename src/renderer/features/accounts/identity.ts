// Account identity: the commit author that goes with an SSH profile.
//
// Authentication and authorship are separate in Git and stay separate here.
// The SSH key decides which remote account is used; user.name and user.email
// decide what is written into a commit. A profile can carry both, and this is
// where the second half is applied and checked.
import * as api from '../../api/endpoints';
import { errorMessage, isStale } from '../../api/client';
import { activeProfile, getState, ruleProfileFor, update } from '../../state/store';
import { confirmDialog } from '../../ui/dialogs';
import { showToast } from '../../ui/toast';
import { logToTerminal } from '../../ui/log';
import type { ClientSshProfile } from '../../../shared/config-types';

export interface Identity {
  name: string;
  email: string;
}

/** The identity a profile implies, or null when it carries no email. */
export function profileIdentity(profile: ClientSshProfile | null): Identity | null {
  if (!profile?.userEmail) {
    return null;
  }

  // The label is a reasonable author name when none was given explicitly.
  return { name: profile.userName || profile.label, email: profile.userEmail };
}

export async function refreshIdentity(): Promise<void> {
  if (!getState().activeRepo) {
    update({ identity: null });
    return;
  }

  try {
    update({ identity: await api.getIdentity() });
  } catch (error) {
    if (!isStale(error)) {
      logToTerminal(`Failed to read git identity: ${errorMessage(error)}`, 'error');
    }
  }
}

/** Writes the profile's identity into the repository's local git config. */
export async function applyProfileIdentity(
  profile: ClientSshProfile | null,
  options: { silent?: boolean } = {}
): Promise<boolean> {
  const identity = profileIdentity(profile);
  if (!identity || !getState().activeRepo) {
    return false;
  }

  try {
    await api.setIdentity(identity.name, identity.email);

    if (!options.silent) {
      showToast(`Commit identity set to ${identity.name} <${identity.email}>.`, 'success');
    }
    logToTerminal(
      `git config user.name "${identity.name}" && git config user.email "${identity.email}"`,
      'cmd'
    );

    await refreshIdentity();
    return true;
  } catch (error) {
    if (!isStale(error)) {
      showToast(errorMessage(error, 'Failed to apply account identity.'), 'error');
      logToTerminal(`Failed to apply account identity: ${errorMessage(error)}`, 'error');
    }
    return false;
  }
}

/**
 * After a manual account switch, offers to align the repository's author.
 *
 * Only asks when the two actually differ, so switching between profiles that
 * share an identity is silent.
 */
export async function maybeOfferIdentity(profile: ClientSshProfile | null): Promise<void> {
  const identity = profileIdentity(profile);
  const { activeRepo, identity: current } = getState();

  if (!identity || !activeRepo) {
    return;
  }
  if (current && current.email === identity.email && current.name === identity.name) {
    return;
  }

  const { confirmed } = await confirmDialog(
    `Also set this repository's commit identity to ${identity.name} <${identity.email}>?`,
    { title: 'Apply account identity', confirmLabel: 'Set Identity' }
  );

  if (confirmed) {
    await applyProfileIdentity(profile);
  }
}

// A commit and a push ask different questions: who wrote this, and which
// account is about to sign in. One function used to answer both with the first
// difference it found, and that was the author. So a push with the wrong
// account raised no warning whenever the commit email differed as well, which
// is what "Keep the current commit identity" leaves behind.
//
// Each returns null when everything lines up, and each is a warning, never a
// block: the user may genuinely mean it.

interface IdentityMismatch {
  profile: ClientSshProfile | null;
  expected: Identity;
  actual: Identity;
}

interface AccountMismatch {
  profile: ClientSshProfile | null;
  ruleProfile: ClientSshProfile;
}

/** Detects committing with an author the active account does not use. */
export function getIdentityMismatch(): IdentityMismatch | null {
  const profile = activeProfile();
  const expected = profileIdentity(profile);
  const current = getState().identity;

  if (!expected || !current?.email || current.email === expected.email) {
    return null;
  }

  return { profile, expected, actual: { name: current.name, email: current.email } };
}

/** Detects pushing with an account that contradicts an auto-select rule. */
export function getAccountMismatch(): AccountMismatch | null {
  const { activeProfileId, origin } = getState();
  const ruleProfile = ruleProfileFor(origin?.remoteUrl ?? null);

  if (!ruleProfile || ruleProfile.id === activeProfileId) {
    return null;
  }

  return { profile: activeProfile(), ruleProfile };
}
