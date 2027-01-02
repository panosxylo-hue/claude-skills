// Η φωτογραφία ή η ηχογράφηση που δεν έχει φτάσει ακόμη. Μένει στο κινητό μέχρι να απαντήσει το site, ακόμη κι αν κλείσει η εφαρμογή.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('programma', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('unsent');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function run(mode, fn) {
  try {
    const db = await open();
    try {
      return await new Promise((ok, no) => {
        const t = db.transaction('unsent', mode), q = fn(t.objectStore('unsent'));
        t.oncomplete = () => ok(q.result);
        t.onabort = t.onerror = () => no(t.error);
      });
    } finally { db.close(); }
  } catch (e) { console.warn('unsent', e); return null; } // ιδιωτική περιήγηση ή γεμάτο κινητό: συνεχίζει χωρίς αντίγραφο
}
export const unsent = {
  async keep(kind, { id, blob }) { const data = await blob.arrayBuffer(); return run('readwrite', (s) => s.put({ kind, id, data, type: blob.type, at: Date.now() }, 'last')); },
  /** Διώχνει μόνο αυτό το id, ώστε μια παλιά απάντηση να μη σβήσει κάτι νεότερο. */
  async drop(id) { const x = await run('readonly', (s) => s.get('last')); if (x?.id === id) await run('readwrite', (s) => s.delete('last')); },
  async last() { const x = await run('readonly', (s) => s.get('last')); return x && { kind: x.kind, id: x.id, at: x.at, blob: new Blob([x.data], { type: x.type }) }; },
};
