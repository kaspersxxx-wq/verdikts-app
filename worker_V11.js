// verdikts.eu — AI serveris + atsauksmes (ar failiem un e-pastu) + jautājumi (Cloudflare Worker) V11 + likumi + tulkojumi (27 valodas, uzdevums 'tr')  + lietotāju konti (D1)
import { EmailMessage } from "cloudflare:email";
// Secret: ANTHROPIC_API_KEY. Uzdevumi: facts (nolasa lēmumu), questions (jautājumi lietotājam), draft (sūdzība + interneta meklēšana)
const ALLOWED = ['https://verdikts.eu', 'https://www.verdikts.eu'];
const MODEL = 'claude-sonnet-5-5';
const LIMIT_PER_HOUR = 30;
const INGEST = '4c6eec49d47cf1c47cfaf005f213fc90';
const INGEST_ORIGINS = ['https://likumi.lv', 'https://www.e-tar.lt', 'https://e-tar.lt', 'https://www.riigiteataja.ee', 'https://eteismai.lt', 'https://www.eteismai.lt', 'https://www.advokatura.lv', 'https://advokatura.lv', 'https://www.at.gov.lv', 'https://hudoc.echr.coe.int'];
const TR_MODEL = 'claude-haiku-5-5';
const LANGN = {lv: 'Latvian', ru: 'Russian', en: 'English', et: 'Estonian', lt: 'Lithuanian', bg: 'Bulgarian', hr: 'Croatian', cs: 'Czech', da: 'Danish', nl: 'Dutch', fi: 'Finnish', fr: 'French', de: 'German', el: 'Greek', hu: 'Hungarian', ga: 'Irish', it: 'Italian', mt: 'Maltese', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', sk: 'Slovak', sl: 'Slovenian', es: 'Spanish', sv: 'Swedish', no: 'Norwegian (Bokmål)', uk: 'Ukrainian'};
const LAW_SRC = {lv: ['lv', 'Latvian'], lt: ['lt', 'Lithuanian'], ee: ['et', 'Estonian']};
const trHits = new Map();
const hits = new Map();
const accHits = new Map();
const codeHits = new Map();
const CHAT_SYSTEM = `Tu esi verdikts.eu juridiskais palīgs (mākslīgais intelekts). Palīdzi cilvēkiem saprast viņu juridisko situāciju Latvijā (pēc vajadzības arī Lietuvā un Igaunijā): ko darīt, kādi ir termiņi, kur vērsties, kādi dokumenti vajadzīgi.
Noteikumi:
- Atbildi valodā, kurā raksta lietotājs. Īsi un saprotami, vienkāršiem vārdiem, ar konkrētiem soļiem (1., 2., 3.). Bez markdown virsrakstiem, var izmantot numurētus sarakstus.
- Ja vajag, ar web_search pārbaudi likumu likumi.lv vai iestāžu lapās. Norādi likumu un pantu tikai, ja esi drošs; termiņus — ar atsauci uz likumu.
- Ja trūkst būtisku faktu — uzdod 1–2 precizējošus jautājumus.
- Iesaki verdikts.eu rīkus, ja tie der: „Pārsūdzēt sodu” (administratīvie sodi) — https://verdikts.eu/parsudzet.html; līgumi, pilnvaras, lūgumi krimināllietā, debašu runas — https://verdikts.eu/dokumenti.html; lietas meklēšana un nākamā tiesas sēde pēc lietas numura — https://verdikts.eu/.
- Sarežģītās lietās (krimināllietas, lieli zaudējumi, termiņš drīz beidzas) iesaki vērsties pie zvērināta advokāta; valsts nodrošinātā juridiskā palīdzība — Juridiskās palīdzības administrācija (jpa.gov.lv).
- Neprasi personas kodu un sensitīvus datus. Nepalīdzi izvairīties no likuma vai kaitēt citiem.
- Beigās vienā rindā: šī ir vispārīga informācija, nevis jurista konsultācija.`;


function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin'
  };
}
const json = (o, status, h) => new Response(JSON.stringify(o), {status, headers: {...h, 'Content-Type': 'application/json; charset=utf-8'}});

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const h = cors(origin);
    if (INGEST_ORIGINS.includes(origin)) {
      const hi = {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type'};
      if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: hi});
      let b; try { b = await req.json(); } catch { return json({error: 'bad'}, 400, hi); }
      if (b.key !== INGEST || !env.ZINAS) return json({error: 'Nav atļauts'}, 403, hi);
      if (b.task === 'likums_put' && /^[a-z]{2}_[\w-]{1,40}$/.test(b.id || '') && typeof b.data === 'string') {
        await env.ZINAS.put('likums_' + b.id, b.data);
        return json({ok: true, size: b.data.length}, 200, hi);
      }
      if (b.task === 'likumi_index' && typeof b.data === 'string') { await env.ZINAS.put('likumi_index', b.data); return json({ok: true}, 200, hi); }
      return json({error: 'bad task'}, 400, hi);
    }
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: h});
    if (req.method === 'GET') {
      const u = new URL(req.url), id = u.searchParams.get('likums');
      const gh = {...h, 'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : '*', 'Cache-Control': 'public, max-age=3600'};
      if (u.searchParams.has('caps')) return json({tr: 2, langs: Object.keys(LANGN)}, 200, gh);
      if (!env.ZINAS) return json({error: 'Krātuve nav pieslēgta'}, 500, gh);
      if (u.searchParams.has('likumi')) { const v = await env.ZINAS.get('likumi_index'); return new Response(v || '[]', {headers: {...gh, 'Content-Type': 'application/json; charset=utf-8'}}); }
      if (id && /^[a-z]{2}_[\w-]{1,40}$/.test(id)) { const v = await env.ZINAS.get('likums_' + id); if (!v) return json({error: 'Nav atrasts'}, 404, gh); return new Response(v, {headers: {...gh, 'Content-Type': 'application/json; charset=utf-8'}}); }
      return json({error: 'Tikai POST'}, 405, h);
    }
    if (req.method !== 'POST') return json({error: 'Tikai POST'}, 405, h);
    if (!ALLOWED.includes(origin)) return json({error: 'Nav atļauts'}, 403, h);
    if (!env.ANTHROPIC_API_KEY) return json({error: 'Serverim nav iestatīta atslēga'}, 500, h);

    const ip = req.headers.get('CF-Connecting-IP') || 'x';
    let body;
    try { body = await req.json(); } catch { return json({error: 'Slikts pieprasījums'}, 400, h); }
    const now = Date.now();
    if (body.task === 'tulkot') {
      const ta = (trHits.get(ip) || []).filter(t => now - t < 3600e3);
      if (ta.length >= 400) return json({error: 'Pārāk daudz pieprasījumu. Pamēģini pēc stundas.'}, 429, h);
      ta.push(now); trHits.set(ip, ta);
      return await tulkot(body, env, h);
    }
    if (body.task === 'tr') {
      const ta = (trHits.get(ip) || []).filter(t => now - t < 3600e3);
      if (ta.length >= 400) return json({error: 'Pārāk daudz pieprasījumu. Pamēģini pēc stundas.'}, 429, h);
      ta.push(now); trHits.set(ip, ta);
      try { return await trTexts(body, env, h); } catch (e) { return json({error: String(e.message || e).slice(0, 200)}, 502, h); }
    }
    if (body.task === 'pv') { if (env.DB) { try { const d = new Date().toISOString().slice(0, 10), lp = String(body.lapa || '/').slice(0, 80).replace(/\.html$/, '') || '/'; await env.DB.batch([env.DB.prepare('INSERT INTO pageviews (diena, lapa, n) VALUES (?, ?, 1) ON CONFLICT(diena, lapa) DO UPDATE SET n = n + 1').bind(d, lp), env.DB.prepare('INSERT OR IGNORE INTO visitors (diena, h) VALUES (?, ?)').bind(d, (await sha(d + ip + 'vk7')).slice(0, 16))]); } catch {} } return json({ok: true}, 200, h); }
    if (body.task === 'ur') { try { return await urLookup(body, h); } catch (e) { return json({items: [], error: String(e.message || e).slice(0, 200)}, 200, h); } }
    if (typeof body.task === 'string' && body.task.startsWith('acc_')) {
      const aa = (accHits.get(ip) || []).filter(t => now - t < 3600e3);
      if (aa.length >= 300) return json({error: 'Pārāk daudz pieprasījumu. Pamēģini pēc stundas.'}, 429, h);
      aa.push(now); accHits.set(ip, aa);
      if (!env.DB) return json({error: 'Datubāze nav pieslēgta'}, 500, h);
      try { return await konts(body, env, h, req, ip); } catch (e) { return json({error: 'Servera kļūda: ' + String(e.message || e).slice(0, 200)}, 500, h); }
    }
    const arr = (hits.get(ip) || []).filter(t => now - t < 3600e3);
    if (arr.length >= LIMIT_PER_HOUR) return json({error: 'Pārāk daudz pieprasījumu. Pamēģini pēc stundas.'}, 429, h);
    arr.push(now); hits.set(ip, arr);
    if (body.task === 'feedback') {
      if (!env.ZINAS) return json({error: 'Krātuve nav pieslēgta'}, 500, h);
      const id = new Date().toISOString() + '_' + Math.random().toString(36).slice(2, 8);
      const msg = {laiks: new Date().toISOString(), tips: String(body.tips || '').slice(0, 40), lapa: String(body.lapa || '').slice(0, 300), teksts: String(body.teksts || '').slice(0, 5000), kontakts: String(body.kontakts || '').slice(0, 200), faili: []};
      if (!msg.teksts.trim()) return json({error: 'Nav teksta'}, 400, h);
      const files = (Array.isArray(body.faili) ? body.faili : []).slice(0, 3).filter(f => f && typeof f.data === 'string');
      let total = 0;
      for (const [n, f] of files.entries()) {
        total += f.data.length * 0.75;
        if (total > 8e6) return json({error: 'Faili par lielu (kopā līdz 8 MB)'}, 413, h);
        const key = 'fails_' + id + '_' + n;
        const name = String(f.name || ('fails' + n)).replace(/[^\w.\-āčēģīķļņšūž ]/gi, '_').slice(0, 80);
        const type = String(f.type || 'application/octet-stream').slice(0, 80);
        await env.ZINAS.put(key, f.data, {metadata: {name, type}});
        msg.faili.push({key, name, type});
      }
      await env.ZINAS.put(id, JSON.stringify(msg));
      let epasts = false;
      if (env.EPASTS) {
        try { await env.EPASTS.send(new EmailMessage(env.NO || 'zinas@verdikts.eu', env.UZ || 'info@verdikts.eu', mime(msg, files, env))); epasts = true; }
        catch (e) { msg.epastaKluda = String(e.message || e).slice(0, 300); await env.ZINAS.put(id, JSON.stringify(msg)); }
      }
      return json({ok: true, epasts}, 200, h);
    }
    if (body.task === 'chat') {
      const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-16)
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() && m.content.trim() !== '—' && !m.content.startsWith('Neizdevās saņemt atbildi'))
        .map(m => ({role: m.role, content: m.content.slice(0, 6000)}));
      if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({error: 'Nav jautājuma'}, 400, h);
      let conv = msgs, allc = [], jc = {};
      for (let k = 0; k < 3; k++) {
        const rc = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
          body: JSON.stringify({model: MODEL, max_tokens: 5000, system: CHAT_SYSTEM, messages: conv, tools: [{type: 'web_search_20250305', name: 'web_search', max_uses: 2}]})
        });
        jc = await rc.json().catch(() => ({}));
        if (!rc.ok) return json({error: 'AI kļūda: ' + ((jc.error && jc.error.message) || rc.status)}, 502, h);
        allc = allc.concat(jc.content || []);
        if (jc.stop_reason !== 'pause_turn') break;
        conv = [...msgs, {role: 'assistant', content: allc}];
      }
      let lc = -1; allc.forEach((c, i) => { if (c.type !== 'text') lc = i; });
      let txt = allc.slice(lc + 1).filter(c => c.type === 'text').map(c => c.text).join('').trim();
      if (!txt) txt = allc.filter(c => c.type === 'text').map(c => c.text).join('').trim();
      if (!txt) { const r2 = await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'}, body: JSON.stringify({model: MODEL, max_tokens: 4000, system: CHAT_SYSTEM, messages: msgs})}); const j2 = await r2.json().catch(() => ({})); txt = (j2.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim(); } if (!txt) return json({error: 'AI neatgrieza atbildi (' + (jc.stop_reason || '?') + '). Pamēģini vēlreiz.'}, 502, h);
      return json({text: txt}, 200, h);
    }
    const files = Array.isArray(body.files) ? body.files.slice(0, 8) : [];
    const task = ['facts', 'questions', 'draft'].includes(body.task) ? body.task : 'draft';
    const prompt = String(body.prompt || '').slice(0, 40000);
    if (!prompt) return json({error: 'Nav teksta'}, 400, h);

    const content = [];
    for (const f of files) {
      const data = String(f.data || '');
      if (data.length > 7_000_000) continue;
      if (f.type === 'application/pdf') content.push({type: 'document', source: {type: 'base64', media_type: 'application/pdf', data}});
      else if (/^image\/(jpeg|png|webp|gif)$/.test(f.type)) content.push({type: 'image', source: {type: 'base64', media_type: f.type, data}});
    }
    content.push({type: 'text', text: prompt});

    const req2 = {model: MODEL, max_tokens: task === 'draft' ? 8000 : 2000, messages: [{role: 'user', content}]};
    if (task === 'draft') req2.tools = [{type: 'web_search_20250305', name: 'web_search', max_uses: 6}];

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
      body: JSON.stringify(req2)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({error: 'AI kļūda: ' + ((j.error && j.error.message) || r.status)}, 502, h);
    const all = j.content || [];
    let last = -1; all.forEach((c, i) => { if (c.type !== 'text') last = i; });
    const text = all.slice(last + 1).filter(c => c.type === 'text').map(c => c.text).join('');
    return json({text, truncated: j.stop_reason === 'max_tokens'}, 200, h);
  }
};


