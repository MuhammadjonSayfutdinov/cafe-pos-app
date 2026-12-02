// Passkey (barmoq izi / yuz / qurilma PIN'i) - admin uchun 3-bosqich (6-bosqich, 2-qadam). Kutubxonasiz.
//
// Qo'shish: server challenge beradi (supabase/security.sql -> pos_passkey_begin), brauzer
// navigator.credentials.create bilan kalit yaratadi, ochiq kalit attestationObject (CBOR) ichidan olinadi va serverga
// yuboriladi (pos_passkey_finish). Kirish: server challenge beradi (pos_pin_check -> need_passkey), brauzer imzolaydi
// (navigator.credentials.get), imzo SERVERDA tekshiriladi (pos_auth_step). Internetsiz: qurilmadagi ochiq kalit bilan
// shu yerda (WebCrypto) tekshiriladi (src/sync/staffAuth.ts).
// Algoritmlar: ES256 (-7, P-256) va RS256 (-257, Windows Hello). Passkey faqat https (yoki localhost) da ishlaydi.

export type PasskeyAlg = -7 | -257;

export interface PasskeyPublicKey {
  id: string;
  alg: PasskeyAlg;
  rpId: string;
  label?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
  createdAt?: number;
  lastUsedAt?: number | null;
}

export interface RegistrationPayload {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  alg: PasskeyAlg;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

export interface AssertionPayload {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// ---------- base64url ----------
export function b64urlEncode(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(input: unknown): Uint8Array | null {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]*$/.test(input) || input.length % 4 === 1) return null;
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// ---------- CBOR (RFC 8949): attestationObject va COSE kalit uchun yetarli qismi ----------
export type CborValue = number | bigint | string | boolean | null | undefined | Uint8Array | CborValue[] | Map<CborValue, CborValue>;

/** Birinchi elementni o'qiydi. Buzilgan ma'lumot - xato (throw) */
export function cborDecode(bytes: Uint8Array): CborValue {
  let pos = 0;
  const need = (n: number) => {
    if (pos + n > bytes.length) throw new Error('CBOR: ma\'lumot tugadi');
  };
  const readLen = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) { need(1); return bytes[pos++]; }
    if (info === 25) { need(2); const v = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return v; }
    if (info === 26) {
      need(4);
      const v = ((bytes[pos] << 24) >>> 0) + (bytes[pos + 1] << 16) + (bytes[pos + 2] << 8) + bytes[pos + 3];
      pos += 4;
      return v;
    }
    if (info === 27) {
      need(8);
      let v = 0;
      for (let i = 0; i < 8; i++) v = v * 256 + bytes[pos + i];
      pos += 8;
      if (!Number.isSafeInteger(v)) throw new Error('CBOR: juda katta son');
      return v;
    }
    throw new Error('CBOR: noma\'lum uzunlik');
  };
  const item = (depth: number): CborValue => {
    if (depth > 16) throw new Error('CBOR: juda chuqur');
    need(1);
    const head = bytes[pos++];
    const major = head >> 5;
    const info = head & 31;
    switch (major) {
      case 0: return readLen(info);
      case 1: return -1 - readLen(info);
      case 2: {
        const n = readLen(info);
        need(n);
        const v = bytes.slice(pos, pos + n);
        pos += n;
        return v;
      }
      case 3: {
        const n = readLen(info);
        need(n);
        const v = new TextDecoder().decode(bytes.slice(pos, pos + n));
        pos += n;
        return v;
      }
      case 4: {
        const n = readLen(info);
        const arr: CborValue[] = [];
        for (let i = 0; i < n; i++) arr.push(item(depth + 1));
        return arr;
      }
      case 5: {
        const n = readLen(info);
        const map = new Map<CborValue, CborValue>();
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1);
          map.set(k, item(depth + 1));
        }
        return map;
      }
      case 6:
        readLen(info);
        return item(depth + 1);
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        throw new Error('CBOR: qo\'llab-quvvatlanmaydigan qiymat');
      default:
        throw new Error('CBOR: noma\'lum tur');
    }
  };
  return item(0);
}

