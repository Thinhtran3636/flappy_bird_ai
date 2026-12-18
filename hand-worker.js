// =====================================================================
//  hand-worker.js — chạy AI hoàn toàn ngoài luồng game (Web Worker)
//  - Tiền xử lý ảnh ngay trong Worker (OffscreenCanvas + ImageBitmap)
//  - Tự đo tốc độ WebGPU vs WASM để chọn backend nhanh nhất cho máy
//  - Tầng 1: best_v3.onnx (YOLO11n-pose 416x416) -> 21 khớp tay
//  - Tầng 2: gesture_v3_weights.json (MLP 57 -> 128 -> 64 -> 3) -> cử chỉ
// =====================================================================

const ORT_VERSION = "1.20.1";
const ORT_SOURCES = [
    `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`,
    `https://unpkg.com/onnxruntime-web@${ORT_VERSION}/dist/`,
];

const TIPS = [4, 8, 12, 16, 20];
const TIP_PAIRS = [[4, 8], [4, 12], [8, 12], [12, 16], [16, 20]];

const LUT_NORMAL = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const LUT_BRIGHT = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 0.55));

let S = 416;
let ort = null;
let ortLoadedFile = "";
let session = null;
let inputName = "images";
let outputName = "output0";
let backend = "WASM";
let mlp = null;

// bộ đệm tái sử dụng (0 cấp phát mỗi khung hình)
let offCanvas = null;
let offCtx = null;
let tensorBuf = null;
let featBuf = new Float32Array(57);
let relBuf = new Float32Array(42);
let kptsBuf = new Float32Array(42);

// ---------------------------------------------------------------------
async function loadOrt(preferWebGpu) {
    const file = preferWebGpu ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs";
    if (ort && ortLoadedFile === file) return;
    let lastErr = null;
    for (const base of ORT_SOURCES) {
        try {
            const mod = await import(base + file);
            ort = mod.InferenceSession ? mod : mod.default;
            ort.env.wasm.wasmPaths = base;
            ort.env.logLevel = "error";
            ortLoadedFile = file;
            return base;
        } catch (e) {
            lastErr = e;
        }
    }
    throw new Error("Không tải được onnxruntime-web: " + (lastErr?.message || lastErr));
}

function initBuffers(size) {
    S = size;
    tensorBuf = new Float32Array(3 * S * S);
    if (typeof OffscreenCanvas !== "undefined") {
        offCanvas = new OffscreenCanvas(S, S);
        offCtx = offCanvas.getContext("2d", { willReadFrequently: true });
    }
}

function buildMlp(w) {
    const flat = (m) => Float32Array.from(m.flat());
    mlp = {
        classes: w.classes,
        w1: flat(w.w1), b1: Float32Array.from(w.b1), n1: w.b1.length,
        w2: flat(w.w2), b2: Float32Array.from(w.b2), n2: w.b2.length,
        w3: flat(w.w3), b3: Float32Array.from(w.b3), n3: w.b3.length,
        h1: new Float32Array(w.b1.length),
        h2: new Float32Array(w.b2.length),
        z: new Float32Array(w.b3.length),
    };
}

function denseInto(x, W, b, out, relu) {
    const nIn = x.length;
    const nOut = out.length;
    for (let o = 0; o < nOut; o++) {
        let s = b[o];
        const off = o * nIn;
        for (let i = 0; i < nIn; i++) s += W[off + i] * x[i];
        out[o] = relu && s < 0 ? 0 : s;
    }
}

function mlpForward(feat) {
    denseInto(feat, mlp.w1, mlp.b1, mlp.h1, true);
    denseInto(mlp.h1, mlp.w2, mlp.b2, mlp.h2, true);
    denseInto(mlp.h2, mlp.w3, mlp.b3, mlp.z, false);
    const z = mlp.z;
    let m = -Infinity;
    for (let i = 0; i < z.length; i++) if (z[i] > m) m = z[i];
    let sum = 0;
    const p = new Array(z.length);
    for (let i = 0; i < z.length; i++) {
        const e = Math.exp(z[i] - m);
        p[i] = e;
        sum += e;
    }
    for (let i = 0; i < p.length; i++) p[i] /= sum;
    return p;
}

