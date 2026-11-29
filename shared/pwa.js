/*
 * PWA: daftarkan service worker (sw.js di akar situs) dan tombol "Pasang aplikasi".
 * Tombol: elemen [data-install]. Petunjuk iPhone: elemen #install-hint.
 */
(function () {
  const skrip = document.currentScript;
  const akar = new URL("../", skrip.src);
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register(new URL("sw.js", akar), { scope: akar.pathname }).catch(() => {});
    });
  }

  let tawaran = null;
  const terpasang = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const iphone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  function tombol() {
    return Array.from(document.querySelectorAll("[data-install]"));
  }

  function tampil(ya) {
    tombol().forEach((b) => { b.hidden = !ya; });
  }

  function petunjuk(teks) {
    const el = document.getElementById("install-hint");
    if (!el) {
      alert(teks);
      return;
    }
    el.textContent = teks;
    el.hidden = false;
    clearTimeout(petunjuk.timer);
    petunjuk.timer = setTimeout(() => { el.hidden = true; }, 12000);
  }

  async function pasang() {
    if (tawaran) {
      tawaran.prompt();
      const hasil = await tawaran.userChoice.catch(() => null);
      tawaran = null;
      if (hasil && hasil.outcome === "accepted") tampil(false);
      return;
    }
    if (iphone) {
      petunjuk("Di iPhone/iPad (Safari): tekan tombol Share (kotak dengan panah ke atas) → Add to Home Screen → Add.");
      return;
    }
    petunjuk("Buka menu browser (⋮) → Install app / Tambahkan ke layar utama.");
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    tawaran = e;
    if (!terpasang) tampil(true);
  });
  window.addEventListener("appinstalled", () => {
    tawaran = null;
    tampil(false);
  });

  document.addEventListener("DOMContentLoaded", () => {
    tombol().forEach((b) => b.addEventListener("click", pasang));
    if (iphone && !terpasang) tampil(true);
  });
})();