/** authenticatorData: sayt xeshi, belgilar (UP - foydalanuvchi bor, UV - barmoq izi/PIN), hisoblagich, yangi kalit */
export interface AuthDataInfo {
  rpIdHash: Uint8Array;
  flags: number;
  signCount: number;
  userPresent: boolean;
  userVerified: boolean;
  credentialId?: Uint8Array;
  publicKey?: Map<CborValue, CborValue>;
}

export function parseAuthData(ad: Uint8Array | null): AuthDataInfo | null {
  if (!ad || ad.length < 37) return null;
  const flags = ad[32];
  const info: AuthDataInfo = {
    rpIdHash: ad.slice(0, 32),
    flags,
    signCount: ((ad[33] << 24) >>> 0) + (ad[34] << 16) + (ad[35] << 8) + ad[36],
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0
  };
  if ((flags & 0x40) !== 0) {
    if (ad.length < 55) return null;
    const len = (ad[53] << 8) | ad[54];
    if (ad.length < 55 + len) return null;
    info.credentialId = ad.slice(55, 55 + len);
    try {
      const key = cborDecode(ad.slice(55 + len));
      if (key instanceof Map) info.publicKey = key;
    } catch {
      return null;
    }
  }
  return info;
}

/** COSE kalit (kty 2 - EC2 P-256, kty 3 - RSA) -> serverga yuboriladigan ochiq kalit */
export function coseToPublicKey(cose: Map<CborValue, CborValue> | null | undefined): { alg: PasskeyAlg; x?: string; y?: string; n?: string; e?: string } | null {
  if (!(cose instanceof Map)) return null;
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (x instanceof Uint8Array && y instanceof Uint8Array && x.length === 32 && y.length === 32) {
      return { alg: -7, x: b64urlEncode(x), y: b64urlEncode(y) };
    }
    return null;
  }
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (n instanceof Uint8Array && e instanceof Uint8Array && n.length >= 128 && e.length >= 1 && e.length <= 8) {
      return { alg: -257, n: b64urlEncode(n), e: b64urlEncode(e) };
    }
  }
  return null;
}

/** ECDSA imzosi DER (WebAuthn) -> 64 bayt r||s (WebCrypto shu ko'rinishni kutadi) */
export function derToRawEcdsa(sig: Uint8Array | null): Uint8Array | null {
  if (!sig) return null;
  if (sig.length === 64) return sig;
  if (sig.length < 8 || sig[0] !== 0x30 || sig[1] !== sig.length - 2 || sig[2] !== 0x02) return null;
  const rl = sig[3];
  if (rl < 1 || rl > 33 || sig[4 + rl] !== 0x02) return null;
  const sl = sig[5 + rl];
  if (sl < 1 || sl > 33 || 6 + rl + sl !== sig.length) return null;
  const fit = (part: Uint8Array): Uint8Array | null => {
    let p = part;
    while (p.length > 32 && p[0] === 0) p = p.slice(1);
    if (p.length > 32) return null;
    const out = new Uint8Array(32);
    out.set(p, 32 - p.length);
    return out;
  };
  const r = fit(sig.slice(4, 4 + rl));
  const s = fit(sig.slice(6 + rl, 6 + rl + sl));
  if (!r || !s) return null;
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

// ---------- sayt (rpId) ----------
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-f:]+\]?$/i;

/** Passkey shu sahifada ishlaydimi: https (yoki localhost), IP manzil emas, brauzer qo'llaydi */
export function passkeySupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const w = window as unknown as { PublicKeyCredential?: unknown; isSecureContext?: boolean };
  const host = window.location?.hostname || '';
  return Boolean(w.PublicKeyCredential) && Boolean(w.isSecureContext) && Boolean(navigator.credentials)
    && host !== '' && !IP_RE.test(host);
}

export const currentRpId = (): string => (typeof window !== 'undefined' ? String(window.location?.hostname || '').toLowerCase() : '');