// Giống hệt extract_features_v3() trong Python (không cấp phát mảng mới)
function extractFeatures(k) {
    const x0 = k[0], y0 = k[1];
    let scale = 0;
    for (let i = 0; i < 21; i++) {
        const rx = k[2 * i] - x0;
        const ry = k[2 * i + 1] - y0;
        relBuf[2 * i] = rx;
        relBuf[2 * i + 1] = ry;
        const d = Math.hypot(rx, ry);
        if (d > scale) scale = d;
    }
    const inv = 1 / (scale + 1e-6);
    for (let i = 0; i < 42; i++) {
        const v = relBuf[i] * inv;
        relBuf[i] = v;
        featBuf[i] = v;
    }
    let j = 42;
    const p9x = relBuf[18], p9y = relBuf[19];
    for (let idx = 0; idx < 5; idx++) {
        const t = TIPS[idx];
        featBuf[j++] = Math.hypot(relBuf[2 * t], relBuf[2 * t + 1]);
    }
    for (let idx = 0; idx < 5; idx++) {
        const t = TIPS[idx];
        featBuf[j++] = Math.hypot(relBuf[2 * t] - p9x, relBuf[2 * t + 1] - p9y);
    }
    for (let idx = 0; idx < 5; idx++) {
        const a = TIP_PAIRS[idx][0], b = TIP_PAIRS[idx][1];
        featBuf[j++] = Math.hypot(relBuf[2 * a] - relBuf[2 * b], relBuf[2 * a + 1] - relBuf[2 * b + 1]);
    }
    return featBuf;
}

// Tiền xử lý ImageBitmap -> tensor CHW Float32 ngay trong Worker (không chặn luồng game!)
function bitmapToTensor(bitmap, lowLight) {
    const vw = bitmap.width, vh = bitmap.height;
    const scale = S / Math.max(vw, vh);
    const nw = Math.round(vw * scale), nh = Math.round(vh * scale);
    const px = Math.floor((S - nw) / 2), py = Math.floor((S - nh) / 2);

    offCtx.fillStyle = "rgb(114,114,114)";
    offCtx.fillRect(0, 0, S, S);
    offCtx.drawImage(bitmap, px, py, nw, nh);
    const d = offCtx.getImageData(0, 0, S, S).data;

    const lut = lowLight ? LUT_BRIGHT : LUT_NORMAL;
    const plane = S * S;
    const plane2 = plane * 2;
    for (let i = 0, j = 0; i < plane; i++, j += 4) {
        tensorBuf[i] = lut[d[j]];
        tensorBuf[i + plane] = lut[d[j + 1]];
        tensorBuf[i + plane2] = lut[d[j + 2]];
    }
    return { scale, px, py, vw, vh };
}

function decode(d, dims, meta) {
    let C, N, colMajor;
    if (dims[1] <= dims[2]) { C = dims[1]; N = dims[2]; colMajor = true; }
    else { N = dims[1]; C = dims[2]; colMajor = false; }

    const confMin = meta.conf ?? 0.45;
    let best = -1, bestConf = 0;

    if (colMajor) {
        const c4 = 4 * N;
        for (let i = 0; i < N; i++) {
            const c = d[c4 + i];
            if (c > bestConf) { bestConf = c; best = i; }
        }
    } else {
        for (let i = 0; i < N; i++) {
            const c = d[i * C + 4];
            if (c > bestConf) { bestConf = c; best = i; }
        }
    }

    if (best < 0 || bestConf < confMin) return { hand: false, conf: bestConf };

    const at = colMajor ? (c, i) => d[c * N + i] : (c, i) => d[i * C + c];
    const cx = at(0, best), cy = at(1, best), bw = at(2, best), bh = at(3, best);
    const invScale = 1 / meta.scale;
    const stride = (C - 5) / 21;

    for (let k = 0; k < 21; k++) {
        const base = 5 + k * stride;
        kptsBuf[2 * k] = (at(base, best) - meta.px) * invScale;
        kptsBuf[2 * k + 1] = (at(base + 1, best) - meta.py) * invScale;
    }

    const probs = mlpForward(extractFeatures(kptsBuf));
    return {
        hand: true,
        conf: bestConf,
        box: [
            (cx - bw * 0.5 - meta.px) * invScale,
            (cy - bh * 0.5 - meta.py) * invScale,
            (cx + bw * 0.5 - meta.px) * invScale,
            (cy + bh * 0.5 - meta.py) * invScale,
        ],
        kpts: meta.needSkeleton ? Array.from(kptsBuf) : null,
        probs,
    };
}

