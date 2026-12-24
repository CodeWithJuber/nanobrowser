// The page Chrome opens after Nanobrowser is removed: a short Google Form, in English for every language, asking why.
// Its address carries nothing about the user. Only for a user who shares usage counts, which are off by default; for
// anyone else removing the extension opens nothing.
import { settingsStorage } from '@src/store';

export const UNINSTALL_FORM =
  'https://docs.google.com/forms/d/e/1FAIpQLSfWb8EUQ3Z0ey7nJ0ekbwuNPtBq_88M_2eZ4IxUQ8JiyyQhXA/viewform';

/** Sets the page at worker start and as the settings change. Chrome keeps the last one set, so off clears it. */
export function keepUninstallPage(): void {
  const apply = () => {
    const settings = settingsStorage.getSnapshot();
    // Not read yet: the listener runs once it is.
    if (!settings) return;
    void chrome.runtime
      .setUninstallURL(settings.analyticsStats ? UNINSTALL_FORM : '')
      .catch(error => console.error('[uninstall] page not set', error));
  };
  settingsStorage.subscribe(apply);
  apply();
}
