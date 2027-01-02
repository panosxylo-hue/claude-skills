import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { Problem, type Env, type Role } from './types';

let keys: { domain: string; get: JWTVerifyGetKey } | null = null;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function roleOf(email: string, env: Env): Role | null {
  if (!email) return null;
  if (env.OWNER_EMAIL && same(email, env.OWNER_EMAIL)) return 'owner';
  return (env.MEMBER_EMAILS ?? '').split(',').some((m) => m.trim() && same(email, m)) ? 'member' : null;
}

/**
 * Το Cloudflare Access ζητά τον κωδικό στο email. Εδώ ελέγχεται ξανά η υπογραφή του,
 * ώστε το site να μένει κλειστό ακόμη κι αν κάποιος απενεργοποιήσει το Access κατά λάθος.
 */
export async function whoIs(request: Request, env: Env, getKey?: JWTVerifyGetKey): Promise<Role> {
  const host = new URL(request.url).hostname;
  if (env.DEV_EMAIL && (host === 'localhost' || host === '127.0.0.1')) {
    const role = roleOf(env.DEV_EMAIL, env);
    if (role) return role;
  }
  if (!env.TEAM_DOMAIN || !env.ACCESS_AUD || !env.OWNER_EMAIL) throw new Problem(503, 'Το site δεν έχει ρυθμιστεί ακόμη.');
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw new Problem(401, 'Χρειάζεται είσοδος.');
  if (!getKey) {
    if (keys?.domain !== env.TEAM_DOMAIN) keys = { domain: env.TEAM_DOMAIN, get: createRemoteJWKSet(new URL(`https://${env.TEAM_DOMAIN}/cdn-cgi/access/certs`)) };
    getKey = keys.get;
  }
  let email = '';
  try {
    const { payload } = await jwtVerify(token, getKey, { issuer: `https://${env.TEAM_DOMAIN}`, audience: env.ACCESS_AUD, algorithms: ['RS256'] });
    email = typeof payload.email === 'string' ? payload.email : '';
  } catch {
    throw new Problem(401, 'Η είσοδος έληξε. Άνοιξε ξανά το site.');
  }
  const role = roleOf(email, env);
  if (!role) throw new Problem(403, 'Αυτό το email δεν έχει πρόσβαση.');
  return role;
}
