// Simple WebAudio-based sound + background music.
// No external audio files needed (still keep folder structure for future additions).

(() => {
  let audioCtx = null;
  let soundEnabled = true;
  let musicEnabled = false;
  let musicTimer = null;
  let masterGain = null;

  const now = () => (audioCtx ? audioCtx.currentTime : 0);

  function ensureAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.18;
    masterGain.connect(audioCtx.destination);
  }

  function setSound(on) {
    soundEnabled = !!on;
    if (!soundEnabled) stopMusic();
  }

  function setMusic(on) {
    musicEnabled = !!on;
    if (musicEnabled && soundEnabled) startMusic();
    if (!musicEnabled) stopMusic();
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function playTone({ freq = 440, duration = 0.08, type = "sine", gain = 0.35 } = {}) {
    ensureAudio();
    if (!soundEnabled) return;

    const t0 = now();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(g);
    g.connect(masterGain);

    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playNoiseBurst(duration = 0.06, gain = 0.25) {
    ensureAudio();
    if (!soundEnabled) return;

    const t0 = now();
    const sampleRate = audioCtx.sampleRate;
    const bufferSize = Math.floor(sampleRate * duration);
    const buffer = audioCtx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);

    const src = audioCtx.createBufferSource();
    src.buffer = buffer;

    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  function playPop(type = "normal") {
    // WebAudio pop: a quick noise burst + pitch depending on type.
    if (!soundEnabled) return;
    playNoiseBurst(0.05, 0.22);
    if (type === "bonus") {
      playTone({ freq: 920, duration: 0.09, type: "triangle", gain: 0.35 });
      playTone({ freq: 1240, duration: 0.06, type: "sine", gain: 0.18 });
    } else if (type === "slow") {
      playTone({ freq: 620, duration: 0.10, type: "sine", gain: 0.28 });
      playTone({ freq: 420, duration: 0.12, type: "triangle", gain: 0.22 });
    } else if (type === "bomb") {
      playTone({ freq: 180, duration: 0.20, type: "square", gain: 0.18 });
      playTone({ freq: 80, duration: 0.15, type: "sine", gain: 0.12 });
    } else {
      playTone({ freq: 740, duration: 0.08, type: "sine", gain: 0.26 });
    }
  }

  function startMusic() {
    if (musicTimer) return;
    if (!soundEnabled) return;
    ensureAudio();

    // Lightweight arpeggio scheduler. Triggered by interval to keep it simple.
    const scale = [0, 2, 4, 7, 9]; // minor-ish
    let step = 0;

    musicTimer = setInterval(() => {
      if (!musicEnabled || !soundEnabled) return;
      const root = 196; // G3
      const semis = scale[step % scale.length];
      const freq = root * Math.pow(2, semis / 12);
      const dur = 0.08 + (step % 4 === 3 ? 0.04 : 0);
      const vol = 0.08 + (step % 8 === 0 ? 0.04 : 0);

      playTone({ freq, duration: dur, type: "triangle", gain: vol });
      if (step % 8 === 0) {
        playTone({ freq: freq * 2, duration: dur * 0.6, type: "sine", gain: vol * 0.6 });
      }
      step++;
    }, 130);
  }

  // Expose to window so game.js can call it.
  window.BPGAudio = {
    ensureAudio,
    setSound,
    setMusic,
    playPop,
    startMusic
  };
})();

