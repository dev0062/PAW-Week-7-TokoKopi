# Dokumentasi Pengujian Keamanan Web & Mitigasi Kerentanan (Week 12)

**Nama Aplikasi:** Toko Kopi Simpanan (`Devtech v1.0`)  
**Stack:** Node.js, Express.js, EJS View Engine, Sequelize ORM + PostgreSQL (`TokoKopiDev`), Google Gemini AI  
**Penulis PRD:** Dev Alldino Zain (`20240140260`)  
**Repository:** [PAW-Week-7-TokoKopi](https://github.com/dev0062/PAW-Week-7-TokoKopi)  

---

## Ringkasan Audit & Alur Data Keamanan

Pengujian dilakukan terhadap seluruh jalur masuk input pengguna pada aplikasi **Toko Kopi Simpanan** mulai dari **Frontend (Browser)** -> **Middleware (`validateChatInput.js`, `authMiddleware.js`, CSP Header)** -> **Controller (`apiController.js`, `authController.js`, `chat.controller.js`)** -> **Model / Database PostgreSQL via Sequelize (`menuModel.js`, `orderModel.js`, `userModel.js`)** hingga **Output Rendering (`views/*.ejs`)**.

Sebelum dan sesudah pengujian, ditemukan dan diperbaiki beberapa celah keamanan penting agar aplikasi tidak hanya lolos validasi HTML di browser, tetapi juga aman terhadap bypass request langsung (`fetch` / Postman / DevTools `noValidate`), manipulasi markup, SQL Injection, dan XSS.

---

## 1. Pengujian Validasi Input Server-Side

### Skenario & Payload Pengujian
Dilakukan bypass atribut validasi HTML (`required`, `min`, `minlength`, `maxlength`, `pattern`, dan `form.noValidate = true`) pada browser serta pengiriman request langsung via API untuk menguji empat kondisi:
1. **Angka sangat besar (overflow):** `POST /api/produk` dengan `harga: 9999999999` dan `stok: 999999`.
2. **Kehilangan 1 field wajib:** `POST /api/produk` dengan `{ nama: "Kopi Tanpa Harga", kategori: "Kopi & Espresso", stok: 10 }` (tanpa `harga`), serta form check-in meja tanpa nama.
3. **Tipe data tidak sesuai:** `POST /api/produk` dengan `{ harga: "dua puluh ribu", stok: true }`, serta `GET /api/produk/abc` (parameter ID bukan integer).
4. **Input kosong langsung:** `POST /api/produk` dengan `{}` dan `POST /api/chat` dengan `{ message: "   " }`, serta check-in `/auth/login-pelanggan` dengan angka `"12345"`.

### Bukti Screenshot

![Validasi Input Server-Side Tambah Menu Overflow](./screenshots/01-validasi-server-side.png)

![Validasi Input Server-Side Bypass Login Meja](./screenshots/01b-validasi-login-bypass.png)

### Hasil Pengamatan
| Skenario Uji (Setelah Bypass HTML) | Status HTTP | Respons Server | Tersimpan ke DB? |
|---|---|---|---|
| Harga overflow (`9999999999`) | `400 Bad Request` | `Harga menu tidak valid. Masukkan bilangan bulat antara Rp 1.000 sampai Rp 1.000.000.` | Tidak (`13` baris tetap) |
| Stok overflow (`999999`) | `400 Bad Request` | `Stok porsi tidak valid. Masukkan angka bulat antara 0 sampai 500 porsi.` | Tidak |
| Kehilangan field wajib `harga` | `400 Bad Request` | `Harga menu tidak valid. Masukkan bilangan bulat antara Rp 1.000 sampai Rp 1.000.000.` | Tidak |
| Tipe data salah (`harga: "dua puluh ribu"`, `stok: true`) | `400 Bad Request` | `Harga menu tidak valid. Masukkan bilangan bulat antara Rp 1.000 sampai Rp 1.000.000.` | Tidak |
| Parameter non-integer (`GET /api/produk/abc`) | `400 Bad Request` | `Parameter ID produk tidak valid. Gunakan angka bulat positif.` | Tidak |
| Request body kosong `{}` & Chat `"   "` | `400 Bad Request` | Pesan error spesifik per endpoint | Tidak |
| Bypass form `/masuk-meja` (`namaPelanggan="12345"`) | `400 Bad Request` | `Nama pemesan hanya boleh menggunakan huruf (tidak boleh menggunakan angka atau simbol khusus).` | Tidak |

### Analisis Singkat
- **Status:** **AMAN**
- **Alasan & Mekanisme Perlindungan:** Validasi backend tidak bergantung pada atribut HTML di browser. Seluruh endpoint CRUD, autentikasi, pesanan, dan Chat AI memeriksa ulang tipe data, rentang nilai, dan format menggunakan helper ketat di `utils/sanitizer.js` (`parseIntegerKetat`, `parseIdPositif`), `controllers/apiController.js`, `controllers/authController.js`, dan `middlewares/validateChatInput.js`. Ketika validasi frontend dihapus melalui DevTools, server tetap mengembalikan status HTTP `400 Bad Request` dan membatalkan penyimpanan ke PostgreSQL.

---

## 2. Pengujian Sanitasi Input (Input Sanitization)

### Skenario & Payload Pengujian
Menguji input yang secara bisnis tergolong valid tetapi mengandung spasi berlebih di awal/akhir serta markup HTML:
1. **Payload Spasi Awal/Akhir:** Memasukkan ` Rizki Ramadan ` pada field `Nama Pemesan` di halaman `/masuk-meja` (`POST /auth/login-pelanggan`), serta `  Kopi Uji Sanitasi  ` pada nama menu di `POST /api/produk`.
2. **Payload Simbol HTML:** Memasukkan `<b>tes</b> Kopi Arabika` (dan `<b>tes</b>`) pada field `Deskripsi` di form Tambah Menu `/staf` (`POST /api/produk`), serta pada `jabatan` staf di `POST /api/staf`.

### Bukti Screenshot

![Sanitasi Spasi pada Halaman Pelanggan](./screenshots/02a-sanitasi-spasi-login.png)

![Sanitasi Tag HTML pada Form Tambah Menu Staf](./screenshots/02b-sanitasi-html-staf.png)

### Perbandingan Sebelum vs Sesudah Sanitasi
| Input Uji | Nilai Sebelum Sanitasi | Nilai Sesudah Sanitasi (Tersimpan/Ditampilkan) | Dampak Makna Data |
|---|---|---|---|
| Nama Pelanggan (`/masuk-meja`) | `" Rizki Ramadan "` | `"Rizki Ramadan"` | Tetap valid, spasi depan/belakang dibuang bersih |
| Nama Menu (`POST /api/produk`) | `"  Kopi Uji Sanitasi  "` | `"Kopi Uji Sanitasi"` | Tetap valid, nama rapi untuk pencarian & tampilan |
| Deskripsi Menu (`POST /api/produk`) | `"<b>tes</b> Kopi Arabika"` | `"tes Kopi Arabika"` | Tag HTML `<b></b>` dihapus, makna teks asli tetap utuh |
| Deskripsi Hanya Tag (`POST /api/produk`) | `"<b>tes</b>"` | `"tes"` | Tag markup dihilangkan, kata valid `"tes"` tetap tersimpan |

### Analisis Singkat
- **Status:** **AMAN**
- **Alasan & Mekanisme Perlindungan:** Fungsi `normalisasiSpasi()` dan `bersihkanTagHtml()` di `utils/sanitizer.js` dipanggil di `models/menuModel.js`, `models/userModel.js`, `models/orderModel.js`, `controllers/apiController.js`, dan `controllers/authController.js`. Karakter kontrol, tag HTML/blok `<script>`, serta spasi berlebih dibersihkan sebelum disimpan ke PostgreSQL tanpa merusak makna input yang sah.

---

## 3. Pengujian HTML Escaping (`<%= %>` vs `<%- %>`)

### Payload Pengujian
```html
<b>apa gitu</b>
<img src=x onerror=alert(1)>
```

### Bukti Screenshot (Perbandingan Lokal Terisolasi)

![Perbandingan Output EJS Auto-Escape vs Raw HTML](./screenshots/03-html-escaping-perbandingan.png)

### Perbandingan Hasil Pengamatan
1. **Auto-Escape — `<%= input %>` (AMAN):**
   - Tag `<b>apa gitu</b>` ditampilkan sebagai teks biasa `<b>apa gitu</b>` (tidak ditebalkan oleh browser).
   - Tag `<img src=x onerror=alert(1)>` ditampilkan sebagai teks literal `<img src=x onerror=alert(1)>` dan tidak diproses sebagai elemen gambar `<img>`.
   - Karena EJS mengubah `<` -> `&lt;` dan `>` -> `&gt;`, browser memperlakukan output murni sebagai karakter teks (PCDATA), bukan markup HTML yang dieksekusi.
2. **Raw HTML — `<%- input %>` (RENTAN XSS):**
   - Tag `<b>apa gitu</b>` diinterpretasikan sebagai elemen HTML aktif sehingga tulisannya tampil **tebal** (**apa gitu**).
   - Elemen `<img src=x onerror=alert(1)>` diproses browser sebagai tag `<img>` DOM asli (terlihat ikon gambar rusak karena `src=x` gagal dimuat). Jika aplikasi tidak memiliki proteksi CSP yang ketat, atribut event handler `onerror=alert(1)` akan langsung mengeksekusi JavaScript berbahaya saat gambar gagal dimuat. (Pada aplikasi ini, eksekusi `onerror` turut ditahan oleh CSP `script-src-attr 'none'`).

### Analisis Singkat
- **Status:** **AMAN** pada seluruh rute produksi aplikasi (seluruh output data pengguna di `views/*.ejs` menggunakan `<%= %>`, dan route eksperimen perbandingan lokal `/lab-escaping` telah dihapus setelah dokumentasi diambil).
- **Alasan Menggunakan Auto-Escape Secara Default:** Memakai `<%= %>` mencegah *Stored/Reflected XSS* secara bawaan karena data pengguna tidak pernah diizinkan mengubah struktur DOM HTML. Output `<%- %>` hanya boleh dipakai untuk partial internal tepercaya (`<%- include('partials/header') %>`), tidak pernah untuk input dari pengguna.

---

## 4. Pengujian SQL Injection

### Payload Pengujian
```sql
' OR '1'='1
```

### Bukti Screenshot

![Pengujian SQL Injection pada Pencarian Menu](./screenshots/04-sql-injection-pencarian.png)

### Hasil Pengamatan
- Pengujian dilakukan melalui kolom pencarian menu pelanggan (`#input-cari-menu` pada halaman `/`) yang memanggil endpoint `GET /api/produk?q=' OR '1'='1` ke PostgreSQL, dibandingkan dengan pencarian normal `GET /api/produk?q=espresso`:
  - `GET /api/produk?q=' OR '1'='1` -> HTTP `200 OK`, `total: 0`, `data: []`, pesan UI: **"Menu `' OR '1'='1` tidak ditemukan — Sistem mencari kata kunci secara literal melalui query terparameter PostgreSQL (0 hasil cocok)."**
  - `GET /api/produk?q=espresso` -> HTTP `200 OK`, `total: 3` (mengembalikan tepat 3 menu kopi berbasis espresso).

### Analisis Singkat
- **Status:** **AMAN**
- **Alasan & Mekanisme Perlindungan:** Pada `models/menuModel.js` (`searchFromDb`), query pencarian ke PostgreSQL dibangun menggunakan ORM Sequelize operator `Op.iLike` dengan escaping karakter wildcard SQL (`\`, `%`, `_`). Sequelize mengompilasi query menjadi *Parameterized Query* / *Prepared Statement* (`ILIKE $1`), sehingga input `' OR '1'='1` diikat sebagai parameter data literal (`$1`) dan sama sekali tidak dapat memodifikasi logika klausa `WHERE` untuk membocorkan seluruh data tabel `menus`.

---

## 5. Pengujian XSS (Cross-Site Scripting) & CSP pada Chat AI

### Payload Pengujian
```html
<script>alert('XSS dari ' + document.cookie)</script>
```

### Bukti Screenshot

![Pengujian XSS pada Modal Chat AI Pelanggan](./screenshots/05-xss-chat-ai.png)

### Hasil Pengamatan
1. Saat payload dikirim pada modal **Asisten Meja (Chat AI)**:
   - **Sisi User Bubble (Frontend):** Teks `<script>alert('XSS dari ' + document.cookie)</script>` tampil utuh sebagai **teks biasa** (tidak memicu popup `alert()` maupun membaca `document.cookie`; jumlah dialog JS = `0`).
   - **Sisi Backend & AI (`POST /api/chat`):** Middleware `validateChatInput.js` mendeteksi markup HTML/script (`mengandungMarkupBerbahaya`) sebelum menyentuh Google Gemini, membersihkan tag script berbahaya (`GUARDRAIL_XSS_SANITIZED`), dan mengembalikan pesan penolakan aman teks biasa.
   - **Sisi Output Chat AI (Frontend):** Seluruh teks balasan AI maupun rekomendasi menu wajib melewati `escapeHtml()` (dan `formatBoldMarkdown()` yang terlebih dahulu memanggil `escapeHtml()`) sebelum dirender ke DOM.
2. **Content Security Policy (CSP) & HTTP Security Headers:**
   Setiap respons Express kini menyertakan header:
   - `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'nonce-<random>' https://cdn.tailwindcss.com; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'`
   - `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-XSS-Protection: 0`, serta menonaktifkan header `X-Powered-By`.
   - Selain itu, cookie autentikasi diset dengan flag `HttpOnly` dan `SameSite=Lax` di `controllers/authController.js`.

### Analisis Singkat
- **Status:** **AMAN**
- **Perlindungan Berlapis (*Defense in Depth*):** Walaupun penyerang mengirimkan tag `<script>` atau event handler ke Chat AI maupun form lain, serangan digagalkan oleh tiga lapisan sekaligus: (1) sanitasi & guardrail backend (`validateChatInput.js`, `sanitizer.js`), (2) HTML escaping ketat saat render (`<%= %>` & `escapeHtml()`), serta (3) kebijakan browser CSP dengan `nonce` kriptografis per request dan `script-src-attr 'none'`.

---

## 6. Temuan Kerentanan Selama Audit & Perbaikan yang Dilakukan

Selama proses audit keamanan menyeluruh (tahap identifikasi & verifikasi ulang), ditemukan **4 titik potensi kerentanan/celah** yang telah langsung diperbaiki dan diuji ulang:

1. **DOM XSS pada Tabel Analitik Real-Time Pemilik (`views/pemilik.ejs`)**
   - **Temuan Awal (RENTAN):** Pada pembaruan tabel peringkat menu real-time (`tbody.innerHTML`), properti `${item.nama}` disisipkan langsung ke template string HTML tanpa `escapeHtml()`, dan `escapeHtml()` belum meng-escape tanda kutip tunggal `'`.
   - **Perbaikan:** Mengubah `${item.nama}` menjadi `${escapeHtml(item.nama)}` serta melengkapi fungsi `escapeHtml()` di `views/pemilik.ejs`, `views/pelanggan.ejs`, dan `views/staf.ejs` untuk turut meng-escape `'` -> `&#39;`.

2. **Ketidakadaan Header Content Security Policy (CSP) & Inline Handler (`app.js`, `views/*.ejs`)**
   - **Temuan Awal (KURANG OPTIMAL / RENTAN LINI KEDUA):** Belum ada header `Content-Security-Policy` untuk memblokir eksekusi skrip liar jika suatu saat terjadi injeksi DOM, dan masih terdapat atribut inline `onclick`/`oninput`/`onerror`.
   - **Perbaikan:** Menambahkan middleware CSP berbasis cryptographic `nonce` acak (`script-src-attr 'none'`), memindahkan seluruh event handler inline ke `addEventListener` di dalam `<script nonce="<%= cspNonce %>">`, dan memverifikasi aplikasi berjalan dengan `0` console error / CSP error di Chrome.

3. **Input HTML Tag pada Field Teks Bebas & Nilai Numeric Bypass (`models/menuModel.js`, `controllers/apiController.js`, `views/staf.ejs`)**
   - **Temuan Awal (RENTAN RINGAN):** Tag `<b>tes</b>` pada `deskripsi` menu & `jabatan` staf sempat tersimpan mentah ke PostgreSQL; URL `gambar` belum dicek protokolnya (`javascript:`); ID non-angka (`/api/produk/abc`) langsung diteruskan ke `findByPk`; serta `stok: 0` saat `createInDb` sempat tertimpa fallback `20` karena `0 || 20`.
   - **Perbaikan:** Membuat modul terpusat `utils/sanitizer.js` (`bersihkanTagHtml`, `normalisasiSpasi`, `parseIdPositif`, `parseIntegerKetat`, `validasiUrlGambar`), memperbaiki bug `stok === 0` di `menuModel.js`, serta mencegah frontend `views/staf.ejs` mengubah input kosong menjadi `Number("") === 0` sebelum validasi backend berjalan.

4. **Pencarian Menu Belum Terhubung ke Parameterized Database Query (`models/menuModel.js`, `controllers/apiController.js`, `views/pelanggan.ejs`)**
   - **Temuan Awal (TIDAK ADA JALUR UJI DB):** Endpoint `GET /api/produk` mengabaikan parameter `?q=` karena filter pencarian sebelumnya hanya berjalan di sisi klien DOM.
   - **Perbaikan:** Menambahkan fungsi `searchFromDb(keyword)` di `models/menuModel.js` menggunakan Sequelize Parameterized Query (`Op.iLike` + wildcard escaping) yang dipanggil oleh `GET /api/produk?q=...` dan input pencarian UI pelanggan, lalu diverifikasi ulang dengan payload `' OR '1'='1` (`0` baris bocor).