/** Kalit shu saytda ishlaydimi (kalit domeni = sayt domeni yoki uning yuqori domeni) */
export const rpMatchesHost = (rpId: unknown, host: string = currentRpId()): boolean => {
  const rp = String(rpId || '').toLowerCase();
  return rp !== '' && (host === rp || host.endsWith(`.${rp}`));
};

// ---------- brauzer chaqiruvlari ----------
const toBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

export interface CreateOptions {
  challenge: string;
  rpId: string;
  rpName: string;
  userId: string;
  userName: string;
  exclude?: string[];
}

/** Yangi passkey (barmoq izi so'raladi). Natija serverga (pos_passkey_finish) */
export async function createPasskey(opts: CreateOptions): Promise<RegistrationPayload> {
  const challenge = b64urlDecode(opts.challenge);
  const userId = b64urlDecode(opts.userId);
  if (!challenge || !userId) throw new Error('bad_options');
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { id: opts.rpId, name: opts.rpName || 'Kafe POS' },
      user: { id: toBuffer(userId), name: opts.userName || 'admin', displayName: opts.userName || 'admin' },
      challenge: toBuffer(challenge),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      timeout: 120000,
      attestation: 'none',
      authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
      excludeCredentials: (opts.exclude || [])
        .map(id => b64urlDecode(id))
        .filter((id): id is Uint8Array => Boolean(id))
        .map(id => ({ type: 'public-key' as const, id: toBuffer(id) }))
    }
  }) as (Credential & { rawId: ArrayBuffer; response: AuthenticatorAttestationResponse }) | null;
  if (!cred || !cred.response) throw new Error('cancelled');
  return registrationFromResponse(cred.rawId, cred.response.clientDataJSON, cred.response.attestationObject);
}

/** attestationObject -> serverga yuboriladigan ma'lumot (sinovda ham ishlatiladi) */
export function registrationFromResponse(rawId: ArrayBuffer | Uint8Array, clientDataJSON: ArrayBuffer | Uint8Array, attestationObject: ArrayBuffer | Uint8Array): RegistrationPayload {
  const att = cborDecode(attestationObject instanceof Uint8Array ? attestationObject : new Uint8Array(attestationObject));
  const authData = att instanceof Map ? att.get('authData') : null;
  if (!(authData instanceof Uint8Array)) throw new Error('bad_attestation');
  const info = parseAuthData(authData);
  const key = coseToPublicKey(info?.publicKey);
  if (!info || !key) throw new Error('unsupported_key');
  return {
    id: b64urlEncode(rawId),
    clientDataJSON: b64urlEncode(clientDataJSON),
    authenticatorData: b64urlEncode(authData),
    ...key
  };
}

/** Kirish: barmoq izi bilan imzo (allow - shu saytdagi kalit id lari) */
export async function getPasskeyAssertion(opts: { challenge: string | Uint8Array; rpId: string; allow: string[] }): Promise<AssertionPayload> {
  const challenge = typeof opts.challenge === 'string' ? b64urlDecode(opts.challenge) : opts.challenge;
  if (!challenge) throw new Error('bad_options');
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: toBuffer(challenge),
      rpId: opts.rpId,
      timeout: 120000,
      userVerification: 'required',
      allowCredentials: opts.allow
        .map(id => b64urlDecode(id))
        .filter((id): id is Uint8Array => Boolean(id))
        .map(id => ({ type: 'public-key' as const, id: toBuffer(id) }))
    }
  }) as (Credential & { rawId: ArrayBuffer; response: AuthenticatorAssertionResponse }) | null;
  if (!cred || !cred.response) throw new Error('cancelled');
  return {
    id: b64urlEncode(cred.rawId),
    clientDataJSON: b64urlEncode(cred.response.clientDataJSON),
    authenticatorData: b64urlEncode(cred.response.authenticatorData),
    signature: b64urlEncode(cred.response.signature)
  };
}

