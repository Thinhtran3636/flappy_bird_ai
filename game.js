// =====================================================================
//  game.js — engine Flappy Hand: vật lý, màn chơi, đồ hoạ procedural
// =====================================================================

const H = 720;            // chiều cao logic của thế giới (mọi thứ tính theo đơn vị này)
const GROUND = 100;       // độ cao mặt đất
const PIPE_W = 96;
const CAP_H = 34;
const CAP_OVER = 7;
const BIRD_R = 15;        // bán kính va chạm (nhỏ hơn hình vẽ một chút cho dễ chịu)
const STEP = 1 / 120;     // bước vật lý cố định

const PHYS = { gravity: 1750, flap: -565, maxFall: 920 };
const DIFF = {
    easy:   { gap0: 258, gapMin: 196, speed0: 175, speedMax: 235, spacing: 360 },
    normal: { gap0: 234, gapMin: 172, speed0: 200, speedMax: 265, spacing: 340 },
    hard:   { gap0: 208, gapMin: 150, speed0: 225, speedMax: 300, spacing: 320 },
};

export const SKINS = [
    { name: "Nắng",     body: ["#fff48a", "#ffc61a", "#ee8a00"], belly: "#fff7d6", wing: "#ffe68f", edge: "#d97f00", beak: ["#ff8d22", "#de540c"], cheek: "#ff8fa3", trail: [255, 176, 32] },
    { name: "Biển",     body: ["#c8f6ff", "#3cc8ff", "#1672d6"], belly: "#eafcff", wing: "#95e6ff", edge: "#0f63b8", beak: ["#ffb02e", "#e0760c"], cheek: "#ff9ec4", trail: [78, 220, 255] },
    { name: "Hồng",     body: ["#ffe0f0", "#ff70b8", "#d6308a"], belly: "#fff2f9", wing: "#ffb6dc", edge: "#ad2269", beak: ["#ffb02e", "#e0760c"], cheek: "#ff4f7b", trail: [255, 122, 200] },
    { name: "Bạc hà",   body: ["#e6ffe0", "#6fe08a", "#1f9e52"], belly: "#f3fff0", wing: "#b4f5c2", edge: "#17803f", beak: ["#ffb02e", "#e0760c"], cheek: "#ff8f8f", trail: [140, 255, 140] },
    { name: "Bóng đêm", body: ["#a9b1d8", "#4d5283", "#232547"], belly: "#d3d7f5", wing: "#8289c0", edge: "#191a36", beak: ["#ffd04a", "#e0a00c"], cheek: "#a07cff", trail: [177, 140, 255] },
];

// ---------------------------------------------------------------- tiện ích
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const rand = (a, b) => a + Math.random() * (b - a);

