// Telegram bot (supabase/functions/telegram-bot/index.ts): webhook himoyasi, /start, kontakt, setup.
// Telegram va Supabase o'rniga soxta fetch: haqiqiy tarmoq ishlatilmaydi.
import { describe, expect, it } from 'vitest';
import {
  CONTACT_BUTTON,
  createHandler,
  flushOutbox,
  formatPhone,
  serviceKey,
  setupBot,
  webhookSecret
} from '../supabase/functions/telegram-bot/index.ts';

const BOT_TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw1';
const SB = 'https://abc.supabase.co';
const TOKEN = '0123456789abcdef0123456789abcdef';

// rpcReply(fn, args) -> javob; tgReply(method, payload) -> javob
function makeDeps({ env = {}, rpcReply = () => ({ ok: true }), tgReply = () => ({ ok: true, result: {} }), selfFetch } = {}) {
  const calls = { rpc: [], tg: [], self: [] };
  const allEnv = { TELEGRAM_BOT_TOKEN: BOT_TOKEN, SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'eyJservice', ...env };
  const deps = {
    env: (k) => allEnv[k],
    fetch: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.startsWith(`${SB}/rest/v1/rpc/`)) {
        const fn = url.slice(`${SB}/rest/v1/rpc/`.length);
        calls.rpc.push({ fn, args: body, headers: init.headers });
        const reply = rpcReply(fn, body);
        if (reply instanceof Response) return reply;
        return new Response(JSON.stringify(reply), { status: 200 });
      }
      if (url.startsWith('https://api.telegram.org/bot')) {
        const method = url.split('/').pop();
        calls.tg.push({ method, payload: body, url });
        return new Response(JSON.stringify(tgReply(method, body)), { status: 200 });
      }
      if (url === `${SB}/functions/v1/telegram-bot`) {
        calls.self.push({ headers: init.headers, body });
        if (selfFetch) return selfFetch(init);
        return handler(new Request(url, { method: 'POST', headers: init.headers, body: init.body }));
      }
      throw new Error(`kutilmagan so'rov: ${url}`);
    }
  };
  const handler = createHandler(deps);
  return { deps, calls, handler };
}

const update = (message) => ({ update_id: 1, message: { chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'Ali', username: 'ali' }, ...message } });

