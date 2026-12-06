// WhatsApp oficial (Meta WhatsApp Cloud API), doar pe server.
// - Orlando primește cererile ca mesaj-șablon, cu butoanele Confirmă / Refuză / Deschide cererea.
// - Apăsarea unui buton ajunge la /api/whatsapp/ (webhook semnat de Meta), care face acțiunea și îi răspunde.
// Cheile stau în Netlify: WHATSAPP_TOKEN (utilizatorul de sistem, nu expiră), WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_APP_SECRET (verifică semnătura webhook-ului). Fără ele, site-ul folosește CallMeBot și emailul.
import { getSecret } from 'astro:env/server';
import { business } from '../data/business';

const GRAPH = 'https://graph.facebook.com/v23.0';
const enc = new TextEncoder();

export function waConfig() {
  const token = getSecret('WHATSAPP_TOKEN')?.trim();
  const phoneId = getSecret('WHATSAPP_PHONE_NUMBER_ID')?.replace(/\s+/g, '');
  if (!token || !phoneId) return null;
  return { token, phoneId };
}
export const appSecret = () => getSecret('WHATSAPP_APP_SECRET')?.trim() || null;

/** Numărul lui Orlando (unde primește cererile): doar cifre, cu prefixul țării. */
export const ORLANDO = business.whatsapp.replace(/\D/g, '');

export class GraphError extends Error {}

