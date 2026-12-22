import { notice } from '../../notice.svelte';
import { errorText } from '../../profile/file';
import type { ProfileDraft } from '../../profile/profile.svelte';
import { editProfile } from '../../profile/switch';

/** Changes the machine profile in use; a value that does not fit is not taken, and a notice says so. */
export function edit(change: (p: ProfileDraft) => void): boolean {
  try {
    return editProfile(change);
  } catch (e) {
    notice.show(errorText(e), null, 'warn');
    return false;
  }
}
