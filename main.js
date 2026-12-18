// =====================================================================
//  main.js — điều phối Game, HandTracker (AI), Âm thanh & Giao diện
// =====================================================================

import { Game, SKINS } from "./game.js?v=2";
import { HandTracker } from "./hand-tracker.js?v=2";
import { Sound } from "./audio.js?v=2";

const $ = (id) => document.getElementById(id);

const els = {
    canvas: $("game"),
    toolbar: $("toolbar"),
    btnPause: $("btn-pause"),
    btnMute: $("btn-mute"),
    btnSettings: $("btn-settings"),
    btnFullscreen: $("btn-fullscreen"),

    camCard: $("cam-card"),
    camPillState: $("cam-pill-state"),
    btnCamCompact: $("btn-cam-compact"),
    camVideo: $("cam"),
    camOverlay: $("cam-overlay"),
    camBadge: $("cam-badge"),
    camBig: $("cam-big"),
    camBackend: $("cam-backend"),
    camFps: $("cam-fps"),
    gRows: {
        pinch: document.querySelector('.g-row[data-g="pinch"]'),
        open: document.querySelector('.g-row[data-g="open"]'),
        fist: document.querySelector('.g-row[data-g="fist"]'),
    },

    touchBoost: $("touch-boost"),

    screenStart: $("screen-start"),
    skins: $("skins"),
    btnGfxLite: $("btn-gfx-lite"),
    btnGfxFull: $("btn-gfx-full"),
    btnPlayCam: $("btn-play-cam"),
    btnPlayKey: $("btn-play-key"),
    aiStatus: $("ai-status"),
    aiText: $("ai-text"),
    aiProgress: $("ai-progress"),

    overlayReady: $("overlay-ready"),
    readyHand: $("ready-hand"),
    readySub: $("ready-sub"),

    overlayPause: $("overlay-pause"),
    pauseTitle: $("pause-title"),
    pauseSub: $("pause-sub"),
    btnResume: $("btn-resume"),
    btnHome: $("btn-home"),

    panelOver: $("panel-over"),
    medal: $("medal"),
    overScore: $("over-score"),
    overBest: $("over-best"),
    newBest: $("new-best"),
    stFlaps: $("st-flaps"),
    stBoost: $("st-boost"),
    stGems: $("st-gems"),
    stPipes: $("st-pipes"),
    btnAgain: $("btn-again"),
    btnHome2: $("btn-home2"),
    overHint: $("over-hint"),

    panelSettings: $("panel-settings"),
    setThr: $("set-thr"),
    setThrV: $("set-thr-v"),
    setGfx: $("set-gfx"),
    setBackend: $("set-backend"),
    setDiff: $("set-diff"),
    setRepeat: $("set-repeat"),
    setAutoPause: $("set-autopause"),
    setSkeleton: $("set-skeleton"),
    setLowLight: $("set-lowlight"),
    setMusic: $("set-music"),
    setCamera: $("set-camera"),
    btnSettingsClose: $("btn-settings-close"),

    toast: $("toast"),
};

// ------------------------------------------------------------ cài đặt lưu trình duyệt
const STORE_KEY = "flappyhand.cfg";
const defaultCfg = {
    skin: 0,
    thr: 55,
    lite: true,
    backendMode: "auto",
    camCompact: false,
    diff: "normal",
    repeat: false,
    autoPause: true,
    skeleton: true,
    lowLight: false,
    cameraId: "",
};
let cfg = { ...defaultCfg };
try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (saved && typeof saved === "object") cfg = { ...cfg, ...saved };
} catch (_) { /* bỏ qua nếu storage lỗi */ }

function saveCfg() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (_) {}
}

// ------------------------------------------------------------ khởi tạo các module
const sound = new Sound();
const game = new Game(els.canvas, sound);
const tracker = new HandTracker({ video: els.camVideo, overlay: els.camOverlay });

let useCamera = false;
let autoPaused = false;
let settingsWasPaused = false;
let lostHandTimer = null;
let toastTimer = null;

function showToast(msg, ms = 3200) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add("hidden"), ms);
}

// ------------------------------------------------------------ chọn skin chim
function initSkins() {
    els.skins.innerHTML = "";
    SKINS.forEach((skin, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "skin-btn" + (idx === cfg.skin ? " active" : "");
        b.innerHTML = `<span class="skin-dot" style="background:radial-gradient(circle at 30% 30%, ${skin.body[0]}, ${skin.body[1]}, ${skin.body[2]})"></span><span>${skin.name}</span>`;
        b.addEventListener("click", () => {
            sound.unlock();
            sound.click();
            cfg.skin = idx;
            saveCfg();
            game.setSkin(idx);
            els.skins.querySelectorAll(".skin-btn").forEach((el, i) => el.classList.toggle("active", i === idx));
        });
        els.skins.appendChild(b);
    });
}

