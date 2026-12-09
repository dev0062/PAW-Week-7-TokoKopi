# Toko Kopi Simpanan (`Devtech v1.0`)

Sistem Pemesanan Mandiri Meja (*QR Table Dine-In Ordering*), Asisten Barista AI berbasis **Google Gemini**, *Kitchen Display System (KDS)* FIFO untuk Staf Dapur, Dashboard Eksekutif Pemilik, serta Hardening Keamanan Web **Week 12** menggunakan arsitektur **MVC + Services** berbasis Node.js, Express 5, EJS, dan PostgreSQL (Sequelize).

- **Penulis PRD:** Dev Alldino Zain (`20240140260`)
- **Repository:** [github.com/dev0062/PAW-Week-7-TokoKopi](https://github.com/dev0062/PAW-Week-7-TokoKopi)
- **Laporan Keamanan Lengkap (Week 12):** [tugas/week12-tugas.md](./tugas/week12-tugas.md)

---

## Teknologi & Arsitektur

| Komponen | Teknologi / Paket |
|---|---|
| Runtime & Web Framework | Node.js, Express `^5.1.0` |
| View Engine & UI | EJS `^3.1.10`, Tailwind CSS (Play CDN + CSP Nonce) |
| Database & ORM | PostgreSQL (`pg ^8.23.1`), Sequelize `^6.37.8` |
| AI Assistant | Google Gemini (`@google/genai ^2.32.0`) + Database Context & Guardrail |
| Security Layer | Custom `utils/sanitizer.js`, CSP Nonce, HTTP Security Headers, Sequelize Parameterized Queries, EJS Auto-Escape (`<%= %>`) |

### Struktur Direktori
```text
├── app.js                         # Entry point Express, CSP nonce & security headers, error handlers
├── config/
│   ├── appConfig.js               # Pengaturan toko, meja dine-in, jam operasional, batas stok
│   ├── database.js                # Koneksi PostgreSQL & sinkronisasi Sequelize
│   └── gemini.js                  # Konfigurasi Google Gemini API & batas panjang pesan
├── controllers/
│   ├── apiController.js           # REST API CRUD menu (/api/produk), stok, pesanan, staf, CSV
│   ├── authController.js          # Autentikasi pelanggan (/masuk-meja) & internal (/portal-internal)
│   ├── chat.controller.js         # Handler endpoint Chatbot AI (POST /api/chat)
│   └── pageController.js          # Render halaman EJS sesuai role pengguna
├── middlewares/
│   ├── authMiddleware.js          # Cookie session bertanda HMAC & proteksi role (requireRole)
│   ├── requestLogger.js           # Logger HTTP request
│   └── validateChatInput.js       # Validasi panjang pesan, Prompt Injection & XSS Guardrail AI
├── models/
│   ├── menuModel.js               # Model Sequelize `menus` (CRUD & parameterized search Op.iLike)
│   ├── orderModel.js              # Model Sequelize `orders` (antrean dapur FIFO & validasi stok)
│   └── userModel.js               # Model Sequelize `users` (Pemilik & Staf Dapur dinamis)
├── routes/
│   ├── appRoutes.js               # Routing halaman web & REST API operasional
│   └── chat.routes.js             # Routing khusus AI Assistant (POST /api/chat)
├── services/
│   └── gemini.service.js          # Integrasi Gemini AI dengan konteks menu & stok real-time
├── utils/
│   ├── formatter.js               # Format Rupiah & waktu tunggu FIFO
│   └── sanitizer.js               # Sanitasi spasi/HTML tag & validasi tipe integer/ID/URL ketat
├── views/                         # Template EJS (pelanggan, staf, pemilik, login, login-internal, 404, 500)
└── tugas/
    ├── week12-tugas.md            # Dokumentasi lengkap pengujian keamanan Week 12
    └── screenshots/               # Bukti screenshot pengujian keamanan Week 12
```

---

## Cara Menjalankan Aplikasi

1. **Instal dependensi:**
   ```bash
   npm install
   ```
2. **Konfigurasi environment:**
   Salin file `.env.example` menjadi `.env`, lalu sesuaikan kredensial PostgreSQL dan `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
3. **Jalankan server:**
   ```bash
   npm run dev
   # atau
   npm start
   ```
4. **Akses halaman utama:**
   - **Pelanggan Meja (Check-In & Order + Chat AI):** `http://localhost:3000/masuk-meja`
   - **Portal Pegawai Internal (Pemilik & Staf Dapur):** `http://localhost:3000/portal-internal`
     - Akun bawaan demo pada portal internal tersedia via tombol **Isi Akun Pemilik** (`pemilik` / `password123`) dan **Isi Akun Staf** (`staf` / `password123`).

---

## Keamanan Web & Dokumentasi Pengujian (Week 12)

Laporan analisis lengkap (payload, status AMAN/RENTAN, celah yang ditemukan & mitigasinya) dapat dibaca pada [**tugas/week12-tugas.md**](./tugas/week12-tugas.md). Berikut ringkasan beserta bukti screenshot setiap pengujian:

### 1. Validasi Input Server-Side (Bypass Atribut HTML)
Backend menolak angka overflow (`harga: 9999999999`, `stok: 999999`), field wajib kosong, tipe data salah, maupun ID non-integer dengan status HTTP `400 Bad Request` tanpa menyimpan data ke PostgreSQL, meskipun atribut HTML (`required`, `min`, `pattern`, `noValidate`) dilewati.

![Validasi Server-Side Form Tambah Menu Staf](./tugas/screenshots/01-validasi-server-side.png)

![Validasi Server-Side Bypass Login Meja](./tugas/screenshots/01b-validasi-login-bypass.png)

### 2. Sanitasi Input (` Rizki Ramadan ` & `<b>tes</b>`)
Input sah dengan spasi berlebih (`" Rizki Ramadan "`) dibersihkan menjadi `"Rizki Ramadan"`, sedangkan tag markup HTML (`"<b>tes</b> Kopi Arabika"`) disanitasi via `utils/sanitizer.js` menjadi `"tes Kopi Arabika"` tanpa merusak makna input.

![Sanitasi Spasi Awal dan Akhir pada Halaman Pelanggan](./tugas/screenshots/02a-sanitasi-spasi-login.png)

![Sanitasi Tag HTML pada Form Tambah Menu Staf](./tugas/screenshots/02b-sanitasi-html-staf.png)

### 3. HTML Escaping (`<%= %>` vs `<%- %>`)
Perbandingan output pada payload `<b>apa gitu</b>` dan `<img src=x onerror=alert(1)>` menunjukkan `<%= input %>` meng-escape karakter HTML menjadi teks biasa (AMAN), sedangkan `<%- input %>` merender tag HTML/atribut aktif (RENTAN XSS). Seluruh view produksi aplikasi wajib menggunakan `<%= %>` (route uji lokal `/lab-escaping` sudah dihapus setelah pengambilan dokumentasi).

![Perbandingan Output EJS Auto-Escape vs Raw HTML](./tugas/screenshots/03-html-escaping-perbandingan.png)

### 4. SQL Injection (`' OR '1'='1`)
Pencarian menu pelanggan (`#input-cari-menu` -> `GET /api/produk?q=...`) menggunakan *Parameterized Query* Sequelize (`Op.iLike`), sehingga payload `' OR '1'='1` diperlakukan sebagai teks pencarian literal dan mengembalikan `0` hasil cocok (tidak membocorkan seluruh data tabel `menus`).

![Pengujian SQL Injection pada Pencarian Menu](./tugas/screenshots/04-sql-injection-pencarian.png)

### 5. XSS pada Chat AI (`<script>alert('XSS dari ' + document.cookie)</script>`) & CSP Nonce
Payload script yang dikirim ke Chat AI tampil sebagai teks biasa melalui `escapeHtml()`, dideteksi dan diblokir di backend oleh `validateChatInput.js` (`GUARDRAIL_XSS_SANITIZED`), serta dilindungi di level browser dengan header **Content Security Policy (CSP)** berbasis cryptographic `nonce` (`script-src-attr 'none'`).

![Pengujian XSS pada Modal Chat AI Pelanggan](./tugas/screenshots/05-xss-chat-ai.png)