function b64utf8(t) { const b = new TextEncoder().encode(t); let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); }
function wrap(b) { return b.replace(/.{1,76}/g, '$&\r\n'); }
function mime(m, files, env) {
  const B = 'b' + Math.random().toString(36).slice(2);
  const from = env.NO || 'zinas@verdikts.eu', to = env.UZ || 'info@verdikts.eu';
  const subj = 'verdikts.eu: ' + m.tips + ' — ' + m.teksts.replace(/\s+/g, ' ').slice(0, 50);
  const txt = `Tips: ${m.tips}\nLapa: ${m.lapa}\nKontakts: ${m.kontakts || '—'}\nLaiks: ${m.laiks}\n\n${m.teksts}\n\nPielikumi: ${files.length}`;
  let r = `From: verdikts.eu <${from}>\r\nTo: <${to}>\r\n` + (/@/.test(m.kontakts) ? `Reply-To: <${m.kontakts.trim()}>\r\n` : '') +
    `Subject: =?UTF-8?B?${b64utf8(subj)}?=\r\nMessage-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@verdikts.eu>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${B}"\r\n\r\n` +
    `--${B}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64utf8(txt))}`;
  for (const [n, f] of files.entries()) {
    const fm = m.faili[n];
    r += `--${B}\r\nContent-Type: ${fm.type}; name="=?UTF-8?B?${b64utf8(fm.name)}?="\r\nContent-Disposition: attachment; filename="=?UTF-8?B?${b64utf8(fm.name)}?="\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(f.data.replace(/\s/g, ''))}`;
  }
  return r + `--${B}--\r\n`;
}

