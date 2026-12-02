/*
 * Halaman Pengaturan: token Ubidots dashboard, WiFi & token robot (ganti_wifi), alamat ESP32-CAM.
 * Token hanya disimpan di localStorage (lewat shared/token.js), tidak pernah ke kode atau URL.
 */
const WIFI_STALE_MS = 90000;
const WIFI_POLL_MS = 10000;
const ARTI_KODE = {
  200: "OK, token bisa dipakai",
  401: "token salah/ditolak",
  402: "batas akun/token penuh",
  403: "token salah/ditolak",
  429: "terlalu banyak request, tunggu sebentar",
};

const pg = { wifi: null, wifiErr: "", gantiSejak: 0, timer: null };

function deviceRobot() {
  const s = store.get(KEY_SETTINGS, {}) || {};
  if (typeof s.device === "string" && LABEL_RE.test(s.device)) return s.device;
  return "phantom";
}

function pesan(id, teks, jenis) {
  const box = $(id);
  box.textContent = teks;
  box.className = `pg-msg ${jenis || ""}`.trim();
  box.hidden = !teks;
}

async function ubi(method, path, token, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  const headers = { "X-Auth-Token": token };
  if (body) headers["Content-Type"] = "application/json";
  try {
    const res = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    if (token === PhantomToken.get()) PhantomToken.lapor(res.status);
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

function artiKode(status) {
  if (status === 0) return "Tidak ada internet (gagal tersambung ke Ubidots)";
  if (status === 404) return `Kode 404: token diterima, tapi device "${deviceRobot()}" belum ada (akun baru)`;
  const arti = ARTI_KODE[status];
  if (arti) return `Kode ${status}: ${arti}`;
  return `Kode ${status}: jawaban lain dari Ubidots`;
}

function jenisKode(status) {
  if (status >= 200 && status < 300) return "ok";
  if (status === 404 || status === 429) return "warn";
  return "bad";
}

/* ---------- 1. Token dashboard ---------- */

function tokenInput() {
  return $("#pg-token").value.trim();
}

function simpanToken() {
  const token = tokenInput();
  if (!token) {
    pesan("#pg-token-msg", "Isi token dulu.", "bad");
    return;
  }
  PhantomToken.save(token);
  PhantomToken.prepareAccount(token);
  pesan("#pg-token-msg", "✅ Token disimpan. Dashboard yang sedang terbuka langsung memakai token baru.", "ok");
  bacaWifi();
}

function hapusToken() {
  if (!confirm("Hapus token Ubidots dari browser ini? Semua dashboard akan meminta token lagi.")) return;
  PhantomToken.clear();
  $("#pg-token").value = "";
  pesan("#pg-token-msg", "Token dihapus dari browser ini.", "warn");
  tampilWifi();
}

async function tesToken() {
  const token = tokenInput() || PhantomToken.get();
  if (!token) {
    pesan("#pg-token-msg", "Isi token dulu.", "bad");
    return;
  }
  const tombol = $("#pg-token-tes");
  tombol.disabled = true;
  pesan("#pg-token-msg", "⏳ Mengetes token…", "");
  const r = await ubi("GET", `/v1.6/devices/${encodeURIComponent(deviceRobot())}/`, token);
  tombol.disabled = false;
  pesan("#pg-token-msg", artiKode(r.status), jenisKode(r.status));
}

/* ---------- 2. WiFi & token robot ---------- */

function sinyal(rssi) {
  if (rssi >= -60) return "Kuat";
  if (rssi >= -75) return "Sedang";
  return "Lemah";
}

async function bacaWifi() {
  const token = PhantomToken.get();
  if (!token || document.hidden) {
    tampilWifi();
    return;
  }
  const r = await ubi("GET", `/v1.6/devices/${encodeURIComponent(deviceRobot())}/wifi_rssi/values/?page_size=1`, token);
  const dot = r.data && r.data.results && r.data.results[0];
  if (r.status >= 200 && r.status < 300 && dot) {
    pg.wifi = { value: Number(dot.value), ts: Number(dot.timestamp) || 0, ctx: dot.context || {} };
    pg.wifiErr = "";
  } else if (r.status === 404 || (r.status >= 200 && r.status < 300)) {
    pg.wifi = null;
    pg.wifiErr = "Belum ada data dari robot";
  } else {
    pg.wifiErr = artiKode(r.status);
  }
  tampilWifi();
}

function isi(id, teks) {
  $(id).textContent = teks;
}

function tampilWifi() {
  const box = $("#pg-wifi");
  box.classList.remove("online", "offline");
  if (!PhantomToken.get()) {
    isi("#pg-wifi-status", "Isi token dashboard dulu (bagian 1)");
    for (const id of ["#pg-wifi-ssid", "#pg-wifi-ip", "#pg-wifi-rssi", "#pg-wifi-waktu"]) isi(id, "—");
    return;
  }
  const d = pg.wifi;
  if (!d) {
    isi("#pg-wifi-status", pg.wifiErr || "Memeriksa…");
    box.classList.add("offline");
    for (const id of ["#pg-wifi-ssid", "#pg-wifi-ip", "#pg-wifi-rssi", "#pg-wifi-waktu"]) isi(id, "—");
    return;
  }
  const umur = Date.now() - d.ts;
  if (pg.gantiSejak && d.ts > pg.gantiSejak) {
    pg.gantiSejak = 0;
    pesan("#pg-wifi-msg", "✅ Robot online lagi dengan WiFi baru.", "ok");
  }
  if (umur > WIFI_STALE_MS) {
    box.classList.add("offline");
    isi("#pg-wifi-status", "OFFLINE (lebih dari 90 detik tanpa update)");
  } else {
    box.classList.add("online");
    isi("#pg-wifi-status", "ONLINE");
  }
  isi("#pg-wifi-ssid", d.ctx.ssid || "—");
  isi("#pg-wifi-ip", d.ctx.ip || "—");
  const rssi = Math.round(d.value);
  isi("#pg-wifi-rssi", `${rssi} dBm (${sinyal(rssi)})`);
  isi("#pg-wifi-waktu", `${fmtWibTime(d.ts)} WIB · ${ago(umur)}`);
}

async function gantiWifi() {
  const token = PhantomToken.get();
  if (!token) {
    pesan("#pg-wifi-msg", "Isi token dashboard dulu (bagian 1).", "bad");
    return;
  }
  if (!confirm("Robot akan berhenti dan membuka WiFi PHANTOM-Setup (password phantom13). Lanjutkan?")) return;
  const tombol = $("#pg-ganti-wifi");
  tombol.disabled = true;
  pesan("#pg-wifi-msg", "⏳ Mengirim ganti_wifi = 1…", "");
  const r = await ubi("POST", `/v1.6/devices/${encodeURIComponent(deviceRobot())}/`, token, { ganti_wifi: 1 });
  tombol.disabled = false;
  if (r.status >= 200 && r.status < 300) {
    pg.gantiSejak = Date.now();
    $("#pg-steps").hidden = false;
    pesan("#pg-wifi-msg", "📡 Perintah terkirim. Ikuti langkah di bawah. Menunggu robot online lagi…", "warn");
    return;
  }
  pesan("#pg-wifi-msg", `Gagal mengirim. ${artiKode(r.status)}`, "bad");
}

/* ---------- 3. Kamera ---------- */

function simpanKamera() {
  const raw = $("#pg-kamera").value.trim();
  try {
    if (raw) localStorage.setItem(KEY_CAMERA, raw);
    else localStorage.removeItem(KEY_CAMERA);
  } catch {}
  if (raw) pesan("#pg-kamera-msg", `✅ Disimpan: ${cameraUrl(raw)}`, "ok");
  else pesan("#pg-kamera-msg", "Alamat kamera dikosongkan.", "warn");
}

function bukaKamera() {
  const url = cameraUrl($("#pg-kamera").value || kameraTersimpan());
  if (!url) {
    pesan("#pg-kamera-msg", "Isi alamat kamera dulu.", "bad");
    return;
  }
  window.open(url, "_blank", "noopener");
}

/* ---------- Awal ---------- */

function init() {
  const look = loadLook();
  applyLook(look.theme, look.mode);
  startClock();
  $("#pg-token").value = PhantomToken.get();
  $("#pg-kamera").value = kameraTersimpan();
  $("#pg-token-lihat").addEventListener("click", () => {
    const input = $("#pg-token");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("#pg-token-lihat").textContent = show ? "Sembunyi" : "Lihat";
  });
  $("#pg-token-simpan").addEventListener("click", simpanToken);
  $("#pg-token-hapus").addEventListener("click", hapusToken);
  $("#pg-token-tes").addEventListener("click", tesToken);
  $("#pg-ganti-wifi").addEventListener("click", gantiWifi);
  $("#pg-kamera-simpan").addEventListener("click", simpanKamera);
  $("#pg-kamera-buka").addEventListener("click", bukaKamera);
  window.addEventListener("storage", (e) => {
    if (e.key === "phantom_ubidots_token") {
      $("#pg-token").value = PhantomToken.get();
      bacaWifi();
    }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) bacaWifi(); });
  bacaWifi();
  pg.timer = setInterval(bacaWifi, WIFI_POLL_MS);
  setInterval(tampilWifi, 1000);
}

init();
