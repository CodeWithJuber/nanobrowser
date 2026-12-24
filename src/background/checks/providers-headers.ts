// Settings → Providers: custom headers on a provider at the user's own address. A header is stored only once it is
// added, its value is never shown again, it goes with the requests to the server, and removing it stops that. A header
// the browser would drop without a word is refused. The fake model refuses the key `wrong-key`, so a header that sends
// it shows on the wire without a key being saved.
import { defineCheck } from './registry';
import { sleep, waitForLoad } from './helpers';
import { FIXTURE_PROVIDER } from './panel-chat';

const options = (op: string, extra: Record<string, unknown> = {}) =>
  chrome.runtime.sendMessage({ nbTest: 'options', op, ...extra }) as Promise<{ ok: boolean }>;
const stored = async () =>
  ((await chrome.storage.local.get('nb.headers'))['nb.headers'] as Record<string, unknown> | undefined)?.[
    FIXTURE_PROVIDER.id
  ];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

defineCheck({
  name: 'providers-headers',
  title: 'Custom headers on a provider',
  description:
    'Adds a header to a provider at a local address and checks that its value is hidden, that it is stored and sent, that one of the same name replaces it, that a header the browser keeps to itself is refused, and that removing it, or the provider, deletes it.',
  async run() {
    await chrome.storage.local.set({ 'nb.providers': [{ ...FIXTURE_PROVIDER, models: [] }] });
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('/options.html#providers'), active: true });
    try {
      await waitForLoad(tab.id!);
      await sleep(600);
      const body = async () => ((await options('read')) as unknown as { body: string }).body;
      const until = async (test: () => Promise<boolean>) => {
        for (const end = Date.now() + 5000; Date.now() < end; await sleep(100)) if (await test()) return true;
        return false;
      };
      const type = async (name: string, value: string) => {
        await options('fill', { label: 'Header name', text: name });
        await options('fill', { label: 'Header value', text: value });
        await sleep(200);
      };
      const add = async (name: string, value: string) => {
        await type(name, value);
        await options('click', { label: 'Add header' });
        await sleep(200);
      };
      const report: Record<string, unknown> = {};

      await type('Authorization', 'Bearer wrong-key');
      const field = (await options('field', { label: 'Header value' })) as unknown as { type: string };
      report.hiddenAsTyped = field.type === 'password';
      report.draftNotStored = (await stored()) === undefined;
      await options('click', { label: 'Add header' });
      report.sent = await until(async () => (await body()).includes('did not accept this key'));
      report.stored = same(await stored(), { Authorization: 'Bearer wrong-key' });
      report.hiddenOnceSaved = !(await body()).includes('wrong-key');

      await add('authorization', 'Bearer good-key');
      report.replaced = same(await stored(), { authorization: 'Bearer good-key' });
      report.listed = await until(async () => (await body()).includes('models listed'));
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });

      await add('Cookie', 'a=b');
      report.forbiddenRefused = (await body()).includes('does not let an extension send this header');
      await add('Not a name', 'a');
      report.invalidRefused = (await body()).includes('characters a header cannot have');
      report.refusedNotStored = same(await stored(), { authorization: 'Bearer good-key' });

      await options('click', { label: 'Remove authorization' });
      await sleep(200);
      report.removed = same(await stored(), {});
      await add('X-Gate', 'g');
      await options('click', { label: 'Remove provider' });
      await sleep(200);
      report.goneWithProvider = (await stored()) === undefined;

      if (Object.values(report).includes(false)) throw new Error(`providers-headers: ${JSON.stringify(report)}`);
      return { ...report, image };
    } finally {
      await chrome.tabs.remove(tab.id!).catch(() => undefined);
      await chrome.storage.local.remove(['nb.providers', 'nb.keys', 'nb.headers']);
    }
  },
});
