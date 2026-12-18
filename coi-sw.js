// Service worker nhỏ: thêm header COOP/COEP để trang được "cross-origin isolated"
// -> onnxruntime-web có thể chạy WebAssembly đa luồng (nhanh hơn 2-4 lần khi không có WebGPU).
// GitHub Pages không cho tự đặt header, nên dùng service worker là cách chuẩn.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

    e.respondWith(
        fetch(req)
            .then((res) => {
                if (res.status === 0) return res; // phản hồi opaque: trả nguyên
                const headers = new Headers(res.headers);
                headers.set("Cross-Origin-Embedder-Policy", "require-corp");
                headers.set("Cross-Origin-Opener-Policy", "same-origin");
                headers.set("Cross-Origin-Resource-Policy", "cross-origin");
                return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
            })
            .catch((err) => {
                console.error("[coi-sw]", err);
                throw err;
            })
    );
});
