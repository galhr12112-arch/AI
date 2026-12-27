import { describe, expect, it } from 'vitest';
import { clientSecret, revokeApple } from '../../supabase/functions/_shared/apple';
const dec = (s: string) => Buffer.from(s, 'base64url');
const setup = async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
  return { pair, keys: { teamId: 'TEAM', keyId: 'KEY', clientId: 'com.example.app', privateKey: pem } };
};
describe('Sign in with Apple revocation', () => {
  it('signs a client secret Apple can verify', async () => {
    const { pair, keys } = await setup(), [h, p, s] = (await clientSecret(keys, 1000)).split('.') as [string, string, string];
    expect(JSON.parse(dec(p).toString())).toEqual({ iss: 'TEAM', iat: 1000, exp: 1300, aud: 'https://appleid.apple.com', sub: 'com.example.app' });
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, dec(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
  });
  it('exchanges the code and revokes the refresh token', async () => {
    const { keys } = await setup(), calls: [string, URLSearchParams][] = [];
    const http = (async (u: string, i: RequestInit) => { calls.push([u, i.body as URLSearchParams]); return Response.json({ refresh_token: 'r1' }); }) as unknown as typeof fetch;
    expect(await revokeApple('c1', keys, http)).toBe(true);
    expect(calls.map((c) => c[0].split('/').pop())).toEqual(['token', 'revoke']);
    expect(calls[0]![1].get('code')).toBe('c1'); expect(calls[1]![1].get('token')).toBe('r1');
  });
  it('reports a rejected code instead of claiming success', async () => {
    expect(await revokeApple('bad', (await setup()).keys, (async () => new Response('{}', { status: 400 })) as typeof fetch)).toBe(false);
  });
});
