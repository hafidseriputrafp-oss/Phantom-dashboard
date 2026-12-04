/*
 * Phantom Kontrol — dashboard robot GARUDA, satu layar landscape untuk HP.
 * Versi FIREBASE (pengganti Ubidots), database phantom-team29.
 *
 *   dashboard -> /kontrol : gerak "F|B|L|R|S,nomor", speed/lengan/capit "nilai,nomor",
 *                           hotspot "nomor" (kirim hotspot cadangan), wifi "nomor" (buka portal Phantom29)
 *   robot     -> /status  : suhu, batas, gerak, speed, lengan, capit, nomor balasan (gn/sn/ln/cn/hn/wn),
 *                           ssid, rssi, ip, dd (data suhu terakhir), dh (hotspot terakhir), riw (5 kiriman), hot
 */

const FB_DEFAULT = "https://phantom-team29-default-rtdb.asia-southeast1.firebasedatabase.app";
const KEY_CHART = "phantom.fb.chart";
const KEY_SETTINGS = "phantom.settings";
const KEY_PORTRAIT = "phantom.portraitOk";
const KEY_FULL_HINT = "phantom.fullHint";

const THEMES = [
  { id: "garuda", label: "Biru Garuda", swatch: "#3b8eea" },
  { id: "rescue", label: "Merah Rescue", swatch: "#ff5a36" },
  { id: "military", label: "Hijau Militer", swatch: "#8fb04f" },
  { id: "neon", label: "Ungu Neon", swatch: "#a970ff" },
];

const DEFAULT_SETTINGS = {
  v: 10,
  fbUrl: FB_DEFAULT,
  theme: "garuda",
  mode: "dark",
  batas: 45,
  lengan: { min: 0, max: 110, naik: 0, bawa: 60, turun: 110 },
  capit: { min: 25, max: 120, buka: 25, tutup: 120 },
};

const ROBOT_VARS = ["suhu_objek", "fb_code", "hotspot"];
const REQUEST_GAP_MS = 1100;
const REQUEST_TIMEOUT_MS = 8000;
const BACKOFF_START_MS = 2000;
const BACKOFF_MAX_MS = 60000;
const HOLD_HEARTBEAT_MS = 300;
const RELEASE_SETTLE_MS = 120;
const TAP_MIN_MS = 250;
const STOP_PARALLEL_MS = 600;
const STOP_CONFIRM_MS = 1000;
const POLL_RESUME_MS = 1500;
const MQTT_LIB = "https://cdn.jsdelivr.net/npm/mqtt@5.16.1/dist/mqtt.min.js";
const MQTT_LIB_SRI = "sha384-ilRYg/zm2XqUafLvBoGVk40UfNRnvUkYMy+e/JPo4YgsFR6X9Q3jYEkqFQXquX4r";
const MQTT_URLS = ["wss://industrial.api.ubidots.com:8084/mqtt", "wss://industrial.api.ubidots.com:8084"];
const MQTT_CONNECT_MS = 5000;
const ACK_SUB_ULANG_MS = 10000;
const MQTT_ACK_MS = 1500;
const CLAMP_NOTE_MS = 4000;
const ROBOT_ONLINE_MS = 5000;
const WIFI_STALE_MS = 90000;
const ROBOT_LATE_MS = 60000;
const STALE_MS = 20000;
const CHART_POINTS = 180;
const WARM_MARGIN = 10;
const PRIORITY = { poll: 1, control: 2 };
const RETRYABLE = new Set(["ratelimit", "timeout", "network", "server"]);
const DIR_NAMES = { 1: "MAJU", 2: "MUNDUR", 3: "PUTAR KIRI", 4: "PUTAR KANAN", 5: "MAJU-KIRI", 6: "MAJU-KANAN", 7: "MUNDUR-KIRI", 8: "MUNDUR-KANAN" };
const KEY_DIRS = { arrowup: 1, w: 1, arrowdown: 2, s: 2, arrowleft: 3, a: 3, arrowright: 4, d: 4 };

/* ---------- Penyimpanan ---------- */

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch {}
  },
};

function num(v, fallback) {
  const n = Number(v);
  if (v === "" || v === null || v === undefined || Number.isNaN(n)) return fallback;
  return n;
}

const ANGLE_MIN = 0;
const ANGLE_MAX = 180;
const SPEED_RANGE = { min: 0, max: 255 };
const SERVO_PRESETS = { lengan: ["naik", "bawa", "turun"], capit: ["buka", "tutup"] };
const SERVO_NAMES = { lengan: "Lengan", capit: "Capit" };

function validasiServo(servo, v) {
  const nama = SERVO_NAMES[servo];
  for (const key of Object.keys(DEFAULT_SETTINGS[servo])) {
    const x = v[key];
    if (!Number.isInteger(x) || x < ANGLE_MIN || x > ANGLE_MAX) return `${nama}: ${key.toUpperCase()} harus angka bulat ${ANGLE_MIN}–${ANGLE_MAX}.`;
  }
  if (v.min >= v.max) return `${nama}: MIN (${v.min}) harus lebih kecil dari MAX (${v.max}).`;
  for (const key of SERVO_PRESETS[servo]) {
    if (v[key] < v.min || v[key] > v.max) return `${nama}: ${key.toUpperCase()} (${v[key]}) harus di antara MIN ${v.min} dan MAX ${v.max}.`;
  }
  return "";
}

function migrateServo(servo, saved, oldVersion) {
  const def = DEFAULT_SETTINGS[servo];
  if (oldVersion < 10 || !saved) return { ...def };
  const out = {};
  for (const key of Object.keys(def)) out[key] = Number(saved[key]);
  if (validasiServo(servo, out)) return { ...def };
  return out;
}

function loadSettings() {
  const saved = store.get(KEY_SETTINGS, {}) || {};
  const s = { ...DEFAULT_SETTINGS, ...saved };
  const oldVersion = Number(saved.v) || 0;
  s.lengan = migrateServo("lengan", saved.lengan, oldVersion);
  s.capit = migrateServo("capit", saved.capit, oldVersion);
  s.batas = num(saved.batas, DEFAULT_SETTINGS.batas);
  if (!THEMES.some((t) => t.id === s.theme)) s.theme = DEFAULT_SETTINGS.theme;
  if (s.mode !== "light") s.mode = "dark";
  s.v = DEFAULT_SETTINGS.v;
  return s;
}

const state = {
  settings: loadSettings(),
  values: {},
  wifiReq: 0,
  wifiSeq: 0,
  wifiAck: 0,
  chartPts: [],
  lastSeen: 0,
  firstSync: true,
  pollTimer: null,
  polling: false,
  readMode: "v2",
  drive: { dir: 0 },
  net: { ms: null, path: "" },
  inputs: new Map(),
  releaseTimer: null,
  sendQ: {},
  chart: null,
  lastChartTs: 0,
  bannerKind: "",
  noteTimers: {},
  active: { speed: 150, lengan: 0, capit: 120 },
  stepTimer: null,
};

/* ---------- Utilitas ---------- */

const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, "0");

