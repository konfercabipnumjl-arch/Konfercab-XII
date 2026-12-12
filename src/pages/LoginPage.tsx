import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { KonfercabLogo } from '../components/KonfercabLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { KECAMATAN_MAJALENGKA, TingkatKepengurusan, UserRole } from '../types';

interface LoginPageProps {
  initialMode?: 'login' | 'register';
  onBackHome: () => void;
  onSuccessLogin: () => void;
}

const ACCOUNT_TYPES: {
  role: UserRole;
  label: string;
  defaultTingkat: TingkatKepengurusan;
}[] = [
  { role: 'super_admin', label: 'Administrator', defaultTingkat: 'PC' },
  { role: 'panitia', label: 'Panitia', defaultTingkat: 'Panitia' },
  { role: 'pac', label: 'Pimpinan Anak Cabang (PAC)', defaultTingkat: 'PAC' },
  { role: 'pk', label: 'Pimpinan Komisariat (PK)', defaultTingkat: 'PK' },
  { role: 'pr', label: 'Pimpinan Ranting (PR)', defaultTingkat: 'PR' },
];

export const LoginPage: React.FC<LoginPageProps> = ({
  initialMode = 'login',
  onBackHome,
  onSuccessLogin,
}) => {
  const {
    firebaseUser,
    needsEmailVerification,
    signInWithCredentials,
    registerWithCredentials,
    checkEmailVerification,
    resendVerificationEmail,
    sendResetPassword,
    logout,
    loadingAction,
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [selectedRole, setSelectedRole] = useState<UserRole>('pac');
  const [tingkat, setTingkat] = useState<TingkatKepengurusan>('PAC');
  const [wilayah, setWilayah] = useState<string>(KECAMATAN_MAJALENGKA[0]);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!needsEmailVerification) return;
    const handleFocus = async () => {
      const ok = await checkEmailVerification();
      if (ok) {
        showToast('Email terverifikasi! Selamat datang di SIK Konfercab XII.', 'success');
        onSuccessLogin();
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [needsEmailVerification, checkEmailVerification, onSuccessLogin, showToast]);

  const handleRoleChange = (role: UserRole) => {
    setSelectedRole(role);
    const match = ACCOUNT_TYPES.find((a) => a.role === role);
    if (match) setTingkat(match.defaultTingkat);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'reset') {
      if (!resetEmail.trim()) {
        setErrorMsg('Masukkan alamat email terdaftar untuk mereset kata sandi.');
        return;
      }
      try {
        await sendResetPassword(resetEmail);
        showToast('Tautan reset kata sandi telah dikirim ke email Anda.', 'success');
        setMode('login');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal mengirim email reset kata sandi.';
        setErrorMsg(msg);
      }
      return;
    }

    if (!username.trim() || !password.trim()) {
      setErrorMsg('Harap lengkapi Email/Username dan Password.');
      return;
    }

    try {
      if (mode === 'register') {
        if (!displayName.trim()) {
          setErrorMsg('Nama lengkap wajib diisi untuk pendaftaran akun baru.');
          return;
        }
        await registerWithCredentials({
          email: username,
          password,
          displayName,
          username: username.split('@')[0] || username,
          role: selectedRole,
          tingkatKepengurusan: tingkat,
          wilayah,
        });
        showToast(
          'Akun dibuat. Silakan buka email Anda dan klik tautan verifikasi untuk melanjutkan.',
          'success'
        );
      } else {
        const result = await signInWithCredentials(username, password);
        if (result === 'verified') {
          showToast('Berhasil masuk ke sistem.', 'success');
          onSuccessLogin();
        } else {
          showToast('Email Anda belum terverifikasi. Silakan periksa kotak masuk email Anda.', 'info');
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses autentikasi.';
      setErrorMsg(msg);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F5F8F6]">
      {/* LEFT PANEL: Deep Dark Green with Subtle Gold Gradient */}
      <aside className="lg:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#064E35] via-[#075F40] to-[#087443] text-white p-8 sm:p-12 flex flex-col justify-between">
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-gradient-to-tl from-[#D9A928]/25 via-[#F5C542]/10 to-transparent blur-3xl pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute top-12 -left-20 w-72 h-72 rounded-full bg-[#0B8F58]/30 blur-3xl pointer-events-none"
        />

        <div className="relative z-10 space-y-8">
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-2 text-xs font-semibold text-white/80 hover:text-[#F5C542] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali ke Beranda
            </button>
          </div>

          <div>
            <KonfercabLogo variant="on-dark" size="md" />
          </div>

          <div className="space-y-3 pt-2">
            <p className="text-xs font-bold tracking-[0.2em] uppercase text-[#F5C542]">
              SISTEM INFORMASI
            </p>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-white">
              KONFERCAB XII
            </h1>
            <p className="text-sm sm:text-base text-white/85 leading-relaxed">
              Sistem informasi terpadu Pimpinan Cabang Ikatan Pelajar Nahdlatul Ulama Kabupaten
              Majalengka untuk pengelolaan pendaftaran delegasi, verifikasi berkas, identitas
              digital QR Code, dan absensi persidangan.
            </p>
          </div>

          <div className="space-y-4 pt-4">
            {[
              {
                num: '1.',
                title: 'Terintegrasi',
                desc: 'Menghubungkan PAC, PK, PR, Panitia, dan Super Admin dalam satu basis data resmi.',
              },
              {
                num: '2.',
                title: 'Aman dan Terverifikasi',
                desc: 'Validasi surat mandat berjenjang dengan identitas digital QR Code anti-duplikasi.',
              },
              {
                num: '3.',
                title: 'Transparan dan Akuntabel',
                desc: 'Rekapitulasi peserta dan log aktivitas tercatat rapi sesuai kaidah organisasi.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3.5 rounded-xl bg-white/8 border border-white/12 p-4 backdrop-blur-xs"
              >
                <CheckCircle2 className="w-5 h-5 text-[#F5C542] shrink-0 mt-0.5" />
                <div>
                  <p className="font-display font-bold text-sm text-white">
                    {item.num} {item.title}
                  </p>
                  <p className="text-xs text-white/75 mt-0.5 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 pt-8 mt-8 border-t border-white/15 text-xs text-white/70">
          PC IPNU Kabupaten Majalengka · Konferensi Cabang XII
        </div>
      </aside>

      {/* RIGHT PANEL: Form Autentikasi */}
      <section className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-lg space-y-6">
          <div>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#17251F] tracking-tight">
              {mode === 'register'
                ? 'Daftar Akun SIK Konfercab XII'
                : mode === 'reset'
                  ? 'Pemulihan Kata Sandi'
                  : 'Selamat Datang di SIK Konfercab XII'}
            </h2>
            <p className="text-sm text-[#17251F]/70 mt-2 leading-relaxed">
              {mode === 'reset'
                ? 'Masukkan email akun yang terdaftar untuk menerima tautan pengaturan ulang kata sandi.'
                : 'Silakan masuk menggunakan akun yang telah terdaftar untuk mengakses sistem informasi Konfercab XII IPNU Kabupaten Majalengka.'}
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 leading-relaxed">
              {errorMsg}
            </div>
          )}

          {needsEmailVerification ? (
            <div className="rounded-2xl border border-[#087443]/20 bg-[#F5F8F6] p-6 space-y-5">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#087443] text-white flex items-center justify-center shrink-0">
                  <MailCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg text-[#064E35]">
                    Verifikasi Email Anda Terlebih Dahulu
                  </h3>
                  <p className="text-sm text-[#17251F]/75 mt-1 leading-relaxed">
                    Tautan verifikasi dikirim ke{' '}
                    <span className="font-semibold text-[#17251F]">{firebaseUser?.email}</span>.
                    Buka kotak masuk atau folder Spam, klik tautan pada email{' '}
                    <span className="font-semibold">terbaru (paling bawah)</span>, lalu tekan
                    tombol di bawah ini.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-white border border-[#087443]/15 p-3.5 text-xs text-[#17251F]/75 leading-relaxed space-y-1">
                <p className="font-semibold text-[#064E35]">
                  Muncul pesan &ldquo;expired or the link has already been used&rdquo;?
                </p>
                <p>
                  1. Kemungkinan tautan sudah berhasil memverifikasi email Anda secara otomatis — coba
                  langsung tekan <span className="font-semibold">Saya Sudah Verifikasi Email</span>.
                </p>
                <p>
                  2. Jika masih belum aktif, berarti Anda mengklik email lama setelah mengirim ulang
                  tautan baru. Tekan <span className="font-semibold">Kirim Ulang Email</span> satu
                  kali saja, lalu klik pesan paling baru di Gmail Anda.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={loadingAction}
                  onClick={async () => {
                    const ok = await checkEmailVerification();
                    if (ok) {
                      showToast('Email terverifikasi! Selamat datang di SIK Konfercab XII.', 'success');
                      onSuccessLogin();
                    } else {
                      showToast(
                        'Email belum aktif terverifikasi. Klik "Kirim Ulang Email" sekali, lalu buka tautan pada email terbaru.',
                        'error'
                      );
                    }
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4" />
                  {loadingAction ? 'Memeriksa...' : 'Saya Sudah Verifikasi Email'}
                </button>
                <button
                  type="button"
                  disabled={loadingAction || resendCooldown > 0}
                  onClick={async () => {
                    try {
                      await resendVerificationEmail();
                      setResendCooldown(60);
                      showToast(
                        'Tautan verifikasi baru dikirim. Buka email paling terbaru di kotak masuk Anda.',
                        'success'
                      );
                    } catch (err) {
                      showToast(
                        err instanceof Error
                          ? err.message
                          : 'Tunggu beberapa saat sebelum mengirim ulang.',
                        'error'
                      );
                    }
                  }}
                  className="px-4 py-3 rounded-xl border border-[#087443]/25 bg-white text-sm font-semibold text-[#064E35] hover:bg-[#EAF3EE] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {resendCooldown > 0 ? `Tunggu ${resendCooldown}d` : 'Kirim Ulang Email'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void logout()}
                className="text-xs font-semibold text-[#17251F]/65 hover:text-[#17251F] underline cursor-pointer"
              >
                Keluar dan gunakan email lain
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmitForm} className="space-y-4">
            {mode !== 'reset' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                      Jenis Akun
                    </label>
                    <select
                      value={selectedRole}
                      onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                    >
                      {ACCOUNT_TYPES.map((t) => (
                        <option key={t.role} value={t.role}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                      Tingkat Kepengurusan
                    </label>
                    <select
                      value={tingkat}
                      onChange={(e) => setTingkat(e.target.value as TingkatKepengurusan)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                    >
                      <option value="PC">PC (Pimpinan Cabang)</option>
                      <option value="PAC">PAC (Pimpinan Anak Cabang)</option>
                      <option value="PK">PK (Pimpinan Komisariat)</option>
                      <option value="PR">PR (Pimpinan Ranting)</option>
                      <option value="Panitia">Panitia Konfercab</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                    Wilayah / Organisasi
                  </label>
                  <input
                    list="majalengka-pac-list"
                    value={wilayah}
                    onChange={(e) => setWilayah(e.target.value)}
                    placeholder="Contoh: PAC IPNU Kec. Majalengka"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                  />
                  <datalist id="majalengka-pac-list">
                    <option value="PC IPNU Kabupaten Majalengka" />
                    {KECAMATAN_MAJALENGKA.map((pac) => (
                      <option key={pac} value={pac} />
                    ))}
                  </datalist>
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                      Nama Lengkap Penanggung Jawab / Kader
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Masukkan nama lengkap"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                    Username / Email
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="contoh: pac.majalengka@ipnu.or.id"
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-[#17251F]/80">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setMode('reset');
                        }}
                        className="text-xs font-semibold text-[#087443] hover:underline cursor-pointer"
                      >
                        Lupa Password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password"
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      className="w-full pl-3.5 pr-11 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#17251F]/50 hover:text-[#17251F] cursor-pointer"
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loadingAction}
                  className="w-full py-3.5 px-5 rounded-xl bg-[#087443] text-white font-semibold text-sm hover:bg-[#064E35] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loadingAction
                    ? 'Memproses...'
                    : mode === 'register'
                      ? 'Daftarkan Akun ke Sistem'
                      : 'Masuk ke Sistem'}
                </button>
              </>
            )}

            {mode === 'reset' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                    Email Terdaftar
                  </label>
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 bg-white text-sm text-[#17251F] focus:outline-none focus:border-[#087443]"
                  />
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="px-4 py-3 rounded-xl border border-[#17251F]/15 text-sm font-semibold text-[#17251F] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={loadingAction}
                    className="flex-1 py-3 px-5 rounded-xl bg-[#087443] text-white font-semibold text-sm hover:bg-[#064E35] cursor-pointer"
                  >
                    Kirim Tautan Reset
                  </button>
                </div>
              </>
            )}
          </form>

          {mode !== 'reset' && (
            <div className="text-center text-sm text-[#17251F]/70">
              {mode === 'login' ? (
                <>
                  Belum memiliki akun?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMode('register');
                    }}
                    className="font-semibold text-[#087443] hover:underline cursor-pointer"
                  >
                    Daftar sekarang
                  </button>
                </>
              ) : (
                <>
                  Sudah memiliki akun terdaftar?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMode('login');
                    }}
                    className="font-semibold text-[#087443] hover:underline cursor-pointer"
                  >
                    Masuk di sini
                  </button>
                </>
              )}
            </div>
          )}
            </>
          )}

        </div>
      </section>
    </div>
  );
};
