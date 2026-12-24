// Telemetry is off until the user turns it on: the start-up step on a new install and after an update from a release
// that had it on by default, and the page Chrome opens when the extension is removed.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** A fresh worker over this storage: chrome is read as the modules load. */
async function worker(data: Record<string, unknown>) {
  vi.resetModules();
  const setUninstallURL = vi.fn(async (_url: string) => undefined);
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({ version: '0.3.0' }), setUninstallURL },
    storage: {
      local: {
        get: vi.fn(async (keys: string[] | string | null) => {
          const list = keys === null ? Object.keys(data) : [keys].flat();
          return structuredClone(Object.fromEntries(list.filter(k => k in data).map(k => [k, data[k]])));
        }),
        set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, structuredClone(items))),
        remove: vi.fn(async (keys: string[] | string) => [keys].flat().forEach(k => delete data[k])),
        onChanged: { addListener: () => undefined },
      },
    },
  });
  const analytics = await import('../analytics');
  const { settingsStorage } = await import('@src/store');
  const { UNINSTALL_FORM, keepUninstallPage } = await import('../uninstall');
  const switches = async () => {
    const { analyticsPing, analyticsStats } = await settingsStorage.get();
    return [analyticsPing, analyticsStats];
  };
  return { analytics, settingsStorage, switches, setUninstallURL, UNINSTALL_FORM, keepUninstallPage };
}

afterEach(() => vi.unstubAllGlobals());

describe('telemetry', () => {
  it('is off on a new install, and counts nothing', async () => {
    const data: Record<string, unknown> = {};
    const { analytics, switches } = await worker(data);
    await analytics.recordInstall();
    await analytics.count('runs.started');
    expect(await switches()).toEqual([false, false]);
    expect(data).not.toHaveProperty('nb.analytics.counts');
  });

  it('goes off once after an update from a release that had it on, with what it had counted', async () => {
    const data: Record<string, unknown> = {
      'nb.settings': { turnCap: 7, analyticsPing: true, analyticsStats: true },
      'nb.analytics': { installWeek: '2026-W41', lastPing: '2026-10-13' },
      'nb.analytics.counts': { '2026-10-13': { 'runs.started': 2 } },
      'nb.analytics.queue': [{ body: {}, tries: 0 }],
    };
    const first = await worker(data);
    expect(await first.analytics.analyticsReady()).toBe(true);
    expect(await first.switches()).toEqual([false, false]);
    expect(data['nb.settings']).toMatchObject({ turnCap: 7 });
    expect(data['nb.analytics']).toEqual({ installWeek: '2026-W41', lastPing: '2026-10-13', optIn: true });
    expect(data).not.toHaveProperty('nb.analytics.counts');
    expect(data).not.toHaveProperty('nb.analytics.queue');

    // Turned on by the user, it stays on at the next start.
    await first.settingsStorage.set(s => ({ ...s, analyticsPing: true }));
    const second = await worker(data);
    await second.analytics.analyticsReady();
    expect(await second.switches()).toEqual([true, false]);
  });

  it('keeps a switch the user turned on through Delete everything', async () => {
    const data: Record<string, unknown> = {};
    const first = await worker(data);
    await first.analytics.analyticsReady();
    await first.settingsStorage.set(s => ({ ...s, analyticsStats: true }));
    await first.analytics.deleteKeepingChoices(async () => void delete data['nb.settings']);
    const second = await worker(data);
    await second.analytics.analyticsReady();
    expect(await second.switches()).toEqual([false, true]);
  });

  it('opens the uninstall form only while usage counts are on', async () => {
    const { settingsStorage, setUninstallURL, UNINSTALL_FORM, keepUninstallPage } = await worker({});
    keepUninstallPage();
    await vi.waitFor(() => expect(setUninstallURL).toHaveBeenLastCalledWith(''));
    await settingsStorage.set(s => ({ ...s, analyticsStats: true }));
    expect(setUninstallURL).toHaveBeenLastCalledWith(UNINSTALL_FORM);
    await settingsStorage.set(s => ({ ...s, analyticsStats: false }));
    expect(setUninstallURL).toHaveBeenLastCalledWith('');
  });
});