function clock(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} dtk lalu`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

let toastTimer = null;
function toast(message, isError = false) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.toggle("error", isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 4500 : 2200);
}

function setBanner(message, kind = "") {
  if (kind === "auth" || kind === "ratelimit") message = "";
  const b = $("#banner");
  state.bannerKind = message ? kind : "";
  b.hidden = !message;
  b.textContent = message || "";
  b.title = message || "";
  b.classList.toggle("warn", kind === "notfound" || kind === "ratelimit");
}

/* ---------- Firebase (pengganti Ubidots) ---------- */

const FB_SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const fast = { ready: false };
const fb = { mode: "", connected: false, offset: 0, write: null, status: null, seq: 0, started: false };

function errorText(e) {
  if (navigator.onLine === false) return "HP sedang offline. Periksa internet.";
  const m = String((e && (e.code || e.message)) || "");
  if (/permission|denied|401|403/i.test(m)) return "Ditolak Firebase (cek Rules).";
  if (m) return `Firebase: ${m}`;
  return "Tidak bisa menghubungi Firebase. Periksa internet.";
}

function fbUrl() {
  return String(state.settings.fbUrl || FB_DEFAULT).trim().replace(/\/+$/, "");
}

function nomor() {
  let n = Date.now();
  if (n <= fb.seq) n = fb.seq + 1;
  fb.seq = n;
  return n;
}

function setFbConnected(ok) {
  fb.connected = ok;
  fast.ready = ok;
  showNet();
  if (ok && state.bannerKind === "firebase") setBanner("");
}

async function fbWrite(obj) {
  if (!fb.write) throw new Error("belum tersambung ke Firebase");
  await fb.write(obj);
}

function setPath(obj, path, val, merge) {
  const parts = String(path || "/").split("/").filter(Boolean);
  if (!parts.length) {
    if (merge && obj && val && typeof val === "object") return { ...obj, ...val };
    return val;
  }
  const root = { ...(obj || {}) };
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = { ...(cur[parts[i]] || {}) };
    cur = cur[parts[i]];
  }
  const last = parts[parts.length - 1];
  if (merge && val && typeof val === "object") cur[last] = { ...(cur[last] || {}), ...val };
  else cur[last] = val;
  return root;
}

async function fbStartSdk() {
  const A = await import(FB_SDK + "firebase-app.js");
  const D = await import(FB_SDK + "firebase-database.js");
  const url = fbUrl();
  const projectId = new URL(url).hostname.split("-default-rtdb")[0];
  const app = A.initializeApp({ databaseURL: url, projectId }, "phantom");
  const db = D.getDatabase(app);
  D.onValue(D.ref(db, "status"), (s) => onStatus(s.val()), (e) => setBanner(errorText(e), "firebase"));
  D.onValue(D.ref(db, ".info/connected"), (s) => setFbConnected(s.val() === true));
  D.onValue(D.ref(db, ".info/serverTimeOffset"), (s) => { fb.offset = Number(s.val()) || 0; });
  fb.write = (obj) => D.update(D.ref(db, "kontrol"), obj);
  fb.mode = "sdk";
}

function fbStartRest() {
  fb.mode = "rest";
  let cur = null;
  const es = new EventSource(fbUrl() + "/status.json");
  const terima = (merge) => (e) => {
    const m = JSON.parse(e.data);
    cur = setPath(cur, m.path, m.data, merge);
    onStatus(cur);
  };
  es.addEventListener("put", terima(false));
  es.addEventListener("patch", terima(true));
  es.onopen = () => setFbConnected(true);
  es.onerror = () => setFbConnected(false);
  fb.write = (obj) => fetch(fbUrl() + "/kontrol.json", { method: "PATCH", body: JSON.stringify(obj) })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); });
}

async function fbStart() {
  if (fb.started) return;
  fb.started = true;
  try {
    await fbStartSdk();
  } catch (e) {
    console.warn("SDK Firebase gagal, pakai REST", e);
    fbStartRest();
  }
}

const NAMA_KIRIM = { speed: "speed", lengan: "lengan", capit: "capit", kirim_hotspot: "hotspot", ganti_wifi: "wifi" };

async function transmit(values) {
  const out = {};
  for (const [k, v] of Object.entries(values)) {
    const key = NAMA_KIRIM[k];
    if (!key) continue;
    const n = nomor();
    if (key === "hotspot" || key === "wifi") out[key] = String(n);
    else out[key] = `${Math.round(v)},${n}`;
    if (key === "wifi") state.wifiSeq = n;
  }
  const t0 = performance.now();
  await fbWrite(out);
  state.net = { path: "FIREBASE", ms: Math.round(performance.now() - t0) };
  showNet();
  return { via: "mqtt", qos: 1 };
}

function showNet() {
  const box = $("#net");
  if (!box) return;
  const ms = state.net.path === "FIREBASE" ? state.net.ms : null;
  let text = "FIREBASE";
  if (!fb.connected) text = "FIREBASE ✕";
  else if (ms !== null) text = `FIREBASE ${ms} ms`;
  $("#net-text").textContent = text;
  box.classList.toggle("fast", fb.connected);
  box.classList.toggle("slow", !fb.connected || (ms !== null && ms > 800));
  box.title = fb.connected ? "Perintah dikirim lewat Firebase Realtime Database" : "Dashboard belum tersambung ke Firebase";
}

const GERAK_HURUF = { 0: "S", 1: "F", 2: "B", 3: "L", 4: "R" };
const HURUF_GERAK = { S: 0, F: 1, B: 2, L: 3, R: 4 };

function loadHistory() {
  const c = state.chart;
  state.chartPts = (store.get(KEY_CHART, []) || []).filter((p) => Array.isArray(p) && p.length === 2).slice(-CHART_POINTS);
  if (!c) return;
  for (const [ts, v] of state.chartPts) {
    c.data.labels.push(clock(ts));
    c.data.datasets[0].data.push(v);
    c.data.datasets[1].data.push(state.settings.batas);
    state.lastChartTs = Math.max(state.lastChartTs, ts);
  }
  c.update("none");
}

/* ---------- Status robot dari Firebase (/status) ---------- */

const ackSeq = { gerak: "", ln: null, cn: null };

function angka(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (Number.isFinite(n)) return n;
  return null;
}

function terimaAck(st, ts) {
  const g = HURUF_GERAK[st.gerak];
  const kunciGerak = `${st.gerak},${st.gn}`;
  if (g !== undefined && kunciGerak !== ackSeq.gerak) {
    ackSeq.gerak = kunciGerak;
    onAck("gerak", g);
  }
  for (const [servo, kunci] of [["lengan", "ln"], ["capit", "cn"]]) {
    const v = angka(st[servo]);
    if (v === null) continue;
    if (ackSeq[kunci] === null) {
      ackSeq[kunci] = st[kunci];
      robotState[servo] = v;
      updateStepButtons(servo);
    } else if (String(st[kunci]) !== String(ackSeq[kunci])) {
      ackSeq[kunci] = st[kunci];
      onAck(servo, v);
    }
  }
  if (state.wifiReq && !state.wifiAck && state.wifiSeq && Number(st.wn) >= state.wifiSeq) {
    state.wifiAck = ts;
    toast("Robot menerima. Sambungkan HP ke WiFi Phantom29.");
  }
}

function onStatus(st) {
  fb.status = st || null;
  if (!st || !st.ts) {
    updateRobotStatus();
    return;
  }
  const ts = Number(st.ts) - fb.offset;
  if (ts > state.lastSeen) state.lastSeen = ts;
  const v = {};
  const suhu = angka(st.suhu);
  if (suhu !== null) v.suhu_objek = { value: suhu, ts, ctx: null };
  v.hotspot = { value: st.hot ? 1 : 0, ts, ctx: null };
  for (const k of VALUE_VARS) {
    const x = angka(st[k]);
    if (x !== null) v[k] = { value: x, ts, ctx: null };
  }
  if (st.ssid !== undefined && !st.portal) v.wifi_rssi = { value: Number(st.rssi), ts, ctx: { ssid: st.ssid, ip: st.ip } };
  state.values = v;
  const batas = angka(st.batas);
  if (batas !== null && batas !== state.settings.batas) {
    state.settings.batas = batas;
    refreshBatasLine();
  }
  terimaAck(st, ts);
  syncValues();
  updateRobotStatus();
  updateTemp();
  updateWeb();
  updateWifi();
  updateChart();
}

/* ---------- Kirim perintah (digabung per variabel, urut prioritas) ---------- */

function markPending(variable, busy) {
  document.querySelectorAll(`[data-var="${variable}"]`).forEach((n) => n.classList.toggle("pending", busy));
}

function send(variable, value, priority = PRIORITY.control) {
  if (ACK_VARS[variable] && variable !== "gerak") ackBegin("servo", variable, value);
  const q = state.sendQ[variable] || (state.sendQ[variable] = { busy: false, has: false, value: null, priority });
  q.value = value;
  q.has = true;
  q.priority = priority;
  if (!q.busy) flush(variable, q);
}

async function flush(variable, q) {
  q.busy = true;
  markPending(variable, true);
  let tries = 0;
  while (q.has) {
    let sent = null;
    const job = () => {
      sent = q.value;
      q.has = false;
      return transmit({ [variable]: sent });
    };
    try {
      const r = await job();
      if (ACK_VARS[variable]) ackServer("servo", variable, sent, r);
      tries = 0;
    } catch (e) {
      if (RETRYABLE.has(e.kind) && ++tries < 4) {
        if (!q.has) {
          q.value = sent;
          q.has = true;
        }
        if (e.kind === "ratelimit") setBanner(errorText(e), "ratelimit");
        continue;
      }
      tries = 0;
      toast(`Gagal kirim ${variable}=${sent}. ${errorText(e)}`, true);
    }
  }
  q.busy = false;
  markPending(variable, false);
}

/* ---------- Kanal gerak: langsung kirim, berurutan, ketukan tidak hilang ---------- */

const gerak = { queue: [], sent: 0, busy: false, sentAt: 0, dirAt: 0, confirmTimer: null, parallelTimer: null };

async function deliverGerak(v) {
  const t0 = performance.now();
  const huruf = GERAK_HURUF[v] || "S";
  await fbWrite({ gerak: `${huruf},${nomor()}` });
  state.net = { path: "FIREBASE", ms: Math.round(performance.now() - t0) };
  showNet();
  return { via: "mqtt", qos: 1 };
}

function queueGerak(v) {
  const q = gerak.queue;
  const n = q.length;
  const tail = n ? q[n - 1] : gerak.sent;
  const before = n > 1 ? q[n - 2] : gerak.sent;
  if (n && tail && v) q[n - 1] = v;
  else if (n && !tail && v === before) q.pop();
  else if (v !== tail) q.push(v);
  const m = q.length;
  if (m && q[m - 1] === (m > 1 ? q[m - 2] : gerak.sent)) q.pop();
  while (q.length > 3) q.shift();
  pumpGerak();
}

async function pumpGerak() {
  if (gerak.busy) return;
  gerak.busy = true;
  while (gerak.queue.length) {
    const v = gerak.queue[0];
    if (!v) {
      const wait = gerak.dirAt + TAP_MIN_MS - Date.now();
      if (wait > 0) {
        await sleep(wait);
        continue;
      }
    }
    gerak.queue.shift();
    gerak.sent = v;
    gerak.sentAt = Date.now();
    if (v) gerak.dirAt = gerak.sentAt;
    markPending("gerak", true);
    for (let tries = 1; ; tries++) {
      try {
        const r = await deliverGerak(v);
        ackServer("gerak", "gerak", v, r);
        if (state.bannerKind === "ratelimit") setBanner("");
        break;
      } catch (e) {
        const newer = gerak.queue.length > 0;
        if (e.kind === "auth" || newer || tries >= (v ? 2 : 5)) {
          if (!newer) toast(v ? `Gagal kirim gerak. ${errorText(e)}` : `STOP gagal terkirim! ${errorText(e)}`, true);
          break;
        }
        if (e.kind === "ratelimit") setBanner(errorText(e), "ratelimit");
        await sleep(400);
      }
    }
  }
  gerak.busy = false;
  markPending("gerak", false);
}

function gerakHeartbeat() {
  const dir = state.drive.dir;
  if (!dir || gerak.busy || gerak.queue.length) return;
  if (Date.now() - gerak.sentAt < HOLD_HEARTBEAT_MS) return;
  gerak.queue.push(dir);
  pumpGerak();
}

function clearStopGuards() {
  clearTimeout(gerak.parallelTimer);
  clearTimeout(gerak.confirmTimer);
}

function confirmStop() {
  if (state.drive.dir) return;
  if (gerak.busy || gerak.queue.length) {
    gerak.confirmTimer = setTimeout(confirmStop, 300);
    return;
  }
  gerak.queue.push(0);
  pumpGerak();
}

function parallelStop() {
  gerak.queue.length = 0;
  gerak.queue.push(0);
  deliverGerak(0).catch(() => {});
}

/* ---------- Status perintah: dikirim → sampai server → terlaksana robot ---------- */

const ACK_TIMEOUT_MS = 3000;
const ACK_VARS = { gerak: "ack_gerak", lengan: "ack_lengan", capit: "ack_capit" };
const ACK_NAMES = { 0: "STOP", 1: "MAJU", 2: "MUNDUR", 3: "KIRI", 4: "KANAN", 5: "MAJU-KIRI", 6: "MAJU-KANAN", 7: "MUNDUR-KIRI", 8: "MUNDUR-KANAN" };
const acks = { gerak: { sel: "#ack-gerak", cycle: null, timer: null }, servo: { sel: "#ack-servo", cycle: null, timer: null } };
const robotState = { gerak: null, lengan: null, capit: null };
const recentServo = { lengan: [], capit: [] };

function ackLabel(variable, value) {
  if (variable === "gerak") return ACK_NAMES[value] || `GERAK ${value}`;
  return `${variable.toUpperCase()} ${value}°`;
}

function ackShow(slot, text, kind) {
  const el = $(acks[slot].sel);
  if (!el) return;
  el.textContent = text;
  el.className = `ack tiny ${kind}`;
  el.title = text;
}

function ackRender(slot) {
  const c = acks[slot].cycle;
  if (!c) return;
  const label = ackLabel(c.variable, c.value);
  if (c.stage === "sent") ackShow(slot, `⏳ ${label} dikirim…`, "sent");
  else if (c.stage === "server" && c.rest) ackShow(slot, `📡 ${label} sampai di server (balasan robot butuh jalur MQTT)`, "server");
  else if (c.stage === "server") ackShow(slot, `📡 ${label} sampai di server`, "server");
  else if (c.stage === "already") ackShow(slot, `✅ ${label} — robot sudah dalam kondisi ini`, "done");
  else if (c.stage === "fail") ackShow(slot, `❌ Robot tidak membalas (${label})`, "fail");
  else if (c.stage === "done" && c.got !== c.value) ackShow(slot, `✅ ${ackLabel(c.variable, c.got)} terlaksana (diminta ${c.value}°, ${c.ms} ms)`, "done");
  else if (c.stage === "done") ackShow(slot, `✅ ${label} terlaksana (${c.ms} ms)`, "done");
}

function ackBegin(slot, variable, value) {
  const a = acks[slot];
  clearTimeout(a.timer);
  a.cycle = { variable, value, got: value, t0: performance.now(), stage: "sent", rest: false, ms: 0 };
  if (variable !== "gerak") {
    const list = recentServo[variable];
    a.cycle.entry = { value, t: Date.now(), acked: false };
    list.push(a.cycle.entry);
    while (list.length > 8) list.shift();
  }
  if (variable === "gerak" && robotState.gerak === value && gerak.sent === value && !gerak.busy && !gerak.queue.length) {
    a.cycle.stage = "already";
  } else {
    a.timer = setTimeout(() => {
      if (a.cycle && a.cycle.stage !== "done" && a.cycle.stage !== "already") {
        a.cycle.stage = "fail";
        ackRender(slot);
      }
    }, ACK_TIMEOUT_MS);
  }
  ackRender(slot);
}

function ackServer(slot, variable, value, via) {
  const c = acks[slot].cycle;
  if (!c || c.variable !== variable || c.value !== value || c.stage !== "sent") return;
  if (!via || (via.via === "mqtt" && !via.qos)) return;
  c.rest = via.via === "rest";
  c.stage = "server";
  ackRender(slot);
}

function onAck(variable, value) {
  robotState[variable] = value;
  if (VALUE_VARS.includes(variable)) updateStepButtons(variable);
  const slot = variable === "gerak" ? "gerak" : "servo";
  const a = acks[slot];
  const c = a.cycle;
  if (!c || c.variable !== variable) return;
  if (c.stage === "done" || c.stage === "already") {
    if (variable === "gerak" && value === 0 && c.value !== 0 && state.drive.dir) ackShow(slot, "⚠ Robot berhenti sendiri (failsafe)", "fail");
    else if (variable === "gerak" && value === c.value) ackRender(slot);
    return;
  }
  if (variable !== "gerak") {
    const hit = recentServo[variable].find((x) => !x.acked && x.value === value && Date.now() - x.t < 10000);
    if (hit) hit.acked = true;
    if (value !== c.value && hit && hit !== c.entry) return;
    c.entry.acked = true;
  } else if (value !== c.value) {
    return;
  }
  clearTimeout(a.timer);
  c.got = value;
  c.ms = Math.round(performance.now() - c.t0);
  c.stage = "done";
  ackRender(slot);
}

function seedRobotState(values) {
  for (const [variable, label] of Object.entries(ACK_VARS)) {
    const d = values[label];
    if (d && robotState[variable] === null) robotState[variable] = Math.round(d.value);
  }
}

/* ---------- Gerak (tahan = jalan, lepas = berhenti) ---------- */

const DIR_VEC = { 1: [1, 0], 2: [-1, 0], 3: [0, -1], 4: [0, 1], 5: [1, -1], 6: [1, 1], 7: [-1, -1], 8: [-1, 1] };
const VEC_DIR = { "1,0": 1, "-1,0": 2, "0,-1": 3, "0,1": 4, "1,-1": 5, "1,1": 6, "-1,-1": 7, "-1,1": 8 };

function combineDirs() {
  let dir = 0;
  for (const d of state.inputs.values()) dir = d;
  return dir;
}

function showDrive(dir) {
  const held = new Set(state.inputs.values());
  document.querySelectorAll(".pad-btn[data-dir]").forEach((b) => b.classList.toggle("active", held.has(Number(b.dataset.dir))));
  const label = $("#drive-state");
  label.textContent = `GERAK: ${DIR_NAMES[dir] || "STOP"}`;
  label.classList.toggle("moving", dir > 0);
}

function applyDrive() {
  const dir = combineDirs();
  showDrive(dir);
  if (state.drive.dir === dir) return;
  state.drive = { dir };
  ackBegin("gerak", "gerak", dir);
  if (!dir) {
    stopNow();
    schedulePoll(POLL_RESUME_MS);
    return;
  }
  clearStopGuards();
  vibrate(15);
  queueGerak(dir);
}

function stopNow() {
  clearStopGuards();
  queueGerak(0);
  gerak.parallelTimer = setTimeout(() => {
    if (!state.drive.dir && gerak.busy && gerak.queue.includes(0)) parallelStop();
  }, STOP_PARALLEL_MS);
}

function pressDir(source, dir) {
  clearTimeout(state.releaseTimer);
  state.inputs.delete(source);
  state.inputs.set(source, dir);
  applyDrive();
}

function releaseDir(source) {
  if (!state.inputs.delete(source)) return;
  clearTimeout(state.releaseTimer);
  if (!state.inputs.size) {
    applyDrive();
    return;
  }
  showDrive(state.drive.dir);
  state.releaseTimer = setTimeout(applyDrive, RELEASE_SETTLE_MS);
}

function releaseAll() {
  clearTimeout(state.releaseTimer);
  if (!state.inputs.size && !state.drive.dir) return;
  state.inputs.clear();
  applyDrive();
}

function emergencyStop() {
  clearTimeout(state.releaseTimer);
  state.inputs.clear();
  state.drive = { dir: 0 };
  showDrive(0);
  vibrate([60, 40, 60]);
  const btn = $("#estop");
  btn.classList.add("fired");
  setTimeout(() => btn.classList.remove("fired"), 300);
  ackBegin("gerak", "gerak", 0);
  clearStopGuards();
  gerak.queue.length = 0;
  gerak.dirAt = 0;
  if (gerak.busy) parallelStop();
  gerak.queue.push(0);
  pumpGerak();
  gerak.confirmTimer = setTimeout(confirmStop, STOP_CONFIRM_MS);
  toast("STOP DARURAT dikirim");
}

function onTap(el, fn) {
  if (!el) return;
  el.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    fn(e);
  });
  el.addEventListener("click", (e) => {
    if (e.detail === 0) fn(e);
  });
}

function bindPad() {
  document.querySelectorAll(".pad-btn[data-dir]").forEach((b) => {
    const dir = Number(b.dataset.dir);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}
      pressDir(`p${e.pointerId}`, dir);
    });
    const end = (e) => releaseDir(`p${e.pointerId}`);
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    b.addEventListener("lostpointercapture", end);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  });
}

/* ---------- Kotak angka + KIRIM (speed, lengan, capit) ---------- */

const VALUE_VARS = ["speed", "lengan", "capit"];

function valueRange(variable) {
  const s = state.settings[variable];
  if (!s) return SPEED_RANGE;
  return { min: s.min, max: s.max };
}

function showValue(variable) {
  const v = state.active[variable];
  const unit = variable === "speed" ? "" : "°";
  let text = "—";
  if (Number.isFinite(v)) text = `${v}${unit}`;
  $(`#${variable}-out`).textContent = text;
  updateStepButtons(variable);
  if (variable === "speed") return;
  const presets = state.settings[variable];
  document.querySelectorAll(`.presets[data-servo="${variable}"] [data-preset]`).forEach((b) => {
    b.classList.toggle("on", Number(presets[b.dataset.preset]) === v);
  });
}