// ---------------------------------------------------------------------
async function tryCreateAndBench(modelBytes, ep, threads) {
    ort.env.wasm.numThreads = threads;
    const s = await ort.InferenceSession.create(modelBytes, {
        executionProviders: [ep],
        graphOptimizationLevel: "all",
    });
    const inName = s.inputNames[0];
    const outName = s.outputNames[0];
    const dummy = new ort.Tensor("float32", tensorBuf.fill(0.447), [1, 3, S, S]);
    // 2 lần chạy thử: lần 1 biên dịch shader/JIT, lần 2 đo tốc độ thực
    const o1 = await s.run({ [inName]: dummy });
    const out1 = o1[outName];
    if (!out1 || !out1.dims || out1.dims.length !== 3) {
        if (s.release) await s.release();
        throw new Error("Output ONNX không đúng định dạng YOLO-pose");
    }
    if (out1.dispose) out1.dispose();

    const t0 = performance.now();
    const o2 = await s.run({ [inName]: dummy });
    const out2 = o2[outName];
    const _sync = out2.data ? out2.data[0] : 0; // chắc chắn đã đọc xong về CPU
    const ms = performance.now() - t0;
    if (out2?.dispose) out2.dispose();

    return { s, inName, outName, ms, _sync };
}

async function createBestSession(modelBytes, mode, canThread) {
    if (session && session.release) {
        try { await session.release(); } catch (_) {}
        session = null;
    }

    const hasGpu = !!(self.navigator && self.navigator.gpu);
    const wantGpu = (mode === "webgpu" || mode === "auto") && hasGpu;
    const maxThreads = canThread ? Math.min(4, self.navigator.hardwareConcurrency || 2) : 1;

    let gpuRes = null;
    if (wantGpu) {
        try {
            self.postMessage({ type: "status", text: "Đang kiểm tra tốc độ WebGPU…" });
            await loadOrt(true);
            gpuRes = await tryCreateAndBench(modelBytes, "webgpu", 1);
            // Nếu user chọn ép WebGPU HOẶC WebGPU đủ nhanh (<= 45ms) -> dùng luôn!
            if (mode === "webgpu" || gpuRes.ms <= 45) {
                session = gpuRes.s; inputName = gpuRes.inName; outputName = gpuRes.outName;
                backend = "WebGPU";
                return gpuRes.ms;
            }
        } catch (e) {
            console.warn("[hand-worker] WebGPU không khả dụng:", e);
        }
    }

    // Thử WASM (CPU) để dùng hoặc so sánh tốc độ nếu WebGPU bị chậm
    self.postMessage({ type: "status", text: "Đang kiểm tra tốc độ CPU (WASM)…" });
    if (!ort) await loadOrt(false);
    const threadTries = maxThreads > 1 ? [maxThreads, 1] : [1];
    let wasmRes = null;
    let lastErr = null;
    for (const th of threadTries) {
        try {
            wasmRes = await tryCreateAndBench(modelBytes, "wasm", th);
            wasmRes.label = th > 1 ? `CPU×${th}` : "CPU";
            break;
        } catch (e) {
            lastErr = e;
            console.warn(`[hand-worker] WASM (${th} luồng) lỗi:`, e);
        }
    }

    if (gpuRes && wasmRes) {
        // Chọn backend có độ trễ thấp hơn
        if (wasmRes.ms < gpuRes.ms) {
            if (gpuRes.s.release) await gpuRes.s.release();
            session = wasmRes.s; inputName = wasmRes.inName; outputName = wasmRes.outName;
            backend = wasmRes.label;
            return wasmRes.ms;
        } else {
            if (wasmRes.s.release) await wasmRes.s.release();
            session = gpuRes.s; inputName = gpuRes.inName; outputName = gpuRes.outName;
            backend = "WebGPU";
            return gpuRes.ms;
        }
    }
    if (wasmRes) {
        session = wasmRes.s; inputName = wasmRes.inName; outputName = wasmRes.outName;
        backend = wasmRes.label;
        return wasmRes.ms;
    }
    if (gpuRes) {
        session = gpuRes.s; inputName = gpuRes.inName; outputName = gpuRes.outName;
        backend = "WebGPU";
        return gpuRes.ms;
    }
    throw lastErr || new Error("Không khởi tạo được model AI");
}

