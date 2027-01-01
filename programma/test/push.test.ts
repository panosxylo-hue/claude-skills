import { expect, it } from 'vitest';
import { encrypt } from '../src/push';
// Το παράδειγμα του RFC 8291, Παράρτημα Α
it('κρυπτογραφεί όπως το RFC 8291', async () => {
  const u = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', d = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const x = Buffer.from(u(pub).slice(1, 33)).toString('base64url'), y = Buffer.from(u(pub).slice(33)).toString('base64url');
  const ec = { name: 'ECDH', namedCurve: 'P-256' };
  const keys = { publicKey: await crypto.subtle.importKey('raw', u(pub), ec, true, []), privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d }, ec, true, ['deriveBits']) };
  const out = await encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: u('DGv6ra1nlYgDCS1FRnbzlw'), keys });
  expect(Buffer.from(out).toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