function showClampNote(variable, text) {
  const note = $(`#${variable}-note`);
  clearTimeout(state.noteTimers[variable]);
  note.textContent = text;
  note.hidden = !text;
  if (text) state.noteTimers[variable] = setTimeout(() => { note.hidden = true; }, CLAMP_NOTE_MS);
}

function setValue(variable, value, transmit) {
  const r = valueRange(variable);
  const v = Math.min(r.max, Math.max(r.min, Math.round(value)));
  state.active[variable] = v;
  $(`#${variable}`).value = v;
  showValue(variable);
  if (transmit) send(variable, v);
  return v;
}

function kirimNilai(variable) {
  const input = $(`#${variable}`);
  input.dataset.touched = "1";
  const raw = Number(String(input.value).replace(",", "."));
  if (input.value === "" || !Number.isFinite(raw)) {
    showClampNote(variable, "isi angka dulu");
    return;
  }
  const v = setValue(variable, raw, true);
  if (v !== Math.round(raw)) showClampNote(variable, `dibatasi ke ${v}`);
  else showClampNote(variable, "");
  vibrate(15);
}

function applyValueLimits() {
  for (const v of VALUE_VARS) {
    const r = valueRange(v);
    const input = $(`#${v}`);
    input.min = r.min;
    input.max = r.max;
    input.placeholder = `${r.min}–${r.max}`;
    const cur = state.active[v];
    if (Number.isFinite(cur) && (cur < r.min || cur > r.max)) setValue(v, cur, false);
    showValue(v);
  }
}

