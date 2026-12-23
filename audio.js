/* audio.js - every sound is synthesised with the Web Audio API, so no audio files are needed.
 *
 *   Voice blips   short Undertale-style beeps while characters "speak" (pitch/wave per speaker in story.js)
 *   Ambient       soft generative music that fades in for a minute or so, then goes quiet for a while
 *   Boss music    a chiptune loop, played during chapters marked `boss: true`
 *   Effects       move / capture / check clicks and a checkmate fanfare
 *
 * Want real recordings instead? Put the files in assets/ and list them in story.js:
 *   audio: { boss: 'boss.mp3', ambient: ['calm1.mp3', 'calm2.mp3'], checkmate: 'win.mp3' }
 * Anything listed and found replaces the synth version; anything missing keeps the synth.
 *
 * Browsers only allow audio after a click, so main.js calls Sound.unlock() from the title screen.
 */
const Sound = (() => {
  const KEY = 'chess-story-mode-settings';
  const defaults = { master: 0.8, music: 0.6, voice: 0.7, sfx: 0.8, ambient: true };
  let settings = { ...defaults };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* private mode etc. */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } };

  let ctx = null, noiseBuf = null;
  const bus = {};
  let assetPath = 'assets/';
  let fileCfg = {};
  const found = { boss: null, checkmate: null, ambient: [] };
  let bossHandle = null, ambientHandle = null, ambientTimer = null;

  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const rand = (a, b) => a + Math.random() * (b - a);

  // ------------------------------------------------------------ setup / volumes
  function configure(opts = {}) {
    if (opts.assetPath) assetPath = opts.assetPath;
    fileCfg = opts.files || {};
  }

  function applyVolumes() {
    if (!ctx) return;
    const t = ctx.currentTime, v = x => x * x; // squared = feels linear to the ear
    bus.master.gain.setTargetAtTime(v(settings.master), t, 0.03);
    bus.music.gain.setTargetAtTime(v(settings.music), t, 0.03);
    bus.voice.gain.setTargetAtTime(v(settings.voice), t, 0.03);
    bus.sfx.gain.setTargetAtTime(v(settings.sfx), t, 0.03);
  }

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      bus.master = ctx.createGain();
      bus.master.connect(ctx.destination);
      for (const k of ['music', 'voice', 'sfx']) { bus[k] = ctx.createGain(); bus[k].connect(bus.master); }
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      ctx.onstatechange = () => { if (ctx.state === 'suspended' || ctx.state === 'interrupted') resume(); };
      applyVolumes();
      probeFiles();
      scheduleAmbient(9000);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  /** Wake the audio up again (phones and browsers suspend it when the tab sleeps or after a long idle). Safe to call any time. */
  function resume() {
    if (ctx && ctx.state !== 'running') { try { ctx.resume().catch(() => {}); } catch (e) { /* ignore */ } }
  }

  function set(key, value) {
    settings[key] = value;
    save();
    applyVolumes();
    if (key === 'ambient' && !value) stopAmbient(1.5);
  }

  // ------------------------------------------------------------ building blocks
  let live = 0; // sounds currently playing: if something ever piles up, new little blips are skipped instead of choking everything
  function tone({ freq, to, type = 'sine', t0 = 0, dur = 0.15, vol = 0.2, dest = 'sfx', lp }) {
    if (!ctx) return;
    if (ctx.state !== 'running') resume();
    if (live > 60 && dest === 'voice') return;
    const t = ctx.currentTime + t0;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = g;
    o.connect(g);
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; g.connect(f); out = f; }
    out.connect(typeof dest === 'string' ? bus[dest] : dest);
    o.start(t);
    o.stop(t + dur + 0.03);
    live++;
    o.onended = () => { live--; try { out.disconnect(); } catch (e) { /* ignore */ } };
  }

  function noise({ t0 = 0, dur = 0.05, vol = 0.2, freq = 2000, q = 1, type = 'bandpass', dest = 'sfx' }) {
    if (!ctx) return;
    const t = ctx.currentTime + t0;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(typeof dest === 'string' ? bus[dest] : dest);
    s.start(t);
    s.stop(t + dur + 0.03);
    s.onended = () => { try { g.disconnect(); } catch (e) { /* ignore */ } };
  }

  // ------------------------------------------------------------ voice blips
  /** One "speech" beep. voice = { pitch: Hz, wave: 'square'|'triangle'|'sawtooth'|'sine', vol } */
  function blip(voice = {}) {
    if (!ctx || settings.voice <= 0) return;
    const pitch = (voice.pitch || 200) * rand(0.93, 1.07);
    tone({ freq: pitch, type: voice.wave || 'square', dur: 0.075, vol: 0.2 * (voice.vol || 1), dest: 'voice' });
  }

  // ------------------------------------------------------------ effects
  const SFX = {
    move() {
      noise({ dur: 0.05, freq: 1800, vol: 0.28 });
      tone({ freq: 220, to: 120, dur: 0.07, vol: 0.14 });
    },
    capture() {
      noise({ dur: 0.1, freq: 900, vol: 0.4 });
      tone({ freq: 160, to: 55, dur: 0.16, vol: 0.32 });
    },
    check() {
      tone({ freq: 880, type: 'triangle', dur: 0.12, vol: 0.2 });
      tone({ freq: 1318, type: 'triangle', t0: 0.1, dur: 0.25, vol: 0.2 });
    },
    win() { // checkmate fanfare
      [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, type: 'square', t0: i * 0.11, dur: 0.12, vol: 0.16 }));
      [523, 659, 784, 1047, 1319].forEach(f => tone({ freq: f, type: 'triangle', t0: 0.46, dur: 1.1, vol: 0.14 }));
      noise({ t0: 0.46, dur: 0.9, freq: 6000, type: 'highpass', vol: 0.1 });
      for (let i = 0; i < 9; i++) tone({ freq: rand(1800, 3600), t0: 0.5 + i * 0.1, dur: 0.22, vol: 0.07 });
    },
    lose() { // sad trombone
      [[392, 0], [370, 0.28], [349, 0.56]].forEach(([f, t]) => tone({ freq: f, to: f * 0.985, type: 'sawtooth', t0: t, dur: 0.27, vol: 0.12, lp: 900 }));
      tone({ freq: 330, to: 262, type: 'sawtooth', t0: 0.84, dur: 1.0, vol: 0.13, lp: 800 });
    },
    brilliant() { // sparkly rising arpeggio
      [659, 784, 988, 1319, 1568, 1976].forEach((f, i) => tone({ freq: f, type: 'triangle', t0: i * 0.07, dur: 0.4, vol: 0.13 }));
      for (let i = 0; i < 6; i++) tone({ freq: rand(2400, 4200), t0: 0.2 + i * 0.07, dur: 0.18, vol: 0.05 });
    },
    proj() { // quick whoosh + blip
      noise({ dur: 0.25, freq: 2500, q: 0.6, vol: 0.22 });
      tone({ freq: 500, to: 1500, type: 'sine', dur: 0.18, vol: 0.14 });
    },
    freeze() { // icy crackle
      tone({ freq: 1800, to: 300, type: 'triangle', dur: 0.5, vol: 0.14 });
      for (let i = 0; i < 7; i++) noise({ t0: i * 0.05, dur: 0.04, freq: rand(4000, 9000), type: 'highpass', vol: 0.12 });
    },
    task() {
      tone({ freq: 784, type: 'square', dur: 0.09, vol: 0.1 });
      tone({ freq: 1175, type: 'square', t0: 0.09, dur: 0.18, vol: 0.1 });
    },
    draw() {
      tone({ freq: 523, type: 'triangle', dur: 0.2, vol: 0.18 });
      tone({ freq: 392, type: 'triangle', t0: 0.22, dur: 0.4, vol: 0.18 });
    },
  };

  function sfx(name) {
    if (!ctx || !SFX[name]) return;
    if (name === 'win' && found.checkmate) { playFile(found.checkmate, { bus: 'sfx' }); return; }
    SFX[name]();
  }

  // ------------------------------------------------------------ optional audio files
  function probe(src) {
    return new Promise(resolve => {
      const a = new Audio();
      a.preload = 'metadata';
      a.onloadedmetadata = () => resolve(true);
      a.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 4000);
      a.src = assetPath + src;
    });
  }
  async function probeFiles() {
    if (fileCfg.boss && await probe(fileCfg.boss)) found.boss = fileCfg.boss;
    if (fileCfg.checkmate && await probe(fileCfg.checkmate)) found.checkmate = fileCfg.checkmate;
    for (const f of fileCfg.ambient || []) if (await probe(f)) found.ambient.push(f);
  }

  /** Plays a file through a bus with fade in/out. Returns { stop(fadeSeconds) }. */
  function playFile(src, { bus: dest = 'music', loop = false, fade = 1.5, vol = 1 } = {}) {
    const a = new Audio(assetPath + src);
    a.loop = loop;
    const node = ctx.createMediaElementSource(a), g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + fade);
    node.connect(g); g.connect(bus[dest]);
    a.play().catch(() => {});
    return {
      stop(f = 1) {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
        g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + f);
        setTimeout(() => { a.pause(); node.disconnect(); }, f * 1000 + 100);
      },
    };
  }

  // ------------------------------------------------------------ ambient (comes and goes)
  function synthAmbient(len) {
    const t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.linearRampToValueAtTime(1, t0 + 5);
    out.connect(bus.music);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 650; lp.connect(out);
    const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07; lfoGain.gain.value = 280;
    lfo.connect(lfoGain); lfoGain.connect(lp.frequency); lfo.start(t0);

    const oscs = [lfo];
    for (const m of [45, 52, 57, 64]) { // A minor-ish drone
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = mtof(m) * (1 + rand(-0.003, 0.003));
      g.gain.value = 0.05;
      o.connect(g); g.connect(lp); o.start(t0); oscs.push(o);
    }

    const delay = ctx.createDelay(1), fb = ctx.createGain();
    delay.delayTime.value = 0.43; fb.gain.value = 0.4;
    delay.connect(fb); fb.connect(delay); delay.connect(out);

    let alive = true, pluckTimer = null;
    const PENT = [57, 60, 62, 64, 67, 69, 72, 74];
    const pluck = () => {
      if (!alive) return;
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = mtof(PENT[Math.floor(Math.random() * PENT.length)]);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      o.connect(g); g.connect(out); g.connect(delay);
      o.start(t); o.stop(t + 2.5);
      pluckTimer = setTimeout(pluck, rand(1400, 4200));
    };
    pluckTimer = setTimeout(pluck, 2500);

    const finish = () => {
      alive = false; clearTimeout(pluckTimer);
      oscs.forEach(o => { try { o.stop(); } catch (e) { /* already stopped */ } });
      setTimeout(() => { try { out.disconnect(); } catch (e) { /* ignore */ } }, 200);
    };
    const endTimer = setTimeout(() => {
      out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
      out.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 6);
      setTimeout(finish, 6200);
    }, Math.max(0, len - 6) * 1000);

    return {
      stop(f = 2) {
        clearTimeout(endTimer);
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
        out.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + f);
        setTimeout(finish, f * 1000 + 100);
      },
    };
  }

  function scheduleAmbient(delayMs) {
    clearTimeout(ambientTimer);
    ambientTimer = setTimeout(() => {
      if (!settings.ambient || bossHandle || !ctx || ctx.state !== 'running' || document.hidden) { scheduleAmbient(15000); return; }
      const len = rand(45, 80);
      ambientHandle = found.ambient.length
        ? playFile(found.ambient[Math.floor(Math.random() * found.ambient.length)], { fade: 4 })
        : synthAmbient(len);
      ambientTimer = setTimeout(() => {
        if (found.ambient.length && ambientHandle) ambientHandle.stop(5);
        ambientHandle = null;
        scheduleAmbient(rand(35000, 95000)); // quiet gap before the next one
      }, len * 1000 + 1000);
    }, delayMs);
  }

  function stopAmbient(fade = 2) {
    if (ambientHandle) { ambientHandle.stop(fade); ambientHandle = null; }
    scheduleAmbient(rand(20000, 50000));
  }

  // ------------------------------------------------------------ boss music (chiptune loop)
  const PROG = [
    { root: 45, chord: [57, 60, 64] },  // Am
    { root: 41, chord: [53, 57, 60] },  // F
    { root: 43, chord: [55, 59, 62] },  // G
    { root: 40, chord: [52, 56, 59] },  // E (with G#)
  ];
  const BPM = 156, STEP = 60 / BPM / 4;

  function synthBoss() {
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.8);
    out.connect(bus.music);
    let step = 0, next = ctx.currentTime + 0.1, alive = true;

    const note = (m, t, dur, type, vol, lp) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = mtof(m);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; g.connect(f); f.connect(out); } else g.connect(out);
      o.start(t); o.stop(t + dur + 0.02);
      o.onended = () => { try { g.disconnect(); } catch (e) { /* ignore */ } };
    };
    const drum = (t, kind) => {
      if (kind === 'kick') {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
        g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.17);
      } else {
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = kind === 'snare' ? 1500 : 7000;
        g.gain.setValueAtTime(kind === 'snare' ? 0.3 : 0.08, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'snare' ? 0.12 : 0.04));
        s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + 0.14);
      }
    };
    const play = (n, t) => {
      const s = n % 16, c = PROG[Math.floor(n / 16) % 4];
      if (s % 2 === 0) note(c.root + (s % 4 === 2 ? 12 : 0), t, STEP * 1.8, 'sawtooth', 0.13, 900);
      note(c.chord[[0, 1, 2, 1][s % 4]] + 12, t, STEP * 0.85, 'square', 0.05);
      if (s === 0 || s === 8 || s === 10) drum(t, 'kick');
      if (s === 4 || s === 12) drum(t, 'snare');
      if (s % 2 === 0) drum(t, 'hat');
      if (s === 0 && Math.floor(n / 16) % 2 === 1) note(c.chord[2] + 24, t, STEP * 6, 'square', 0.035); // high stab on odd bars
    };
    const timer = setInterval(() => {
      if (!alive) return;
      if (next < ctx.currentTime - 0.25) { next = ctx.currentTime + 0.05; step = Math.ceil(step / 16) * 16; } // woke up late: skip ahead, never replay what was missed
      while (next < ctx.currentTime + 0.2) { play(step++, next); next += STEP; }
    }, 30);

    return {
      stop(f = 1) {
        alive = false; clearInterval(timer);
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
        out.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + f);
        setTimeout(() => { try { out.disconnect(); } catch (e) { /* ignore */ } }, f * 1000 + 300);
      },
    };
  }

  function bossStart() {
    if (!ctx || bossHandle) return;
    if (ambientHandle) { ambientHandle.stop(0.8); ambientHandle = null; }
    clearTimeout(ambientTimer);
    bossHandle = found.boss ? playFile(found.boss, { loop: true, fade: 0.8 }) : synthBoss();
  }
  function bossStop(fade = 0.8) {
    if (!bossHandle) return;
    bossHandle.stop(fade);
    bossHandle = null;
    scheduleAmbient(rand(25000, 60000));
  }

  return {
    configure, unlock, resume, set, blip, sfx, bossStart, bossStop,
    get settings() { return settings; },
    get ready() { return !!ctx; },
  };
})();
