export interface AppleKeys { teamId: string; keyId: string; clientId: string; privateKey: string }
const b64 = (x: string | ArrayBuffer) => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function clientSecret(k: AppleKeys, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const der = Uint8Array.from(atob(k.privateKey.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = `${b64(JSON.stringify({ alg: 'ES256', kid: k.keyId }))}.${b64(JSON.stringify({ iss: k.teamId, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: k.clientId }))}`;
  return `${body}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)))}`;
}

/** Ends Apple's link to the app, which Apple expects when an account made with Sign in with Apple is deleted. */
export async function revokeApple(code: string, k: AppleKeys, http: typeof fetch = fetch): Promise<boolean> {
  const auth = { client_id: k.clientId, client_secret: await clientSecret(k) };
  const post = (path: string, body: Record<string, string>) => http(`https://appleid.apple.com/auth/${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const r = await post('token', { ...auth, code, grant_type: 'authorization_code' });
  if (!r.ok) return false;
  const { refresh_token } = await r.json();
  return !!refresh_token && (await post('revoke', { ...auth, token: refresh_token, token_type_hint: 'refresh_token' })).ok;
}