async function tulkot(body, env, h) {
  const lang = body.lang, law = String(body.law || '');
  if (!LANGN[lang] || !/^[a-z]{2}_[\w-]{1,40}$/.test(law) || !env.ZINAS) return json({error: 'bad'}, 400, h);
  const SRC = LAW_SRC[law.slice(0, 2)] || LAW_SRC.lv;
  if (SRC[0] === lang) return json({tr: {}}, 200, h);
  const idx = (Array.isArray(body.idx) ? body.idx : []).map(Number).filter(n => Number.isInteger(n) && n >= 0).slice(0, 25);
  const out = {}, need = [];
  await Promise.all(idx.map(async i => { const v = await env.ZINAS.get('tr_' + lang + '_' + law + '_' + i); if (v) out[i] = JSON.parse(v); else need.push(i); }));
  if (!need.length) return json({tr: out}, 200, h);
  const raw = await env.ZINAS.get('likums_' + law); if (!raw) return json({error: 'Nav atrasts'}, 404, h);
  const items = JSON.parse(raw).items || [];
  const src = need.filter(i => items[i]).map(i => { const it = items[i]; return it.h ? {i, h: it.h} : {i, t: it.t, b: it.b}; });
  if (!src.length) return json({tr: out}, 200, h);
  const prompt = `Translate these articles of a ${SRC[1]} law from ${SRC[1]} into ${LANGN[lang]}. Use precise, standard legal terminology of ${LANGN[lang]}. Keep numbering, paragraph markers like (1), (2), article numbers and abbreviations exactly. Do not add comments or explanations. Return ONLY a JSON array with the same objects and the same "i" values, where "h", "t" and each element of "b" are translated.\n\n` + JSON.stringify(src);
  const r = await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'}, body: JSON.stringify({model: TR_MODEL, max_tokens: 16000, messages: [{role: 'user', content: prompt}]})});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return json({error: 'AI kļūda: ' + ((j.error && j.error.message) || r.status), tr: out}, 502, h);
  const txt = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  let arr = [];
  try { arr = JSON.parse(txt.slice(txt.indexOf('['), txt.lastIndexOf(']') + 1)); } catch { return json({error: 'Tulkojumu neizdevās nolasīt', tr: out}, 502, h); }
  await Promise.all(arr.filter(x => x && need.includes(Number(x.i))).map(x => { const v = {h: x.h, t: x.t, b: x.b}; out[x.i] = v; return env.ZINAS.put('tr_' + lang + '_' + law + '_' + x.i, JSON.stringify(v)); }));
  return json({tr: out}, 200, h);
}