/** Brauzer xatosi -> o'zbekcha matn */
export function passkeyErrorText(e: unknown): string {
  const name = isObject(e) ? String(e.name || '') : '';
  const msg = e instanceof Error ? e.message : String(e || '');
  if (name === 'NotAllowedError' || msg === 'cancelled') return "⚪ Bekor qilindi yoki vaqt tugadi. Qayta bosing.";
  if (name === 'InvalidStateError') return "ℹ️ Bu qurilmada passkey allaqachon qo'shilgan.";
  if (name === 'SecurityError') return "⛔️ Passkey bu manzilda ishlamaydi (https sayt kerak).";
  if (name === 'NotSupportedError' || msg === 'unsupported_key') return "⛔️ Bu qurilma qo'llab-quvvatlanadigan kalit bermadi.";
  return `⛔️ Passkey xatosi: ${msg || name || "noma'lum"}`;
}

// ---------- internetsiz tekshiruv (WebCrypto) ----------
const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
};
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Imzoni qurilmada tekshirish (internet yo'q: server o'rniga). challenge - shu qurilmada yaratilgan tasodifiy baytlar,
 * origin - sahifa manzili (https://...). Server tekshiruvi bilan bir xil shartlar: tur, challenge, sayt, UV, imzo.
 */
export async function verifyAssertionLocally(
  assertion: AssertionPayload,
  key: PasskeyPublicKey,
  challenge: Uint8Array,
  origin: string,
  subtle: SubtleCrypto | undefined = globalThis.crypto?.subtle
): Promise<boolean> {
  if (!subtle || !assertion || !key || assertion.id !== key.id) return false;
  const cdRaw = b64urlDecode(assertion.clientDataJSON);
  const ad = b64urlDecode(assertion.authenticatorData);
  const sig = b64urlDecode(assertion.signature);
  if (!cdRaw || !ad || !sig) return false;
  let cd: unknown;
  try {
    cd = JSON.parse(new TextDecoder().decode(cdRaw));
  } catch {
    return false;
  }
  if (!isObject(cd) || cd.type !== 'webauthn.get' || cd.challenge !== b64urlEncode(challenge) || cd.origin !== origin) return false;
  const host = (/^https?:\/\/([^/:]+)/.exec(origin) || [])[1] || '';
  if (!rpMatchesHost(key.rpId, host)) return false;
  const info = parseAuthData(ad);
  if (!info || !info.userPresent || !info.userVerified) return false;
  const rpHash = new Uint8Array(await subtle.digest('SHA-256', toBuffer(new TextEncoder().encode(key.rpId))));
  if (!sameBytes(rpHash, info.rpIdHash)) return false;
  const data = concat(ad, new Uint8Array(await subtle.digest('SHA-256', toBuffer(cdRaw))));
  try {
    if (key.alg === -7 && key.x && key.y) {
      const raw = derToRawEcdsa(sig);
      if (!raw) return false;
      const pub = await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: key.x, y: key.y, ext: true },
        { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, toBuffer(raw), toBuffer(data));
    }
    if (key.alg === -257 && key.n && key.e) {
      const pub = await subtle.importKey('jwk', { kty: 'RSA', n: key.n, e: key.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      return await subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, pub, toBuffer(sig), toBuffer(data));
    }
  } catch {
    return false;
  }
  return false;
}

/** Server/kesh ro'yxatini tozalash (buzilgan yozuvlar tashlanadi) */
export function normalizePasskeys(raw: unknown): PasskeyPublicKey[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject).flatMap(k => {
    const alg = Number(k.alg);
    const id = typeof k.id === 'string' ? k.id : '';
    const rpId = typeof k.rpId === 'string' ? k.rpId : '';
    if (!id || !rpId || (alg !== -7 && alg !== -257)) return [];
    const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    const key: PasskeyPublicKey = {
      id, alg: alg as PasskeyAlg, rpId,
      label: str(k.label), x: str(k.x), y: str(k.y), n: str(k.n), e: str(k.e),
      createdAt: Number(k.createdAt) || undefined,
      lastUsedAt: Number(k.lastUsedAt) || null
    };
    return [key];
  });
}
