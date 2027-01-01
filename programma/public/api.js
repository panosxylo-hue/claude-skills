export class ApiError extends Error {
  constructor(message, o = {}) { super(message); Object.assign(this, o); }
}
export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** body: αντικείμενο (γίνεται JSON) ή Blob (φωτογραφία, ήχος). */
export async function api(method, path, body) {
  const blob = body instanceof Blob;
  let r;
  try {
    r = await fetch('/api' + path, {
      method, redirect: 'manual', cache: 'no-store',
      headers: { 'x-programma': '1', ...(body ? { 'content-type': blob ? body.type : 'application/json' } : {}) },
      body: body ? (blob ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError('Δεν υπάρχει σύνδεση. Δοκίμασε ξανά μόλις έχεις σήμα.', { offline: true });
  }
  // Όταν λήξει η είσοδος, το Cloudflare στέλνει στη σελίδα με τον κωδικό.
  if (r.type === 'opaqueredirect' || r.status === 401) throw new ApiError('Η είσοδος έληξε. Μπες ξανά με τον κωδικό στο email.', { login: true });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) throw new ApiError(data?.error || 'Κάτι πήγε στραβά. Δοκίμασε ξανά.', { status: r.status, entry: data?.entry });
  return data;
}