function bindValues() {
  for (const v of VALUE_VARS) {
    const input = $(`#${v}`);
    input.value = state.active[v];
    $(`#${v}-form`).addEventListener("submit", (e) => {
      e.preventDefault();
      kirimNilai(v);
    });
    input.addEventListener("input", () => { input.dataset.touched = "1"; });
  }
  document.querySelectorAll(".presets [data-preset]").forEach((b) => {
    onTap(b, () => {
      const servo = b.closest(".presets").dataset.servo;
      $(`#${servo}`).dataset.touched = "1";
      showClampNote(servo, "");
      setValue(servo, state.settings[servo][b.dataset.preset], true);
      vibrate(15);
    });
  });
}

/* ---------- Tombol − / + (step 5, tahan = ulang tiap 300 ms) ---------- */

const STEP = 5;
const STEP_REPEAT_MS = 300;

function nilaiSekarang(variable) {
  if (variable === "speed") {
    const raw = Number($("#speed").value);
    if ($("#speed").value !== "" && Number.isFinite(raw)) return Math.round(raw);
    return state.active.speed;
  }
  if (Number.isFinite(robotState[variable])) return robotState[variable];
  return state.active[variable];
}

function updateStepButtons(variable) {
  const r = valueRange(variable);
  let cur = nilaiSekarang(variable);
  if (state.stepTimer && state.stepTimer.variable === variable) cur = state.active[variable];
  document.querySelectorAll(`[data-step-var="${variable}"]`).forEach((b) => {
    const arah = Number(b.dataset.step);
    let habis = false;
    if (Number.isFinite(cur)) {
      if (arah < 0) habis = cur <= r.min;
      else habis = cur >= r.max;
    }
    b.disabled = habis;
  });
}