// ------------------------------------------------------------ áp dụng cài đặt
function applyConfig() {
    game.setSkin(cfg.skin);
    game.setDifficulty(cfg.diff);
    game.setLite(cfg.lite);
    tracker.threshold = cfg.thr / 100;
    tracker.repeat = !!cfg.repeat;
    tracker.showSkeleton = !!cfg.skeleton;
    tracker.lowLight = !!cfg.lowLight;
    tracker.compact = !!cfg.camCompact;

    els.setThr.value = String(cfg.thr);
    els.setThrV.textContent = `${cfg.thr}%`;
    els.setGfx.value = cfg.lite ? "lite" : "full";
    els.setBackend.value = cfg.backendMode || "auto";
    els.setDiff.value = cfg.diff;
    els.setRepeat.checked = !!cfg.repeat;
    els.setAutoPause.checked = !!cfg.autoPause;
    els.setSkeleton.checked = !!cfg.skeleton;
    els.setLowLight.checked = !!cfg.lowLight;
    els.setMusic.checked = sound.musicOn;
    els.btnMute.textContent = sound.muted ? "🔇" : "🔊";

    els.btnGfxLite.classList.toggle("active", !!cfg.lite);
    els.btnGfxFull.classList.toggle("active", !cfg.lite);
    els.camCard.classList.toggle("compact", !!cfg.camCompact);
    els.btnCamCompact.textContent = cfg.camCompact ? "▸" : "▾";
}

// ------------------------------------------------------------ cập nhật UI theo trạng thái game
function syncUi() {
    const st = game.state;
    const inMenu = st === "menu";
    const settingsOpen = !els.panelSettings.classList.contains("hidden");

    els.screenStart.classList.toggle("hidden", !inMenu);
    els.toolbar.classList.toggle("hidden", inMenu);
    els.camCard.classList.toggle("hidden", inMenu || !useCamera);

    const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    els.touchBoost.classList.toggle("hidden", !isTouch || useCamera || st !== "play" || game.paused);

    els.overlayReady.classList.toggle("hidden", st !== "ready" || game.paused || settingsOpen);
    els.overlayPause.classList.toggle("hidden", !game.paused || settingsOpen);
    els.panelOver.classList.toggle("hidden", st !== "over");

    els.btnPause.textContent = game.paused ? "▶" : "⏸";
    els.readyHand.textContent = useCamera ? "👌" : "🐦";
    els.readySub.textContent = useCamera
        ? "Chụm ngón cái & trỏ (👌) để cất cánh"
        : "Nhấn Space hoặc chạm màn hình để cất cánh";
    els.overHint.textContent = useCamera
        ? "…hoặc chụm tay (👌) để chơi lại ngay"
        : "…hoặc nhấn Space / chạm để chơi lại";

    if (game.paused) {
        if (game.pauseReason === "no-hand") {
            els.pauseTitle.textContent = "Chưa thấy bàn tay";
            els.pauseSub.textContent = "Đưa bàn tay vào khung camera để tiếp tục bay!";
        } else {
            els.pauseTitle.textContent = "Tạm dừng";
            els.pauseSub.textContent = "Nghỉ một chút rồi bay tiếp nhé!";
        }
    }
}

game.onState = () => syncUi();

game.onGameOver = (s) => {
    els.overScore.textContent = String(s.score);
    els.overBest.textContent = String(s.best);
    els.newBest.classList.toggle("hidden", !s.newBest);
    els.stFlaps.textContent = String(s.flaps);
    els.stBoost.textContent = `${s.boost.toFixed(1)}s`;
    els.stGems.textContent = String(s.gems);
    els.stPipes.textContent = String(s.pipes);

    let mClass = "", mText = "🐣 Khởi động tốt!";
    if (s.score >= 50) { mClass = "diamond"; mText = "💎 Huy chương Kim Cương"; }
    else if (s.score >= 30) { mClass = "gold"; mText = "🥇 Huy chương Vàng"; }
    else if (s.score >= 15) { mClass = "silver"; mText = "🥈 Huy chương Bạc"; }
    else if (s.score >= 5) { mClass = "bronze"; mText = "🥉 Huy chương Đồng"; }
    els.medal.className = "medal " + mClass;
    els.medal.textContent = mText;
    if (mClass) sound.medal();

    syncUi();
};