function mulberry32(seed) {
    return function () {
        let t = (seed += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function circleRect(cx, cy, r, x, y, w, h) {
    const nx = clamp(cx, x, x + w), ny = clamp(cy, y, y + h);
    const dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy < r * r;
}

// ---------------------------------------------------------------- bảng màu ngày/đêm
const PALETTES = [
    { t: 0.00, top: [8, 12, 38],    bot: [34, 30, 84],    far: [32, 34, 78],   mid: [22, 28, 62],  near: [14, 20, 44],  cloud: [70, 72, 122],  cloudA: 0.35, star: 1.0, light: 0.45 },
    { t: 0.17, top: [44, 44, 108],  bot: [255, 150, 122], far: [118, 86, 128], mid: [82, 64, 104], near: [48, 40, 72],  cloud: [255, 196, 184], cloudA: 0.8,  star: 0.25, light: 0.72 },
    { t: 0.28, top: [70, 166, 255], bot: [196, 238, 255], far: [134, 184, 214], mid: [92, 176, 138], near: [52, 136, 92], cloud: [255, 255, 255], cloudA: 0.95, star: 0.0, light: 1.0 },
    { t: 0.58, top: [64, 150, 250], bot: [206, 236, 255], far: [130, 176, 210], mid: [96, 172, 132], near: [56, 130, 88], cloud: [255, 255, 255], cloudA: 0.95, star: 0.0, light: 1.0 },
    { t: 0.70, top: [78, 62, 146],  bot: [255, 146, 86],  far: [166, 96, 116], mid: [116, 72, 94], near: [72, 46, 66],  cloud: [255, 176, 146], cloudA: 0.9,  star: 0.1, light: 0.76 },
    { t: 0.81, top: [26, 24, 80],   bot: [118, 62, 124],  far: [70, 50, 100],  mid: [44, 36, 78],  near: [26, 24, 52],  cloud: [140, 110, 160], cloudA: 0.55, star: 0.65, light: 0.55 },
    { t: 1.00, top: [8, 12, 38],    bot: [34, 30, 84],    far: [32, 34, 78],   mid: [22, 28, 62],  near: [14, 20, 44],  cloud: [70, 72, 122],  cloudA: 0.35, star: 1.0, light: 0.45 },
];

function paletteAt(t) {
    t = ((t % 1) + 1) % 1;
    let i = 0;
    while (i < PALETTES.length - 2 && PALETTES[i + 1].t < t) i++;
    const a = PALETTES[i], b = PALETTES[i + 1];
    const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
    const s = k * k * (3 - 2 * k);
    const out = {};
    for (const key of Object.keys(a)) {
        if (key === "t") continue;
        out[key] = Array.isArray(a[key]) ? mix(a[key], b[key], s) : lerp(a[key], b[key], s);
    }
    return out;
}

// ---------------------------------------------------------------- địa hình lặp liền mạch
function makeRidge(tileW, baseY, amp, seed, { trees = 0, treeH = [30, 60], bumps = 1 } = {}) {
    const r = mulberry32(seed);
    const waves = [];
    for (let k = 1; k <= 6; k++) waves.push({ k: k * bumps, a: (r() * 0.8 + 0.2) / k, p: r() * Math.PI * 2 });
    const norm = waves.reduce((s, w) => s + w.a, 0);
    const yAt = (x) => {
        let y = 0;
        for (const w of waves) y += w.a * Math.sin((2 * Math.PI * w.k * x) / tileW + w.p);
        return baseY - (y / norm) * amp;
    };
    const p = new Path2D();
    p.moveTo(-2, H + 10);
    for (let x = -2; x <= tileW + 2; x += 6) p.lineTo(x, yAt(x));
    p.lineTo(tileW + 2, H + 10);
    p.closePath();
    for (let i = 0; i < trees; i++) {
        const x = r() * tileW;
        const h = lerp(treeH[0], treeH[1], r());
        const w = h * 0.42;
        const gy = yAt(x) + 4;
        // cây thông 3 tầng
        for (let j = 0; j < 3; j++) {
            const ty = gy - h * (0.35 + j * 0.3);
            const ww = w * (1 - j * 0.22);
            p.moveTo(x - ww, ty + h * 0.38);
            p.lineTo(x, ty - h * 0.1);
            p.lineTo(x + ww, ty + h * 0.38);
            p.closePath();
        }
        p.rect(x - w * 0.08, gy - h * 0.2, w * 0.16, h * 0.25);
    }
    return { path: p, tileW };
}

// ---------------------------------------------------------------- hệ hạt
class Particles {
    constructor() { this.list = []; this.maxCount = 60; }
    add(p) {
        if (this.list.length >= this.maxCount) this.list.shift();
        this.list.push(Object.assign({ vx: 0, vy: 0, g: 0, drag: 0, life: 1, max: 1, size: 4, rot: 0, vr: 0, add: false, scroll: 0 }, p));
    }
    update(dt, worldDx) {
        const L = this.list;
        for (let i = L.length - 1; i >= 0; i--) {
            const p = L[i];
            p.life -= dt;
            if (p.life <= 0) { L.splice(i, 1); continue; }
            p.vy += p.g * dt;
            if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; }
            p.x += p.vx * dt - worldDx * p.scroll;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
        }
    }
    draw(ctx) {
        for (const p of this.list) {
            const k = p.life / p.max;
            ctx.globalCompositeOperation = p.add ? "lighter" : "source-over";
            switch (p.type) {
                case "feather": {
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.globalAlpha = Math.min(1, k * 1.5);
                    ctx.fillStyle = p.color;
                    ctx.beginPath();
                    ctx.ellipse(0, 0, p.size, p.size * 0.38, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                    break;
                }
                case "ring": {
                    const r = p.size + (1 - k) * p.grow;
                    ctx.globalAlpha = k * 0.9;
                    ctx.strokeStyle = p.color;
                    ctx.lineWidth = 3 * k + 0.5;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
                    ctx.stroke();
                    break;
                }
                case "text": {
                    ctx.globalAlpha = Math.min(1, k * 2);
                    ctx.font = `800 ${p.size}px "Baloo 2", system-ui, sans-serif`;
                    ctx.textAlign = "center";
                    ctx.lineWidth = 5;
                    ctx.strokeStyle = "rgba(20,20,50,0.75)";
                    ctx.strokeText(p.text, p.x, p.y);
                    ctx.fillStyle = p.color;
                    ctx.fillText(p.text, p.x, p.y);
                    break;
                }
                default: { // chấm sáng / lửa / khói
                    const s = p.size * (p.shrink ? k : 1 + (1 - k) * (p.grow || 0));
                    ctx.globalAlpha = (p.alpha ?? 1) * k;
                    ctx.fillStyle = typeof p.color === "function" ? p.color(k) : p.color;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, Math.max(0.3, s), 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
    }
}

// =====================================================================
export class Game {
    constructor(canvas, sound) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.sound = sound;

        this.W = 1280;
        this.scale = 1;
        this.dpr = 1;

        this.state = "menu";      // menu | ready | play | dying | over
        this.paused = false;
        this.pauseReason = "";
        this.countdown = 0;
        this.diff = DIFF.normal;
        this.diffName = "normal";
        this.skin = SKINS[0];
        this.lite = true;          // mặc định Tối giản (siêu mượt, dành tài nguyên cho AI!)
        this._liteSky = null;
        this._liteHills = null;
        this.gameFps = 60;
        this._gfN = 0;
        this._gfT = performance.now();

        this.best = Number(localStorage.getItem("flappyhand.best") || 0);
        this.dayT = 0.33;
        this.time = 0;
        this.scroll = 0;
        this.particles = new Particles();
        this.speedLines = [];
        this.shake = 0;
        this.flash = 0;
        this.slowmo = 0;
        this.zoom = 1;
        this.overTime = 0;

        this.bird = { x: 300, y: H * 0.42, vy: 0, angle: 0, wing: 0, flapT: 1 };
        this.pipes = [];
        this.boostWant = false;
        this.boosting = false;
        this.energy = 1;
        this.speedMul = 1;
        this.gestureHint = null;  // { state, hand, probs } để vẽ chỉ báo nhỏ trên canvas
        this.combo = 0;

        this.onState = null;
        this.onGameOver = null;

        this._initScenery();
        this.resize();
        this._resetRun();
        window.addEventListener("resize", () => this.resize());
        this._last = performance.now();
        this._acc = 0;
        requestAnimationFrame((t) => this._frame(t));
    }

    // ------------------------------------------------------------ thiết lập
    setDifficulty(name) {
        this.diffName = DIFF[name] ? name : "normal";
        this.diff = DIFF[this.diffName];
    }

    setSkin(i) {
        this.skin = SKINS[(i + SKINS.length) % SKINS.length];
    }

    setLite(on) {
        this.lite = !!on;
        this.particles.maxCount = this.lite ? 48 : 160;
        this.resize();
    }

    _initScenery() {
        this.layers = [
            { ...makeRidge(1500, H * 0.56, 130, 7, { bumps: 1 }), par: 0.06, key: "far", fade: 0.35 },
            { ...makeRidge(1100, H * 0.71, 46, 21, { trees: 26, treeH: [34, 70] }), par: 0.22, key: "mid", fade: 0.15 },
            { ...makeRidge(900, H - GROUND + 6, 20, 42, { trees: 18, treeH: [44, 96], bumps: 2 }), par: 0.5, key: "near", fade: 0 },
        ];
        // Đồi mượt tối giản (không vẽ hàng chục tán cây -> cực nhẹ)
        this._liteHills = [
            { ...makeRidge(1200, H * 0.67, 68, 11, { bumps: 1 }), par: 0.08, color: "#7cc8d8" },
            { ...makeRidge(960, H * 0.80, 32, 29, { bumps: 2 }), par: 0.24, color: "#58b878" },
        ];
        const r = mulberry32(99);
        this.stars = Array.from({ length: 140 }, () => ({ x: r(), y: r() * 0.62, s: r() * 1.6 + 0.4, p: r() * 6.28 }));
        this.clouds = Array.from({ length: 9 }, (_, i) => this._newCloud(i * 260 + r() * 120, r));
        this.fireflies = Array.from({ length: 22 }, () => ({ x: Math.random() * 1600, y: rand(H * 0.5, H - GROUND - 10), p: Math.random() * 6.28, s: rand(0.6, 1.4) }));

        // hoạ tiết đất
        const pc = document.createElement("canvas");
        pc.width = pc.height = 48;
        const g = pc.getContext("2d");
        g.fillStyle = "#e3b66f";
        g.fillRect(0, 0, 48, 48);
        g.fillStyle = "#d29e55";
        for (let k = -48; k < 96; k += 24) {
            g.beginPath();
            g.moveTo(k, 48); g.lineTo(k + 12, 48); g.lineTo(k + 60, 0); g.lineTo(k + 48, 0);
            g.closePath();
            g.fill();
        }
        g.fillStyle = "rgba(255,255,255,0.08)";
        for (let i = 0; i < 14; i++) g.fillRect(Math.random() * 48, Math.random() * 48, 2, 2);
        this.dirtPattern = this.ctx.createPattern(pc, "repeat");
    }

    _newCloud(x, r = Math.random) {
        const n = 4 + Math.floor(r() * 3); // 4..6 bồng mây liền khít
        const puffs = [];
        const step = 22 + r() * 8;
        const half = ((n - 1) * step) / 2;
        for (let i = 0; i < n; i++) {
            const t = i / (n - 1); // 0..1
            const arch = Math.sin(t * Math.PI); // phồng to ở giữa, nhỏ dần 2 đầu
            const px = i * step - half + (r() - 0.5) * 6;
            const py = -arch * (12 + r() * 10);
            const pr = 20 + arch * 18 + r() * 6;
            puffs.push({ x: px, y: py, r: pr });
        }
        return { x, y: 58 + r() * (H * 0.34), s: 0.72 + r() * 0.65, par: 0.1 + r() * 0.12, puffs, half, drift: 4 + r() * 8 };
    }

    resize() {
        // Lite: dpr=1 (nhẹ gấp 4x trên màn hình HiDPI); Đầy đủ: tối đa 1.25 để luôn mượt
        const rawDpr = window.devicePixelRatio || 1;
        this.dpr = this.lite ? 1 : Math.min(1.25, rawDpr);
        const w = window.innerWidth, h = window.innerHeight;
        this.canvas.width = Math.round(w * this.dpr);
        this.canvas.height = Math.round(h * this.dpr);
        this.canvas.style.width = w + "px";
        this.canvas.style.height = h + "px";
        this.scale = this.canvas.height / H;
        this.W = this.canvas.width / this.scale;
        this.birdX = clamp(this.W * 0.28, 86, 360);
        if (this.state !== "play" && this.state !== "dying") this.bird.x = this.birdX;

        // Cache bầu trời tối giản 1 lần duy nhất mỗi khi resize
        const g = this.ctx.createLinearGradient(0, 0, 0, H - GROUND);
        g.addColorStop(0, "#3898f2");
        g.addColorStop(0.65, "#8dd4ff");
        g.addColorStop(1, "#daf4ff");
        this._liteSky = g;
    }

    // ------------------------------------------------------------ chuyển trạng thái
    _setState(s) {
        this.state = s;
        this.onState?.(s);
    }

    toMenu() {
        this.paused = false;
        this.countdown = 0;
        this._resetRun();
        this._setState("menu");
    }

    toReady() {
        this.paused = false;
        this.countdown = 0;
        this._resetRun();
        this.pipes = [];
        this._setState("ready");
    }

    _resetRun() {
        const b = this.bird;
        b.x = this.birdX;
        b.y = H * 0.42;
        b.vy = 0;
        b.angle = 0;
        b.flapT = 1;
        this.pipes = [];
        this.score = 0;
        this.passed = 0;
        this.gems = 0;
        this.flaps = 0;
        this.boostTime = 0;
        this.energy = 1;
        this.boosting = false;
        this.speedMul = 1;
        this.runTime = 0;
        this.combo = 0;
        this.sound.setBoost(false);
    }

    _startPlay() {
        this._setState("play");
        this.sound.duckMusic(false);
    }

    flap() {
        if (this.paused) return false;
        if (this.state === "ready") this._startPlay();
        if (this.state !== "play") return false;
        this._doFlap();
        this.flaps++;
        return true;
    }

    _doFlap() {
        const b = this.bird;
        b.vy = PHYS.flap;
        b.flapT = 0;
        if (this.state === "play") this.sound.flap();
        for (let i = 0; i < 5; i++) {
            this.particles.add({ type: "dot", x: b.x - 14, y: b.y + 6, vx: rand(-160, -60), vy: rand(20, 120), life: 0.35, max: 0.35, size: rand(2, 4), color: "rgba(255,255,255,0.9)", shrink: true, drag: 3 });
        }
        this.particles.add({ type: "ring", x: b.x - 6, y: b.y + 4, size: 6, grow: 26, life: 0.3, max: 0.3, color: "rgba(255,255,255,0.8)" });
    }

    setBoost(on) {
        this.boostWant = !!on;
    }

    pause(reason = "manual") {
        if (this.state !== "play" && this.state !== "ready") return;
        if (this.paused) return;
        this.paused = true;
        this.pauseReason = reason;
        this.countdown = 0;
        this.sound.setBoost(false);
        this.boosting = false;
        this.onState?.(this.state);
    }

    resume(withCountdown = true) {
        if (!this.paused) return;
        this.paused = false;
        this.pauseReason = "";
        this.countdown = withCountdown && this.state === "play" ? 3 : 0;
        this._cdTick = 0;
        if (this.countdown) this.sound.countdown(false);
        this.onState?.(this.state);
    }

    // ------------------------------------------------------------ vòng lặp
    _frame(now) {
        let dt = (now - this._last) / 1000;
        this._last = now;
        if (dt > 0.1) dt = 0.1;
        if (dt < 0) dt = 0;

        if (!this.paused) {
            if (this.countdown > 0) {
                const before = Math.ceil(this.countdown);
                this.countdown -= dt * 1.6;
                const after = Math.ceil(this.countdown);
                if (after !== before && after > 0) this.sound.countdown(false);
                if (this.countdown <= 0) { this.countdown = 0; this.sound.countdown(true); }
                this._ambient(dt);
            } else {
                const ts = this.slowmo > 0 ? 0.3 : 1;
                this.slowmo = Math.max(0, this.slowmo - dt);
                this._acc += dt * ts;
                let n = 0;
                while (this._acc >= STEP && n < 20) {
                    this._update(STEP);
                    this._acc -= STEP;
                    n++;
                }
            }
        }
        this.time += dt;
        this._gfN++;
        if (now - this._gfT >= 1000) {
            this.gameFps = Math.round((this._gfN * 1000) / (now - this._gfT));
            this._gfN = 0;
            this._gfT = now;
        }
        this._render(dt);
        requestAnimationFrame((t) => this._frame(t));
    }

    _ambient(dt) {
        this.particles.update(dt, 0);
    }

    _speed() {
        const k = clamp((this.passed || 0) / 40, 0, 1);
        return lerp(this.diff.speed0, this.diff.speedMax, k);
    }

    _gap() {
        const k = clamp((this.passed || 0) / 40, 0, 1);
        return lerp(this.diff.gap0, this.diff.gapMin, k);
    }

    _spacing() {
        return this.W < 640 ? this.diff.spacing - 30 : this.diff.spacing;
    }

    _spawnPipe(x) {
        const gap = this._gap();
        const minY = 80 + gap / 2, maxY = H - GROUND - 80 - gap / 2;
        const prev = this.pipes[this.pipes.length - 1];
        let y = rand(minY, maxY);
        if (prev) y = clamp(y, prev.baseY - 250, prev.baseY + 250);
        const moving = this.state === "play" && this.passed >= 12 && Math.random() < 0.35;
        this.pipes.push({
            x, baseY: y, gapY: y, gap,
            scored: false,
            appear: x < this.W ? 0 : 1,
            osc: moving ? { amp: rand(30, 55), sp: rand(1.1, 1.8), ph: Math.random() * 6.28, minY, maxY } : null,
            gem: this.state === "play" && this.passed + this.pipes.length > 2 && Math.random() < 0.38
                ? { off: rand(-0.22, 0.22) * gap, taken: false } : null,
        });
    }

    _update(dt) {
        const b = this.bird;
        const st = this.state;
        this.dayT += dt / (st === "play" ? 150 : 70);

        // --- tăng tốc (Nắm đấm = Rocket Dash: phóng nhanh + giữ độ cao mượt)
        const playing = st === "play";
        if (playing) {
            const was = this.boosting;
            if (this.boostWant && (this.boosting ? this.energy > 0 : this.energy > 0.12)) this.boosting = true;
            else this.boosting = false;
            if (this.boosting) {
                this.energy = Math.max(0, this.energy - dt * 0.28);
                this.boostTime += dt;
            } else {
                this.energy = Math.min(1, this.energy + dt * 0.13);
            }
            if (was !== this.boosting) {
                this.sound.setBoost(this.boosting);
                if (this.boosting) {
                    this.shake = Math.max(this.shake, 4.5);
                    this.particles.add({ type: "ring", x: b.x, y: b.y, size: 12, grow: 52, life: 0.35, max: 0.35, color: "#ffae3d" });
                }
            }
        } else if (this.boosting) {
            this.boosting = false;
            this.sound.setBoost(false);
        }
        this.speedMul = lerp(this.speedMul, this.boosting ? 1.85 : 1, 1 - Math.exp(-7 * dt));
        this.zoom = lerp(this.zoom, this.boosting ? 1.04 : 1, 1 - Math.exp(-5 * dt));

        // --- cuộn thế giới
        let dx = 0;
        if (st === "menu" || st === "ready" || st === "play") dx = this._speed() * this.speedMul * dt;
        this.scroll += dx;
        if (playing) this.runTime += dt;

        // --- chim
        b.flapT += dt;
        if (st === "menu") {
            // chế độ demo: AI tự lái
            const next = this.pipes.find((p) => p.x + PIPE_W + 20 > b.x);
            const target = next ? next.gapY + 18 : H * 0.45;
            if (b.y > target && b.vy > -50) this._doFlap();
        }
        if (st === "ready") {
            b.y = H * 0.42 + Math.sin(this.time * 3.2) * 12;
            b.vy = 0;
            b.angle = lerp(b.angle, Math.sin(this.time * 3.2 + 1) * 0.08, 0.2);
        } else if (st !== "over") {
            if (this.boosting && st === "play") {
                // Rocket Dash: triệt tiêu vận tốc dọc -> lướt ngang như tên lửa!
                b.vy *= Math.exp(-11 * dt);
                b.y += b.vy * dt;
                b.angle = lerp(b.angle, 0, 1 - Math.exp(-14 * dt));
            } else {
                b.vy = Math.min(PHYS.maxFall, b.vy + PHYS.gravity * dt);
                b.y += b.vy * dt;
                const targetA = st === "dying" ? 1.5 : clamp(b.vy / 620, -0.5, 1.35);
                b.angle = lerp(b.angle, targetA, 1 - Math.exp(-(b.vy < 0 ? 18 : 6) * dt));
            }
            if (b.y < BIRD_R) { b.y = BIRD_R; if (b.vy < 0) b.vy = 0; }
        }
        const flapSpeed = b.flapT < 0.35 ? 30 : (st === "ready" || st === "menu" ? 14 : 9);
        if (st !== "dying" && st !== "over") b.wing += dt * flapSpeed;

        // --- ống
        if (st === "menu" || st === "play") {
            const spacing = this._spacing();
            let last = this.pipes[this.pipes.length - 1];
            if (!last) {
                this._spawnPipe(Math.min(this.W + 40, b.x + 560));
                last = this.pipes[this.pipes.length - 1];
            }
            while (last.x + spacing <= this.W + 60) {
                this._spawnPipe(last.x + spacing);
                last = this.pipes[this.pipes.length - 1];
            }
        }
        for (const p of this.pipes) {
            p.x -= dx;
            p.appear = Math.min(1, p.appear + dt * 2.2);
            if (p.osc) {
                p.gapY = clamp(p.baseY + Math.sin(this.time * p.osc.sp + p.osc.ph) * p.osc.amp, p.osc.minY, p.osc.maxY);
            }
        }
        while (this.pipes.length && this.pipes[0].x < -PIPE_W - 40) this.pipes.shift();

        // --- va chạm & tính điểm
        if (playing || st === "menu") {
            const groundY = H - GROUND;
            let dead = false;
            if (b.y + BIRD_R >= groundY) {
                dead = true;
            }
            for (const p of this.pipes) {
                if (p.appear > 0.85) {
                    const top = p.gapY - p.gap / 2, bot = p.gapY + p.gap / 2;
                    if (
                        circleRect(b.x, b.y, BIRD_R, p.x, -1000, PIPE_W, top + 1000) ||
                        circleRect(b.x, b.y, BIRD_R, p.x - CAP_OVER, top - CAP_H, PIPE_W + CAP_OVER * 2, CAP_H) ||
                        circleRect(b.x, b.y, BIRD_R, p.x, bot, PIPE_W, 2000) ||
                        circleRect(b.x, b.y, BIRD_R, p.x - CAP_OVER, bot, PIPE_W + CAP_OVER * 2, CAP_H)
                    ) dead = true;
                }
                if (!p.scored && b.x > p.x + PIPE_W / 2) {
                    p.scored = true;
                    if (playing) {
                        this.passed++;
                        if (this.boosting) this.combo++;
                        else this.combo = 0;
                        const pts = this.boosting ? 2 : 1;
                        this.score += pts;
                        this.sound.score(pts);
                        const label = this.combo >= 3 ? `+${pts} 🔥×${this.combo}` : `+${pts}`;
                        this.particles.add({ type: "text", text: label, x: b.x, y: b.y - 34, vy: -70, life: 0.85, max: 0.85, size: pts > 1 ? 34 : 28, color: pts > 1 ? "#ffcf3d" : "#ffffff" });
                    }
                }
                if (p.gem && !p.gem.taken) {
                    const gx = p.x + PIPE_W / 2, gy = p.gapY + p.gem.off + Math.sin(this.time * 3 + p.x * 0.01) * 5;
                    if ((gx - b.x) ** 2 + (gy - b.y) ** 2 < (BIRD_R + 15) ** 2) {
                        p.gem.taken = true;
                        if (playing) this._takeGem(gx, gy);
                    }
                }
            }
            if (dead) {
                if (playing) this._die();
                else {
                    // demo: chim bất tử, chỉ bật nhẹ lên
                    if (b.y + BIRD_R >= groundY) { b.y = groundY - BIRD_R; this._doFlap(); }
                }
            }
        }

        if (st === "dying") {
            const groundY = H - GROUND;
            if (b.y + BIRD_R * 0.8 >= groundY) {
                b.y = groundY - BIRD_R * 0.8;
                if (b.vy > 200) {
                    b.vy = -b.vy * 0.25;
                    this.shake = Math.max(this.shake, 6);
                } else {
                    b.vy = 0;
                    this._setState("over");
                    this.overTime = this.time;
                    this.sound.duckMusic(true);
                    this.onGameOver?.(this._stats());
                }
            }
        }

        // --- hiệu ứng
        if (this.boosting) {
            const c = this.skin.trail;
            const nPart = this.lite ? 1 : 3;
            for (let i = 0; i < nPart; i++) {
                const hot = Math.random();
                this.particles.add({
                    type: "dot", add: !this.lite,
                    x: b.x - 18 + rand(-4, 4), y: b.y + rand(-6, 6),
                    vx: rand(-320, -160), vy: rand(-40, 40),
                    life: 0.36, max: 0.36, size: rand(4, 8), shrink: true,
                    color: hot > 0.5 ? rgb([255, 230, 140]) : rgb(c),
                });
            }
            if (Math.random() < (this.lite ? 0.35 : 0.6)) {
                this.speedLines.push({ x: this.W + 20, y: rand(20, H - GROUND - 10), len: rand(80, 220), sp: rand(1300, 2000), a: rand(0.18, 0.42) });
            }
        }
        for (const l of this.speedLines) l.x -= l.sp * dt;
        this.speedLines = this.speedLines.filter((l) => l.x + l.len > -20);

        this.particles.update(dt, dx);
        for (const c of this.clouds) {
            c.x -= (dx * c.par + c.drift * dt);
            if (c.x < -260) Object.assign(c, this._newCloud(this.W + rand(100, 400)));
        }
        this.shake = Math.max(0, this.shake - dt * 30);
        this.flash = Math.max(0, this.flash - dt * 3);
    }

    _takeGem(x, y) {
        const pts = this.boosting ? 6 : 3;
        this.score += pts;
        this.gems++;
        this.energy = Math.min(1, this.energy + 0.25);
        this.sound.gem();
        this.particles.add({ type: "ring", x, y, size: 10, grow: 46, life: 0.45, max: 0.45, color: "#7df9ff" });
        for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2;
            this.particles.add({ type: "dot", add: true, x, y, vx: Math.cos(a) * rand(120, 260), vy: Math.sin(a) * rand(120, 260), drag: 4, life: 0.5, max: 0.5, size: rand(2, 4), shrink: true, color: i % 2 ? "#7df9ff" : "#d08cff" });
        }
        this.particles.add({ type: "text", text: `+${pts} 💎`, x, y: y - 30, vy: -80, life: 0.9, max: 0.9, size: 30, color: "#a8fbff" });
    }

    _die() {
        const b = this.bird;
        this._setState("dying");
        this.sound.setBoost(false);
        this.boosting = false;
        this.sound.hit();
        this.sound.die();
        this.shake = 14;
        this.flash = 1;
        this.slowmo = 0.22;
        b.vy = Math.min(b.vy, -200);
        for (let i = 0; i < 16; i++) {
            this.particles.add({
                type: "feather", x: b.x, y: b.y,
                vx: rand(-260, 260), vy: rand(-320, 80), g: 520, drag: 1.6,
                life: rand(0.9, 1.6), max: 1.6, size: rand(6, 11), rot: rand(0, 6), vr: rand(-10, 10),
                color: i % 3 ? this.skin.body[1] : this.skin.belly,
            });
        }
        this.particles.add({ type: "ring", x: b.x, y: b.y, size: 12, grow: 70, life: 0.5, max: 0.5, color: "#ffffff" });
        if (this.score > this.best) {
            this.best = this.score;
            this.newBest = true;
            localStorage.setItem("flappyhand.best", String(this.best));
        } else this.newBest = false;
    }

    _stats() {
        return {
            score: this.score,
            best: this.best,
            newBest: this.newBest,
            flaps: this.flaps,
            boost: this.boostTime,
            gems: this.gems,
            pipes: this.passed,
            time: this.runTime,
        };
    }

    // ------------------------------------------------------------ vẽ
    _render(dt) {
        const ctx = this.ctx;
        const W = this.W;
        const s = this.scale;

        if (this.lite) {
            const sx = this.shake ? rand(-this.shake, this.shake) : 0;
            const sy = this.shake ? rand(-this.shake, this.shake) : 0;
            ctx.setTransform(s, 0, 0, s, sx * s, sy * s);
            this._drawLiteScene(ctx, W);
            ctx.setTransform(s, 0, 0, s, 0, 0);
            if (this.flash > 0) {
                ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.7})`;
                ctx.fillRect(0, 0, W, H);
            }
            this._drawHud(ctx, W);
            return;
        }

        const pal = paletteAt(this.dayT);
        this.pal = pal;

        const sx = this.shake ? rand(-this.shake, this.shake) : 0;
        const sy = this.shake ? rand(-this.shake, this.shake) : 0;
        const z = this.zoom;
        // zoom quanh vị trí con chim
        const cx = this.bird.x, cy = H * 0.5;
        ctx.setTransform(s * z, 0, 0, s * z, (sx + cx - cx * z) * s, (sy + cy - cy * z) * s);

        this._drawSky(ctx, pal, W);
        this._drawLayers(ctx, pal, W);
        this._drawPipes(ctx, pal);
        this._drawGround(ctx, pal, W);
        this._drawFireflies(ctx, pal, W);
        this._drawSpeedLines(ctx);
        this.particles.draw(ctx);
        this._drawBird(ctx, this.bird, this.skin, this.boosting, pal);

        // lớp phủ màn hình (không zoom)
        ctx.setTransform(s, 0, 0, s, 0, 0);
        this._drawVignette(ctx, W);
        if (this.flash > 0) {
            ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.75})`;
            ctx.fillRect(0, 0, W, H);
        }
        this._drawHud(ctx, W);
    }

    // ------------------------------------------------------------ chế độ TỐI GIẢN · SIÊU MƯỢT (<1ms/frame)
    _drawLiteScene(ctx, W) {
        // 1. Bầu trời cached + mặt trời tối giản (0 gradient tạo mới!)
        ctx.fillStyle = this._liteSky || "#63bdf9";
        ctx.fillRect(-20, -20, W + 40, H - GROUND + 30);
        const sunX = W * 0.82, sunY = 112;
        ctx.fillStyle = "rgba(255, 245, 190, 0.22)";
        ctx.beginPath(); ctx.arc(sunX, sunY, 64, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffe985";
        ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();

        // 2. Mây tối giản dạng viên thuốc phẳng (5 đám mây nhẹ tênh)
        ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
        for (let i = 0; i < 5 && i < this.clouds.length; i++) {
            const c = this.clouds[i];
            const cw = 92 * c.s, ch = 26 * c.s;
            this._roundRect(ctx, c.x - cw * 0.5, c.y, cw, ch, ch * 0.5);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(c.x - cw * 0.14, c.y + 2, ch * 0.65, 0, Math.PI * 2);
            ctx.arc(c.x + cw * 0.14, c.y + 4, ch * 0.5, 0, Math.PI * 2);
            ctx.fill();
        }

        // 3. Hai dải đồi mượt phẳng
        for (const L of this._liteHills) {
            const off = -((this.scroll * L.par) % L.tileW);
            ctx.fillStyle = L.color;
            for (let x = off - L.tileW; x < W + L.tileW; x += L.tileW) {
                ctx.save();
                ctx.translate(x, 0);
                ctx.fill(L.path);
                ctx.restore();
            }
        }

        // 4. Ống phẳng kiểu vector hiện đại (0 createLinearGradient!)
        for (const p of this.pipes) {
            const a = p.appear;
            const e = 1 - Math.pow(1 - a, 3);
            const top = p.gapY - p.gap / 2, bot = p.gapY + p.gap / 2;
            const off = (1 - e) * 260;
            const tTop = top - off, bBot = bot + off;
            const x = p.x, cx = x - CAP_OVER, cw = PIPE_W + CAP_OVER * 2;

            // thân ống trên & dưới
            ctx.fillStyle = "#36bf68";
            ctx.fillRect(x, -20, PIPE_W, tTop - CAP_H + 20);
            ctx.fillRect(x, bBot + CAP_H, PIPE_W, H - bBot);
            // dải sáng trái + bóng phải
            ctx.fillStyle = "#76ec99";
            ctx.fillRect(x + 10, -20, 14, tTop - CAP_H + 20);
            ctx.fillRect(x + 10, bBot + CAP_H, 14, H - bBot);
            ctx.fillStyle = "#228b4c";
            ctx.fillRect(x + PIPE_W - 18, -20, 18, tTop - CAP_H + 20);
            ctx.fillRect(x + PIPE_W - 18, bBot + CAP_H, 18, H - bBot);
            // viền thân
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#165430";
            ctx.strokeRect(x, -20, PIPE_W, tTop - CAP_H + 20);
            ctx.strokeRect(x, bBot + CAP_H, PIPE_W, H - bBot);

            // nắp ống trên & dưới
            for (const cy of [tTop - CAP_H, bBot]) {
                ctx.fillStyle = p.osc ? "#3cd480" : "#38c76c";
                this._roundRect(ctx, cx, cy, cw, CAP_H, 7);
                ctx.fill();
                ctx.fillStyle = "#88f7a6";
                ctx.fillRect(cx + 12, cy + 3, 16, CAP_H - 6);
                ctx.fillStyle = "#228b4c";
                ctx.fillRect(cx + cw - 20, cy + 3, 16, CAP_H - 6);
                ctx.strokeStyle = p.osc ? "#ffe26a" : "#165430";
                this._roundRect(ctx, cx, cy, cw, CAP_H, 7);
                ctx.stroke();
            }

            // kim cương phẳng sáng nét
            if (p.gem && !p.gem.taken && a > 0.6) {
                const gx = x + PIPE_W / 2;
                const gy = p.gapY + p.gem.off + Math.sin(this.time * 3 + x * 0.01) * 5;
                const gw = 12 * Math.max(0.3, Math.abs(Math.cos(this.time * 2.4)));
                ctx.fillStyle = "#5eeeff";
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(gx, gy - 15); ctx.lineTo(gx + gw, gy - 3); ctx.lineTo(gx, gy + 15); ctx.lineTo(gx - gw, gy - 3);
                ctx.closePath();
                ctx.fill(); ctx.stroke();
            }
        }

        // 5. Mặt đất tối giản (không pattern/gradient thừa)
        const y0 = H - GROUND;
        ctx.fillStyle = "#e3ba76";
        ctx.fillRect(-20, y0, W + 40, GROUND + 30);
        ctx.fillStyle = "#5dd04c";
        ctx.fillRect(-20, y0, W + 40, 20);
        ctx.fillStyle = "#9cf272";
        ctx.fillRect(-20, y0, W + 40, 6);
        ctx.fillStyle = "#3b9930";
        ctx.fillRect(-20, y0 + 20, W + 40, 4);
        // gạch chéo chạy trên dải cỏ để thấy rõ tốc độ khi tăng tốc
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        const gOff = -(this.scroll % 32);
        for (let gx = gOff - 32; gx < W + 32; gx += 32) {
            ctx.beginPath();
            ctx.moveTo(gx, y0 + 20); ctx.lineTo(gx + 10, y0 + 20); ctx.lineTo(gx + 18, y0 + 6); ctx.lineTo(gx + 8, y0 + 6);
            ctx.closePath();
            ctx.fill();
        }

        // 6. Vệt tốc độ & hạt nhẹ
        if (this.speedLines.length) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            for (const l of this.speedLines) { ctx.moveTo(l.x, l.y); ctx.lineTo(l.x + l.len, l.y); }
            ctx.stroke();
        }
        this.particles.draw(ctx);

        // 7. Chú chim phẳng sắc nét (0 gradient/frame!)
        this._drawLiteBird(ctx, this.bird, this.skin, this.boosting);
    }

    _drawLiteBird(ctx, b, skin, boost) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);

        if (boost) {
            const fl = 24 + Math.sin(this.time * 46) * 8;
            ctx.fillStyle = "#ff7828";
            ctx.beginPath(); ctx.moveTo(-17, -9); ctx.lineTo(-24 - fl, 0); ctx.lineTo(-17, 9); ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#fff199";
            ctx.beginPath(); ctx.moveTo(-17, -4.5); ctx.lineTo(-20 - fl * 0.55, 0); ctx.lineTo(-17, 4.5); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = "rgba(255, 248, 200, 0.7)";
            ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.moveTo(10, -25); ctx.quadraticCurveTo(37, -7, 39, 0); ctx.quadraticCurveTo(37, 7, 10, 25); ctx.stroke();
        }

        // đuôi
        ctx.fillStyle = skin.edge;
        ctx.beginPath();
        ctx.ellipse(-22, -3, 9, 4, -0.35, 0, Math.PI * 2);
        ctx.ellipse(-22, 4, 9, 4, 0.35, 0, Math.PI * 2);
        ctx.fill();

        // thân + mảng sáng
        ctx.fillStyle = skin.body[1];
        ctx.beginPath(); ctx.ellipse(0, 0, 22, 18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = "rgba(30,18,0,0.32)"; ctx.stroke();

        ctx.fillStyle = skin.body[0];
        ctx.beginPath(); ctx.ellipse(-4, -8, 12, 6, -0.2, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = skin.belly;
        ctx.beginPath(); ctx.ellipse(5, 8, 12, 7.5, -0.1, 0, Math.PI * 2); ctx.fill();

        // mắt
        const dead = this.state === "dying" || this.state === "over";
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.ellipse(9.5, -6, 7.5, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = "#222038"; ctx.stroke();
        if (dead) {
            ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.moveTo(7, -9); ctx.lineTo(13, -3); ctx.moveTo(13, -9); ctx.lineTo(7, -3); ctx.stroke();
        } else {
            ctx.fillStyle = "#1b1b2f";
            ctx.beginPath(); ctx.arc(11.8, -5.5, 3.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath(); ctx.arc(13, -7, 1.3, 0, Math.PI * 2); ctx.fill();
            if (boost) {
                ctx.strokeStyle = "#1b1b2f"; ctx.lineWidth = 2.4;
                ctx.beginPath(); ctx.moveTo(4, -14); ctx.lineTo(15, -11); ctx.stroke();
            }
        }

        // mỏ
        ctx.fillStyle = skin.beak[0];
        ctx.beginPath(); ctx.moveTo(14, -2.5); ctx.quadraticCurveTo(28, -4, 31, 1.5); ctx.lineTo(15, 3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = skin.beak[1];
        ctx.beginPath(); ctx.moveTo(15, 3); ctx.lineTo(28.5, 3); ctx.quadraticCurveTo(24, 9, 15, 7.5); ctx.closePath(); ctx.fill();

        // cánh
        const w = dead ? -0.6 : Math.sin(b.wing) * 0.75 - 0.1;
        ctx.save();
        ctx.translate(-2, 2);
        ctx.rotate(w);
        ctx.fillStyle = skin.wing;
        ctx.beginPath(); ctx.ellipse(-8, 0, 12.5, 7.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = skin.edge; ctx.stroke();
        ctx.restore();

        ctx.restore();
    }

    _drawSky(ctx, pal, W) {
        const g = ctx.createLinearGradient(0, 0, 0, H - GROUND);
        g.addColorStop(0, rgb(pal.top));
        g.addColorStop(1, rgb(pal.bot));
        ctx.fillStyle = g;
        ctx.fillRect(-W, -100, W * 3, H + 200);

        // sao
        if (pal.star > 0.01) {
            ctx.fillStyle = "#ffffff";
            const off = this.scroll * 0.01;
            for (const st of this.stars) {
                const tw = 0.55 + 0.45 * Math.sin(this.time * 2 + st.p);
                ctx.globalAlpha = pal.star * tw;
                const x = (((st.x * W * 1.2 - off) % (W * 1.2)) + W * 1.2) % (W * 1.2) - W * 0.1;
                ctx.fillRect(x, st.y * H, st.s, st.s);
            }
            ctx.globalAlpha = 1;
        }

        // mặt trời & mặt trăng
        const t = ((this.dayT % 1) + 1) % 1;
        const drawBody = (p, isSun) => {
            const x = W * (0.08 + 0.84 * p);
            const y = H * 0.66 - Math.sin(Math.PI * p) * H * 0.5;
            const r = isSun ? 42 : 30;
            const glow = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * (isSun ? 5 : 4));
            glow.addColorStop(0, isSun ? "rgba(255,240,180,0.55)" : "rgba(200,215,255,0.35)");
            glow.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = glow;
            ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
            const body = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
            if (isSun) {
                body.addColorStop(0, "#fffbe6");
                body.addColorStop(0.6, "#ffe27a");
                body.addColorStop(1, "#ffb43c");
            } else {
                body.addColorStop(0, "#ffffff");
                body.addColorStop(1, "#c9d3f5");
            }
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            if (!isSun) {
                ctx.fillStyle = "rgba(150,160,210,0.45)";
                for (const [dx, dy, rr] of [[-8, -6, 6], [9, 4, 4.5], [-2, 11, 3.5], [10, -10, 3]]) {
                    ctx.beginPath();
                    ctx.arc(x + dx, y + dy, rr, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        };
        if (t > 0.12 && t < 0.8) drawBody((t - 0.12) / 0.68, true);
        const mt = (t + 0.32) % 1; // trăng xuất hiện ban đêm
        if (mt < 0.5) drawBody(mt / 0.5, false);
    }

    _drawLayers(ctx, pal, W) {
        for (let li = 0; li < this.layers.length; li++) {
            const L = this.layers[li];
            const base = pal[L.key];
            const col = mix(base, pal.bot, L.fade);
            const off = -((this.scroll * L.par) % L.tileW);
            const grad = ctx.createLinearGradient(0, H * 0.35, 0, H);
            grad.addColorStop(0, rgb(mix(col, [255, 255, 255], 0.06)));
            grad.addColorStop(1, rgb(mix(col, [0, 0, 0], 0.15)));
            ctx.fillStyle = grad;
            for (let x = off - L.tileW; x < W + L.tileW; x += L.tileW) {
                ctx.save();
                ctx.translate(x, 0);
                ctx.fill(L.path);
                ctx.restore();
            }
            // mây nằm giữa lớp núi xa và lớp đồi
            if (li === 0) this._drawClouds(ctx, pal);
        }
    }

    _drawClouds(ctx, pal) {
        const traceCloud = (c, dy) => {
            ctx.beginPath();
            for (const p of c.puffs) {
                ctx.moveTo(p.x + p.r, p.y + dy);
                ctx.arc(p.x, p.y + dy, p.r, 0, Math.PI * 2);
            }
            // đáy mây phẳng mềm nối liền các bồng
            const first = c.puffs[0], last = c.puffs[c.puffs.length - 1];
            const bx = first.x, bw = last.x - first.x;
            ctx.rect(bx, dy - 4, bw, 22);
        };
        for (const c of this.clouds) {
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.scale(c.s, c.s);
            ctx.globalAlpha = pal.cloudA * 0.45;
            ctx.fillStyle = rgb(mix(pal.cloud, pal.top, 0.38));
            traceCloud(c, 7);
            ctx.fill();
            ctx.globalAlpha = pal.cloudA;
            ctx.fillStyle = rgb(pal.cloud);
            traceCloud(c, 0);
            ctx.fill();
            ctx.restore();
        }
        ctx.globalAlpha = 1;
    }

    _pipeGradient(ctx, x, w, light) {
        const dark = mix([18, 70, 40], [38, 130, 66], light);
        const midc = mix([40, 110, 70], [92, 206, 106], light);
        const hi = mix([90, 150, 120], [200, 255, 176], light);
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, rgb(dark));
        g.addColorStop(0.12, rgb(midc));
        g.addColorStop(0.3, rgb(hi));
        g.addColorStop(0.45, rgb(midc));
        g.addColorStop(0.85, rgb(dark));
        g.addColorStop(1, rgb(mix(dark, [0, 0, 0], 0.3)));
        return g;
    }

    _drawPipes(ctx, pal) {
        const light = pal.light;
        const outline = rgb(mix([6, 26, 16], [16, 60, 32], light), 0.9);
        for (const p of this.pipes) {
            const a = p.appear;
            const e = 1 - Math.pow(1 - a, 3);
            const top = p.gapY - p.gap / 2, bot = p.gapY + p.gap / 2;
            // hiệu ứng mọc ra: ống trượt vào từ trên/dưới
            const off = (1 - e) * 260;
            ctx.save();
            ctx.globalAlpha = Math.min(1, a * 1.8);
            const body = this._pipeGradient(ctx, p.x, PIPE_W, light);
            const cap = this._pipeGradient(ctx, p.x - CAP_OVER, PIPE_W + CAP_OVER * 2, light);
            ctx.lineWidth = 3;
            ctx.strokeStyle = outline;

            // ống trên
            const tTop = top - off;
            ctx.fillStyle = body;
            ctx.fillRect(p.x, -20, PIPE_W, tTop - CAP_H + 20);
            ctx.strokeRect(p.x, -20, PIPE_W, tTop - CAP_H + 20);
            ctx.fillStyle = cap;
            this._roundRect(ctx, p.x - CAP_OVER, tTop - CAP_H, PIPE_W + CAP_OVER * 2, CAP_H, 7);
            ctx.fill();
            ctx.stroke();
            // bóng dưới nắp
            ctx.fillStyle = "rgba(0,0,0,0.18)";
            ctx.fillRect(p.x + 2, tTop - CAP_H - 10, PIPE_W - 4, 10);

            // ống dưới
            const bBot = bot + off;
            ctx.fillStyle = body;
            ctx.fillRect(p.x, bBot + CAP_H, PIPE_W, H - bBot);
            ctx.strokeRect(p.x, bBot + CAP_H, PIPE_W, H - bBot);
            ctx.fillStyle = cap;
            this._roundRect(ctx, p.x - CAP_OVER, bBot, PIPE_W + CAP_OVER * 2, CAP_H, 7);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "rgba(0,0,0,0.18)";
            ctx.fillRect(p.x + 2, bBot + CAP_H, PIPE_W - 4, 10);

            // vệt sáng trên nắp
            ctx.fillStyle = "rgba(255,255,255,0.22)";
            ctx.fillRect(p.x - CAP_OVER + 6, tTop - CAP_H + 5, PIPE_W + CAP_OVER * 2 - 12, 4);
            ctx.fillRect(p.x - CAP_OVER + 6, bBot + 5, PIPE_W + CAP_OVER * 2 - 12, 4);

            // ống di động: viền cảnh báo nhấp nháy
            if (p.osc) {
                ctx.strokeStyle = `rgba(255,210,80,${0.35 + 0.25 * Math.sin(this.time * 6)})`;
                ctx.lineWidth = 2;
                this._roundRect(ctx, p.x - CAP_OVER - 3, tTop - CAP_H - 3, PIPE_W + CAP_OVER * 2 + 6, CAP_H + 6, 9);
                ctx.stroke();
                this._roundRect(ctx, p.x - CAP_OVER - 3, bBot - 3, PIPE_W + CAP_OVER * 2 + 6, CAP_H + 6, 9);
                ctx.stroke();
            }
            ctx.restore();

            // kim cương
            if (p.gem && !p.gem.taken && a > 0.6) {
                const gx = p.x + PIPE_W / 2, gy = p.gapY + p.gem.off + Math.sin(this.time * 3 + p.x * 0.01) * 5;
                this._drawGem(ctx, gx, gy);
            }
        }
    }

    _drawGem(ctx, x, y) {
        const t = this.time;
        const glow = ctx.createRadialGradient(x, y, 2, x, y, 34);
        glow.addColorStop(0, "rgba(125,249,255,0.55)");
        glow.addColorStop(1, "rgba(125,249,255,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(x - 34, y - 34, 68, 68);
        const sw = Math.cos(t * 2.4); // xoay giả 3D
        const w = 13 * Math.max(0.25, Math.abs(sw));
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(w, -4);
        ctx.lineTo(0, 16);
        ctx.lineTo(-w, -4);
        ctx.closePath();
        const g = ctx.createLinearGradient(-w, -16, w, 16);
        g.addColorStop(0, "#e9fdff");
        g.addColorStop(0.45, "#69e6ff");
        g.addColorStop(1, "#9a5cff");
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-w, -4);
        ctx.lineTo(w, -4);
        ctx.strokeStyle = "rgba(255,255,255,0.6)";
        ctx.stroke();
        // lấp lánh
        const tw = (Math.sin(t * 5) + 1) / 2;
        ctx.globalAlpha = tw;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.moveTo(9, -14); ctx.lineTo(10.5, -11); ctx.lineTo(14, -10); ctx.lineTo(10.5, -9); ctx.lineTo(9, -6); ctx.lineTo(7.5, -9); ctx.lineTo(4, -10); ctx.lineTo(7.5, -11);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    _drawGround(ctx, pal, W) {
        const y0 = H - GROUND;
        // đất
        ctx.save();
        ctx.translate(-(this.scroll % 48), y0);
        ctx.fillStyle = this.dirtPattern;
        ctx.fillRect(0, 0, W + 96, GROUND + 50);
        ctx.restore();
        const sh = ctx.createLinearGradient(0, y0, 0, H);
        sh.addColorStop(0, "rgba(90,50,10,0.0)");
        sh.addColorStop(1, "rgba(90,50,10,0.35)");
        ctx.fillStyle = sh;
        ctx.fillRect(-10, y0, W + 20, GROUND + 50);

        // cỏ
        const gTop = ctx.createLinearGradient(0, y0 - 6, 0, y0 + 20);
        gTop.addColorStop(0, "#a6f06a");
        gTop.addColorStop(1, "#4fb83a");
        ctx.fillStyle = gTop;
        ctx.fillRect(-10, y0, W + 20, 18);
        // ngọn cỏ răng cưa
        const off = -(this.scroll % 16);
        ctx.beginPath();
        for (let x = off - 16; x < W + 16; x += 16) {
            ctx.moveTo(x, y0 + 1);
            ctx.lineTo(x + 5, y0 - 7);
            ctx.lineTo(x + 9, y0 + 1);
            ctx.lineTo(x + 12, y0 - 4);
            ctx.lineTo(x + 16, y0 + 1);
        }
        ctx.fillStyle = "#8be257";
        ctx.fill();
        ctx.fillStyle = "rgba(30,90,20,0.55)";
        ctx.fillRect(-10, y0 + 18, W + 20, 4);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(-10, y0 + 2, W + 20, 2);

        // tối đi về đêm
        const dark = (1 - pal.light) * 0.85;
        if (dark > 0.01) {
            ctx.fillStyle = `rgba(14,16,48,${dark})`;
            ctx.fillRect(-10, y0 - 8, W + 20, GROUND + 60);
        }
    }

    _drawFireflies(ctx, pal, W) {
        const night = clamp((0.8 - pal.light) / 0.3, 0, 1);
        if (night <= 0.01) return;
        ctx.globalCompositeOperation = "lighter";
        for (const f of this.fireflies) {
            const x = (((f.x - this.scroll * 0.6) % (W + 200)) + W + 200) % (W + 200) - 100;
            const y = f.y + Math.sin(this.time * f.s + f.p) * 14;
            const a = night * (0.4 + 0.6 * Math.max(0, Math.sin(this.time * 2.2 * f.s + f.p)));
            const g = ctx.createRadialGradient(x, y, 0, x, y, 10);
            g.addColorStop(0, `rgba(220,255,140,${a})`);
            g.addColorStop(1, "rgba(220,255,140,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x - 10, y - 10, 20, 20);
        }
        ctx.globalCompositeOperation = "source-over";
    }

    _drawSpeedLines(ctx) {
        if (!this.speedLines.length) return;
        ctx.lineCap = "round";
        for (const l of this.speedLines) {
            const g = ctx.createLinearGradient(l.x, 0, l.x + l.len, 0);
            g.addColorStop(0, `rgba(255,255,255,${l.a})`);
            g.addColorStop(1, "rgba(255,255,255,0)");
            ctx.strokeStyle = g;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(l.x, l.y);
            ctx.lineTo(l.x + l.len, l.y);
            ctx.stroke();
        }
    }

    _drawBird(ctx, b, skin, boost, pal) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);

        // hào quang + sóng xung kích khi tăng tốc / ban đêm
        const auraA = boost ? 0.6 + 0.2 * Math.sin(this.time * 22) : clamp(0.8 - pal.light, 0, 0.35);
        if (auraA > 0.02) {
            const c = skin.trail;
            const g = ctx.createRadialGradient(0, 0, 8, 0, 0, boost ? 58 : 40);
            g.addColorStop(0, rgb(c, auraA));
            g.addColorStop(1, rgb(c, 0));
            ctx.fillStyle = g;
            ctx.fillRect(-66, -66, 132, 132);
        }
        if (boost) {
            // ngọn lửa phản lực phía đuôi
            const fl = 26 + Math.sin(this.time * 48) * 10;
            const fg = ctx.createLinearGradient(-16, 0, -24 - fl, 0);
            fg.addColorStop(0, "rgba(255,255,220,0.95)");
            fg.addColorStop(0.45, "rgba(255,165,40,0.85)");
            fg.addColorStop(1, "rgba(255,60,20,0)");
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.moveTo(-18, -8);
            ctx.quadraticCurveTo(-24 - fl * 0.6, 0, -24 - fl, 0);
            ctx.quadraticCurveTo(-24 - fl * 0.6, 0, -18, 8);
            ctx.closePath();
            ctx.fill();

            // nón khí động học phía trước mỏ
            ctx.save();
            ctx.strokeStyle = "rgba(255,245,200,0.65)";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(8, -28);
            ctx.quadraticCurveTo(38, -8, 40, 0);
            ctx.quadraticCurveTo(38, 8, 8, 28);
            ctx.stroke();
            ctx.restore();
        }

        // đuôi
        ctx.fillStyle = skin.edge;
        for (const [x, y, rot] of [[-22, -4, -0.45], [-24, 1, 0], [-21, 6, 0.45]]) {
            ctx.beginPath();
            ctx.ellipse(x, y, 10, 4.2, rot, 0, Math.PI * 2);
            ctx.fill();
        }

        // thân
        const body = ctx.createRadialGradient(-6, -9, 2, 0, 0, 27);
        body.addColorStop(0, skin.body[0]);
        body.addColorStop(0.55, skin.body[1]);
        body.addColorStop(1, skin.body[2]);
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(0, 0, 22, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(40,20,0,0.28)";
        ctx.stroke();

        // bụng
        ctx.fillStyle = skin.belly;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.ellipse(5, 7.5, 13, 8.5, -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // má hồng
        ctx.fillStyle = skin.cheek;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(5, 3, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // mắt
        const dead = this.state === "dying" || this.state === "over";
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(9.5, -6, 7.6, 8.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(30,20,40,0.6)";
        ctx.stroke();
        if (dead) {
            ctx.strokeStyle = "#1b1b2f";
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(7, -9); ctx.lineTo(13, -3);
            ctx.moveTo(13, -9); ctx.lineTo(7, -3);
            ctx.stroke();
        } else {
            const look = clamp(b.vy / 900, -0.6, 0.6) * 2.5;
            ctx.fillStyle = "#1b1b2f";
            ctx.beginPath();
            ctx.arc(11.6, -5.5 + look, boost ? 3 : 3.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(12.9, -7 + look, 1.35, 0, Math.PI * 2);
            ctx.fill();
            if (boost) { // lông mày quyết tâm
                ctx.strokeStyle = "#1b1b2f";
                ctx.lineWidth = 2.4;
                ctx.beginPath();
                ctx.moveTo(4, -14); ctx.lineTo(15, -11);
                ctx.stroke();
            }
        }

        // mỏ
        ctx.fillStyle = skin.beak[0];
        ctx.beginPath();
        ctx.moveTo(14, -2.5);
        ctx.quadraticCurveTo(28, -4, 31, 1.5);
        ctx.lineTo(15, 3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = skin.beak[1];
        ctx.beginPath();
        ctx.moveTo(15, 3);
        ctx.lineTo(28.5, 3);
        ctx.quadraticCurveTo(24, 9, 15, 7.5);
        ctx.closePath();
        ctx.fill();

        // cánh
        const w = dead ? -0.6 : Math.sin(b.wing) * 0.75 - 0.1;
        ctx.save();
        ctx.translate(-2, 2);
        ctx.rotate(w);
        const wg = ctx.createLinearGradient(-18, -6, 0, 8);
        wg.addColorStop(0, skin.wing);
        wg.addColorStop(1, skin.edge);
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.ellipse(-8, 0, 12.5, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(40,20,0,0.3)";
        ctx.stroke();
        ctx.restore();

        ctx.restore();
    }

    _drawVignette(ctx, W) {
        const boostK = clamp((this.speedMul - 1) / 0.8, 0, 1);
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, boostK > 0.05 ? `rgba(255,${(110 - 40 * boostK) | 0},30,${0.12 + 0.28 * boostK})` : "rgba(0,0,20,0.28)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }

    _drawHud(ctx, W) {
        const st = this.state;
        if (st === "play" || st === "dying") {
            // điểm
            ctx.textAlign = "center";
            ctx.textBaseline = "alphabetic";
            ctx.font = '800 76px "Baloo 2", system-ui, sans-serif';
            ctx.lineJoin = "round";
            ctx.lineWidth = 10;
            ctx.strokeStyle = "rgba(20,18,50,0.65)";
            ctx.strokeText(String(this.score), W / 2, 96);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(String(this.score), W / 2, 96);

            // thanh năng lượng tăng tốc
            const bw = 190, bh = 14, bx = W / 2 - bw / 2, by = 116;
            ctx.fillStyle = "rgba(10,12,40,0.45)";
            this._roundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 10);
            ctx.fill();
            const eg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
            eg.addColorStop(0, "#ff5e3a");
            eg.addColorStop(1, "#ffd23d");
            ctx.fillStyle = eg;
            if (this.energy > 0.005) {
                this._roundRect(ctx, bx, by, bw * this.energy, bh, 7);
                ctx.fill();
            }
            ctx.font = '700 15px "Be Vietnam Pro", system-ui, sans-serif';
            ctx.fillStyle = "rgba(255,255,255,0.9)";
            ctx.textAlign = "right";
            ctx.fillText("✊", bx - 10, by + 13);
            if (this.boosting) {
                const pulse = 1 + 0.08 * Math.sin(this.time * 18);
                ctx.save();
                ctx.translate(bx + bw + 34, by + 8);
                ctx.scale(pulse, pulse);
                ctx.textAlign = "center";
                ctx.font = '800 26px "Baloo 2", system-ui, sans-serif';
                ctx.lineWidth = 6;
                ctx.strokeStyle = "rgba(120,30,0,0.8)";
                ctx.strokeText("×2", 0, 9);
                ctx.fillStyle = "#ffd23d";
                ctx.fillText("×2", 0, 9);
                ctx.restore();
            }
        }

        if (this.countdown > 0) {
            const n = Math.ceil(this.countdown);
            const f = this.countdown - Math.floor(this.countdown);
            ctx.save();
            ctx.translate(W / 2, H * 0.45);
            const sc = 1 + f * 0.6;
            ctx.scale(sc, sc);
            ctx.globalAlpha = Math.min(1, f * 2 + 0.2);
            ctx.textAlign = "center";
            ctx.font = '800 120px "Baloo 2", system-ui, sans-serif';
            ctx.lineWidth = 12;
            ctx.strokeStyle = "rgba(20,18,50,0.7)";
            ctx.strokeText(String(n), 0, 40);
            ctx.fillStyle = "#ffe36b";
            ctx.fillText(String(n), 0, 40);
            ctx.restore();
        }
    }

    _roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
        else ctx.rect(x, y, w, h);
    }
}
