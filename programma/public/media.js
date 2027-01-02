/** Φωτογραφία σε JPEG, όσο μεγάλη χρειάζεται για να διαβάζονται τα γράμματα. Δέχεται και HEIC στο iPhone. */
export async function toJpeg(file, max = 2576) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.86, 0.76, 0.66, 0.5]) {
      const out = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
      if (out && out.size < (q > 0.5 ? 1_900_000 : 2_900_000)) return out; // μικρό αρχείο, γιατί το δωρεάν Cloudflare δίνει λίγο χρόνο επεξεργασίας
    }
    throw new Error('big');
  } finally { URL.revokeObjectURL(url); }
}

const RATE = 16000;
function wav(samples) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}

/** Ξεκινά να γράφει. Το stop() δίνει WAV 16 kHz ή null αν δεν ακούστηκε τίποτα. */
export async function record(onLevel, onLost) {
  const ctx = new AudioContext(); // πριν από κάθε await, αλλιώς το iPhone το κρατά σιωπηλό
  const wake = ctx.resume();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    await wake;
    await ctx.audioWorklet.addModule('/pcm.js');
  } catch (e) { stream?.getTracks().forEach((t) => t.stop()); ctx.close(); throw e; }
  const node = new AudioWorkletNode(ctx, 'pcm', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
  const chunks = [];
  let peak = 0, count = 0, check = 0;
  node.port.onmessage = ({ data }) => {
    chunks.push(data);
    count += data.length;
    let sum = 0;
    for (const x of data) sum += x * x;
    const level = Math.sqrt(sum / data.length);
    peak = Math.max(peak, level);
    onLevel(level);
  };
  ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
  // Κλήση, Siri ή κλείδωμα σταματούν τον ήχο χωρίς να το λένε. Αν δεν ξαναρχίσει μέσα σε ένα δευτερόλεπτο, στέλνει ό,τι πρόλαβε.
  const paused = () => {
    clearTimeout(check);
    if (ctx.state === 'running' && !stream.getTracks().some((t) => t.muted)) return;
    ctx.resume().catch(() => {});
    check = setTimeout(() => { if (ctx.state !== 'running' || stream.getTracks().some((t) => t.muted)) onLost(); }, 1000);
  };
  ctx.onstatechange = paused;
  stream.getTracks().forEach((t) => { t.onmute = paused; t.onunmute = paused; });
  const end = () => { clearTimeout(check); ctx.onstatechange = null; node.port.onmessage = null; stream.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); }); ctx.close(); };
  stream.getTracks().forEach((t) => { t.onended = onLost; });
  return {
    cancel: end,
    seconds: () => count / ctx.sampleRate,
    async stop() {
      const rate = ctx.sampleRate;
      end();
      const n = chunks.reduce((a, c) => a + c.length, 0);
      if (n < rate * 0.4 || peak < 0.004) return null;
      const off = new OfflineAudioContext(1, Math.ceil((n / rate) * RATE), RATE);
      const buf = off.createBuffer(1, n, rate), ch = buf.getChannelData(0);
      let at = 0;
      for (const c of chunks) { ch.set(c, at); at += c.length; }
      const src = off.createBufferSource();
      src.buffer = buf;
      src.connect(off.destination);
      src.start();
      return wav((await off.startRendering()).getChannelData(0));
    },
  };
}
