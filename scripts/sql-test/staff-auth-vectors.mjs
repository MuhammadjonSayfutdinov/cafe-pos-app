// Passkey sinovi uchun haqiqiy imzolar (Node crypto): ES256 (P-256) va RS256. psql o'zgaruvchilari chiqadi (\set),
// run.sh ularni staff-auth-test.sql dan oldin yuboradi. Kalitlar har ishga tushganda yangi.
import crypto from 'node:crypto';

const RP = 'kafe.example.uz';
const ORIGIN = `https://${RP}`;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const hex = (b) => Buffer.from(b).toString('hex');

// Sinov chaqiruvlari (server bergan challenge o'rniga sinovda shu qiymatlar qo'yiladi)
const C = {};
for (let i = 1; i <= 7; i++) C[i] = crypto.createHash('sha256').update(`challenge-${i}`).digest();

const clientData = (type, challenge, origin = ORIGIN) =>
  Buffer.from(JSON.stringify({ type, challenge: b64u(challenge), origin, crossOrigin: false }));

// ---------- ES256 ----------
const es = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const esJwk = es.publicKey.export({ format: 'jwk' });
const esX = Buffer.from(esJwk.x, 'base64url');
const esY = Buffer.from(esJwk.y, 'base64url');
const esId = crypto.randomBytes(16);
const esCose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), esX, Buffer.from('225820', 'hex'), esY]);

// ---------- RS256 ----------
const rs = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const rsJwk = rs.publicKey.export({ format: 'jwk' });
const rsN = Buffer.from(rsJwk.n, 'base64url');
const rsE = Buffer.from(rsJwk.e, 'base64url');
const rsId = crypto.randomBytes(20);
const rsCose = Buffer.concat([
  Buffer.from('a4010303390100205901', 'hex'), Buffer.from([0x00]), rsN,
  Buffer.from([0x21, 0x40 + rsE.length]), rsE
]);

const regAuthData = (id, cose, count = 0) => Buffer.concat([
  sha(Buffer.from(RP)), Buffer.from([0x45]), u32(count), Buffer.alloc(16), u16(id.length), id, cose
]);

function registration(id, cose, challenge, key) {
  return JSON.stringify({
    id: b64u(id),
    clientDataJSON: b64u(clientData('webauthn.create', challenge)),
    authenticatorData: b64u(regAuthData(id, cose)),
    ...key
  });
}

function assertion(id, privateKey, challenge, count, opts = {}) {
  const ad = Buffer.concat([sha(Buffer.from(opts.rp || RP)), Buffer.from([opts.flags ?? 0x05]), u32(count)]);
  const cd = clientData('webauthn.get', challenge, opts.origin || ORIGIN);
  let sig = crypto.sign('sha256', Buffer.concat([ad, sha(cd)]), privateKey);
  if (opts.tamper) { sig = Buffer.from(sig); sig[sig.length - 1] ^= 1; }
  return JSON.stringify({ id: b64u(id), clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(sig) });
}

// To'g'ridan-to'g'ri imzo tekshiruvi
const msg = Buffer.from('cafe-pos passkey sinovi');
const esSigDer = crypto.sign('sha256', msg, es.privateKey);
const esSigRaw = crypto.sign('sha256', msg, { key: es.privateKey, dsaEncoding: 'ieee-p1363' });
const rsSig = crypto.sign('sha256', msg, rs.privateKey);

const out = {
  c1: hex(C[1]), c2: hex(C[2]), c3: hex(C[3]), c4: hex(C[4]), c5: hex(C[5]), c6: hex(C[6]), c7: hex(C[7]),
  es_x: b64u(esX), es_y: b64u(esY), es_id: b64u(esId),
  msg_hash: hex(sha(msg)), es_sig_der: hex(esSigDer), es_sig_raw: hex(esSigRaw),
  rs_n: b64u(rsN), rs_e: b64u(rsE), rs_id: b64u(rsId), rs_sig: hex(rsSig),
  es_reg: registration(esId, esCose, C[1], { alg: -7, x: b64u(esX), y: b64u(esY) }),
  rs_reg: registration(rsId, rsCose, C[4], { alg: -257, n: b64u(rsN), e: b64u(rsE) }),
  es_get1: assertion(esId, es.privateKey, C[2], 1),
  es_get_bad: assertion(esId, es.privateKey, C[2], 1, { tamper: true }),
  es_get_origin: assertion(esId, es.privateKey, C[2], 1, { origin: 'https://kafe.example.uz.evil.com' }),
  es_get_nouv: assertion(esId, es.privateKey, C[2], 1, { flags: 0x01 }),
  es_get_replay: assertion(esId, es.privateKey, C[3], 1),
  es_get2: assertion(esId, es.privateKey, C[3], 2),
  rs_get1: assertion(rsId, rs.privateKey, C[5], 0),
  rs_get2: assertion(rsId, rs.privateKey, C[6], 0)
};

for (const [k, v] of Object.entries(out)) {
  console.log(`\\set ${k} '${String(v).replace(/'/g, "''")}'`);
}