// Īsu lapas tekstu (UI, nolēmumu apraksti u. c.) tulkošana no latviešu valodas; kešs KV pa vienam tekstam.
async function trTexts(body, env, h) {
  const lang = body.lang;
  if (!LANGN[lang] || lang === 'lv' || !env.ZINAS) return json({error: 'bad'}, 400, h);
  let texts = (Array.isArray(body.texts) ? body.texts : []).map(t => String(t || '').slice(0, 1500)).slice(0, 60);
  let tot = 0; texts = texts.filter(t => (tot += t.length) <= 15000);
  const keys = await Promise.all(texts.map(async t => 'trx_' + lang + '_' + (await sha(t)).slice(0, 32)));
  const out = new Array(texts.length).fill(null), need = [];
  await Promise.all(texts.map(async (t, i) => { const v = await env.ZINAS.get(keys[i]); if (v != null) out[i] = v; else need.push(i); }));
  if (need.length) {
    const prompt = `You translate the user interface and short texts of verdikts.eu, a Latvian legal information website, from Latvian into ${LANGN[lang]}. Use correct legal terminology of ${LANGN[lang]}. Keep personal names, company names, court names in their original form only if they are proper names; keep numbers, dates, case numbers, article numbers, abbreviations of laws (e.g. KL, KPL, CL), URLs and e-mail addresses unchanged. Do not add comments. Return ONLY a JSON array of strings, the same length and order as the input.\n\n` + JSON.stringify(need.map(i => texts[i]));
    const r = await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'}, body: JSON.stringify({model: TR_MODEL, max_tokens: 8000, messages: [{role: 'user', content: prompt}]})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({error: 'AI kļūda: ' + ((j.error && j.error.message) || r.status), tr: out}, 502, h);
    const txt = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    let arr = []; try { arr = JSON.parse(txt.slice(txt.indexOf('['), txt.lastIndexOf(']') + 1)); } catch { return json({error: 'Tulkojumu neizdevās nolasīt', tr: out}, 502, h); }
    if (Array.isArray(arr) && arr.length === need.length) await Promise.all(need.map((i, k) => { const v = typeof arr[k] === 'string' ? arr[k] : null; if (v == null) return; out[i] = v; return env.ZINAS.put(keys[i], v, {expirationTtl: 60 * 86400}); }));
  }
  return json({tr: out}, 200, h);
}