async function webhook(handler, body, secret) {
  const s = secret ?? await webhookSecret(BOT_TOKEN);
  return handler(new Request(`${SB}/functions/v1/telegram-bot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': s },
    body: JSON.stringify(body)
  }));
}

describe('webhook himoyasi', () => {
  it("maxfiy sarlavhasiz yoki noto'g'ri sarlavha bilan - 401, bazaga hech narsa yozilmaydi", async () => {
    const { handler, calls } = makeDeps();
    const noHeader = await handler(new Request(`${SB}/functions/v1/telegram-bot`, { method: 'POST', body: JSON.stringify(update({ text: `/start ${TOKEN}` })) }));
    expect(noHeader.status).toBe(401);
    const wrong = await webhook(handler, update({ text: `/start ${TOKEN}` }), 'x'.repeat(48));
    expect(wrong.status).toBe(401);
    expect(calls.rpc).toHaveLength(0);
  });

  it("sarlavha tokendan hosil qilinadi va boshqa tokenda boshqacha", async () => {
    const a = await webhookSecret(BOT_TOKEN);
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(await webhookSecret('987:other')).not.toBe(a);
  });

  it('GET (setup emas) - 404', async () => {
    const { handler } = makeDeps();
    const res = await handler(new Request(`${SB}/functions/v1/telegram-bot`));
    expect(res.status).toBe(404);
  });
});

describe('/start <token>', () => {
  it("tokenni bog'laydi va «Raqamimni yuborish» tugmasini ko'rsatadi", async () => {
    const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: true, cafe: 'Choyxona' }) });
    const res = await webhook(handler, update({ text: `/start ${TOKEN}` }));
    expect(res.status).toBe(200);
    expect(calls.rpc).toEqual([expect.objectContaining({ fn: 'tg_phone_bind', args: { p_id: TOKEN, p_tg_user: 555, p_chat: 555, p_first_name: 'Ali' } })]);
    expect(calls.rpc[0].headers).toMatchObject({ apikey: 'eyJservice', Authorization: 'Bearer eyJservice' });
    const msg = calls.tg[0];
    expect(msg.method).toBe('sendMessage');
    expect(msg.payload.text).toContain('Choyxona');
    expect(msg.payload.reply_markup.keyboard[0][0]).toEqual({ text: CONTACT_BUTTON, request_contact: true });
  });

  it("eskirgan, band yoki noto'g'ri token - tugmasiz tushuntirish", async () => {
    for (const [reason, word] of [['expired', 'eskirgan'], ['taken', 'boshqa Telegram'], ['done', 'allaqachon'], ['rate', "ko'p urinish"]]) {
      const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: false, reason }) });
      await webhook(handler, update({ text: `/start ${TOKEN}` }));
      expect(calls.tg[0].payload.text).toContain(word);
      expect(calls.tg[0].payload.reply_markup?.keyboard).toBeUndefined();
    }
    const { handler, calls } = makeDeps();
    await webhook(handler, update({ text: '/start ../../x' }));
    expect(calls.rpc).toHaveLength(0);
    expect(calls.tg[0].payload.text).toContain('eskirgan');
  });

  it("tokensiz /start va oddiy matn - yo'riqnoma", async () => {
    const { handler, calls } = makeDeps();
    await webhook(handler, update({ text: '/start' }));
    await webhook(handler, update({ text: 'salom' }));
    expect(calls.rpc).toHaveLength(0);
    expect(calls.tg.map(c => c.payload.text)).toEqual([expect.stringContaining('QR kod'), expect.stringContaining('QR kod')]);
  });

  it('guruh chati va botlar e\'tiborsiz qoldiriladi', async () => {
    const { handler, calls } = makeDeps();
    await webhook(handler, { update_id: 2, message: { chat: { id: -100, type: 'group' }, from: { id: 1 }, text: `/start ${TOKEN}` } });
    await webhook(handler, { update_id: 3, message: { chat: { id: 9, type: 'private' }, from: { id: 9, is_bot: true }, text: `/start ${TOKEN}` } });
    expect(calls.rpc).toHaveLength(0);
    expect(calls.tg).toHaveLength(0);
  });
});

describe('xodimni ulash (/start st_<token>, security.sql 10-bo\'lim)', () => {
  it("token xodimga bog'lanadi, javobda xodim ismi", async () => {
    const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: true, name: 'Ali', cafe: 'Choyxona' }) });
    await webhook(handler, update({ text: `/start st_${TOKEN}` }));
    expect(calls.rpc).toEqual([expect.objectContaining({
      fn: 'tg_staff_link',
      args: { p_token: TOKEN, p_tg_user: 555, p_chat: 555, p_first_name: 'Ali', p_username: 'ali' }
    })]);
    expect(calls.tg[0].payload.text).toContain('«Ali»');
    expect(calls.tg[0].payload.text).toContain('Choyxona');
  });

  it("eskirgan yoki boshqa xodimga ulangan Telegram - tushuntirish", async () => {
    for (const [reason, word] of [['expired', 'eskirgan'], ['taken', 'boshqa xodimga']]) {
      const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: false, reason }) });
      await webhook(handler, update({ text: `/start st_${TOKEN}` }));
      expect(calls.tg[0].payload.text).toContain(word);
    }
    const { handler, calls } = makeDeps();
    await webhook(handler, update({ text: '/start st_xyz' }));
    expect(calls.rpc).toHaveLength(0);
  });
});

describe("xabarlar navbati (?flush=1)", () => {
  const items = [
    { id: 1, chat_id: 5001, text: '🔐 <b>Kafe</b>\nSmena kodi: <b>123456</b>' },
    { id: 2, chat_id: 9001, text: '🚨 <b>Kafe: shubhali amal</b>' }
  ];

  it("navbatdagi xabarlar HTML bilan yuboriladi, natija bazaga yoziladi", async () => {
    const { handler, calls } = makeDeps({
      rpcReply: (fn) => (fn === 'tg_outbox_take' ? items : { ok: true }),
      tgReply: (method, body) => (body.chat_id === 9001 ? { ok: false, description: 'Forbidden: bot was blocked by the user' } : { ok: true })
    });
    const res = await handler(new Request(`${SB}/functions/v1/telegram-bot?flush=1`));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, sent: 1, failed: 1 });
    expect(calls.tg.map(c => c.payload)).toEqual([
      expect.objectContaining({ chat_id: 5001, parse_mode: 'HTML', text: items[0].text }),
      expect.objectContaining({ chat_id: 9001, parse_mode: 'HTML' })
    ]);
    expect(calls.rpc.map(c => c.fn)).toEqual(['tg_outbox_take', 'tg_outbox_done']);
    expect(calls.rpc[1].args.p_results).toEqual([
      { id: 1, ok: true, error: null },
      { id: 2, ok: false, error: 'Forbidden: bot was blocked by the user' }
    ]);
  });

  it("bo'sh navbat - Telegram'ga so'rov yo'q; SQL yangilanmagan - no_sql", async () => {
    const empty = makeDeps({ rpcReply: () => [] });
    expect(await flushOutbox(empty.deps, BOT_TOKEN)).toMatchObject({ ok: true, sent: 0, failed: 0 });
    expect(empty.calls.tg).toHaveLength(0);
    expect(empty.calls.rpc).toHaveLength(1);
    const old = makeDeps({ rpcReply: () => new Response('{"message":"Could not find the function public.tg_outbox_take"}', { status: 404 }) });
    expect(await flushOutbox(old.deps, BOT_TOKEN)).toMatchObject({ ok: false, error: 'no_sql' });
  });

  it("bot tokeni yo'q - hech narsa yuborilmaydi", async () => {
    const { handler, calls } = makeDeps({ env: { TELEGRAM_BOT_TOKEN: '' } });
    const body = await (await handler(new Request(`${SB}/functions/v1/telegram-bot?flush=1`, { method: 'POST' }))).json();
    expect(body).toMatchObject({ ok: false, error: 'no_token' });
    expect(calls.rpc).toHaveLength(0);
  });
});

describe('kontakt (📱 Raqamimni yuborish)', () => {
  it("o'z raqami - tasdiqlanadi, tugma yopiladi", async () => {
    const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: true, phone: '+998901234567' }) });
    await webhook(handler, update({ contact: { phone_number: '998901234567', first_name: 'Ali', user_id: 555 } }));
    expect(calls.rpc[0]).toMatchObject({ fn: 'tg_phone_confirm', args: { p_tg_user: 555, p_phone: '998901234567', p_first_name: 'Ali', p_username: 'ali' } });
    expect(calls.tg[0].payload.text).toContain('+998 90 123 45 67');
    expect(calls.tg[0].payload.reply_markup).toEqual({ remove_keyboard: true });
  });

  it("boshqa odamning kontakti (user_id farq qiladi yoki yo'q) - qabul qilinmaydi", async () => {
    const { handler, calls } = makeDeps();
    await webhook(handler, update({ contact: { phone_number: '998907777777', first_name: 'Vali', user_id: 777 } }));
    await webhook(handler, update({ contact: { phone_number: '998907777777', first_name: 'Vali' } }));
    expect(calls.rpc).toHaveLength(0);
    expect(calls.tg.every(c => c.payload.text.includes("o'zingizning"))).toBe(true);
  });

  it("bog'langan token yo'q - kafe sahifasiga yo'naltiradi", async () => {
    const { handler, calls } = makeDeps({ rpcReply: () => ({ ok: false, reason: 'no_session' }) });
    await webhook(handler, update({ contact: { phone_number: '+998901234567', user_id: 555 } }));
    expect(calls.tg[0].payload.text).toContain('Raqamni tasdiqlash');
  });

  it("baza xato bersa ham Telegram'ga 200 va mijozga xabar", async () => {
    const { handler, calls } = makeDeps({ rpcReply: () => new Response('{"message":"db down"}', { status: 500 }) });
    const res = await webhook(handler, update({ contact: { phone_number: '+998901234567', user_id: 555 } }));
    expect(res.status).toBe(200);
    expect(calls.tg[0].payload.text).toContain('server javob bermadi');
  });
});

describe('setup (?setup=1)', () => {
  const okTg = (method) => {
    if (method === 'getMe') return { ok: true, result: { username: 'kafe_test_bot' } };
    if (method === 'getWebhookInfo') return { ok: true, result: { pending_update_count: 0 } };
    return { ok: true, result: true };
  };

  it("token, webhook (maxfiy sarlavha bilan), o'zini sinash va bot nomini yozish", async () => {
    const { handler, calls } = makeDeps({ tgReply: okTg });
    const res = await handler(new Request(`${SB}/functions/v1/telegram-bot?setup=1`));
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, bot: 'kafe_test_bot', jwtOff: true, webhook: `${SB}/functions/v1/telegram-bot` });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const hook = calls.tg.find(c => c.method === 'setWebhook');
    expect(hook.payload).toMatchObject({ url: `${SB}/functions/v1/telegram-bot`, secret_token: await webhookSecret(BOT_TOKEN), allowed_updates: ['message'] });
    expect(calls.self).toHaveLength(1);
    expect(calls.rpc).toEqual([expect.objectContaining({ fn: 'tg_bot_save', args: { p_username: 'kafe_test_bot' } })]);
  });

  it("token yo'q yoki noto'g'ri - tushunarli xato", async () => {
    expect((await setupBot(makeDeps({ env: { TELEGRAM_BOT_TOKEN: '' } }).deps)).error).toBe('no_token');
    expect((await setupBot(makeDeps({ env: { TELEGRAM_BOT_TOKEN: 'abc' } }).deps)).error).toBe('bad_token');
    const rejected = await setupBot(makeDeps({ tgReply: () => ({ ok: false, description: 'Unauthorized' }) }).deps);
    expect(rejected).toMatchObject({ ok: false, error: 'bad_token' });
    expect(rejected.message).toContain('Unauthorized');
  });

  it("JWT tekshiruvi yoqiq (o'ziga so'rov 401) - ogohlantirish", async () => {
    const { deps } = makeDeps({ tgReply: okTg, selfFetch: () => new Response('{"msg":"Invalid JWT"}', { status: 401 }) });
    expect(await setupBot(deps)).toMatchObject({ ok: false, error: 'jwt_on', bot: 'kafe_test_bot' });
  });

  it("phone.sql ishga tushirilmagan - shuni aytadi", async () => {
    const { deps } = makeDeps({
      tgReply: okTg,
      rpcReply: () => new Response('{"code":"PGRST202","message":"Could not find the function public.tg_bot_save(p_username) in the schema cache"}', { status: 404 })
    });
    expect(await setupBot(deps)).toMatchObject({ ok: false, error: 'no_sql' });
  });
});

describe('yordamchilar', () => {
  it('raqam ko\'rinishi', () => {
    expect(formatPhone('998901234567')).toBe('+998 90 123 45 67');
    expect(formatPhone('+7 912 000 11 22')).toBe('+79120001122');
    expect(formatPhone('')).toBe('');
  });

  it('server kaliti: eski service_role yoki yangi SUPABASE_SECRET_KEYS', () => {
    expect(serviceKey((k) => ({ SUPABASE_SERVICE_ROLE_KEY: 'eyJold' })[k])).toBe('eyJold');
    expect(serviceKey((k) => ({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })[k])).toBe('sb_secret_x');
    expect(serviceKey(() => undefined)).toBe('');
  });

  it("yangi kalit (sb_secret_) Authorization sarlavhasiga qo'yilmaydi", async () => {
    const { handler, calls } = makeDeps({ env: { SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' } });
    await webhook(handler, update({ text: `/start ${TOKEN}` }));
    expect(calls.rpc[0].headers).toEqual({ 'Content-Type': 'application/json', apikey: 'sb_secret_x' });
  });
});