function langkah(variable, arah, lanjut) {
  const r = valueRange(variable);
  let base = nilaiSekarang(variable);
  if (lanjut) base = state.active[variable];
  if (!Number.isFinite(base)) base = r.min;
  const next = Math.min(r.max, Math.max(r.min, Math.round(base) + arah * STEP));
  if (next === base) return false;
  $(`#${variable}`).dataset.touched = "1";
  showClampNote(variable, "");
  setValue(variable, next, true);
  vibrate(8);
  return next !== r.min && next !== r.max;
}

function berhentiStep() {
  if (!state.stepTimer) return;
  clearInterval(state.stepTimer.id);
  const variable = state.stepTimer.variable;
  state.stepTimer = null;
  updateStepButtons(variable);
}

function mulaiStep(btn) {
  berhentiStep();
  const variable = btn.dataset.stepVar;
  const arah = Math.sign(Number(btn.dataset.step));
  state.stepTimer = { variable, id: null };
  if (!langkah(variable, arah, false)) {
    berhentiStep();
    return;
  }
  state.stepTimer.id = setInterval(() => {
    if (!langkah(variable, arah, true)) berhentiStep();
  }, STEP_REPEAT_MS);
}

function bindSteps() {
  document.querySelectorAll("[data-step-var]").forEach((b) => {
    b.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || b.disabled) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}
      mulaiStep(b);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, berhentiStep);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      if (e.detail !== 0 || b.disabled) return;
      langkah(b.dataset.stepVar, Math.sign(Number(b.dataset.step)), false);
      updateStepButtons(b.dataset.stepVar);
    });
  });
  $("#speed").addEventListener("input", () => updateStepButtons("speed"));
  window.addEventListener("blur", berhentiStep);
}

/* ---------- Monitoring ---------- */

function freshValue(name, maxAge = STALE_MS) {
  const d = state.values[name];
  if (!d) return null;
  if (Date.now() - d.ts > maxAge) return null;
  return d;
}

function updateTemp() {
  const d = state.values.suhu_objek;
  const card = $("#temp-card");
  const pill = $("#temp-state");
  const batas = state.settings.batas;
  card.classList.remove("hot", "warm", "stale");
  pill.className = "pill";
  if (!d) {
    $("#temp-val").textContent = "--.-";
    pill.textContent = "BELUM ADA DATA";
    $("#temp-sub").textContent = `batas hotspot ${batas} °C`;
    return;
  }
  const age = Date.now() - d.ts;
  $("#temp-val").textContent = d.value.toFixed(1);
  if (age > STALE_MS) {
    card.classList.add("stale");
    pill.textContent = "DATA LAMA";
  } else if (d.value >= batas) {
    card.classList.add("hot");
    pill.classList.add("hot");
    pill.textContent = "🔥 HOTSPOT";
  } else if (d.value >= batas - WARM_MARGIN) {
    card.classList.add("warm");
    pill.classList.add("warn");
    pill.textContent = "MENDEKATI";
  } else {
    pill.classList.add("good");
    pill.textContent = "NORMAL";
  }
  $("#temp-sub").textContent = `batas hotspot ${batas} °C · ${ago(age)}`;
}

