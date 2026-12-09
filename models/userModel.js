/**
 * ============================================================================
 * FILE: models/userModel.js
 * ============================================================================
 * FUNGSI:
 * Model Sequelize untuk Tabel `users` di PostgreSQL (pgAdmin).
 *
 * REFERENSI PRD:
 * - Bagian 4 (Target User / Persona):
 *   1. Dev Yuftiana Ayyun / Dev Qurota Putra (Pemilik) -> Dashboard (/pemilik)
 *   2. Nazhat Hafidz Al Jauzi (Staf Dapur) -> Layar Antrean Dapur (/staf)
 * - US-02-6 & F-08 (Manajemen Akun Login Staf Dapur):
 *   Pemilik dapat menambahkan dan menghapus akun login staf dapur di database
 *   agar hanya pegawai dapur aktif yang dapat mengakses layar antrean.
 * ============================================================================
 */

const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// ============================================================================
// 1. DEFINISI MODEL SEQUELIZE (`users` table di PostgreSQL)
// ============================================================================
const User = sequelize.define(
  'User',
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    username: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true
    },
    password: {
      type: DataTypes.STRING(120),
      allowNull: false
    },
    namaLengkap: {
      type: DataTypes.STRING(120),
      allowNull: false
    },
    jabatan: {
      type: DataTypes.STRING(80),
      allowNull: false,
      defaultValue: 'Staf Dapur & Layanan'
    },
    role: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'staf'
    },
    halamanUtama: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: '/staf'
    }
  },
  {
    tableName: 'users',
    timestamps: true
  }
);

const initialUsers = [
  {
    id: 1,
    username: 'pemilik',
    password: 'password123',
    namaLengkap: 'Dev Qurota Putra',
    jabatan: 'Pemilik Kedai (Owner)',
    role: 'pemilik',
    halamanUtama: '/pemilik'
  },
  {
    id: 2,
    username: 'staf',
    password: 'password123',
    namaLengkap: 'Nazhat Hafidz Al Jauzi',
    jabatan: 'Kepala Staf Dapur',
    role: 'staf',
    halamanUtama: '/staf'
  }
];

let daftarAkunInternal = initialUsers.map((u) => ({ ...u }));
let isUserDbConnected = false;

/**
 * Inisialisasi & Sinkronisasi Tabel `users` di PostgreSQL.
 */
async function initUserTable() {
  try {
    await User.sync({ alter: true });
    const count = await User.count();
    if (count === 0) {
      for (const item of initialUsers) {
        await User.create(item);
      }
      await sequelize.query(`SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), true);`);
      console.log('[Sequelize] 2 akun awal (Pemilik & Staf) berhasil di-seed ke tabel PostgreSQL "users".');
    } else {
      await sequelize.query(`SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), true);`);
    }
    const rows = await User.findAll({ order: [['id', 'ASC']] });
    daftarAkunInternal = rows.map((r) => r.toJSON());
    isUserDbConnected = true;
    console.log(`[Sequelize] Tabel "users" tersinkronisasi (${daftarAkunInternal.length} akun di PostgreSQL).`);
  } catch (err) {
    isUserDbConnected = false;
    console.warn('[Sequelize] Gagal sinkronisasi tabel "users":', err.message);
  }
}

async function refreshUsersCache() {
  if (!isUserDbConnected) return;
  try {
    const rows = await User.findAll({ order: [['id', 'ASC']] });
    daftarAkunInternal = rows.map((r) => r.toJSON());
  } catch (e) {}
}

/**
 * Memverifikasi kredensial login untuk Pemilik dan Staf Dapur.
 */
function autentikasiInternal(username, password) {
  if (!username || !password) return null;
  const uBersih = String(username).trim().toLowerCase();
  const pBersih = String(password).trim();

  const akun = daftarAkunInternal.find(
    (item) => item.username.toLowerCase() === uBersih && item.password === pBersih
  );

  if (!akun) return null;

  return {
    id: akun.id,
    username: akun.username,
    namaLengkap: akun.namaLengkap,
    jabatan: akun.jabatan,
    role: akun.role,
    halamanUtama: akun.halamanUtama
  };
}

/**
 * Mencari akun internal berdasarkan username.
 */