// ------------------------------------------------------------ kết nối AI HandTracker <-> Game
const GESTURE_META = {
    pinch: { emoji: "👌", label: "Chụm tay · NHẢY!" },
    open:  { emoji: "🖐️", label: "Mở tay · Nhả" },
    fist:  { emoji: "✊", label: "Nắm đấm · TĂNG TỐC!" },
    none:  { emoji: "",   label: "Đưa bàn tay vào camera…" },
};

tracker.onFlap = () => {
    if (!useCamera) return;
    if (game.state === "over") {
        // chờ 0.9s sau khi thua mới cho chụm tay chơi lại để tránh vô tình bấm liền
        if (game.time - game.overTime > 0.9) {
            sound.click();
            game.toReady();
        }
        return;
    }
    if (game.paused && game.pauseReason === "no-hand") {
        autoPaused = false;
        game.resume(true);
        return;
    }
    if (game.state === "ready" || game.state === "play") {
        game.flap();
        els.camBig.classList.add("pop");
        setTimeout(() => els.camBig.classList.remove("pop"), 140);
    }
};

tracker.onBoost = (on) => {
    if (!useCamera) return;
    game.setBoost(on);
};

tracker.onPresence = (present) => {
    clearTimeout(lostHandTimer);
    if (!useCamera || !cfg.autoPause) return;
    if (!present && game.state === "play" && !game.paused) {
        lostHandTimer = setTimeout(() => {
            if (!tracker.hand && game.state === "play" && !game.paused) {
                autoPaused = true;
                game.pause("no-hand");
            }
        }, 1200);
    } else if (present && autoPaused && game.paused && game.pauseReason === "no-hand") {
        autoPaused = false;
        game.resume(true);
    }
};

tracker.onUpdate = (tr) => {
    const [pPinch, pOpen, pFist] = tr.probs;
    const setBar = (row, val, active) => {
        const pct = Math.round(val * 100);
        row.querySelector("i").style.width = `${pct}%`;
        row.querySelector(".g-pct").textContent = `${pct}%`;
        row.classList.toggle("active", active);
    };
    setBar(els.gRows.pinch, pPinch, tr.state === "pinch");
    setBar(els.gRows.open, pOpen, tr.state === "open");
    setBar(els.gRows.fist, pFist, tr.state === "fist");

    const meta = GESTURE_META[tr.state] || GESTURE_META.none;
    els.camCard.dataset.state = tr.state;
    els.camBig.textContent = meta.emoji;
    els.camBadge.textContent = meta.label;
    els.camPillState.textContent = (meta.emoji ? meta.emoji + " " : "") + meta.label;
    els.camBackend.textContent = tr.backend ? `AI ${tr.backend} · ${game.gameFps}fps` : "AI";
    els.camFps.textContent = tr.ms ? `${Math.round(tr.ms)}ms (${tr.fps || Math.round(1000 / Math.max(1, tr.ms))}/s)` : "…";
};

// ------------------------------------------------------------ nạp model AI nền
let aiLoadPromise = null;

async function preloadAI() {
    els.aiStatus.classList.remove("ready", "error");
    els.aiText.textContent = "Đang tải model AI của nhóm (12 MB)…";
    els.aiProgress.style.width = "6%";
    try {
        await tracker.load(
            (p) => { els.aiProgress.style.width = `${Math.max(8, Math.round(p * 100))}%`; },
            (msg) => { els.aiText.textContent = msg; },
            cfg.backendMode || "auto"
        );
        els.aiStatus.classList.add("ready");
        const speedStr = tracker.benchMs ? ` · ~${tracker.benchMs}ms/lần` : "";
        els.aiText.textContent = `AI sẵn sàng (${tracker.backend}${speedStr}) — phản hồi tức thì 3 cử chỉ`;
    } catch (err) {
        console.error("[AI load]", err);
        els.aiStatus.classList.add("error");
        els.aiText.textContent = "Không tải được AI (kiểm tra chạy qua web server / HTTPS). Bạn vẫn chơi bằng phím được!";
    }
}

async function refreshCameraList() {
    const cams = await tracker.listCameras();
    const cur = tracker.activeDeviceId || cfg.cameraId;
    els.setCamera.innerHTML = `<option value="">Mặc định (Camera trước)</option>`;
    cams.forEach((c, idx) => {
        const opt = document.createElement("option");
        opt.value = c.deviceId;
        opt.textContent = c.label || `Camera ${idx + 1}`;
        if (c.deviceId === cur) opt.selected = true;
        els.setCamera.appendChild(opt);
    });
}