const FB_JENIS = { 1: "DATA SUHU", 2: "HOTSPOT" };
const FB_STALE_MS = 15000;
const FB_RIWAYAT = 5;
const WIB = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const LAYAR_PENDEK = window.matchMedia("(max-height: 420px)");

function jamWib(ts) {
  return WIB.format(new Date(ts)).replace(/\./g, ":");
}

function statusKode(code) {
  if (code >= 200 && code < 300) return { icon: "✅", text: "Terkirim ke web dosen", cls: "ok" };
  if (code === 401 || code === 403) return { icon: "❌", text: "Ditolak web dosen (database dikunci)", cls: "bad" };
  if (code === -3) return { icon: "⚠️", text: "Ditolak robot: suhu di bawah batas", cls: "warn" };
  if (code === 404) return { icon: "❌", text: "Alamat web dosen salah", cls: "bad" };
  if (code === -11) return { icon: "❌", text: "Waktu habis (internet lambat)", cls: "bad" };
  if (code < 0) return { icon: "❌", text: "Gagal tersambung ke server", cls: "bad" };
  return { icon: "❌", text: `Ditolak web dosen (HTTP ${code})`, cls: "bad" };
}

function kiriman(k) {
  if (!k || !Number(k.j)) return null;
  return { jam: k.w, code: Math.round(Number(k.k)), jenis: Number(k.j), suhu: angka(k.s) };
}

function kirimanWeb() {
  const st = fb.status;
  if (!st || !st.riw) return [];
  let riw = st.riw;
  if (!Array.isArray(riw)) riw = Object.keys(riw).sort((a, b) => a - b).map((k) => riw[k]);
  return riw.map(kiriman).filter(Boolean);
}

function jamKiriman(k) {
  if (k.jam && k.jam !== "--:--:--") return k.jam;
  return "—";
}

function teksSuhu(suhu) {
  if (suhu === null) return "—";
  return `${suhu.toFixed(1)} °C`;
}

function barisWeb(el, label, k, kosong) {
  el.innerHTML = "";
  el.className = "web-row tiny";
  const b = document.createElement("b");
  b.textContent = label;
  if (!k) {
    el.append(b, document.createTextNode(` · ${kosong}`));
    el.title = `${label}: ${kosong}`;
    return;
  }
  const st = statusKode(k.code);
  el.classList.add(st.cls);
  const isi = document.createElement("span");
  isi.textContent = ` ${st.icon} ${k.code} · ${teksSuhu(k.suhu)} · ${jamKiriman(k)} · ${st.text}`;
  el.append(b, isi);
  el.title = `${label}: ${st.icon} ${st.text} — kode ${k.code}, suhu ${teksSuhu(k.suhu)}, jam ${jamKiriman(k)}`;
}

function isiRiwayat(tbody, list) {
  tbody.innerHTML = "";
  if (!list.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "Belum ada kiriman dari robot.";
    tr.append(td);
    tbody.append(tr);
    return;
  }
  for (const k of list.slice(0, FB_RIWAYAT)) {
    const st = statusKode(k.code);
    const tr = document.createElement("tr");
    tr.className = st.cls;
    let jenis = "?";
    if (FB_JENIS[k.jenis]) jenis = FB_JENIS[k.jenis];
    for (const teks of [jamKiriman(k), jenis, teksSuhu(k.suhu), String(k.code), `${st.icon} ${st.text}`]) {
      const td = document.createElement("td");
      td.textContent = teks;
      tr.append(td);
    }
    tbody.append(tr);
  }
}

function bukaRiwayatWeb() {
  isiRiwayat($("#web-riwayat-body"), kirimanWeb());
  $("#web-riwayat").showModal();
}

function updateWeb() {
  const list = kirimanWeb();
  const st = fb.status || {};
  barisWeb($("#web-data"), "DATA SUHU", kiriman(st.dd), "belum ada kiriman");
  barisWeb($("#web-hs"), "HOTSPOT", kiriman(st.dh), "belum ada kiriman");

  const hsOk = Boolean(st.hot);
  const pill = $("#web-hotspot");
  pill.className = "pill";
  if (hsOk) {
    pill.classList.add("good");
    pill.textContent = "HOTSPOT TERKIRIM ✅";
    pill.title = "Hotspot sudah diterima web dosen";
  } else {
    pill.textContent = "HOTSPOT BELUM";
    pill.title = `Robot mengirim otomatis saat suhu ≥ ${state.settings.batas} °C`;
  }

  const box = $("#web-last");
  box.className = "web-last tiny warn";
  box.hidden = true;
  if (state.lastSeen && Date.now() - state.lastSeen > FB_STALE_MS) {
    const teks = `⚠️ Robot belum mengirim (offline?) · terakhir ${jamWib(state.lastSeen)} WIB`;
    if (LAYAR_PENDEK.matches) {
      const row = $("#web-data");
      row.className = "web-row tiny warn";
      row.textContent = teks;
      row.title = teks;
    } else {
      box.textContent = teks;
      box.hidden = false;
    }
  }
  const inline = $("#web-riwayat-inline");
  if (inline && getComputedStyle(inline).display !== "none") isiRiwayat($("#web-riwayat-inline-body"), list);

  const suhu = freshValue("suhu_objek");
  const online = Date.now() - state.lastSeen < ROBOT_ONLINE_MS;
  const btn = $("#btn-hotspot");
  btn.disabled = !(online && suhu && suhu.value >= state.settings.batas);
  btn.title = btn.disabled ? `Aktif saat robot online dan suhu ≥ ${state.settings.batas} °C` : "Minta robot kirim hotspot ke web dosen sekarang";
}

/* ---------- WiFi robot & ganti WiFi (lewat Firebase: wifi = nomor) ---------- */

function sinyalWifi(rssi) {
  if (rssi >= -60) return { bars: 4, text: "Kuat", cls: "good" };
  if (rssi >= -68) return { bars: 3, text: "Sedang", cls: "warn" };
  if (rssi >= -75) return { bars: 2, text: "Sedang", cls: "warn" };
  return { bars: 1, text: "Lemah", cls: "bad" };
}

