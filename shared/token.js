/*
 * Token Ubidots bersama untuk Beranda (/), /robot/ dan /dash/.
 * Token hanya disimpan di localStorage browser, tidak pernah di kode atau di URL.
 */
(function () {
  const KEY = "phantom_ubidots_token";
  const OLD_KEYS = ["phantom.token"];
  const KEY_SIAP = "phantom_ubidots_siap2";
  const KEY_SETTINGS = "phantom.settings";
  const API = "https://industrial.api.ubidots.com/api";
  const TIMEOUT_MS = 8000;
  const JEDA_MS = 1200;
  const AUTH_STATUS = [401, 402, 403];
  const PESAN = {
    kosong: "Isi token Ubidots dulu.",
    invalid: "Token tidak valid",
    offline: "Tidak ada koneksi",
    expired: "Token tidak berlaku, masukkan token baru",
    ratelimit: "Ubidots sedang membatasi request. Coba lagi beberapa detik lagi.",
    pengingat: "Robot juga harus diberi token yang sama. Kalau token lama masih jalan: tekan GANTI WIFI / TOKEN. Kalau token lama sudah penuh: tunggu ±1 menit, robot otomatis membuka PHANTOM-Setup; isi token baru di sana.",
  };
  const BANNER_STATUS = [401, 402, 403, 429];
  const ARTI_KODE = {
    401: "token salah atau tidak punya izin",
    402: "batas akun habis",
    403: "token salah atau tidak punya izin",
    429: "terlalu banyak request, tunggu sebentar",
  };
  const VAR_KONTROL = { gerak: 0, speed: 150, lengan: 0, capit: 110, kirim_hotspot: 0, ganti_wifi: 0 };
  const VAR_ROBOT = ["suhu_objek", "hotspot", "fb_code", "fb_jenis", "fb_suhu", "ack_gerak", "ack_lengan", "ack_capit", "wifi_rssi"];
  const VAR_LOGGER = ["suhu_objek", "data_ke", "http_code"];

  let opts = null;
  let terkunci = true;

  function baca(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function tulis(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {}
  }

  function bacaLama(key) {
    const raw = baca(key);
    if (!raw) return "";
    try {
      const v = JSON.parse(raw);
      if (typeof v === "string") return v;
    } catch {}
    return raw;
  }

  function get() {
    const t = baca(KEY);
    if (t) return t;
    for (const k of OLD_KEYS) {
      const lama = bacaLama(k);
      if (lama) {
        tulis(KEY, lama);
        tulis(k, null);
        return lama;
      }
    }
    return "";
  }

  function save(token) {
    tulis(KEY, token);
    for (const k of OLD_KEYS) tulis(k, null);
  }

  function clear() {
    tulis(KEY, null);
    for (const k of OLD_KEYS) tulis(k, null);
  }

  function isAuthStatus(status) {
    return AUTH_STATUS.includes(status);
  }

  async function minta(method, path, token, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const headers = { "X-Auth-Token": token };
    if (body) headers["Content-Type"] = "application/json";
    try {
      const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
      let data = null;
      try {
        data = await res.json();
      } catch {}
      return { status: res.status, data };
    } catch {
      return { status: 0, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  async function check(token) {
    const r = await minta("GET", "/v2.0/devices/?page_size=1", token);
    if (r.status >= 200 && r.status < 300) return { kind: "ok" };
    if (isAuthStatus(r.status)) return { kind: "invalid", status: r.status };
    if (r.status === 0) return { kind: "offline" };
    if (r.status === 429) return { kind: "ratelimit", status: 429 };
    return { kind: "error", status: r.status };
  }

  function pesanCek(r) {
    if (r.kind === "invalid") return PESAN.invalid;
    if (r.kind === "offline") return PESAN.offline;
    if (r.kind === "ratelimit") return PESAN.ratelimit;
    return `Ubidots menolak permintaan (HTTP ${r.status}). Coba lagi.`;
  }

  /* ---------- Akun baru: siapkan device & variabel ---------- */

  const tunggu = (ms) => new Promise((r) => setTimeout(r, ms));

  function sidik(token) {
    let h = 5381;
    for (let i = 0; i < token.length; i++) h = ((h * 33) ^ token.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function pengaturanRobot() {
    try {
      const s = JSON.parse(baca(KEY_SETTINGS) || "{}");
      let device = "phantom";
      if (typeof s.device === "string" && /^[a-z0-9_-]+$/.test(s.device)) device = s.device;
      let batas = 50;
      if (Number.isFinite(Number(s.batas))) batas = Number(s.batas);
      return { device, batas };
    } catch {
      return { device: "phantom", batas: 50 };
    }
  }

  async function labelVariabel(token, device) {
    const r = await minta("GET", `/v2.0/devices/~${encodeURIComponent(device)}/variables/?page_size=200`, token);
    await tunggu(JEDA_MS);
    if (r.status === 404) return { ada: false, labels: [] };
    if (r.status < 200 || r.status >= 300) return null;
    const labels = ((r.data && r.data.results) || []).map((v) => v.label);
    return { ada: true, labels };
  }

  async function buatKosong(token, device, adaDevice, labels) {
    let ok = true;
    if (!adaDevice) {
      const r = await minta("POST", "/v2.0/devices/", token, { label: device, name: device });
      await tunggu(JEDA_MS);
      if (r.status >= 300 && r.status !== 400) ok = false;
    }
    for (const label of labels) {
      const r = await minta("POST", `/v2.0/devices/~${encodeURIComponent(device)}/variables/`, token, { label, name: label });
      await tunggu(JEDA_MS);
      if (isAuthStatus(r.status)) return false;
      if (r.status >= 300 && r.status !== 400) ok = false;
    }
    return ok;
  }

  async function siapkanRobot(token) {
    const { device, batas } = pengaturanRobot();
    const cek = await labelVariabel(token, device);
    if (!cek) return false;
    const awal = {};
    for (const [label, value] of Object.entries({ ...VAR_KONTROL, batas_suhu: batas })) {
      if (!cek.labels.includes(label)) awal[label] = value;
    }
    if (Object.keys(awal).length) {
      const r = await minta("POST", `/v1.6/devices/${encodeURIComponent(device)}/`, token, awal);
      await tunggu(JEDA_MS);
      if (r.status < 200 || r.status >= 300) return false;
    }
    const kosong = VAR_ROBOT.filter((l) => !cek.labels.includes(l));
    await buatKosong(token, device, true, kosong);
    return true;
  }

  async function siapkanLogger(token) {
    const cek = await labelVariabel(token, "logger");
    if (!cek) return false;
    const kosong = VAR_LOGGER.filter((l) => !cek.labels.includes(l));
    if (!kosong.length) return true;
    await buatKosong(token, "logger", cek.ada, kosong);
    return true;
  }

  let menyiapkan = false;
  let antreToken = "";

  async function prepareAccount(token) {
    if (!token || baca(KEY_SIAP) === sidik(token)) return;
    if (menyiapkan) {
      antreToken = token;
      return;
    }
    menyiapkan = true;
    try {
      await tunggu(3000);
      if (get() === token) {
        const robot = await siapkanRobot(token);
        const logger = await siapkanLogger(token);
        if (robot && logger && get() === token) tulis(KEY_SIAP, sidik(token));
      }
    } finally {
      menyiapkan = false;
    }
    if (antreToken) {
      const berikut = antreToken;
      antreToken = "";
      prepareAccount(berikut);
    }
  }

  /* ---------- Banner token ditolak/penuh (semua halaman) ---------- */

  let banner = null;

  function pasangBanner() {
    if (banner || !document.body) return banner;
    const css = document.createElement("style");
    css.textContent = `.token-banner{position:fixed;left:0;right:0;top:0;z-index:90;display:flex;align-items:center;gap:10px;flex-wrap:wrap;
      padding:6px 12px;background:#b3121b;color:#fff;font:600 0.85rem/1.3 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.4)}
      .token-banner[hidden]{display:none}.token-banner span{flex:1 1 220px;min-width:0}
      .token-banner small{display:block;font-weight:500;opacity:.9}
      @media (max-height:430px){.token-banner{flex-wrap:nowrap;padding:4px 10px;font-size:.78rem}
      .token-banner span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.token-banner small{display:inline;margin-left:6px}
      .token-banner button{padding:3px 10px}}
      .token-banner button{flex:none;font:inherit;font-weight:700;padding:5px 12px;border-radius:8px;border:1px solid #fff;background:#fff;color:#b3121b;cursor:pointer}`;
    document.head.append(css);
    banner = document.createElement("div");
    banner.className = "token-banner";
    banner.id = "token-banner";
    banner.setAttribute("role", "alert");
    banner.hidden = true;
    const teks = document.createElement("span");
    const tombol = document.createElement("button");
    tombol.type = "button";
    tombol.textContent = "Ganti token";
    tombol.addEventListener("click", bukaPengaturanToken);
    banner.append(teks, tombol);
    document.body.prepend(banner);
    return banner;
  }

  function lapor(status) {
    if (BANNER_STATUS.includes(status)) {
      if (!get()) return;
      const b = pasangBanner();
      if (!b) return;
      const teks = b.querySelector("span");
      teks.textContent = `Token Ubidots ditolak/penuh (kode ${status}). Ganti token di Pengaturan.`;
      const arti = document.createElement("small");
      arti.textContent = `${status} = ${ARTI_KODE[status]}`;
      teks.append(arti);
      b.dataset.kode = String(status);
      b.hidden = false;
      return;
    }
    if (status >= 200 && status < 300 && banner) banner.hidden = true;
  }

  function bukaPengaturanToken() {
    if (opts && opts.openSettings) opts.openSettings();
    const input = $("set-token");
    if (input) {
      input.scrollIntoView({ block: "center" });
      input.focus();
    }
  }

  /* ---------- Kotak token di Pengaturan: Simpan & tes ---------- */

  function isiPengaturan() {
    const input = $("set-token");
    if (!input) return;
    input.value = get();
    input.type = "password";
    const r = $("set-token-reveal");
    if (r) r.textContent = "Lihat";
    pesanPengaturan("", "");
    const ingat = $("set-token-reminder");
    if (ingat) ingat.hidden = true;
  }

  function pesanPengaturan(teks, jenis) {
    const el = $("set-token-msg");
    if (!el) return;
    el.textContent = teks;
    el.className = `token-msg ${jenis}`.trim();
    el.hidden = !teks;
  }

  async function tesToken(token) {
    const { device } = pengaturanRobot();
    const r = await minta("GET", `/v1.6/devices/${encodeURIComponent(device)}/gerak/lv`, token);
    if (r.status >= 200 && r.status < 300) return { simpan: true, teks: `✅ Berhasil: token bisa membaca ${device}/gerak (nilai ${r.data}).`, jenis: "ok" };
    if (r.status === 404) return { simpan: true, baru: true, teks: `✅ Token valid. Device "${device}" belum ada (akun baru), dibuat otomatis sekarang.`, jenis: "ok" };
    if (r.status === 401 || r.status === 403) return { teks: `❌ Gagal: token salah atau tidak punya izin (kode ${r.status}). Token tidak disimpan.`, jenis: "bad" };
    if (r.status === 402) return { teks: "❌ Gagal: batas akun Ubidots habis (kode 402). Token tidak disimpan.", jenis: "bad" };
    if (r.status === 429) return { simpan: true, teks: "⚠️ Token disimpan, tapi Ubidots sedang membatasi request (429). Tes lagi sebentar.", jenis: "warn" };
    if (r.status === 0) return { teks: "❌ Gagal: tidak ada koneksi. Token tidak disimpan.", jenis: "bad" };
    return { teks: `❌ Gagal: Ubidots menjawab kode ${r.status}. Token tidak disimpan.`, jenis: "bad" };
  }

  async function simpanDanTes() {
    const input = $("set-token");
    const tombol = $("set-token-test");
    const token = input.value.trim();
    if (!token) {
      pesanPengaturan(PESAN.kosong, "bad");
      return;
    }
    tombol.disabled = true;
    pesanPengaturan("⏳ Mengetes token…", "");
    const hasil = await tesToken(token);
    tombol.disabled = false;
    pesanPengaturan(hasil.teks, hasil.jenis);
    if (!hasil.simpan) return;
    const lama = get();
    save(token);
    if (banner) banner.hidden = true;
    if (token !== lama) {
      const ingat = $("set-token-reminder");
      if (ingat) {
        ingat.textContent = PESAN.pengingat;
        ingat.hidden = false;
      }
      if (opts && opts.onTokenChanged) opts.onTokenChanged();
    }
    prepareAccount(token);
  }

  /* ---------- Layar token ---------- */

  const $ = (id) => document.getElementById(id);

  function lock(pesan) {
    terkunci = true;
    if (opts && opts.onLock) opts.onLock();
    const gate = $("login");
    if (!gate) return;
    gate.hidden = false;
    const input = $("login-token");
    input.value = "";
    input.type = "password";
    const reveal = $("login-reveal");
    if (reveal) reveal.textContent = "Tampilkan";
    tampilError(pesan || "");
  }

  function tampilError(pesan) {
    const err = $("login-error");
    if (!err) return;
    err.textContent = pesan;
    err.hidden = !pesan;
  }

  function buka(fresh) {
    terkunci = false;
    const gate = $("login");
    if (gate) gate.hidden = true;
    if (opts && opts.onReady) opts.onReady(fresh);
    prepareAccount(get());
  }

  function expire() {
    if (terkunci && !get()) return;
    clear();
    lock(PESAN.expired);
  }

  function change() {
    if (!confirm("Ganti token Ubidots? Token lama dihapus dari browser ini (berlaku untuk semua dashboard).")) return;
    clear();
    lock("");
  }

  async function masuk(e) {
    e.preventDefault();
    const input = $("login-token");
    const submit = $("login-submit");
    const token = input.value.trim();
    if (!token) {
      tampilError(PESAN.kosong);
      return;
    }
    tampilError("");
    submit.disabled = true;
    submit.textContent = "Memeriksa token…";
    const r = await check(token);
    submit.disabled = false;
    submit.textContent = "Masuk";
    if (r.kind !== "ok") {
      tampilError(pesanCek(r));
      return;
    }
    save(token);
    buka(true);
  }

  function mount(options) {
    opts = options || {};
    const form = $("login-form");
    if (form) form.addEventListener("submit", masuk);
    const reveal = $("login-reveal");
    if (reveal) {
      reveal.addEventListener("click", () => {
        const input = $("login-token");
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        reveal.textContent = show ? "Sembunyikan" : "Tampilkan";
      });
    }
    document.querySelectorAll("[data-token-change]").forEach((b) => b.addEventListener("click", change));
    const tes = $("set-token-test");
    if (tes) tes.addEventListener("click", simpanDanTes);
    const lihat = $("set-token-reveal");
    if (lihat) {
      lihat.addEventListener("click", () => {
        const input = $("set-token");
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        lihat.textContent = show ? "Sembunyi" : "Lihat";
      });
    }
    pasangBanner();
    window.addEventListener("storage", (e) => {
      if (e.key !== KEY) return;
      if (!e.newValue) {
        if (!terkunci) lock("");
        return;
      }
      if (e.newValue === e.oldValue) return;
      if (banner) banner.hidden = true;
      if (terkunci) {
        buka(false);
        return;
      }
      if (opts && opts.onTokenChanged) opts.onTokenChanged();
    });
    if (get()) buka(false);
    else lock("");
  }

  window.PhantomToken = { get, save, clear, check, mount, expire, change, isAuthStatus, prepareAccount, lapor, isiPengaturan, PESAN };
})();