async function inferBitmap(bitmap, opts) {
    const t0 = performance.now();
    const meta = bitmapToTensor(bitmap, opts.lowLight);
    bitmap.close();
    meta.conf = opts.conf;
    meta.needSkeleton = opts.needSkeleton;

    const tensor = new ort.Tensor("float32", tensorBuf, [1, 3, S, S]);
    const out = await session.run({ [inputName]: tensor });
    const o = out[outputName];
    const res = decode(o.data, o.dims, meta);
    if (o.dispose) o.dispose();
    res.ms = performance.now() - t0;
    return res;
}

async function inferBuffer(input, meta) {
    const t0 = performance.now();
    const tensor = new ort.Tensor("float32", input, [1, 3, S, S]);
    const out = await session.run({ [inputName]: tensor });
    const o = out[outputName];
    const res = decode(o.data, o.dims, meta);
    if (o.dispose) o.dispose();
    res.ms = performance.now() - t0;
    return res;
}

// ---------------------------------------------------------------------
let cachedModelBytes = null;
let cachedCanThread = false;

self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === "init") {
        try {
            initBuffers(m.imgSize || 416);
            buildMlp(m.mlp);
            cachedModelBytes = new Uint8Array(m.model);
            cachedCanThread = !!m.threads;
            const benchMs = await createBestSession(cachedModelBytes, m.backendMode || "auto", cachedCanThread);
            self.postMessage({ type: "ready", backend, benchMs: Math.max(1, Math.round(benchMs)), classes: mlp.classes, offscreen: !!offCtx });
        } catch (err) {
            self.postMessage({ type: "error", message: String(err?.message || err) });
        }
    } else if (m.type === "switchBackend") {
        try {
            if (!cachedModelBytes) return;
            const benchMs = await createBestSession(cachedModelBytes, m.backendMode || "auto", cachedCanThread);
            self.postMessage({ type: "ready", backend, benchMs: Math.max(1, Math.round(benchMs)), classes: mlp.classes, offscreen: !!offCtx });
        } catch (err) {
            self.postMessage({ type: "error", message: String(err?.message || err) });
        }
    } else if (m.type === "inferBitmap") {
        try {
            const result = await inferBitmap(m.bitmap, m.opts);
            self.postMessage({ type: "result", id: m.id, result });
        } catch (err) {
            try { m.bitmap?.close(); } catch (_) {}
            self.postMessage({ type: "result", id: m.id, error: String(err?.message || err) });
        }
    } else if (m.type === "infer") {
        try {
            const result = await inferBuffer(m.input, m.meta);
            self.postMessage({ type: "result", id: m.id, result, input: m.input }, [m.input.buffer]);
        } catch (err) {
            self.postMessage({ type: "result", id: m.id, error: String(err?.message || err), input: m.input }, [m.input.buffer]);
        }
    }
};