function updateWifi() {
  const d = state.values.wifi_rssi;
  const pill = $("#wifi-sig");
  const info = $("#wifi-info");
  pill.className = "pill";
  info.className = "wifi-info tiny";
  if (state.wifiReq && Date.now() - state.wifiReq > 600000) state.wifiReq = 0;
  const baru = state.wifiAck && d && d.ts > state.wifiAck + 2000;
  if (state.wifiReq && baru) {
    state.wifiReq = 0;
    state.wifiAck = 0;
    toast("Robot online lagi");
  }
  if (state.wifiReq) {
    pill.textContent = "WIFI · SETUP";
    pill.classList.add("warn");
    info.classList.add("wait");
    info.textContent = `⏳ Menunggu robot... (${ago(Date.now() - state.wifiReq).replace(" lalu", "")}) — isi Phantom29 di HP`;
    return;
  }
  if (!d || Date.now() - d.ts > WIFI_STALE_MS) {
    pill.textContent = "WIFI · OFFLINE";
    pill.classList.add("bad");
    info.classList.add("off");
    info.textContent = "Robot offline / belum mengirim status WiFi";
    return;
  }
  const rssi = Math.round(d.value);
  const sig = sinyalWifi(rssi);
  pill.classList.add(sig.cls);
  pill.innerHTML = "";
  const bars = document.createElement("span");
  bars.className = `bars b${sig.bars}`;
  bars.innerHTML = "<i></i><i></i><i></i><i></i>";
  bars.setAttribute("aria-hidden", "true");
  pill.append(document.createTextNode("WIFI "), bars, document.createTextNode(`${sig.text} ${rssi} dBm`));
  const ctx = d.ctx || {};
  info.innerHTML = "";
  const ssid = document.createElement("b");
  ssid.textContent = ctx.ssid || "hotspot ?";
  info.append(ssid, document.createTextNode(` · IP ${ctx.ip || "?"} · diperbarui ${ago(Date.now() - d.ts)}`));
  info.title = info.textContent;
}

function mintaGantiWifi() {
  const dlg = $("#ganti-wifi");
  dlg.returnValue = "";
  dlg.showModal();
}

function kirimGantiWifi() {
  releaseAll();
  send("ganti_wifi", 1);
  state.wifiReq = Date.now();
  state.wifiAck = 0;
  vibrate(40);
  toast("Perintah GANTI WIFI dikirim. Tunggu robot membuka Phantom29.");
  updateWifi();
}

function updateRobotStatus() {
  for (const name of ROBOT_VARS) {
    const d = state.values[name];
    if (d && d.ts > state.lastSeen) state.lastSeen = d.ts;
  }
  const box = $("#link");
  const label = $("#link-text");
  box.classList.remove("online", "late", "offline");
  if (!state.lastSeen) {
    label.textContent = "BELUM ADA DATA";
    box.classList.add("offline");
    return;
  }
  const age = Date.now() - state.lastSeen;
  if (age < ROBOT_ONLINE_MS) {
    label.textContent = "ONLINE";
    box.classList.add("online");
  } else if (age < ROBOT_LATE_MS) {
    label.textContent = `TERTUNDA ${ago(age)}`;
    box.classList.add("late");
  } else {
    label.textContent = `OFFLINE ${ago(age)}`;
    box.classList.add("offline");
  }
}

function syncValues() {
  if (!state.firstSync) return;
  state.firstSync = false;
  for (const v of VALUE_VARS) {
    const d = state.values[v];
    const input = $(`#${v}`);
    if (d && !input.dataset.touched) setValue(v, d.value, false);
  }
}

