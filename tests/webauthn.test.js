// Passkey yordamchilari (src/utils/webauthn.ts): base64url, CBOR, authenticatorData, COSE kalit, DER imzo,
// attestationObject -> serverga ma'lumot, internetsiz imzo tekshiruvi (Node WebCrypto, haqiqiy kalitlar).
import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import {
  b64urlDecode, b64urlEncode, cborDecode, coseToPublicKey, derToRawEcdsa, normalizePasskeys, parseAuthData,
  registrationFromResponse, rpMatchesHost, verifyAssertionLocally
} from '../src/utils/webauthn.ts';

const RP = 'kafe.example.uz';
const ORIGIN = `https://${RP}`;
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

const es = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const esJwk = es.publicKey.export({ format: 'jwk' });
const esX = Buffer.from(esJwk.x, 'base64url');
const esY = Buffer.from(esJwk.y, 'base64url');
const esCose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), esX, Buffer.from('225820', 'hex'), esY]);
const rs = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const rsJwk = rs.publicKey.export({ format: 'jwk' });
const rsN = Buffer.from(rsJwk.n, 'base64url');
const rsE = Buffer.from(rsJwk.e, 'base64url');
// { 1: 3 (RSA), 3: -257, -1: n (256 bayt), -2: e }
const rsCose = Buffer.concat([Buffer.from('a401030339010020590100', 'hex'), rsN, Buffer.from([0x21, 0x40 + rsE.length]), rsE]);

// attestationObject = { fmt: "none", attStmt: {}, authData: <bayt> } (CBOR)
function attestation(authData) {
  const len = authData.length;
  const head = len < 256 ? Buffer.from([0x58, len]) : Buffer.from([0x59, len >> 8, len & 255]);
  return Buffer.concat([
    Buffer.from([0xa3, 0x63]), Buffer.from('fmt'), Buffer.from([0x64]), Buffer.from('none'),
    Buffer.from([0x67]), Buffer.from('attStmt'), Buffer.from([0xa0]),
    Buffer.from([0x68]), Buffer.from('authData'), head, authData
  ]);
}

function assertion({ key, id, challenge, count = 1, flags = 0x05, origin = ORIGIN, rp = RP }) {
  const ad = Buffer.concat([sha(Buffer.from(rp)), Buffer.from([flags]), u32(count)]);
  const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: b64urlEncode(challenge), origin }));
  const sig = crypto.sign('sha256', Buffer.concat([ad, sha(cd)]), key);
  return { id, clientDataJSON: b64urlEncode(cd), authenticatorData: b64urlEncode(ad), signature: b64urlEncode(sig) };
}

describe('base64url va CBOR', () => {
  it('base64url ikki tomonga, noto\'g\'ri matn - null', () => {
    const bytes = new Uint8Array([0, 255, 16, 251, 62, 63]);
    expect(b64urlEncode(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    expect([...b64urlDecode(b64urlEncode(bytes))]).toEqual([...bytes]);
    expect(b64urlDecode('a+b')).toBeNull();
    expect(b64urlDecode('abcde')).toBeNull();
  });

  it('CBOR: son, manfiy son, matn, bayt, ro\'yxat, lug\'at', () => {
    // { "a": 1, "b": [1, "c"] }
    const v = cborDecode(new Uint8Array(Buffer.from('a26161016162820161 63'.replace(/ /g, ''), 'hex')));
    expect(v instanceof Map).toBe(true);
    expect(v.get('a')).toBe(1);
    expect(v.get('b')).toEqual([1, 'c']);
    expect(cborDecode(new Uint8Array([0x26]))).toBe(-7);
    expect(cborDecode(new Uint8Array([0x39, 0x01, 0x00]))).toBe(-257);
    expect(cborDecode(new Uint8Array([0x63, 0x61, 0x62, 0x63]))).toBe('abc');
    expect([...cborDecode(new Uint8Array([0x42, 1, 2]))]).toEqual([1, 2]);
    expect(cborDecode(new Uint8Array([0x82, 0x01, 0xf5]))).toEqual([1, true]);
    expect(() => cborDecode(new Uint8Array([0x5a, 0, 0, 0, 9, 1]))).toThrow();
  });
});

describe('ro\'yxatdan o\'tkazish (attestationObject)', () => {
  it('ES256: authData, kalit id va ochiq kalit (x, y)', () => {
    const id = crypto.randomBytes(16);
    const ad = Buffer.concat([sha(Buffer.from(RP)), Buffer.from([0x45]), u32(0), Buffer.alloc(16), u16(id.length), id, esCose]);
    const info = parseAuthData(new Uint8Array(ad));
    expect(info.userVerified).toBe(true);
    expect(Buffer.from(info.credentialId).equals(id)).toBe(true);
    expect(coseToPublicKey(info.publicKey)).toEqual({ alg: -7, x: esJwk.x, y: esJwk.y });
    const cd = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: 'abc', origin: ORIGIN }));
    const reg = registrationFromResponse(id, cd, attestation(ad));
    expect(reg).toMatchObject({ id: id.toString('base64url'), alg: -7, x: esJwk.x, y: esJwk.y });
    expect(reg.authenticatorData).toBe(ad.toString('base64url'));
  });

  it('RS256 (Windows Hello): n va e', () => {
    const id = crypto.randomBytes(20);
    const ad = Buffer.concat([sha(Buffer.from(RP)), Buffer.from([0x45]), u32(0), Buffer.alloc(16), u16(id.length), id, rsCose]);
    const reg = registrationFromResponse(id, Buffer.from('{}'), attestation(ad));
    expect(reg).toMatchObject({ alg: -257, n: rsJwk.n, e: rsJwk.e });
  });

  it("qo'llab-quvvatlanmaydigan kalit (Ed25519) - xato", () => {
    const id = crypto.randomBytes(16);
    const okp = Buffer.concat([Buffer.from('a4010103272006215820', 'hex'), Buffer.alloc(32, 7)]);
    const ad = Buffer.concat([sha(Buffer.from(RP)), Buffer.from([0x45]), u32(0), Buffer.alloc(16), u16(id.length), id, okp]);
    expect(() => registrationFromResponse(id, Buffer.from('{}'), attestation(ad))).toThrow('unsupported_key');
  });
});