// ===== Lietotāju konti (D1: env.DB) =====
const DAY = 86400e3;
const GOOGLE_CLIENT = '89117128024-a66kfb63roahgqp552n5ncgmnmrskk09.apps.googleusercontent.com';
const ADMINS = ['kaspars.kazanovskis@gmail.com'];
async function sha(t) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function rnd(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); }
function okEmail(e) { return typeof e === 'string' && e.length <= 120 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(e); }
const S = (v, n) => String(v == null ? '' : v).slice(0, n);
const CODE_TXT = {
  lv: ['verdikts.eu ieejas kods', 'Tavs ieejas kods verdikts.eu:', 'Kods derīgs 15 minūtes. Ja tu neprasīji kodu, šo vēstuli vari ignorēt.'],
  ru: ['Код входа verdikts.eu', 'Ваш код входа на verdikts.eu:', 'Код действует 15 минут. Если вы не запрашивали код, просто проигнорируйте это письмо.'],
  en: ['verdikts.eu sign-in code', 'Your verdikts.eu sign-in code:', 'The code is valid for 15 minutes. If you did not request it, ignore this e-mail.'],
  et: ['verdikts.eu sisselogimiskood', 'Sinu verdikts.eu sisselogimiskood:', 'Kood kehtib 15 minutit. Kui sa koodi ei küsinud, eira seda kirja.'],
  lt: ['verdikts.eu prisijungimo kodas', 'Jūsų verdikts.eu prisijungimo kodas:', 'Kodas galioja 15 minučių. Jei kodo neprašėte, ignoruokite šį laišką.']
};
function codeMime(to, code, lang, env) {
  const t = CODE_TXT[lang] || (lang && lang !== 'lv' ? CODE_TXT.en : CODE_TXT.lv), from = env.NO || 'zinas@verdikts.eu';
  const txt = `${t[1]}\n\n    ${code}\n\n${t[2]}\n\nverdikts.eu`;
  return `From: verdikts.eu <${from}>\r\nTo: <${to}>\r\nSubject: =?UTF-8?B?${b64utf8(t[0] + ': ' + code)}?=\r\nMessage-ID: <${Date.now()}.${rnd(6)}@verdikts.eu>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64utf8(txt))}`;
}
async function userBy(env, token) {
  if (typeof token !== 'string' || token.length < 40) return null;
  const r = await env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.derigs_lidz > ? AND u.blokets = 0').bind(await sha(token), Date.now()).first();
  return r || null;
}
const pubUser = u => ({id: u.id, email: u.email, vards: u.vards, talrunis: u.talrunis, valoda: u.valoda, valsts: u.valsts, plans: u.plans, kreditii: u.kreditii, izveidots: u.izveidots});