// ------------------------------------------------------------ bắt đầu chơi
async function startWithCamera() {
    sound.unlock();
    sound.click();
    els.btnPlayCam.disabled = true;
    const prevLabel = els.btnPlayCam.textContent;
    els.btnPlayCam.textContent = "⏳ Đang bật camera & AI…";
    try {
        if (!tracker.ready) {
            if (!aiLoadPromise) aiLoadPromise = preloadAI();
            await aiLoadPromise;
            if (!tracker.ready) throw new Error("MODEL_FAILED");
        }
        await tracker.startCamera(cfg.cameraId || undefined);
        await refreshCameraList();
        useCamera = true;
        game.toReady();
        showToast("👌 Chụm để nhảy · 🖐️ Mở để nhả · ✊ Nắm để phóng tăng tốc!", 4000);
    } catch (err) {
        console.error(err);
        let msg = "Không mở được camera. Hãy thử cấp quyền hoặc chơi bằng phím!";
        if (err.message === "INSECURE") msg = "Camera yêu cầu HTTPS hoặc localhost (không mở trực tiếp file://).";
        else if (err.name === "NotAllowedError") msg = "Bạn chưa cấp quyền Camera. Hãy bấm biểu tượng ổ khoá trên thanh địa chỉ để cho phép.";
        else if (err.name === "NotFoundError") msg = "Không tìm thấy webcam trên thiết bị này.";
        else if (err.message === "MODEL_FAILED") msg = "Model AI chưa tải xong. Kiểm tra lại đường dẫn models/best_v3.onnx.";
        showToast(msg, 5000);
    } finally {
        els.btnPlayCam.disabled = false;
        els.btnPlayCam.textContent = prevLabel;
    }
}

function startWithKeyboard() {
    sound.unlock();
    sound.click();
    tracker.stopCamera();
    useCamera = false;
    game.toReady();
}

function goHome() {
    sound.click();
    clearTimeout(lostHandTimer);
    autoPaused = false;
    tracker.stopCamera();
    useCamera = false;
    game.setBoost(false);
    game.toMenu();
}

// ------------------------------------------------------------ sự kiện nút bấm
els.btnPlayCam.addEventListener("click", startWithCamera);
els.btnPlayKey.addEventListener("click", startWithKeyboard);

els.btnGfxLite.addEventListener("click", () => {
    sound.unlock(); sound.click();
    cfg.lite = true; saveCfg(); applyConfig();
});
els.btnGfxFull.addEventListener("click", () => {
    sound.unlock(); sound.click();
    cfg.lite = false; saveCfg(); applyConfig();
});

els.btnCamCompact.addEventListener("click", () => {
    sound.click();
    cfg.camCompact = !cfg.camCompact;
    saveCfg();
    applyConfig();
});

els.btnPause.addEventListener("click", () => {
    sound.click();
    if (game.paused) { autoPaused = false; game.resume(true); }
    else game.pause("manual");
});

els.btnResume.addEventListener("click", () => {
    sound.click();
    autoPaused = false;
    game.resume(true);
});

els.btnHome.addEventListener("click", goHome);
els.btnHome2.addEventListener("click", goHome);

els.btnAgain.addEventListener("click", () => {
    sound.click();
    game.toReady();
});

els.btnMute.addEventListener("click", () => {
    sound.unlock();
    sound.setMuted(!sound.muted);
    els.btnMute.textContent = sound.muted ? "🔇" : "🔊";
    if (!sound.muted) sound.click();
});

els.btnFullscreen.addEventListener("click", () => {
    sound.click();
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
        document.exitFullscreen?.().catch(() => {});
    }
});

// Cài đặt
function openSettings() {
    sound.click();
    settingsWasPaused = game.paused;
    if ((game.state === "play" || game.state === "ready") && !game.paused) {
        game.pause("manual");
    }
    els.panelSettings.classList.remove("hidden");
    syncUi();
}

function closeSettings() {
    sound.click();
    els.panelSettings.classList.add("hidden");
    if (!settingsWasPaused && game.paused) {
        game.resume(game.state === "play");
    }
    syncUi();
}

els.btnSettings.addEventListener("click", openSettings);
els.btnSettingsClose.addEventListener("click", closeSettings);

