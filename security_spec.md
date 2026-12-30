# Security Specification — META Comparativas (Firestore)

## 1. Data Invariants
1. **Corporate Tenant Isolation**: Every read and write requires a verified Google account (`request.auth != null && request.auth.token.email_verified == true`) with email ending in `@meta.com.ar`.
2. **Domain Query Enforcement**: Every `allow list` rule evaluates `resource.data.domain == 'meta.com.ar'`.
3. **RBAC Split**:
   - Operational bases (`compartida`, `listaPrecios`, `resumenSaldos`): readable by all verified `@meta.com.ar`; create/update by all verified `@meta.com.ar`; delete strictly `isAdmin()`.
   - Admin bases (`osfa`, `osfaV2`, `dadse`, `cotizador`, `marcas`) and `/config/{configId}`: readable by all verified `@meta.com.ar`; create/update/delete strictly `isAdmin()` (`ttheisen@meta.com.ar` or `licitaciones@meta.com.ar`).
4. **Atomic Pointer Integrity**: Every write stamps `updatedByUid == request.auth.uid`, `updatedByEmail == request.auth.token.email.lower()`, and `updatedAt == request.time`.
5. **Document Size & Type Bounds**: Every string ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every array is bounded (`chunkIds <= 500`, `historyChunkIds <= 200`, `items <= 1500`, `rules <= 500`).
6. **PII Isolation**: `/users/{userId}` is strictly readable and writable only by `request.auth.uid == userId` (or read by `isAdmin()`).

## 2. The "Dirty Dozen" Attack Payloads (All MUST return PERMISSION_DENIED)
1. **Unauthenticated read** on `/bases/compartida`.
2. **Non-corporate domain** (`user@gmail.com`, verified) reading `/bases/compartida`.
3. **Unverified admin email spoof** (`licitaciones@meta.com.ar`, `email_verified: false`) writing `/bases/osfaV2`.
4. **Non-admin `@meta.com.ar` user** writing `/bases/osfaV2` or `/bases/cotizador`.
5. **Non-admin `@meta.com.ar` user** writing `/config/equivalences`.
6. **Non-admin `@meta.com.ar` user** deleting `/bases/compartida/chunks/chunk_0`.
7. **Shadow field injection** on `/bases/compartida` (`isAdmin: true` ghost field).
8. **Identity spoofing** on `/bases/compartida` (`updatedByUid: "other-uid"`).
9. **Client timestamp forgery** on `/bases/compartida` (`updatedAt: "2020-01-01T00:00:00Z"`).
10. **ID poisoning** writing `/bases/compartida/chunks/<150-char-invalid-chars>`.
11. **Array flooding / Denial of Wallet** writing `/bases/compartida/chunks/c1` with `items.size() > 1500`.
12. **Cross-user PII read** reading `/users/other-user-uid` as a non-admin user.