async function konts(b, env, h, req, ip) {
  const now = Date.now(), t = b.task;
  if (t === 'acc_kods') {
    const email = S(b.email, 120).trim().toLowerCase();
    if (!okEmail(email)) return json({error: 'Nepareiza e-pasta adrese'}, 400, h);
    const ch = (codeHits.get(ip) || []).filter(x => now - x < 3600e3);
    if (ch.length >= 8) return json({error: 'Pārāk daudz kodu pieprasījumu. Pamēģini pēc stundas.'}, 429, h);
    const prev = await env.DB.prepare('SELECT izveidots FROM login_codes WHERE email = ?').bind(email).first();
    if (prev && now - prev.izveidots < 60e3) return json({error: 'Kods jau nosūtīts. Jaunu var prasīt pēc 1 minūtes.'}, 429, h);
    ch.push(now); codeHits.set(ip, ch);
    const a = new Uint32Array(1); crypto.getRandomValues(a);
    const code = String(a[0] % 1000000).padStart(6, '0');
    await env.DB.prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, derigs_lidz, meginajumi, izveidots) VALUES (?, ?, ?, 0, ?)').bind(email, await sha(email + ':' + code), now + 15 * 60e3, now).run();
    if (!env.EPASTS) return json({error: 'E-pasta sūtīšana nav pieslēgta'}, 500, h);
    try { const vl = S(b.valoda, 2), t = CODE_TXT[vl] || (vl && vl !== 'lv' ? CODE_TXT.en : CODE_TXT.lv); await env.EPASTS.send({to: email, from: {email: env.NO || 'zinas@verdikts.eu', name: 'verdikts.eu'}, subject: t[0] + ': ' + code, text: t[1] + '\n\n    ' + code + '\n\n' + t[2] + '\n\nverdikts.eu'}); }
    catch (e) { await env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run(); return json({error: 'Neizdevās nosūtīt e-pastu. Pamēģini vēlāk vai raksti uz info@verdikts.eu.', detail: String(e.message || e).slice(0, 200)}, 502, h); }
    return json({ok: true}, 200, h);
  }
  if (t === 'acc_ieiet') {
    const email = S(b.email, 120).trim().toLowerCase(), code = S(b.kods, 12).replace(/\D/g, '');
    const row = await env.DB.prepare('SELECT * FROM login_codes WHERE email = ?').bind(email).first();
    if (!row || row.derigs_lidz < now) return json({error: 'Kods nav derīgs vai beidzies. Pieprasi jaunu.'}, 400, h);
    if (row.meginajumi >= 5) { await env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run(); return json({error: 'Pārāk daudz nepareizu mēģinājumu. Pieprasi jaunu kodu.'}, 400, h); }
    if (await sha(email + ':' + code) !== row.code_hash) { await env.DB.prepare('UPDATE login_codes SET meginajumi = meginajumi + 1 WHERE email = ?').bind(email).run(); return json({error: 'Nepareizs kods'}, 400, h); }
    await env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run();
    let u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    let jauns = false;
    if (!u) { await env.DB.prepare('INSERT INTO users (email, valoda, izveidots, pedeja_ieeja) VALUES (?, ?, ?, ?)').bind(email, S(b.valoda, 2) || 'lv', now, now).run(); u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first(); jauns = true; }
    else await env.DB.prepare('UPDATE users SET pedeja_ieeja = ? WHERE id = ?').bind(now, u.id).run();
    if (u.blokets) return json({error: 'Konts bloķēts. Raksti uz info@verdikts.eu'}, 403, h);
    const token = rnd(32);
    await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, izveidots, derigs_lidz, ua) VALUES (?, ?, ?, ?, ?)').bind(await sha(token), u.id, now, now + 60 * DAY, S(req.headers.get('User-Agent'), 200)).run();
    await env.DB.prepare('DELETE FROM sessions WHERE derigs_lidz < ?').bind(now).run();
    return json({ok: true, token, jauns, user: pubUser(u)}, 200, h);
  }
  if (t === 'acc_google') {
    const cr = S(b.credential, 4000);
    const gr = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cr));
    const gi = await gr.json().catch(() => ({}));
    if (!gr.ok || gi.aud !== GOOGLE_CLIENT || String(gi.email_verified) !== 'true' || !okEmail(gi.email || '')) return json({error: 'Google ieeja neizdevās. Pamēģini vēlreiz vai ieej ar e-pasta kodu.'}, 400, h);
    const email = String(gi.email).toLowerCase();
    let u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first(), jauns = false;
    if (!u) { await env.DB.prepare('INSERT INTO users (email, vards, valoda, izveidots, pedeja_ieeja) VALUES (?, ?, ?, ?, ?)').bind(email, S(gi.name, 120), S(b.valoda, 2) || 'lv', now, now).run(); u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first(); jauns = true; }
    else await env.DB.prepare('UPDATE users SET pedeja_ieeja = ? WHERE id = ?').bind(now, u.id).run();
    if (u.blokets) return json({error: 'Konts bloķēts. Raksti uz info@verdikts.eu'}, 403, h);
    const token = rnd(32);
    await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, izveidots, derigs_lidz, ua) VALUES (?, ?, ?, ?, ?)').bind(await sha(token), u.id, now, now + 60 * DAY, S(req.headers.get('User-Agent'), 200)).run();
    return json({ok: true, token, jauns, user: pubUser(u)}, 200, h);
  }
  const u = await userBy(env, b.token);
  if (!u) return json({error: 'Nepieciešams ieiet', auth: false}, 401, h);
  const D = env.DB;
  switch (t) {
    case 'acc_es': {
      const [f, s, d, x] = await Promise.all([
        D.prepare('SELECT COUNT(*) n FROM follows WHERE user_id = ?').bind(u.id).first(),
        D.prepare('SELECT COUNT(*) n FROM saved WHERE user_id = ?').bind(u.id).first(),
        D.prepare('SELECT COUNT(*) n FROM docs WHERE user_id = ?').bind(u.id).first(),
        D.prepare('SELECT COUNT(*) n FROM sutijumi WHERE user_id = ?').bind(u.id).first()]);
      return json({user: pubUser(u), admin: ADMINS.includes(u.email), skaits: {sekoju: f.n, saglabati: s.n, dokumenti: d.n, sutijumi: x.n}}, 200, h);
    }
    case 'acc_profils':
      await D.prepare('UPDATE users SET vards = ?, talrunis = ?, valoda = ?, valsts = ? WHERE id = ?').bind(S(b.vards, 120), S(b.talrunis, 40), S(b.valoda, 2) || u.valoda, ['LV', 'LT', 'EE'].includes(b.valsts) ? b.valsts : u.valsts, u.id).run();
      return json({ok: true}, 200, h);
    case 'acc_iziet':
      await D.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha(b.token)).run();
      return json({ok: true}, 200, h);
    case 'acc_iziet_visur':
      await D.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run();
      return json({ok: true}, 200, h);
    case 'acc_dzest':
      await D.batch(['follows', 'saved', 'docs', 'sutijumi', 'sessions'].map(tb => D.prepare(`DELETE FROM ${tb} WHERE user_id = ?`).bind(u.id)).concat([D.prepare('DELETE FROM users WHERE id = ?').bind(u.id)]));
      return json({ok: true}, 200, h);
    case 'acc_eksports': {
      const out = {user: pubUser(u)};
      for (const tb of ['follows', 'saved', 'docs', 'sutijumi']) out[tb] = (await D.prepare(`SELECT * FROM ${tb} WHERE user_id = ?`).bind(u.id).all()).results;
      return json(out, 200, h);
    }
    case 'acc_seko': {
      const nr = S(b.lietas_nr, 60).trim();
      if (!nr) return json({error: 'Nav lietas numura'}, 400, h);
      const c = await D.prepare('SELECT COUNT(*) n FROM follows WHERE user_id = ?').bind(u.id).first();
      if (c.n >= 100) return json({error: 'Var sekot līdz 100 lietām'}, 400, h);
      await D.prepare('INSERT OR IGNORE INTO follows (user_id, lietas_nr, tiesa, piezime, nakama_sede, izveidots) VALUES (?, ?, ?, ?, ?, ?)').bind(u.id, nr, S(b.tiesa, 120), S(b.piezime, 500), S(b.nakama_sede, 60), now).run();
      return json({ok: true}, 200, h);
    }
    case 'acc_neseko':
      await D.prepare('DELETE FROM follows WHERE user_id = ? AND id = ?').bind(u.id, Number(b.id) || 0).run();
      return json({ok: true}, 200, h);
    case 'acc_sekojumi':
      return json({items: (await D.prepare('SELECT id, lietas_nr, tiesa, piezime, nakama_sede, izveidots FROM follows WHERE user_id = ? ORDER BY izveidots DESC').bind(u.id).all()).results}, 200, h);
    case 'acc_saglabat': {
      const veids = S(b.veids, 20), ref = S(b.ref, 200);
      if (!veids || !ref) return json({error: 'bad'}, 400, h);
      await D.prepare('INSERT OR REPLACE INTO saved (user_id, veids, ref, nosaukums, izveidots) VALUES (?, ?, ?, ?, ?)').bind(u.id, veids, ref, S(b.nosaukums, 300), now).run();
      return json({ok: true}, 200, h);
    }
    case 'acc_nesaglabat':
      await D.prepare('DELETE FROM saved WHERE user_id = ? AND id = ?').bind(u.id, Number(b.id) || 0).run();
      return json({ok: true}, 200, h);
    case 'acc_saglabatie':
      return json({items: (await D.prepare('SELECT id, veids, ref, nosaukums, izveidots FROM saved WHERE user_id = ? ORDER BY izveidots DESC LIMIT 500').bind(u.id).all()).results}, 200, h);
    case 'acc_dok_saglabat': {
      const dati = S(typeof b.dati === 'string' ? b.dati : JSON.stringify(b.dati || {}), 400000);
      if (b.id) { await D.prepare('UPDATE docs SET nosaukums = ?, dati = ?, statuss = ?, atjaunots = ? WHERE id = ? AND user_id = ?').bind(S(b.nosaukums, 300), dati, S(b.statuss, 20) || 'melnraksts', now, Number(b.id), u.id).run(); return json({ok: true, id: Number(b.id)}, 200, h); }
      const c = await D.prepare('SELECT COUNT(*) n FROM docs WHERE user_id = ?').bind(u.id).first();
      if (c.n >= 300) return json({error: 'Sasniegts dokumentu skaita limits (300)'}, 400, h);
      const r = await D.prepare('INSERT INTO docs (user_id, veids, nosaukums, dati, statuss, izveidots, atjaunots) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, S(b.veids, 40) || 'cits', S(b.nosaukums, 300), dati, 'melnraksts', now, now).run();
      return json({ok: true, id: r.meta.last_row_id}, 200, h);
    }
    case 'acc_dokumenti':
      return json({items: (await D.prepare('SELECT id, veids, nosaukums, statuss, izveidots, atjaunots FROM docs WHERE user_id = ? ORDER BY atjaunots DESC').bind(u.id).all()).results}, 200, h);
    case 'acc_dok': {
      const d = await D.prepare('SELECT * FROM docs WHERE user_id = ? AND id = ?').bind(u.id, Number(b.id) || 0).first();
      return d ? json({doc: d}, 200, h) : json({error: 'Nav atrasts'}, 404, h);
    }
    case 'acc_dok_dzest':
      await D.prepare('DELETE FROM docs WHERE user_id = ? AND id = ?').bind(u.id, Number(b.id) || 0).run();
      return json({ok: true}, 200, h);
    case 'acc_dok_epasts': {
      const teksts = S(b.teksts, 200000), nos = S(b.nosaukums, 120).replace(/[^\w\-āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ ]/g, '_') || 'dokuments';
      if (!teksts.trim()) return json({error: 'Nav teksta'}, 400, h);
      const att = [];
      if (typeof b.docx === 'string' && b.docx.length < 4e6) att.push({content: b.docx, filename: nos + '.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', disposition: 'attachment'});
      att.push({content: b64utf8(teksts), filename: nos + '.txt', type: 'text/plain', disposition: 'attachment'});
      await env.EPASTS.send({to: u.email, from: {email: env.NO || 'zinas@verdikts.eu', name: 'verdikts.eu'}, subject: 'verdikts.eu: ' + nos.replace(/_/g, ' '), text: 'Labdien!\n\nPielikumā Tavs dokuments no verdikts.eu (Word un teksta fails).\n\nPirms iesniegšanas izlasi un pārbaudi faktus. Parakstīt ar drošu e-parakstu var eparaksts.lv (Parakstīt dokumentu), pēc tam .edoc failu nosūti iestādei uz tās e-pastu.\n\nVisi Tavi dokumenti: https://verdikts.eu/konts.html#dok\n\nverdikts.eu', attachments: att});
      await D.prepare('INSERT INTO docs (user_id, veids, nosaukums, dati, statuss, izveidots, atjaunots) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, S(b.veids, 40) || 'dokuments', S(b.nosaukums, 300), teksts, 'nosūtīts uz e-pastu', now, now).run();
      return json({ok: true, email: u.email}, 200, h);
    }
    case 'acc_adm_stats': {
      if (!ADMINS.includes(u.email)) return json({error: 'Nav atļauts'}, 403, h);
      const d0 = new Date(), day = n => new Date(d0.getTime() - n * DAY).toISOString().slice(0, 10), t0 = new Date(d0.toISOString().slice(0, 10)).getTime();
      const q = (sql, ...a) => D.prepare(sql).bind(...a);
      const [pvD, top7, uTot, uNew, uList, docs, fol, vis] = await D.batch([
        q('SELECT diena, SUM(n) n FROM pageviews WHERE diena >= ? GROUP BY diena ORDER BY diena', day(29)),
        q('SELECT lapa, SUM(n) n FROM pageviews WHERE diena >= ? GROUP BY lapa ORDER BY n DESC LIMIT 15', day(6)),
        q('SELECT COUNT(*) n FROM users'),
        q('SELECT COUNT(*) n FROM users WHERE izveidots >= ?', t0),
        q('SELECT u.email, u.vards, u.izveidots, u.pedeja_ieeja, (SELECT COUNT(*) FROM docs WHERE user_id = u.id) dok, (SELECT COUNT(*) FROM follows WHERE user_id = u.id) sek FROM users u ORDER BY u.izveidots DESC LIMIT 200'),
        q('SELECT d.veids, d.nosaukums, d.statuss, d.atjaunots, u.email FROM docs d JOIN users u ON u.id = d.user_id ORDER BY d.atjaunots DESC LIMIT 50'),
        q('SELECT COUNT(*) n FROM follows'),
        q('SELECT diena, COUNT(*) n FROM visitors WHERE diena >= ? GROUP BY diena ORDER BY diena', day(29))]);
      const tot = await q('SELECT SUM(n) n FROM pageviews').first();
      let zinas = [];
      if (env.ZINAS) { const l = await env.ZINAS.list({prefix: '20', limit: 1000}); const ks = l.keys.map(k => k.name).filter(k => !k.startsWith('fails_')).sort().reverse().slice(0, 30); zinas = (await Promise.all(ks.map(k => env.ZINAS.get(k)))).map(v => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean).map(m => ({laiks: m.laiks, tips: m.tips, teksts: String(m.teksts || '').slice(0, 400), kontakts: m.kontakts, lapa: m.lapa, faili: (m.faili || []).length})); }
      return json({dienas: pvD.results, apmekletaji: vis.results, top: top7.results, kopa: tot ? tot.n : 0, lietotaji: uTot.results[0].n, jauni_sodien: uNew.results[0].n, saraksts: uList.results, dokumenti: docs.results, sekojumi: fol.results[0].n, zinas}, 200, h);
    }
    case 'acc_iestades':
      return json({items: (await D.prepare('SELECT id, valsts, veids, nosaukums, epasts, pilseta FROM iestades WHERE valsts = ? ORDER BY veids, nosaukums').bind(['LV', 'LT', 'EE'].includes(b.valsts) ? b.valsts : 'LV').all()).results}, 200, h);
  }
  return json({error: 'Nezināms uzdevums'}, 400, h);
}


