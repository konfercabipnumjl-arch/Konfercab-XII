# Security Specification — SIK Konfercab XII IPNU Kabupaten Majalengka

## 1. Data Invariants
1. **Master Source of Truth (RBAC)**: Role pengguna disimpan pada `/users/{uid}` dengan validasi `email_verified == true`. Super Admin bawaan ditetapkan secara eksplisit untuk email resmi `konfercab.ipnumjl@gmail.com` dengan verifikasi token email.
2. **Anti-Self-Elevation**: Pengguna baru tidak dapat mendaftarkan dirinya dengan role `super_admin` atau `panitia` melalui klien kecuali melalui penetapan oleh Super Admin. Pengguna hanya dapat mendaftar sebagai `pac`, `pk`, `pr`, atau `delegasi`.
3. **PII Isolation**: Koleksi `users`, `organizations`, `delegates`, dan `registrations` memuat PII (`email`, `phone`, `whatsapp`, `nik`, `address`). Pembacaan (`get` dan `list`) wajib dibatasi pada pemilik dokumen (`ownerUid == request.auth.uid`), `panitia`, atau `super_admin`. Tidak ada blanket `isSignedIn()` read.
4. **Immutable Terminal Verification & Anti-Shortcut**: Delegasi yang berstatus `verified` tidak dapat diubah oleh pemilik (`pac`/`delegasi`) untuk mencegah manipulasi identitas kartu digital setelah disahkan panitia. Pemilik tidak dapat mengubah status menjadi `verified` atau `rejected`.
5. **Duplicate Attendance Prevention**: Dokumen `/attendance/{sessionId}_{delegateId}` hanya dapat dibuat (`create`) oleh `panitia` atau `super_admin` dengan `exists(/databases/.../delegates/{delegateId})` dan `allow update: if false`, sehingga absensi ganda pada sesi yang sama ditolak secara atomik oleh database.
6. **Immutable Audit Logs**: Koleksi `/audit_logs/{logId}` hanya mengizinkan `create` dengan `actorUid == request.auth.uid` dan `createdAt == request.time`, serta menolak `update` dan `delete`.
7. **Temporal Integrity & Path Hardening**: Seluruh `createdAt`, `updatedAt`, dan `scannedAt` wajib bernilai `request.time`. Seluruh parameter path ID divalidasi dengan `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `size <= 128`).

## 2. "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Super Admin**: `CREATE /users/{uid}` dengan `{ role: "super_admin" }` oleh email non-admin. -> **Expected: PERMISSION_DENIED**.
2. **Unverified Email Spoof**: `CREATE /users/{uid}` dengan `email: "konfercab.ipnumjl@gmail.com"` namun `email_verified: false`. -> **Expected: PERMISSION_DENIED**.
3. **Role Escalation Update**: `UPDATE /users/{uid}` oleh pemilik untuk mengubah `role` dari `pac` ke `panitia`. -> **Expected: PERMISSION_DENIED**.
4. **Shadow Ghost Field**: `CREATE /delegates/{id}` dengan tambahan field terlarang `isSuperVerified: true`. -> **Expected: PERMISSION_DENIED**.
5. **Blanket User Scrape**: `LIST /users` oleh user dengan role `pac`. -> **Expected: PERMISSION_DENIED**.
6. **Cross-Tenant Delegate Read**: `GET /delegates/{otherId}` milik PAC lain oleh akun `pac`. -> **Expected: PERMISSION_DENIED**.
7. **Verification Status Shortcut**: `UPDATE /delegates/{id}` oleh pemilik untuk menyetel `verificationStatus: "verified"`. -> **Expected: PERMISSION_DENIED**.
8. **Post-Verification Tampering**: `UPDATE /delegates/{id}` oleh pemilik setelah `verificationStatus == "verified"`. -> **Expected: PERMISSION_DENIED**.
9. **Orphan Attendance Write**: `CREATE /attendance/{id}` oleh `panitia` untuk `delegateId` yang tidak ada di `/delegates`. -> **Expected: PERMISSION_DENIED**.
10. **Duplicate / Mutated Attendance**: `UPDATE /attendance/{id}` untuk mengubah waktu atau status hadir. -> **Expected: PERMISSION_DENIED**.
11. **Timestamp Forgery**: `CREATE /registrations/{id}` dengan `createdAt` dimanipulasi ke masa lalu. -> **Expected: PERMISSION_DENIED**.
12. **Resource Exhaustion / ID Poisoning**: `CREATE /delegates/invalid$id*1500chars` atau field string melebihi batas `maxLength`. -> **Expected: PERMISSION_DENIED**.
