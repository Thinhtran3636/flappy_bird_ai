// =====================================================================
//  hand-tracker.js — Camera nhẹ 320x240 + ImageBitmap gửi Worker +
//  phản hồi cử chỉ TỨC THÌ (0 khung trễ!)
//  (Phiên bản đường dẫn phẳng dùng cho GitHub Pages)
// =====================================================================

const S = 416;
const MODEL_URL = new URL("./best_v3.onnx", import.meta.url).href;
const MLP_URL = new URL("./gesture_v3_weights.json", import.meta.url).href;
const MODEL_SIZE_HINT = 12056509;

const BONES = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
const TIPS = new Set([4, 8, 12, 16, 20]);

const STATE_COLOR = {
    pinch: "#4ef0ff",
    open: "#7dff8f",
    fist: "#ff8c38",
    none: "#ffffff",
};

async function fetchWithProgress(url, onProgress, sizeHint) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Không tải được ${url.split("/").pop()} (HTTP ${res.status})`);
    const total = Number(res.headers.get("content-length")) || sizeHint || 0;
    if (!res.body || !res.body.getReader) {
        const buf = await res.arrayBuffer();
        onProgress?.(1);
        return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        if (total) onProgress?.(Math.min(0.99, got / total));
    }
    const out = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    onProgress?.(1);
    return out.buffer;
}

export class HandTracker {
    constructor({ video, overlay }) {
        this.video = video;
        this.overlay = overlay;
        this.octx = overlay.getContext("2d");

        // dự phòng cho trình duyệt cũ không có OffscreenCanvas trong Worker
        this.fallbackCanvas = null;
        this.fallbackCtx = null;
        this.fallbackBuf = null;
        this._lutNormal = Float32Array.from({ length: 256 }, (_, i) => i / 255);
        this._lutBright = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 0.55));

        this.worker = null;
        this.useOffscreen = false;
        this.ready = false;
        this.backend = "";
        this.benchMs = 0;
        this.classes = ["Chum_tay", "Mo_tay", "Nam_dam"];
        this.idxPinch = 0;
        this.idxOpen = 1;
        this.idxFist = 2;

        this.stream = null;
        this.running = false;
        this.busy = false;
        this.capturing = false;
        this.lastVideoTime = -1;
        this.reqId = 0;

        // cài đặt
        this.threshold = 0.55;
        this.repeat = false;
        this.repeatMs = 360;
        this.showSkeleton = true;
        this.compact = false;
        this.lowLight = false;
        this.backendMode = "auto";

        // trạng thái cử chỉ
        this.probs = [0, 0, 0];   // dùng để vẽ thanh phần trăm mượt
        this.raw = [0, 0, 0];     // dùng để kích hoạt TỨC THÌ (0 độ trễ EMA!)
        this.hand = false;
        this.lastHandTime = 0;
        this.pinchHeld = false;
        this.boostHeld = false;
        this.lastFlap = 0;
        this.state = "none";
        this.lastResult = null;

        // thống kê
        this.fps = 0;
        this.ms = 0;
        this._fpsN = 0;
        this._fpsT = performance.now();

        // callback
        this.onFlap = null;
        this.onBoost = null;
        this.onUpdate = null;
        this.onPresence = null;

        this._loop = this._loop.bind(this);
    }

    // ------------------------------------------------------------ models
    async load(onProgress, onStatus, backendMode = "auto") {
        this.backendMode = backendMode;
        const [modelBuf, mlp] = await Promise.all([
            fetchWithProgress(MODEL_URL, (p) => onProgress?.(p * 0.8), MODEL_SIZE_HINT),
            fetch(MLP_URL).then((r) => {
                if (!r.ok) throw new Error("Không tải được gesture_v3_weights.json");
                return r.json();
            }),
        ]);
        this.classes = mlp.classes;
        this.idxPinch = this.classes.indexOf("Chum_tay");
        this.idxOpen = this.classes.indexOf("Mo_tay");
        this.idxFist = this.classes.indexOf("Nam_dam");

        this.worker = new Worker(new URL("./hand-worker.js?v=3", import.meta.url), { type: "module" });
        await new Promise((resolve, reject) => {
            this.worker.onmessage = (e) => {
                const m = e.data;
                if (m.type === "status") onStatus?.(m.text);
                else if (m.type === "ready") {
                    this.backend = m.backend;
                    this.benchMs = m.benchMs || 0;
                    this.useOffscreen = !!m.offscreen && typeof createImageBitmap === "function";
                    this.ready = true;
                    onProgress?.(1);
                    resolve();
                } else if (m.type === "error") reject(new Error(m.message));
            };
            this.worker.onerror = (e) => reject(new Error(e.message || "Worker lỗi"));
            this.worker.postMessage(
                { type: "init", model: modelBuf, mlp, imgSize: S, threads: !!self.crossOriginIsolated, backendMode },
                [modelBuf]
            );
        });
        this.worker.onmessage = (e) => this._onMessage(e.data);
    }

    async switchBackend(backendMode, onStatus) {
        if (!this.worker || !this.ready) return;
        this.backendMode = backendMode;
        this.ready = false;
        this.busy = false;
        await new Promise((resolve, reject) => {
            const prev = this.worker.onmessage;
            this.worker.onmessage = (e) => {
                const m = e.data;
                if (m.type === "status") onStatus?.(m.text);
                else if (m.type === "ready") {
                    this.backend = m.backend;
                    this.benchMs = m.benchMs || 0;
                    this.ready = true;
                    this.worker.onmessage = prev;
                    resolve();
                } else if (m.type === "error") {
                    this.ready = true;
                    this.worker.onmessage = prev;
                    reject(new Error(m.message));
                }
            };
            this.worker.postMessage({ type: "switchBackend", backendMode });
        });
    }

    // ------------------------------------------------------------ camera
    async startCamera(deviceId) {
        if (!window.isSecureContext) throw new Error("INSECURE");
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("NO_CAMERA_API");
        this.stopCamera();
        // 320x240: giải mã nhanh gấp 4 lần 640x480 mà vẫn đủ nét cho bàn tay!
        const video = deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } }
            : { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } };
        this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        this.video.srcObject = this.stream;
        await new Promise((r) => {
            if (this.video.readyState >= 2) r();
            else this.video.onloadeddata = () => r();
        });
        try { await this.video.play(); } catch (_) {}
        this.running = true;
        this.lastHandTime = performance.now();
        requestAnimationFrame(this._loop);
    }

    stopCamera() {
        this.running = false;
        if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.video.srcObject = null;
        this._release();
    }

    async listCameras() {
        try {
            const all = await navigator.mediaDevices.enumerateDevices();
            return all.filter((d) => d.kind === "videoinput");
        } catch (_) {
            return [];
        }
    }

    get activeDeviceId() {
        const t = this.stream?.getVideoTracks()[0];
        return t?.getSettings?.().deviceId || "";
    }

    // ------------------------------------------------------------ loop
    _loop() {
        if (!this.running) return;
        const v = this.video;
        const now = performance.now();

        if (this.ready && !this.busy && !this.capturing && v.readyState >= 2 && v.videoWidth > 0 && v.currentTime !== this.lastVideoTime) {
            this.lastVideoTime = v.currentTime;
            this._send();
        }

        if (this.repeat && this.pinchHeld && now - this.lastFlap > this.repeatMs) {
            this.lastFlap = now;
            this.onFlap?.("repeat");
        }

        if (this.hand && now - this.lastHandTime > 450) {
            this.hand = false;
            this._release();
            this.onPresence?.(false);
        }

        requestAnimationFrame(this._loop);
    }

    _send() {
        const v = this.video;
        const needSkeleton = this.showSkeleton && !this.compact;

        if (this.useOffscreen) {
            // Nhanh nhất: chụp ImageBitmap bất đồng bộ, KHÔNG chặn luồng vẽ game!
            this.capturing = true;
            createImageBitmap(v).then((bitmap) => {
                this.capturing = false;
                if (!this.running || !this.ready) { bitmap.close(); return; }
                this.busy = true;
                this.worker.postMessage(
                    {
                        type: "inferBitmap",
                        id: ++this.reqId,
                        bitmap,
                        opts: { lowLight: this.lowLight, conf: 0.45, needSkeleton },
                    },
                    [bitmap]
                );
            }).catch(() => {
                this.capturing = false;
            });
            return;
        }

        // Dự phòng cho trình duyệt cũ không hỗ trợ OffscreenCanvas trong Worker
        if (!this.fallbackCanvas) {
            this.fallbackCanvas = document.createElement("canvas");
            this.fallbackCanvas.width = this.fallbackCanvas.height = S;
            this.fallbackCtx = this.fallbackCanvas.getContext("2d", { willReadFrequently: true });
            this.fallbackBuf = new Float32Array(3 * S * S);
        }
        if (!this.fallbackBuf) return;
        const vw = v.videoWidth, vh = v.videoHeight;
        const scale = S / Math.max(vw, vh);
        const nw = Math.round(vw * scale), nh = Math.round(vh * scale);
        const px = Math.floor((S - nw) / 2), py = Math.floor((S - nh) / 2);

        const c = this.fallbackCtx;
        c.fillStyle = "rgb(114,114,114)";
        c.fillRect(0, 0, S, S);
        c.drawImage(v, px, py, nw, nh);
        const d = c.getImageData(0, 0, S, S).data;
        const buf = this.fallbackBuf;
        const lut = this.lowLight ? this._lutBright : this._lutNormal;
        const plane = S * S;
        for (let i = 0, j = 0; i < plane; i++, j += 4) {
            buf[i] = lut[d[j]];
            buf[i + plane] = lut[d[j + 1]];
            buf[i + 2 * plane] = lut[d[j + 2]];
        }
        this.busy = true;
        this.fallbackBuf = null;
        this.worker.postMessage(
            { type: "infer", id: ++this.reqId, input: buf, meta: { scale, px, py, conf: 0.45, needSkeleton } },
            [buf.buffer]
        );
    }

    _onMessage(m) {
        if (m.type !== "result") return;
        if (m.input) this.fallbackBuf = m.input;
        this.busy = false;
        if (m.error) { console.warn("[hand]", m.error); return; }

        const r = m.result;
        this.ms = r.ms;
        this._fpsN++;
        const now = performance.now();
        if (now - this._fpsT >= 1000) {
            this.fps = Math.round((this._fpsN * 1000) / (now - this._fpsT));
            this._fpsN = 0;
            this._fpsT = now;
        }
        this.lastResult = r;
        this._process(r, now);
        if (!this.compact) this._draw(r);
        this.onUpdate?.(this);
    }

    _process(r, now) {
        if (!r.hand) {
            this.raw = [0, 0, 0];
            this.probs = this.probs.map((v) => v * 0.55);
            if (this.pinchHeld || this.boostHeld) this._release();
            this.state = "none";
            return;
        }

        if (!this.hand) {
            this.hand = true;
            this.onPresence?.(true);
        }
        this.lastHandTime = now;

        // PHẢN HỒI TỨC THÌ trên xác suất thô (không còn trễ 1-2 frame do EMA!)
        const pinch = r.probs[this.idxPinch];
        const open = r.probs[this.idxOpen];
        const fist = r.probs[this.idxFist];
        this.raw = [pinch, open, fist];
        // Thanh hiển thị làm mượt nhẹ cho đỡ giật mắt
        this.probs = [
            this.probs[0] + 0.75 * (pinch - this.probs[0]),
            this.probs[1] + 0.75 * (open - this.probs[1]),
            this.probs[2] + 0.75 * (fist - this.probs[2]),
        ];

        const on = this.threshold;
        const off = Math.max(0.22, on - 0.22);

        // 1. Chụm tay -> Nhảy ngay ở khung đầu tiên!
        if (!this.pinchHeld && pinch >= on && pinch > fist) {
            if (this.boostHeld) {
                this.boostHeld = false;
                this.onBoost?.(false);
            }
            this.pinchHeld = true;
            this.lastFlap = now;
            this.onFlap?.("pinch");
        } else if (this.pinchHeld && (pinch < off || open >= 0.45)) {
            this.pinchHeld = false;
        }

        // 2. Nắm đấm -> Tăng tốc ngay ở khung đầu tiên!
        if (!this.boostHeld && fist >= on && fist > pinch) {
            this.pinchHeld = false;
            this.boostHeld = true;
            this.onBoost?.(true);
        } else if (this.boostHeld && (fist < off || open >= 0.45)) {
            this.boostHeld = false;
            this.onBoost?.(false);
        }

        this.state = this.pinchHeld ? "pinch" : this.boostHeld ? "fist" : "open";
    }

    _release() {
        this.pinchHeld = false;
        if (this.boostHeld) {
            this.boostHeld = false;
            this.onBoost?.(false);
        }
        this.state = "none";
    }

    // ------------------------------------------------------------ overlay (không shadowBlur, dpr=1 -> siêu nhẹ)
    _draw(r) {
        const cv = this.overlay;
        const cw = cv.clientWidth | 0, ch = cv.clientHeight | 0;
        if (!cw || !ch) return;
        if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
        const g = this.octx;
        g.clearRect(0, 0, cw, ch);
        if (!r.hand || !r.kpts || !this.showSkeleton) return;

        const vw = this.video.videoWidth, vh = this.video.videoHeight;
        const s = Math.max(cw / vw, ch / vh);
        const ox = (cw - vw * s) / 2, oy = (ch - vh * s) / 2;
        const k = r.kpts;
        const col = STATE_COLOR[this.state] || "#fff";

        g.lineCap = "round";
        g.strokeStyle = col;
        g.lineWidth = 2.2;
        g.beginPath();
        for (let i = 0; i < BONES.length; i++) {
            const a = BONES[i][0] * 2, b = BONES[i][1] * 2;
            g.moveTo(cw - (k[a] * s + ox), k[a + 1] * s + oy);
            g.lineTo(cw - (k[b] * s + ox), k[b + 1] * s + oy);
        }
        g.stroke();

        // 21 chấm khớp (5 đầu ngón trắng sáng)
        g.fillStyle = col;
        g.beginPath();
        for (let i = 0; i < 21; i++) {
            if (TIPS.has(i)) continue;
            const x = cw - (k[2 * i] * s + ox), y = k[2 * i + 1] * s + oy;
            g.moveTo(x + 2.5, y);
            g.arc(x, y, 2.5, 0, Math.PI * 2);
        }
        g.fill();

        g.fillStyle = "#ffffff";
        g.beginPath();
        for (const i of TIPS) {
            const x = cw - (k[2 * i] * s + ox), y = k[2 * i + 1] * s + oy;
            g.moveTo(x + 3.6, y);
            g.arc(x, y, 3.6, 0, Math.PI * 2);
        }
        g.fill();
    }
}