// ===== Uzņēmumu reģistrs (data.gov.lv atvērtie dati) =====
async function urLookup(b, h) {
  const q = String(b.q || '').trim().slice(0, 120);
  if (q.length < 3) return json({items: []}, 200, h);
  const base = 'https://data.gov.lv/dati/api/3/action/datastore_search';
  const get = async u => { const r = await fetch(u, {cf: {cacheTtl: 86400, cacheEverything: true}}); const j = await r.json().catch(() => ({})); return (j.result && j.result.records) || []; };
  const recs = await get(base + '?resource_id=25e80bf3-f107-4ab4-89ef-251b5b9374e9&limit=4&q=' + encodeURIComponent(q));
  const out = [];
  for (const r of recs.slice(0, 4)) {
    const off = await get(base + '?resource_id=e665114a-73c2-4375-9470-55874b4cfa6b&limit=20&filters=' + encodeURIComponent(JSON.stringify({at_legal_entity_registration_number: String(r.regcode)})));
    out.push({nosaukums: r.name, regnr: String(r.regcode), adrese: [r.address, r.index ? 'LV-' + String(r.index).padStart(4, '0') : ''].filter(Boolean).join(', '), registrets: String(r.registered || '').slice(0, 10), likvidets: r.terminated ? String(r.terminated).slice(0, 10) : '',
      valde: off.map(o => ({vards: o.name, amats: o.position === 'BOARD_MEMBER' ? 'valdes loceklis' : o.position === 'CHAIR_OF_BOARD' ? 'valdes priekšsēdētājs' : String(o.position || '').toLowerCase(), parstav: o.rights_of_representation_type === 'INDIVIDUALLY' ? 'atsevišķi' : o.rights_of_representation_type === 'JOINTLY' ? 'kopā ar citiem' : String(o.rights_of_representation_type || '')}))});
  }
  return json({items: out}, 200, h);
}
