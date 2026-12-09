/**
 * ============================================================================
 * FILE: utils/sanitizer.js
 * ============================================================================
 * FUNGSI:
 * Utilitas terpusat untuk sanitasi input dan validasi tipe data ketat di backend:
 * 1. Menghapus spasi berlebih di awal/akhir serta karakter kontrol (Input Sanitization).
 * 2. Menghapus tag HTML / blok <script> dari input teks bebas agar data tersimpan bersih.
 * 3. Validasi integer ketat (menolak boolean, objek, string kosong, desimal, atau overflow).
 * 4. Validasi protokol URL gambar agar tidak menerima `javascript:` atau `data:` URI.
 * ============================================================================
 */

/**
 * Membersihkan karakter kontrol tersembunyi, menghapus spasi di awal/akhir (trim),
 * serta menormalkan spasi ganda di tengah teks tanpa mengubah makna teks yang valid.
 * Contoh: "  Rizki   Ramadan  " -> "Rizki Ramadan"
 *
 * @param {unknown} nilai
 * @returns {string}
 */
function normalisasiSpasi(nilai) {
  if (nilai === undefined || nilai === null) return '';
  return String(nilai)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Membersihkan tag HTML/script berbahaya serta karakter sudut `<` `>` dari input teks bebas,
 * lalu melakukan normalisasi spasi.
 * Contoh:
 * - "<b>tes</b>" -> "tes"
 * - " Rizki Ramadan " -> "Rizki Ramadan"
 * - "<script>alert(1)</script>Kopi Tubruk" -> "Kopi Tubruk"
 *
 * @param {unknown} nilai
 * @returns {string}
 */
function bersihkanTagHtml(nilai) {
  if (nilai === undefined || nilai === null) return '';
  const tanpaBlokBerbahaya = String(nilai)
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, ' ')
    .replace(/<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '');

  return normalisasiSpasi(tanpaBlokBerbahaya);
}

/**
 * Mendeteksi apakah input mengandung pola tag HTML atau skrip XSS (`<...>`, `onerror=`, `javascript:`).
 * Berguna untuk guardrail Chat AI maupun audit keamanan backend.
 *
 * @param {unknown} nilai
 * @returns {boolean}
 */
function mengandungMarkupBerbahaya(nilai) {
  if (nilai === undefined || nilai === null) return false;
  const teks = String(nilai);
  return (
    /<\s*\/?\s*[a-zA-Z!/?][^>]*>/.test(teks) ||
    /on(error|load|click|mouseover|focus|input)\s*=/i.test(teks) ||
    /javascript\s*:/i.test(teks)
  );
}

/**
 * Memastikan nilai adalah ID bilangan bulat positif yang valid (> 0).
 * Mencegah parameter non-angka seperti `/api/produk/abc` memicu error SQL syntax PostgreSQL.
 *
 * @param {unknown} nilai
 * @returns {number|null}
 */
function parseIdPositif(nilai) {
  if (typeof nilai !== 'number' && typeof nilai !== 'string') return null;
  const teks = String(nilai).trim();
  if (!/^\d+$/.test(teks)) return null;
  const angka = Number(teks);
  if (!Number.isSafeInteger(angka) || angka <= 0) return null;
  return angka;
}

/**
 * Parsing bilangan bulat ketat untuk payload JSON (harga, stok, kuota).
 * Menolak string kosong `""`, boolean (`true`/`false`), array/object, dan desimal (`12.5`).
 *
 * @param {unknown} nilai
 * @returns {number|null}
 */
function parseIntegerKetat(nilai) {
  if (nilai === undefined || nilai === null || typeof nilai === 'boolean' || typeof nilai === 'object') {
    return null;
  }
  const teks = String(nilai).trim();
  if (!/^-?\d+$/.test(teks)) return null;
  const angka = Number(teks);
  if (!Number.isSafeInteger(angka)) return null;
  return angka;
}

/**
 * Memvalidasi URL gambar agar hanya menerima URL http/https atau path relatif `/images/`.
 * Menolak skema berbahaya seperti `javascript:` atau `data:text/html`.
 *
 * @param {unknown} nilai
 * @returns {{valid: boolean, url: string}}
 */
function validasiUrlGambar(nilai) {
  const teks = normalisasiSpasi(nilai);
  if (!teks) return { valid: true, url: '' };
  if (/^\/[a-zA-Z0-9_\-./]+$/.test(teks)) {
    return { valid: true, url: teks };
  }
  try {
    const parsed = new URL(teks);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { valid: true, url: parsed.toString() };
    }
  } catch (e) {
    return { valid: false, url: '' };
  }
  return { valid: false, url: '' };
}

module.exports = {
  normalisasiSpasi,
  bersihkanTagHtml,
  mengandungMarkupBerbahaya,
  parseIdPositif,
  parseIntegerKetat,
  validasiUrlGambar
};
