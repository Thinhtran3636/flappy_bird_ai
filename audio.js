// =====================================================================
//  audio.js — toàn bộ âm thanh được tổng hợp bằng WebAudio (không cần file)
// =====================================================================

export class Sound {
    constructor() {
        this.ctx = null;
        this.master = null;
        this.sfx = null;
        this.musicBus = null;
        this.muted = localStorage.getItem("flappyhand.muted") === "1";
        this.musicOn = localStorage.getItem("flappyhand.music") !== "0";
        this.boostNode = null;
        this._musicTimer = null;
        this._step = 0;
        this._nextTime = 0;
        this._noise = null;
    }

    unlock() {
        if (!this.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;
            this.ctx = new AC();
            this.master = this.ctx.createGain();
            this.master.gain.value = this.muted ? 0 : 0.9;
            const comp = this.ctx.createDynamicsCompressor();
            comp.threshold.value = -14;
            comp.ratio.value = 4;
            this.master.connect(comp).connect(this.ctx.destination);
            this.sfx = this.ctx.createGain();
            this.sfx.gain.value = 0.8;
            this.sfx.connect(this.master);
            this.musicBus = this.ctx.createGain();
            this.musicBus.gain.value = 0.22;
            this.musicBus.connect(this.master);

            const len = this.ctx.sampleRate * 1.5;
            this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
            const ch = this._noise.getChannelData(0);
            for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
        }
        if (this.ctx.state === "suspended") this.ctx.resume();
        if (this.musicOn) this.startMusic();
    }

    setMuted(m) {
        this.muted = m;
        localStorage.setItem("flappyhand.muted", m ? "1" : "0");
        if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }

    setMusic(on) {
        this.musicOn = on;
        localStorage.setItem("flappyhand.music", on ? "1" : "0");
        if (on) this.startMusic();
        else this.stopMusic();
    }

    // ---------------------------------------------------------- helpers
    _tone(freq, dur, { type = "sine", vol = 0.3, slide = 0, delay = 0, attack = 0.005 } = {}) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime + delay;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(this.sfx);
        o.start(t);
        o.stop(t + dur + 0.05);
    }

    _noiseBurst(dur, { vol = 0.3, freq = 1200, q = 0.8, type = "bandpass", slideTo = 0, delay = 0 } = {}) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime + delay;
        const src = this.ctx.createBufferSource();
        src.buffer = this._noise;
        const f = this.ctx.createBiquadFilter();
        f.type = type;
        f.frequency.setValueAtTime(freq, t);
        if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
        f.Q.value = q;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f).connect(g).connect(this.sfx);
        src.start(t, Math.random());
        src.stop(t + dur + 0.05);
    }

    // ---------------------------------------------------------- SFX
    flap() {
        this._noiseBurst(0.13, { vol: 0.35, freq: 900, slideTo: 2600, q: 1.2 });
        this._tone(420, 0.09, { type: "triangle", vol: 0.12, slide: 260 });
    }

    score(mult = 1) {
        const base = mult > 1 ? 1046 : 880;
        this._tone(base, 0.08, { type: "square", vol: 0.08 });
        this._tone(base * 1.5, 0.16, { type: "square", vol: 0.08, delay: 0.07 });
    }

    gem() {
        [1318, 1568, 2093, 2637].forEach((f, i) => this._tone(f, 0.14, { type: "triangle", vol: 0.12, delay: i * 0.045 }));
    }

    hit() {
        this._tone(160, 0.35, { type: "sawtooth", vol: 0.25, slide: -110 });
        this._noiseBurst(0.3, { vol: 0.5, freq: 600, type: "lowpass", q: 0.5 });
    }

    die() {
        this._tone(620, 0.55, { type: "triangle", vol: 0.16, slide: -480, delay: 0.18 });
    }

    click() {
        this._tone(660, 0.06, { type: "triangle", vol: 0.1 });
    }

    countdown(last = false) {
        this._tone(last ? 988 : 660, last ? 0.25 : 0.12, { type: "square", vol: 0.07 });
    }

    medal() {
        [784, 988, 1175, 1568].forEach((f, i) => this._tone(f, 0.22, { type: "triangle", vol: 0.12, delay: i * 0.09 }));
    }

    setBoost(on) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        if (on && !this.boostNode) {
            const src = this.ctx.createBufferSource();
            src.buffer = this._noise;
            src.loop = true;
            const f = this.ctx.createBiquadFilter();
            f.type = "bandpass";
            f.frequency.value = 500;
            f.Q.value = 0.7;
            const lfo = this.ctx.createOscillator();
            const lfoG = this.ctx.createGain();
            lfo.frequency.value = 7;
            lfoG.gain.value = 250;
            lfo.connect(lfoG).connect(f.frequency);
            const g = this.ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.28, t + 0.15);
            src.connect(f).connect(g).connect(this.sfx);
            src.start();
            lfo.start();
            this._tone(220, 0.35, { type: "sawtooth", vol: 0.1, slide: 440 });
            this.boostNode = { src, lfo, g, f };
        } else if (!on && this.boostNode) {
            const { src, lfo, g } = this.boostNode;
            g.gain.cancelScheduledValues(t);
            g.gain.setTargetAtTime(0.0001, t, 0.08);
            src.stop(t + 0.5);
            lfo.stop(t + 0.5);
            this.boostNode = null;
        }
    }

    // ---------------------------------------------------------- nhạc nền nhẹ (arpeggio lo-fi)
    startMusic() {
        if (!this.ctx || this._musicTimer || !this.musicOn) return;
        const chords = [
            [261.63, 329.63, 392.0, 493.88],  // Cmaj7
            [220.0, 261.63, 329.63, 392.0],   // Am7
            [174.61, 220.0, 261.63, 329.63],  // Fmaj7
            [196.0, 246.94, 293.66, 392.0],   // G
        ];
        const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
        const stepDur = 0.2;
        this._nextTime = this.ctx.currentTime + 0.1;
        const tick = () => {
            while (this._nextTime < this.ctx.currentTime + 0.4) {
                const bar = Math.floor(this._step / 8) % chords.length;
                const ch = chords[bar];
                const n = ch[pattern[this._step % 8]] * 2;
                this._note(n, this._nextTime, 0.32, 0.05, "triangle");
                if (this._step % 8 === 0) {
                    this._note(ch[0] / 2, this._nextTime, stepDur * 8, 0.07, "sine");
                    this._note(ch[2], this._nextTime, stepDur * 8, 0.025, "sine");
                }
                this._nextTime += stepDur;
                this._step++;
            }
        };
        tick();
        this._musicTimer = setInterval(tick, 120);
    }

    _note(freq, t, dur, vol, type) {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = type;
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(this.musicBus);
        o.start(t);
        o.stop(t + dur + 0.05);
    }

    stopMusic() {
        clearInterval(this._musicTimer);
        this._musicTimer = null;
    }

    duckMusic(on) {
        if (!this.musicBus) return;
        this.musicBus.gain.setTargetAtTime(on ? 0.08 : 0.22, this.ctx.currentTime, 0.2);
    }
}
