// @vitest-environment node
import { createHash } from 'node:crypto';
import config from '@plone/registry';
import { jwt } from '../test-utils';
import applyServerConfig from './server';

// The session marker of the page: Aurora's root loader merges the data of
// every `rootLoaderData` utility into its own, and a utility that throws
// breaks the page.
describe('the session marker', () => {
  const returned = applyServerConfig(config);
  const { method } = config.getUtility({
    name: 'glossarySession',
    type: 'rootLoaderData',
  });
  const client = (token?: string) => ({
    config: { apiPath: 'http://b/plone', token },
  });

  it('is registered by the configuration of the server, which is returned', () => {
    expect(returned).toBe(config);
    expect(method).toEqual(expect.any(Function));
  });

  it("is the user id of the request's token", async () => {
    await expect(
      method({ cli: client(jwt({ sub: 'admin', exp: 1 })) }),
    ).resolves.toEqual({ status: 200, data: { glossarySession: 'admin' } });
  });

  it('is null without a token', async () => {
    await expect(method({ cli: client() })).resolves.toEqual({
      status: 200,
      data: { glossarySession: null },
    });
  });

  it('is a digest of a token without a user id, never the token', async () => {
    await expect(method({ cli: client('not-a-token') })).resolves.toEqual({
      status: 200,
      data: {
        glossarySession: createHash('sha256')
          .update('not-a-token')
          .digest('hex'),
      },
    });
  });

  it('is null, and does not throw, without a client', async () => {
    for (const args of [{}, { cli: null }, { cli: {} }, undefined]) {
      await expect(method(args)).resolves.toEqual({
        status: 200,
        data: { glossarySession: null },
      });
    }
  });
});