els.setThr.addEventListener("input", () => {
    cfg.thr = Number(els.setThr.value);
    els.setThrV.textContent = `${cfg.thr}%`;
    tracker.threshold = cfg.thr / 100;
    saveCfg();
});

els.setGfx.addEventListener("change", () => {
    cfg.lite = els.setGfx.value === "lite";
    saveCfg();
    applyConfig();
});

els.setBackend.addEventListener("change", async () => {
    cfg.backendMode = els.setBackend.value;
    saveCfg();
    showToast("⏳ Đang chuyển bộ xử lý AI…", 3000);
    try {
        await tracker.switchBackend(cfg.backendMode, (msg) => showToast(msg, 2000));
        showToast(`✅ Đã chuyển sang ${tracker.backend} (~${tracker.benchMs}ms/lần)`, 3200);
    } catch (err) {
        console.error(err);
        showToast("❌ Không chuyển được bộ xử lý AI này.", 3500);
    }
});

els.setDiff.addEventListener("change", () => {
    cfg.diff = els.setDiff.value;
    game.setDifficulty(cfg.diff);
    saveCfg();
});

els.setRepeat.addEventListener("change", () => {
    cfg.repeat = els.setRepeat.checked;
    tracker.repeat = cfg.repeat;
    saveCfg();
});

els.setAutoPause.addEventListener("change", () => {
    cfg.autoPause = els.setAutoPause.checked;
    saveCfg();
});

els.setSkeleton.addEventListener("change", () => {
    cfg.skeleton = els.setSkeleton.checked;
    tracker.showSkeleton = cfg.skeleton;
    saveCfg();
});

els.setLowLight.addEventListener("change", () => {
    cfg.lowLight = els.setLowLight.checked;
    tracker.lowLight = cfg.lowLight;
    saveCfg();
});

els.setMusic.addEventListener("change", () => {
    sound.unlock();
    sound.setMusic(els.setMusic.checked);
});

els.setCamera.addEventListener("change", async () => {
    cfg.cameraId = els.setCamera.value;
    saveCfg();
    if (useCamera) {
        try {
            await tracker.startCamera(cfg.cameraId || undefined);
            showToast("Đã đổi camera!");
        } catch (err) {
            console.error(err);
            showToast("Không chuyển được sang camera này.");
        }
    }
});

// ------------------------------------------------------------ bàn phím & cảm ứng
window.addEventListener("keydown", (e) => {
    if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        if (e.repeat) return;
        sound.unlock();
        if (game.state === "ready" || game.state === "play") game.flap();
        else if (game.state === "over" && game.time - game.overTime > 0.4) game.toReady();
    } else if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "ArrowRight" || e.code === "KeyD") {
        game.setBoost(true);
    } else if (e.code === "KeyP" || e.code === "Escape") {
        if (!els.panelSettings.classList.contains("hidden")) closeSettings();
        else if (game.state === "play" || game.state === "ready") {
            if (game.paused) { autoPaused = false; game.resume(true); }
            else game.pause("manual");
        }
    } else if (e.code === "KeyM") {
        sound.unlock();
        sound.setMuted(!sound.muted);
        els.btnMute.textContent = sound.muted ? "🔇" : "🔊";
    }
});

window.addEventListener("keyup", (e) => {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "ArrowRight" || e.code === "KeyD") {
        game.setBoost(false);
    }
});

// Chạm trực tiếp vào canvas để vỗ cánh
els.canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    sound.unlock();
    if (game.state === "ready" || game.state === "play") {
        if (!game.paused) game.flap();
    } else if (game.state === "over" && game.time - game.overTime > 0.45) {
        game.toReady();
    }
});

// Nút tăng tốc cảm ứng
const boostDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    sound.unlock();
    els.touchBoost.classList.add("pressed");
    game.setBoost(true);
};
const boostUp = (e) => {
    e.preventDefault();
    els.touchBoost.classList.remove("pressed");
    game.setBoost(false);
};
els.touchBoost.addEventListener("pointerdown", boostDown);
els.touchBoost.addEventListener("pointerup", boostUp);
els.touchBoost.addEventListener("pointercancel", boostUp);
els.touchBoost.addEventListener("pointerleave", boostUp);

// Tự tạm dừng khi chuyển tab
document.addEventListener("visibilitychange", () => {
    if (document.hidden && game.state === "play" && !game.paused) {
        game.pause("manual");
    }
});

// ------------------------------------------------------------ khởi chạy
initSkins();
applyConfig();
syncUi();
aiLoadPromise = preloadAI();