async function graph<T = any>(path: string, token: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  const res = await fetch(`${GRAPH}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || data?.error) {
    const e = data?.error ?? {};
    throw new GraphError([e.error_user_title, e.error_user_msg || e.message || `HTTP ${res.status}`, e.code && `(cod ${e.code})`].filter(Boolean).join(' – '));
  }
  return data as T;
}

/** Meta nu acceptă în parametri rânduri noi, tab-uri sau mai mult de 4 spații la rând. */
const param = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 300) || '-';

/* ---------------- Șabloanele (aprobate de Meta înainte de folosire) ---------------- */

export type OrlandoKind = 'new' | 'cancelled' | 'expired';
const DETAILS = 'Când: {{1}}\nServiciu: {{2}}\nClient: {{3}}\nTelefon: {{4}}';
const EXAMPLE = ['vineri, 12 decembrie, ora 14:00', 'Skin fade (60 lei)', 'Andrei Popescu', '0712 345 678'];

// Adresa butonului „Deschide cererea” rămâne fixată în șablon la creare: la schimbarea domeniului
// se creează un șablon nou, cu alt nume (Meta nu permite refolosirea imediată a unui nume șters).
// noir_cerere_noua avea adresa veche (vercel.app); noir_cerere_programare are ndobarbershop.ro.
export const TEMPLATES: Record<OrlandoKind, string> = {
  new: 'noir_cerere_programare',
  cancelled: 'noir_programare_anulata',
  expired: 'noir_cerere_expirata',
};

/** Definițiile trimise la Meta. Butonul „Deschide cererea” duce la /confirmare/<cheie>/ pe domeniul dat. */
function definitions(origin: string) {
  const confirmBase = new URL('/confirmare/', origin).href;
  const body = (text: string, example: string[]) => ({ type: 'BODY', text, example: { body_text: [example] } });
  return [
    {
      name: TEMPLATES.new,
      components: [
        body(`💈 Cerere nouă de programare\n\n${DETAILS}\n\nOra e rezervată până {{5}}. Dacă nu răspunzi până atunci, cererea expiră și ora se eliberează.`, [
          ...EXAMPLE,
          'vineri, 12 decembrie, ora 13:00',
        ]),
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Confirmă' },
            { type: 'QUICK_REPLY', text: 'Refuză' },
            { type: 'URL', text: 'Deschide cererea', url: `${confirmBase}{{1}}`, example: [`${confirmBase}exemplu/`] },
          ],
        },
      ],
    },
    {
      name: TEMPLATES.cancelled,
      components: [body(`❌ Programare anulată de client\n\n${DETAILS}\n\nOra s-a eliberat pe site.`, EXAMPLE)],
    },
    {
      name: TEMPLATES.expired,
      components: [body(`⌛ Cerere expirată (n-a fost confirmată la timp)\n\n${DETAILS}\n\nOra s-a eliberat pe site, iar clientul a fost anunțat pe email.`, EXAMPLE)],
    },
  ].map((t) => ({ ...t, language: 'ro', category: 'UTILITY' }));
}

/* ---------------- Trimitere ---------------- */

async function send(message: Record<string, unknown>) {
  const c = waConfig();
  if (!c) return false;
  await graph(`${c.phoneId}/messages`, c.token, { messaging_product: 'whatsapp', recipient_type: 'individual', to: ORLANDO, ...message });
  return true;
}

/**
 * Mesaj-șablon către Orlando. `params` = {{1}}…{{n}} din text; `quick` = ce primim înapoi la apăsarea
 * butoanelor Confirmă / Refuză; `url` = finalul linkului din butonul „Deschide cererea”.
 */
export async function sendTemplate(kind: OrlandoKind, params: string[], buttons?: { quick: string[]; url: string }) {
  const components: unknown[] = [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: param(p) })) }];
  buttons?.quick.forEach((payload, i) =>
    components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }),
  );
  if (buttons) components.push({ type: 'button', sub_type: 'url', index: String(buttons.quick.length), parameters: [{ type: 'text', text: buttons.url }] });
  return send({ type: 'template', template: { name: TEMPLATES[kind], language: { code: 'ro' }, components } });
}

/** Răspuns liber (merge în cele 24 de ore după ce Orlando a apăsat un buton). */
export const sendText = (text: string) => send({ type: 'text', text: { body: text.slice(0, 4000) } });

/** Întrebare cu butoane (ex. „Sigur refuzi?”); `id` se întoarce la webhook când e apăsat. Titlu: max. 20 de caractere. */
export const sendButtons = (text: string, buttons: { id: string; title: string }[]) =>
  send({
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: text.slice(0, 1024) },
      action: { buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  });

/* ---------------- Pregătire și stare (pagina /admin/whatsapp/) ---------------- */

/** Contul WhatsApp (WABA) al numărului: din WHATSAPP_WABA_ID sau aflat din token. */
async function wabaId(c: { token: string; phoneId: string }) {
  const fixed = getSecret('WHATSAPP_WABA_ID')?.replace(/\D/g, '');
  if (fixed) return fixed;
  const debug = await graph<any>(`debug_token?input_token=${encodeURIComponent(c.token)}`, c.token);
  const ids: string[] = (debug?.data?.granular_scopes ?? []).find((s: any) => s.scope === 'whatsapp_business_management')?.target_ids ?? [];
  for (const id of ids) {
    const numbers = await graph<any>(`${id}/phone_numbers?fields=id`, c.token);
    if (numbers?.data?.some((n: any) => n.id === c.phoneId)) return id;
  }
  if (ids.length === 1) return ids[0];
  throw new GraphError('Nu am găsit contul WhatsApp al numărului. Verifică dacă utilizatorul de sistem are acces la el (Assign assets).');
}

export type TemplateState = { name: string; status: string; reason?: string };

export async function status() {
  const c = waConfig();
  if (!c) return null;
  const [phone, waba] = await Promise.all([
    graph<any>(`${c.phoneId}?fields=display_phone_number,verified_name,quality_rating,name_status`, c.token),
    wabaId(c),
  ]);
  const list = await graph<any>(`${waba}/message_templates?fields=name,status,rejected_reason&limit=200`, c.token);
  const templates: TemplateState[] = Object.values(TEMPLATES).map((name) => {
    const t = (list?.data ?? []).find((x: any) => x.name === name);
    return { name, status: t?.status ?? 'LIPSĂ', reason: t?.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : undefined };
  });
  return { phone: phone.display_phone_number as string, verifiedName: phone.verified_name as string, quality: phone.quality_rating as string, waba, templates };
}

/** Abonează aplicația la contul WhatsApp (ca webhook-ul să primească apăsările) și creează șabloanele lipsă. */
export async function prepare(origin: string) {
  const c = waConfig();
  if (!c) throw new GraphError('Lipsesc WHATSAPP_TOKEN sau WHATSAPP_PHONE_NUMBER_ID în Netlify.');
  const waba = await wabaId(c);
  await graph(`${waba}/subscribed_apps`, c.token, {});
  const existing = await graph<any>(`${waba}/message_templates?fields=name&limit=200`, c.token);
  const have = new Set((existing?.data ?? []).map((t: any) => t.name));
  const created: string[] = [];
  const failed: string[] = [];
  for (const t of definitions(origin)) {
    if (have.has(t.name)) continue;
    try {
      await graph(`${waba}/message_templates`, c.token, t);
      created.push(t.name);
    } catch (error) {
      failed.push(`${t.name}: ${(error as Error).message}`);
    }
  }
  return { created, failed };
}

/* ---------------- Webhook ---------------- */

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hmac(secret: string, data: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, data));
}
function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Meta semnează fiecare apel: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(corpul exact, App Secret). */
export async function validSignature(raw: Uint8Array<ArrayBuffer>, header: string | null) {
  const secret = appSecret();
  if (!secret || !header?.startsWith('sha256=')) return false;
  return equal(await hmac(secret, raw), header.slice(7).toLowerCase());
}

/** Cheia de verificare a webhook-ului (se lipește în Meta). Derivată din App Secret: nu e încă o variabilă de ținut minte. */
export async function verifyToken() {
  const secret = appSecret();
  return secret ? (await hmac(secret, enc.encode('noir-district-webhook'))).slice(0, 32) : null;
}
