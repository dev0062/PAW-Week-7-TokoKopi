/**
 * ============================================================================
 * FILE: controllers/apiController.js
 * ============================================================================
 * Controller REST API untuk:
 * 1. Operasi CRUD Produk/Menu ke Database PostgreSQL via Sequelize:
 *    - GET    /api/produk       (dan /api/menu)
 *    - GET    /api/produk/:id   (dan /api/menu/:id)
 *    - POST   /api/produk       (dan /api/menu)
 *    - PUT    /api/produk/:id   (dan /api/menu/:id)
 *    - DELETE /api/produk/:id   (dan /api/menu/:id)
 * 2. Endpoint Operasional Devtech (Chatbot AI, Antrean FIFO, Stok 1-Klik, CSV).
 * ============================================================================
 */

const appConfig = require('../config/appConfig');
const menuModel = require('../models/menuModel');
const orderModel = require('../models/orderModel');
const userModel = require('../models/userModel');
const { generateChatResponse } = require('../services/gemini.service');
const { hitungWaktuTunggu } = require('../utils/formatter');
const {
  normalisasiSpasi,
  bersihkanTagHtml,
  parseIdPositif,
  parseIntegerKetat,
  validasiUrlGambar
} = require('../utils/sanitizer');

// ============================================================================
// 1. ENDPOINT CRUD UTAMA (Terhubung ke PostgreSQL via Sequelize Model)
// ============================================================================

/**
 * GET /api/produk (atau GET /api/menu)
 * Mengambil seluruh data menu, atau melakukan pencarian parameterized (`?q=...`) di PostgreSQL.
 */