/* ---------- Grafik ---------- */

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function initChart() {
  if (state.chart) {
    state.chart.destroy();
    state.chart = null;
  }
  state.lastChartTs = 0;
  const canvas = $("#chart");
  if (!window.Chart) {
    canvas.hidden = true;
    $("#chart-fallback").hidden = false;
    return;
  }
  canvas.hidden = false;
  $("#chart-fallback").hidden = true;
  state.chart = new Chart(canvas, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        { label: "Suhu objek", data: [], borderColor: "#ff7a45", backgroundColor: "rgba(255,122,69,0.15)", fill: true, borderWidth: 2, pointRadius: 0, tension: 0.3, spanGaps: true },
        { label: "Batas", data: [], borderColor: "#e5484d", borderWidth: 1.5, borderDash: [6, 4], pointRadius: 0, fill: false },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y === null ? "—" : ctx.parsed.y.toFixed(1)} °C` } },
      },
      scales: {
        x: { ticks: { maxTicksLimit: 4, maxRotation: 0, font: { size: 10 } } },
        y: { ticks: { maxTicksLimit: 4, font: { size: 10 } } },
      },
    },
  });
  applyChartTheme();
}

function applyChartTheme() {
  const c = state.chart;
  if (!c) return;
  const muted = cssVar("--text-2");
  const grid = cssVar("--border");
  for (const axis of ["x", "y"]) {
    c.options.scales[axis].ticks.color = muted;
    c.options.scales[axis].grid = { color: grid };
  }
  c.update("none");
}

function updateChart() {
  const c = state.chart;
  const d = state.values.suhu_objek;
  if (!c || !d || d.ts <= state.lastChartTs) return;
  state.lastChartTs = d.ts;
  c.data.labels.push(clock(d.ts));
  c.data.datasets[0].data.push(d.value);
  c.data.datasets[1].data.push(state.settings.batas);
  while (c.data.labels.length > CHART_POINTS) {
    c.data.labels.shift();
    c.data.datasets.forEach((ds) => ds.data.shift());
  }
  state.chartPts.push([d.ts, d.value]);
  while (state.chartPts.length > CHART_POINTS) state.chartPts.shift();
  store.set(KEY_CHART, state.chartPts);
  c.update("none");
}

function refreshBatasLine() {
  const c = state.chart;
  if (!c) return;
  c.data.datasets[1].data = c.data.labels.map(() => state.settings.batas);
  c.update("none");
}

/* ---------- Jam ---------- */

function schedulePoll() {}

function tick() {
  $("#clock").textContent = clock(Date.now());
  if ($("#app").hidden) return;
  updateRobotStatus();
  updateTemp();
  updateWeb();
  updateWifi();
}

/* ---------- Layar penuh & orientasi ---------- */

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock("landscape").catch(() => {});
  } catch {
    toast("Browser ini tidak mendukung layar penuh.", true);
  }
}

function portraitAllowed() {
  try { return sessionStorage.getItem(KEY_PORTRAIT) === "1"; } catch { return false; }
}

function checkOrientation() {
  const portraitPhone = window.matchMedia("(orientation: portrait) and (max-width: 760px)").matches;
  const allowed = portraitAllowed();
  $("#app").classList.toggle("portrait-ok", allowed);
  $("#rotate").hidden = !(portraitPhone && !allowed && !$("#app").hidden);
  checkFullscreenHint();
}

let fullHintShown = false;
function checkFullscreenHint() {
  const cramped = !$("#app").hidden && innerHeight < 350 && !document.fullscreenElement && Boolean(document.documentElement.requestFullscreen);
  $("#btn-full").classList.toggle("nudge", cramped);
  if (!cramped || fullHintShown) return;
  fullHintShown = true;
  try {
    if (sessionStorage.getItem(KEY_FULL_HINT) === "1") return;
    sessionStorage.setItem(KEY_FULL_HINT, "1");
  } catch {}
  toast("Tekan ⛶ untuk layar penuh — bilah alamat browser memakan tempat");
}

/* ---------- Tema & pengaturan ---------- */

function applyTheme(theme, mode) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = mode;
  document.querySelector('meta[name="theme-color"]').content = mode === "light" ? "#e9eef4" : "#070b12";
  applyChartTheme();
}

function renderThemeSwatches() {
  const box = $("#theme-swatches");
  box.innerHTML = "";
  for (const t of THEMES) {
    const label = document.createElement("label");
    label.className = "seg";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "theme";
    radio.value = t.id;
    const span = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = t.swatch;
    span.append(dot, document.createTextNode(t.label));
    label.append(radio, span);
    box.append(label);
  }
}

function saveSettings() {
  store.set(KEY_SETTINGS, state.settings);
}

function bacaFormServo() {
  const form = $("#settings-form");
  const out = {};
  for (const servo of Object.keys(SERVO_PRESETS)) {
    out[servo] = {};
    for (const key of Object.keys(DEFAULT_SETTINGS[servo])) {
      const t = form.elements[`${servo}-${key}`].value.trim();
      out[servo][key] = t === "" ? NaN : Number(t);
    }
  }
  return out;
}

function isiFormServo(values) {
  const form = $("#settings-form");
  for (const servo of Object.keys(SERVO_PRESETS)) {
    for (const key of Object.keys(DEFAULT_SETTINGS[servo])) form.elements[`${servo}-${key}`].value = values[servo][key];
  }
}

function pesanServo(text, ok) {
  const msg = $("#servo-msg");
  msg.textContent = text;
  msg.hidden = !text;
  msg.classList.toggle("ok", Boolean(ok));
}

function cekFormServo() {
  const vals = bacaFormServo();
  for (const servo of Object.keys(SERVO_PRESETS)) {
    const err = validasiServo(servo, vals[servo]);
    if (err) return { err, vals };
  }
  return { err: "", vals };
}

function simpanServo(teksOk) {
  const { err, vals } = cekFormServo();
  if (err) {
    pesanServo(`${err} Belum disimpan.`, false);
    return false;
  }
  state.settings = { ...state.settings, lengan: vals.lengan, capit: vals.capit };
  saveSettings();
  applyValueLimits();
  pesanServo(teksOk || "Batas servo disimpan.", true);
  return true;
}

function resetServo() {
  isiFormServo({ lengan: DEFAULT_SETTINGS.lengan, capit: DEFAULT_SETTINGS.capit });
  simpanServo("Dikembalikan ke default dan disimpan.");
}

function openSettings() {
  const form = $("#settings-form");
  const s = state.settings;
  $("#set-device").value = fbUrl();
  isiFormServo(s);
  pesanServo("", false);
  form.elements.theme.value = s.theme;
  form.elements.mode.value = s.mode;
  $("#settings-error").hidden = true;
  $("#settings").returnValue = "";
  $("#settings").showModal();
}

function applySettings() {
  const form = $("#settings-form");
  const s = state.settings;
  const lama = fbUrl();
  const url = ($("#set-device").value.trim() || FB_DEFAULT).replace(/\/+$/, "");
  const next = {
    ...s,
    fbUrl: url,
    theme: form.elements.theme.value || s.theme,
    mode: form.elements.mode.value || s.mode,
    lengan: { ...s.lengan },
    capit: { ...s.capit },
  };
  const servo = cekFormServo();
  if (!servo.err) {
    next.lengan = servo.vals.lengan;
    next.capit = servo.vals.capit;
  }
  state.settings = next;
  saveSettings();
  applyValueLimits();
  refreshBatasLine();
  toast("Pengaturan disimpan");
  if (url !== lama) setTimeout(() => location.reload(), 600);
}

/* ---------- Tampilan awal ---------- */

function showApp() {
  $("#app").hidden = false;
  state.firstSync = true;
  state.lastSeen = 0;
  initChart();
  loadHistory();
  applyValueLimits();
  updateRobotStatus();
  updateTemp();
  updateWeb();
  checkOrientation();
  fbStart();
}

/* ---------- Event ---------- */

function typing(e) {
  return $("#app").hidden || $("#settings").open || e.target.closest("input, textarea, select");
}

function bindEvents() {
  onTap($("#estop"), emergencyStop);
  $("#btn-settings").addEventListener("click", openSettings);
  $("#btn-full").addEventListener("click", toggleFullscreen);
  $("#btn-hotspot").addEventListener("click", () => {
    send("kirim_hotspot", 1);
    vibrate(40);
    toast("Permintaan kirim hotspot dikirim ke robot");
  });
  $("#btn-ganti-wifi").addEventListener("click", mintaGantiWifi);
  $("#btn-web-riwayat").addEventListener("click", bukaRiwayatWeb);
  $("#ganti-wifi").addEventListener("close", () => {
    if ($("#ganti-wifi").returnValue === "ok") kirimGantiWifi();
  });
  $("#rotate-skip").addEventListener("click", () => {
    try { sessionStorage.setItem(KEY_PORTRAIT, "1"); } catch {}
    checkOrientation();
  });

  bindPad();
  bindValues();
  bindSteps();

  const form = $("#settings-form");
  form.addEventListener("submit", (e) => {
    if (!e.submitter || e.submitter.value !== "save") return;
    const { err } = cekFormServo();
    if (!err) return;
    e.preventDefault();
    pesanServo(`${err} Belum disimpan.`, false);
    $("#servo-msg").scrollIntoView({ block: "nearest" });
  });
  $("#servo-save").addEventListener("click", () => simpanServo());
  $("#servo-reset").addEventListener("click", resetServo);
  form.addEventListener("change", (e) => {
    if (e.target.name === "theme" || e.target.name === "mode") applyTheme(form.elements.theme.value, form.elements.mode.value);
  });
  $("#settings").addEventListener("close", () => {
    if ($("#settings").returnValue === "save") applySettings();
    else applyTheme(state.settings.theme, state.settings.mode);
  });

  document.addEventListener("keydown", (e) => {
    if (typing(e)) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) emergencyStop();
      return;
    }
    const dir = KEY_DIRS[e.key.toLowerCase()];
    if (!dir) return;
    e.preventDefault();
    if (!e.repeat) pressDir(`k${e.key.toLowerCase()}`, dir);
  });
  document.addEventListener("keyup", (e) => {
    const dir = KEY_DIRS[e.key.toLowerCase()];
    if (dir) releaseDir(`k${e.key.toLowerCase()}`);
  });

  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAll();
  });
  window.addEventListener("online", () => setBanner(""));
  window.addEventListener("offline", () => setBanner("HP sedang offline. Periksa internet.", "offline"));
  window.addEventListener("resize", checkOrientation);
  document.addEventListener("fullscreenchange", () => {
    $("#btn-full").textContent = document.fullscreenElement ? "🗗" : "⛶";
    checkFullscreenHint();
  });
}

function init() {
  saveSettings();
  applyTheme(state.settings.theme, state.settings.mode);
  renderThemeSwatches();
  bindEvents();
  tick();
  setInterval(tick, 1000);
  setInterval(gerakHeartbeat, 100);
  showNet();
  showApp();
}

init();