function getUserByUsername(username) {
  if (!username) return null;
  const akun = daftarAkunInternal.find(
    (item) => item.username.toLowerCase() === String(username).trim().toLowerCase()
  );
  if (!akun) return null;
  return {
    id: akun.id,
    username: akun.username,
    namaLengkap: akun.namaLengkap,
    jabatan: akun.jabatan,
    role: akun.role,
    halamanUtama: akun.halamanUtama
  };
}

/**
 * US-02-6 & F-08: Mengambil daftar seluruh akun Staf Dapur untuk ditampilkan di Dashboard Pemilik.
 */
function getDaftarStafDapur() {
  return daftarAkunInternal
    .filter((u) => u.role === 'staf')
    .map((u) => ({
      id: u.id,
      username: u.username,
      namaLengkap: u.namaLengkap,
      jabatan: u.jabatan,
      role: u.role
    }));
}

const { bersihkanTagHtml, normalisasiSpasi } = require('../utils/sanitizer');

/**
 * US-02-6 & F-08: Menambahkan akun login Staf Dapur baru oleh Pemilik ke PostgreSQL.
 */
async function tambahStafBaru({ namaLengkap, username, password, jabatan }) {
  const uBersih = normalisasiSpasi(username).toLowerCase();
  const namaBersih = normalisasiSpasi(namaLengkap);
  const passBersih = String(password || '').trim();
  const jabatanBersih = bersihkanTagHtml(jabatan) || 'Staf Dapur & Barista';

  // Cek apakah username sudah dipakai
  const sudahAda = daftarAkunInternal.some((u) => u.username.toLowerCase() === uBersih);
  if (sudahAda) {
    return {
      sukses: false,
      pesanError: `Username "${uBersih}" sudah terdaftar. Gunakan username lain.`
    };
  }

  if (isUserDbConnected) {
    const created = await User.create({
      username: uBersih,
      password: passBersih,
      namaLengkap: namaBersih,
      jabatan: jabatanBersih,
      role: 'staf',
      halamanUtama: '/staf'
    });
    await refreshUsersCache();
    const plain = created.toJSON();
    return {
      sukses: true,
      staf: {
        id: plain.id,
        username: plain.username,
        namaLengkap: plain.namaLengkap,
        jabatan: plain.jabatan,
        role: plain.role
      }
    };
  }

  const idBaru = daftarAkunInternal.length > 0 ? Math.max(...daftarAkunInternal.map((u) => u.id)) + 1 : 1;
  const akunBaru = {
    id: idBaru,
    username: uBersih,
    password: passBersih,
    namaLengkap: namaBersih,
    jabatan: jabatanBersih,
    role: 'staf',
    halamanUtama: '/staf'
  };
  daftarAkunInternal.push(akunBaru);
  return {
    sukses: true,
    staf: {
      id: akunBaru.id,
      username: akunBaru.username,
      namaLengkap: akunBaru.namaLengkap,
      jabatan: akunBaru.jabatan,
      role: akunBaru.role
    }
  };
}

/**
 * US-02-6 & F-08: Menghapus akun login Staf Dapur oleh Pemilik dari PostgreSQL.
 */
async function hapusStafById(id) {
  const numId = Number(id);
  const target = daftarAkunInternal.find((u) => u.id === numId && u.role === 'staf');
  if (!target) {
    return {
      sukses: false,
      pesanError: 'Akun staf tidak ditemukan atau tidak dapat dihapus.'
    };
  }

  // Cegah penghapusan jika hanya tersisa 1 staf dapur aktif agar operasional dapur tidak kosong
  const totalStaf = daftarAkunInternal.filter((u) => u.role === 'staf').length;
  if (totalStaf <= 1) {
    return {
      sukses: false,
      pesanError: 'Minimal harus ada 1 akun staf dapur aktif untuk menjaga operasional dapur.'
    };
  }

  if (isUserDbConnected) {
    await User.destroy({ where: { id: numId, role: 'staf' } });
    await refreshUsersCache();
  } else {
    daftarAkunInternal = daftarAkunInternal.filter((u) => u.id !== numId);
  }

  return {
    sukses: true,
    stafDihapus: target
  };
}

module.exports = {
  User,
  initUserTable,
  autentikasiInternal,
  getUserByUsername,
  getDaftarStafDapur,
  tambahStafBaru,
  hapusStafById
};