async function getAllProduk(req, res, next) {
  try {
    const rawQuery = req.query && req.query.q !== undefined ? normalisasiSpasi(req.query.q) : '';

    if (rawQuery) {
      if (rawQuery.length > 120) {
        return res.status(400).json({
          sukses: false,
          pesanError: 'Kata kunci pencarian maksimal 120 karakter.'
        });
      }

      const data = await menuModel.searchFromDb(rawQuery);
      return res.status(200).json({
        sukses: true,
        keyword: rawQuery,
        pesan:
          data.length > 0
            ? `Ditemukan ${data.length} menu yang cocok untuk "${rawQuery}".`
            : `Tidak ditemukan produk yang cocok untuk kata kunci "${rawQuery}".`,
        total: data.length,
        data
      });
    }

    const data = await menuModel.findAllFromDb();
    return res.status(200).json({
      sukses: true,
      pesan: 'Berhasil mengambil seluruh data menu dari database.',
      total: data.length,
      data
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/produk/:id (atau GET /api/menu/:id)
 * Mengambil detail satu data produk/menu berdasarkan ID dari database PostgreSQL.
 */
async function getProdukById(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.id);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Parameter ID produk tidak valid. Gunakan angka bulat positif.'
      });
    }

    const item = await menuModel.findByIdFromDb(validId);

    if (!item) {
      return res.status(404).json({
        sukses: false,
        pesanError: `Data menu/produk dengan ID ${validId} tidak ditemukan di database.`
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Berhasil mengambil detail menu ID ${validId}.`,
      data: item
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/produk (atau POST /api/menu)
 * Menambahkan data menu/produk baru ke dalam database PostgreSQL dengan validasi & sanitasi ketat.
 */
async function createProduk(req, res, next) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Format request body tidak valid.'
      });
    }

    const { nama, kategori, harga, deskripsi, stok, stokAwal, gambar } = req.body;
    const namaBersih = bersihkanTagHtml(nama);

    // Validasi 1: Nama menu minimal 3 karakter, maksimal 100 karakter, dan wajib mengandung huruf
    const regexNamaMenu = /^(?=.*[a-zA-Z])[a-zA-Z0-9\s&().,'-]+$/;
    if (!namaBersih || namaBersih.length < 3 || namaBersih.length > 100 || !regexNamaMenu.test(namaBersih)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Nama menu wajib diisi minimal 3 karakter dan harus mengandung huruf (tidak boleh hanya angka atau simbol aneh).'
      });
    }

    // Validasi 2: Harga wajib bilangan bulat antara Rp 1.000 s/d Rp 1.000.000
    const angkaHarga = parseIntegerKetat(harga);
    if (angkaHarga === null || angkaHarga < 1000 || angkaHarga > 1000000) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Harga menu tidak valid. Masukkan bilangan bulat antara Rp 1.000 sampai Rp 1.000.000.'
      });
    }

    // Validasi 3: Stok wajib bilangan bulat antara 0 s/d 500 porsi
    const rawStok = stok !== undefined ? stok : stokAwal;
    let angkaStok = 20;
    if (rawStok !== undefined) {
      angkaStok = parseIntegerKetat(rawStok);
      if (angkaStok === null || angkaStok < 0 || angkaStok > 500) {
        return res.status(400).json({
          sukses: false,
          pesanError: 'Stok porsi tidak valid. Masukkan angka bulat antara 0 sampai 500 porsi.'
        });
      }
    }

    // Validasi 4: Kategori wajib termasuk dalam daftar kategori resmi jika dikirim
    const kategoriResmi = menuModel.getKategoriList();
    if (kategori !== undefined && !kategoriResmi.includes(kategori)) {
      return res.status(400).json({
        sukses: false,
        pesanError: `Kategori tidak valid. Pilihan yang tersedia: ${kategoriResmi.join(', ')}.`
      });
    }

    // Validasi & Sanitasi 5: Deskripsi bebas tag HTML dan maksimal 500 karakter
    const deskripsiBersih = deskripsi !== undefined ? bersihkanTagHtml(deskripsi) : undefined;
    if (deskripsiBersih !== undefined && deskripsiBersih.length > 500) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Deskripsi menu maksimal 500 karakter.'
      });
    }

    // Validasi 6: URL gambar wajib skema aman (http/https atau path relatif)
    const cekGambar = validasiUrlGambar(gambar);
    if (!cekGambar.valid) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'URL gambar tidak valid. Gunakan tautan http:// atau https:// yang sah.'
      });
    }

    const menuBaru = await menuModel.createInDb({
      nama: namaBersih,
      kategori,
      harga: angkaHarga,
      deskripsi: deskripsiBersih,
      stok: angkaStok,
      stokAwal: angkaStok,
      gambar: cekGambar.url || undefined
    });

    return res.status(201).json({
      sukses: true,
      pesan: `Menu "${menuBaru.nama}" berhasil ditambahkan ke database PostgreSQL.`,
      data: menuBaru,
      menu: menuBaru,
      semuaMenu: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PUT /api/produk/:id (atau PUT /api/menu/:id)
 * Memperbarui data produk/menu berdasarkan ID di dalam database PostgreSQL.
 */
async function updateProduk(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.id);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Parameter ID produk tidak valid. Gunakan angka bulat positif.'
      });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Format request body tidak valid.'
      });
    }

    const { nama, kategori, harga, deskripsi, stok, stokAwal, gambar } = req.body;
    if (
      nama === undefined &&
      kategori === undefined &&
      harga === undefined &&
      deskripsi === undefined &&
      stok === undefined &&
      stokAwal === undefined &&
      gambar === undefined
    ) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Minimal satu field pembaruan menu harus diisi.'
      });
    }

    // Validasi Nama Menu jika diubah
    let namaBersih;
    if (nama !== undefined) {
      namaBersih = bersihkanTagHtml(nama);
      const regexNamaMenu = /^(?=.*[a-zA-Z])[a-zA-Z0-9\s&().,'-]+$/;
      if (!namaBersih || namaBersih.length < 3 || namaBersih.length > 100 || !regexNamaMenu.test(namaBersih)) {
        return res.status(400).json({
          sukses: false,
          pesanError: 'Nama menu harus minimal 3 karakter dan wajib mengandung huruf (tidak boleh hanya angka).'
        });
      }
    }

    // Validasi Harga jika diubah
    let angkaHarga;
    if (harga !== undefined) {
      angkaHarga = parseIntegerKetat(harga);
      if (angkaHarga === null || angkaHarga < 1000 || angkaHarga > 1000000) {
        return res.status(400).json({
          sukses: false,
          pesanError: 'Harga menu tidak valid. Masukkan bilangan bulat antara Rp 1.000 sampai Rp 1.000.000.'
        });
      }
    }

    // Validasi Stok jika diubah
    let angkaStok;
    if (stok !== undefined) {
      angkaStok = parseIntegerKetat(stok);
      if (angkaStok === null || angkaStok < 0 || angkaStok > 500) {
        return res.status(400).json({
          sukses: false,
          pesanError: 'Stok porsi tidak valid. Masukkan angka bulat antara 0 sampai 500 porsi.'
        });
      }
    }

    // Validasi Kategori jika diubah
    const kategoriResmi = menuModel.getKategoriList();
    if (kategori !== undefined && !kategoriResmi.includes(kategori)) {
      return res.status(400).json({
        sukses: false,
        pesanError: `Kategori tidak valid. Pilihan yang tersedia: ${kategoriResmi.join(', ')}.`
      });
    }

    const deskripsiBersih = deskripsi !== undefined ? bersihkanTagHtml(deskripsi) : undefined;
    if (deskripsiBersih !== undefined && deskripsiBersih.length > 500) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Deskripsi menu maksimal 500 karakter.'
      });
    }

    const cekGambar = gambar !== undefined ? validasiUrlGambar(gambar) : { valid: true, url: undefined };
    if (!cekGambar.valid) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'URL gambar tidak valid.'
      });
    }

    const menuDiperbarui = await menuModel.updateInDb(validId, {
      nama: namaBersih,
      kategori,
      harga: angkaHarga,
      deskripsi: deskripsiBersih,
      stok: angkaStok,
      stokAwal,
      gambar: cekGambar.url
    });

    if (!menuDiperbarui) {
      return res.status(404).json({
        sukses: false,
        pesanError: `Data menu/produk dengan ID ${validId} tidak ditemukan di database.`
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Data menu "${menuDiperbarui.nama}" (ID: ${validId}) berhasil diperbarui di database.`,
      data: menuDiperbarui,
      menu: menuDiperbarui,
      semuaMenu: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/produk/:id (atau DELETE /api/menu/:id)
 * Menghapus data produk/menu berdasarkan ID dari database PostgreSQL.
 */
async function deleteProduk(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.id);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Parameter ID produk tidak valid. Gunakan angka bulat positif.'
      });
    }

    const menuDihapus = await menuModel.deleteFromDb(validId);

    if (!menuDihapus) {
      return res.status(404).json({
        sukses: false,
        pesanError: `Data menu/produk dengan ID ${validId} tidak ditemukan di database.`
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Menu "${menuDihapus.nama}" (ID: ${id}) berhasil dihapus dari database PostgreSQL.`,
      data: menuDihapus,
      semuaMenu: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

// ============================================================================
// 2. ENDPOINT OPERASIONAL DEVTECH (Chatbot, Pesanan FIFO, Stok Cepat, Laporan)
// ============================================================================

/**
 * POST /api/chat
 * Memproses pertanyaan pelanggan di Chatbot (tanya stok, rekomendasi pengganti,
 * atau cek status pesanan) dalam waktu < 2 detik (Metrik M-04).
 */
async function postChatMessage(req, res, next) {
  try {
    const { pesan, nomorMeja, nomorAntreanAktif } = req.body;

    if (!pesan || String(pesan).trim() === '') {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Pesan pertanyaan tidak boleh kosong.'
      });
    }

    const hasilRespon = await generateChatResponse({
      message: pesan,
      nomorMeja: nomorMeja || appConfig.mejaDefault,
      nomorAntreanAktif
    });

    return res.status(200).json({
      sukses: true,
      ...hasilRespon
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/pesanan
 * Menyimpan pesanan mandiri dari meja/Chatbot ke database PostgreSQL,
 * mengurangi stok otomatis, dan meneruskan ke layar dapur staf.
 */
async function postBuatPesanan(req, res, next) {
  try {
    const { nomorMeja, namaPelanggan, items, catatan, sumberPesan } = req.body;

    const hasil = await orderModel.buatPesananBaru({
      nomorMeja,
      namaPelanggan,
      items,
      catatan,
      sumberPesan: sumberPesan || 'Chatbot Meja'
    });

    if (!hasil.sukses) {
      return res.status(400).json({
        sukses: false,
        pesanError: hasil.pesanError,
        rekomendasiPengganti: hasil.rekomendasiPengganti || [],
        semuaMenuTerbaru: menuModel.getAllMenu()
      });
    }

    return res.status(201).json({
      sukses: true,
      pesanan: hasil.pesanan,
      semuaMenuTerbaru: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/pesanan/:nomorAntrean
 */
function getStatusPesanan(req, res) {
  const { nomorAntrean } = req.params;
  const pesanan = orderModel.getPesananByNomorAntrean(nomorAntrean);

  if (!pesanan) {
    return res.status(404).json({
      sukses: false,
      pesanError: `Nomor antrean ${nomorAntrean} tidak ditemukan.`
    });
  }

  return res.status(200).json({
    sukses: true,
    pesanan
  });
}

/**
 * PATCH /api/stok/:menuId/toggle-habis
 */
async function patchToggleMenuHabis(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.menuId);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'ID menu tidak valid.'
      });
    }

    const { paksaHabis } = req.body || {};

    const menuTerbaru = await menuModel.toggleStatusHabis(validId, paksaHabis);
    if (!menuTerbaru) {
      return res.status(404).json({
        sukses: false,
        pesanError: 'Data menu tidak ditemukan.'
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Status stok "${menuTerbaru.nama}" berhasil diperbarui menjadi ${menuTerbaru.labelStok} (${menuTerbaru.stok} porsi).`,
      menu: menuTerbaru,
      semuaMenu: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/stok/:menuId/kuota
 */
async function patchUpdateKuotaStok(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.menuId);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'ID menu tidak valid.'
      });
    }

    const { stok } = req.body || {};
    const angkaStok = parseIntegerKetat(stok);

    if (angkaStok === null || angkaStok < 0 || angkaStok > 500) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Masukkan angka bulat jumlah porsi stok yang valid (0 sampai 500 porsi).'
      });
    }

    const menuTerbaru = await menuModel.updateKuotaStok(validId, angkaStok);
    if (!menuTerbaru) {
      return res.status(404).json({
        sukses: false,
        pesanError: 'Menu tidak ditemukan.'
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Kuota stok "${menuTerbaru.nama}" disimpan sebanyak ${menuTerbaru.stok} porsi.`,
      menu: menuTerbaru,
      semuaMenu: menuModel.getAllMenu()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/stok/tambah
 */
async function postTambahMenuBaru(req, res, next) {
  return createProduk(req, res, next);
}

/**
 * PATCH /api/pesanan/:nomorAntrean/status
 */
async function patchStatusPesananDapur(req, res, next) {
  try {
    const { nomorAntrean } = req.params;
    const { status } = req.body;

    const pesananTerbaru = await orderModel.updateStatusPesanan(nomorAntrean, status);
    if (!pesananTerbaru) {
      return res.status(404).json({
        sukses: false,
        pesanError: 'Pesanan tidak ditemukan atau status tidak valid.'
      });
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Status pesanan ${pesananTerbaru.nomorAntrean} (Meja ${pesananTerbaru.nomorMeja}) diubah menjadi "${pesananTerbaru.status}".`,
      pesanan: pesananTerbaru
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/sinkronisasi
 */
async function getSinkronisasiData(req, res, next) {
  try {
    const semuaMenu = await menuModel.findAllFromDb();
    const antreanAktif = orderModel.getAntreanAktifFIFO().map((p) => ({
      ...p,
      labelWaktuTunggu: hitungWaktuTunggu(p.waktuPesan)
    }));
    const riwayatSelesai = orderModel.getRiwayatPesananSelesai();
    const peringkatMenu = menuModel.getPeringkatMenuTerlaris();
    const riwayatDicariHabis = menuModel.getRiwayatMenuDicariSaatHabis();

    res.status(200).json({
      sukses: true,
      waktuServer: new Date().toISOString(),
      statusToko: appConfig.getStatusToko(),
      antreanAktif,
      riwayatSelesai,
      semuaMenu,
      peringkatMenu,
      riwayatDicariHabis
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/toko/status
 * Pemilik mengatur status operasional toko:
 * - modeOperasional: 'AUTO' (ikut jamBuka-jamTutup), 'FORCE_OPEN' (Buka Paksa), 'FORCE_CLOSED' (Tutup Paksa)
 * - jamBuka & jamTutup: Jam operasional toko (misal "09:00" s/d "22:00")
 */
function patchPengaturanToko(req, res) {
  const { modeOperasional, jamBuka, jamTutup } = req.body || {};
  const modeDiizinkan = ['AUTO', 'FORCE_OPEN', 'FORCE_CLOSED'];
  if (modeOperasional !== undefined && !modeDiizinkan.includes(modeOperasional)) {
    return res.status(400).json({
      sukses: false,
      pesanError: 'Mode operasional toko tidak valid.'
    });
  }

  const regexJam = /^\d{2}:\d{2}$/;
  if ((jamBuka !== undefined && !regexJam.test(String(jamBuka))) || (jamTutup !== undefined && !regexJam.test(String(jamTutup)))) {
    return res.status(400).json({
      sukses: false,
      pesanError: 'Format jam operasional tidak valid (gunakan format HH:MM).'
    });
  }

  const statusBaru = appConfig.updatePengaturanToko({
    modeOperasional,
    jamBuka,
    jamTutup
  });

  return res.status(200).json({
    sukses: true,
    pesan: statusBaru.sedangBuka
      ? `Status Toko diperbarui: BUKA (${statusBaru.jamOperasional}).`
      : `Status Toko diperbarui: TUTUP (${statusBaru.alasan}).`,
    statusToko: statusBaru
  });
}

/**
 * GET /api/staf
 * US-02-6 & F-08: Mengambil daftar akun login staf dapur yang aktif.
 */
function getDaftarStaf(req, res) {
  return res.status(200).json({
    sukses: true,
    daftarStaf: userModel.getDaftarStafDapur()
  });
}

/**
 * POST /api/staf
 * US-02-6 & F-08: Pemilik menambahkan akun login staf dapur baru ke PostgreSQL.
 */
async function postTambahStaf(req, res, next) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Format request body tidak valid.'
      });
    }

    const { namaLengkap, username, password, jabatan } = req.body;
    const namaBersih = normalisasiSpasi(namaLengkap);
    const userBersih = normalisasiSpasi(username).toLowerCase();
    const passBersih = String(password || '').trim();
    const jabatanBersih = bersihkanTagHtml(jabatan) || 'Staf Dapur & Barista';

    // Validasi 1: Nama lengkap staf wajib huruf (minimal 2 huruf, tidak boleh angka)
    const regexNamaValid = /^[a-zA-Z\s.'-]+$/;
    if (!namaBersih || namaBersih.length < 2 || namaBersih.length > 60 || !regexNamaValid.test(namaBersih)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Nama lengkap staf wajib menggunakan huruf saja (minimal 2 huruf, tanpa angka).'
      });
    }

    // Validasi 2: Username login wajib huruf/angka tanpa spasi (minimal 3 karakter)
    const regexUsername = /^[a-z0-9_.-]{3,30}$/;
    if (!regexUsername.test(userBersih)) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Username login wajib 3-30 karakter (huruf kecil/angka tanpa spasi).'
      });
    }

    // Validasi 3: Password minimal 6 karakter
    if (passBersih.length < 6 || passBersih.length > 60) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Password login staf wajib minimal 6 karakter.'
      });
    }

    // Validasi 4: Panjang maksimal jabatan
    if (jabatanBersih.length > 60) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Jabatan staf maksimal 60 karakter.'
      });
    }

    const hasil = await userModel.tambahStafBaru({
      namaLengkap: namaBersih,
      username: userBersih,
      password: passBersih,
      jabatan: jabatanBersih
    });

    if (!hasil.sukses) {
      return res.status(400).json(hasil);
    }

    return res.status(201).json({
      sukses: true,
      pesan: `Akun staf "${hasil.staf.namaLengkap}" (username: ${hasil.staf.username}) berhasil ditambahkan ke database.`,
      staf: hasil.staf,
      daftarStaf: userModel.getDaftarStafDapur()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/staf/:id
 * US-02-6 & F-08: Pemilik menghapus akun login staf dapur dari PostgreSQL.
 */
async function deleteStaf(req, res, next) {
  try {
    const validId = parseIdPositif(req.params.id);
    if (!validId) {
      return res.status(400).json({
        sukses: false,
        pesanError: 'Parameter ID staf tidak valid.'
      });
    }

    const hasil = await userModel.hapusStafById(validId);

    if (!hasil.sukses) {
      return res.status(400).json(hasil);
    }

    return res.status(200).json({
      sukses: true,
      pesan: `Akun staf "${hasil.stafDihapus.namaLengkap}" berhasil dihapus.`,
      daftarStaf: userModel.getDaftarStafDapur()
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/laporan/export-csv
 */
function getExportLaporanCsv(req, res) {
  const peringkatMenu = menuModel.getPeringkatMenuTerlaris();
  const tanggalStr = new Date().toISOString().slice(0, 10);

  const headerCsv = [
    'Peringkat',
    'Kode Menu',
    'Nama Menu',
    'Kategori',
    'Harga Satuan (Rp)',
    'Stok Awal (Porsi)',
    'Terjual Hari Ini (Porsi)',
    'Sisa Stok (Porsi)',
    'Status Ketersediaan',
    'Dicari Saat Habis (Kali)',
    'Total Omzet (Rp)'
  ].join(',');

  const barisCsv = peringkatMenu.map((item) => {
    const namaAman = `"${String(item.nama).replace(/"/g, '""')}"`;
    const kategoriAman = `"${String(item.kategori).replace(/"/g, '""')}"`;
    return [
      item.peringkat,
      item.kode,
      namaAman,
      kategoriAman,
      item.harga,
      item.stokAwal,
      item.terjualHariIni,
      item.stok,
      `"${item.labelStok}"`,
      item.dicariSaatHabis,
      item.omzetHariIni
    ].join(',');
  });

  const kontenCsv = '\uFEFF' + [headerCsv, ...barisCsv].join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="Laporan-Harian-Devtech-${tanggalStr}.csv"`
  );
  return res.status(200).send(kontenCsv);
}

/**
 * GET /api/status
 * Pemeriksaan kesehatan server & koneksi database PostgreSQL.
 */
function getStatusSistem(req, res) {
  res.status(200).json({
    status: 'aktif',
    produk: appConfig.appName,
    versi: appConfig.version,
    databaseConnected: menuModel.isDatabaseConnected(),
    dialect: 'postgres (Sequelize ORM)',
    waktu: new Date().toISOString()
  });
}

module.exports = {
  // CRUD Endpoints
  getAllProduk,
  getProdukById,
  createProduk,
  updateProduk,
  deleteProduk,
  // Operational Endpoints
  postChatMessage,
  postBuatPesanan,
  getStatusPesanan,
  patchToggleMenuHabis,
  patchUpdateKuotaStok,
  postTambahMenuBaru,
  patchStatusPesananDapur,
  getSinkronisasiData,
  patchPengaturanToko,
  getDaftarStaf,
  postTambahStaf,
  deleteStaf,
  getExportLaporanCsv,
  getStatusSistem
};