describe('imzo', () => {
  it('DER -> 64 bayt (r||s), WebCrypto bilan bir xil', () => {
    const msg = Buffer.from('salom');
    const der = crypto.sign('sha256', msg, es.privateKey);
    const raw = derToRawEcdsa(new Uint8Array(der));
    expect(raw.length).toBe(64);
    expect(crypto.verify('sha256', msg, { key: es.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(raw))).toBe(true);
    expect(derToRawEcdsa(new Uint8Array([0x30, 1, 2]))).toBeNull();
  });

  it("internetsiz tekshiruv: to'g'ri imzo o'tadi, challenge/sayt/UV/kalit xato bo'lsa - rad", async () => {
    const challenge = new Uint8Array(crypto.randomBytes(32));
    const esKey = { id: 'k1', alg: -7, rpId: RP, x: esJwk.x, y: esJwk.y };
    const rsKey = { id: 'k2', alg: -257, rpId: RP, n: rsJwk.n, e: rsJwk.e };
    expect(await verifyAssertionLocally(assertion({ key: es.privateKey, id: 'k1', challenge }), esKey, challenge, ORIGIN)).toBe(true);
    expect(await verifyAssertionLocally(assertion({ key: rs.privateKey, id: 'k2', challenge }), rsKey, challenge, ORIGIN)).toBe(true);
    const other = new Uint8Array(32);
    expect(await verifyAssertionLocally(assertion({ key: es.privateKey, id: 'k1', challenge }), esKey, other, ORIGIN)).toBe(false);
    expect(await verifyAssertionLocally(assertion({ key: es.privateKey, id: 'k1', challenge, origin: 'https://evil.uz' }), esKey, challenge, 'https://evil.uz')).toBe(false);
    expect(await verifyAssertionLocally(assertion({ key: es.privateKey, id: 'k1', challenge, flags: 0x01 }), esKey, challenge, ORIGIN)).toBe(false);
    expect(await verifyAssertionLocally(assertion({ key: rs.privateKey, id: 'k1', challenge }), esKey, challenge, ORIGIN)).toBe(false);
  });

  it('sayt domeni: o\'zi va ichki domeni', () => {
    expect(rpMatchesHost(RP, RP)).toBe(true);
    expect(rpMatchesHost(RP, `pos.${RP}`)).toBe(true);
    expect(rpMatchesHost(RP, `${RP}.evil.com`)).toBe(false);
    expect(rpMatchesHost('', RP)).toBe(false);
  });

  it("ro'yxatni tozalash: buzilgan yozuvlar tashlanadi", () => {
    expect(normalizePasskeys([{ id: 'a', alg: -7, rpId: RP, x: 'x', y: 'y' }, { id: 'b', alg: -8, rpId: RP }, null, 'x']))
      .toEqual([expect.objectContaining({ id: 'a', alg: -7 })]);
  });
});
