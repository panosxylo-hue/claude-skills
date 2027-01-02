import { describe, expect, it } from 'vitest';
import { serve } from '../src/static';
import { files } from '../src/files.js';
const get = (path: string, headers = {}, method = 'GET') => serve(new Request('https://p.example' + path, { headers, method }));

describe('αρχεία της σελίδας', () => {
  it('σελίδα, εικόνες και γραμματοσειρές βγαίνουν σωστά', async () => {
    expect(await get('/').text()).toContain('<!doctype html>');
    expect(get('/index.html').headers.get('content-type')).toContain('text/html');
    const png = new Uint8Array(await get('/icons/icon-180.png').arrayBuffer());
    expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(png.length).toBe(atob(files['/icons/icon-180.png']!.base64!).length);
    expect(get('/fonts/commissioner-greek-wght-normal.woff2').headers.get('content-type')).toBe('font/woff2');
  });
  it('ίδιο αρχείο: 304', () => {
    const tag = get('/app.js').headers.get('etag')!;
    expect(get('/app.js', { 'if-none-match': 'W/' + tag }).status).toBe(304);
    expect(get('/app.js', { 'if-none-match': '"άλλο"'.replace('άλλο', 'x') }).status).toBe(200);
  });
  it('ό,τι δεν υπάρχει δεν βγαίνει', () => {
    for (const p of ['/src/index.ts', '/constructor', '/__proto__', '/.dev.vars', '/app.js/']) expect(() => get(p), p).toThrow('Δεν υπάρχει');
    expect(() => get('/', {}, 'POST')).toThrow();
  });
});
