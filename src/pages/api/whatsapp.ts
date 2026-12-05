// Webhook-ul WhatsApp (Meta → site): butoanele apăsate de Orlando în mesajele de programare.
//   GET  – verificarea făcută o dată de Meta când se salvează adresa webhook-ului;
//   POST – evenimentele. Se acceptă doar apeluri semnate cu App Secret și doar de pe numărul lui Orlando.
// Butoane: „Confirmă” (ok:<cheie>), „Refuză” (no:<cheie> → întreabă „Sigur?”, apoi no!:<cheie>),
// „Nu, las-o” (keep:<cheie>) și „test” (mesajul de probă din /admin/whatsapp/).
import type { APIRoute } from 'astro';
import { store, type Booking } from '../../lib/store';
import { isToken, orlandoDecides, STATUS_LABEL } from '../../lib/booking-server';
import { describeWhen } from '../../lib/notify';
import { ORLANDO, sendButtons, sendText, validSignature, verifyToken } from '../../lib/whatsapp';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const expected = await verifyToken();
  const q = url.searchParams;
  if (expected && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === expected) {
    return new Response(q.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Interzis.', { status: 403 });
};

// Meta poate retrimite același eveniment; în aceeași instanță îl tratăm o singură dată
// (oricum acțiunile sunt atomice: o cerere nu se confirmă de două ori).
const seen = new Set<string>();

export const POST: APIRoute = async ({ request, url }) => {
  const raw = new Uint8Array(await request.arrayBuffer());
  if (!(await validSignature(raw, request.headers.get('x-hub-signature-256')))) {
    return new Response('Semnătură invalidă.', { status: 401 });
  }
  let body: any;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response('JSON invalid.', { status: 400 });
  }
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const message of change?.value?.messages ?? []) {
        if (!message?.id || seen.has(message.id)) continue;
        seen.add(message.id);
        if (seen.size > 2000) seen.clear();
        await handle(message, url.origin).catch((error) => console.error('WhatsApp webhook:', error));
      }
    }
  }
  // Răspundem 200 și când ceva n-a mers: altfel Meta reîncearcă la nesfârșit.
  return new Response('ok');
};

async function handle(message: any, origin: string) {
  if (String(message.from ?? '').replace(/\D/g, '') !== ORLANDO) return;
  // Buton dintr-un șablon („Confirmă” / „Refuză”) sau dintr-o întrebare trimisă de noi („Da, refuz” / „Nu, las-o”).
  const key: string | undefined =
    message.type === 'button' ? message.button?.payload : message.type === 'interactive' ? message.interactive?.button_reply?.id : undefined;
  if (!key) return;

  if (key === 'test') {
    await sendText('✅ Merge! Butoanele din WhatsApp ajung la site.');
    return;
  }
  const [action, token] = key.split(':');
  const booking = isToken(token) ? await store().byAdminToken(token) : null;
  if (!booking) {
    await sendText('Nu am găsit cererea. Deschide-o din butonul „Deschide cererea” din mesaj.');
    return;
  }
  const who = `${booking.name}, ${describeWhen(booking.starts_at)}`;
  const notPending = () => sendText(`Cererea lui ${who} nu mai așteaptă răspuns. Stare: ${STATUS_LABEL[booking.status]}.`);

  if (action === 'ok') {
    const done = await orlandoDecides(booking, 'confirm', origin);
    if (!done) return notPending();
    await sendText(`✅ Confirmată: ${who}.\n${emailNote(done.booking, done.emailed)}`);
  } else if (action === 'no') {
    // Refuzul nu se poate anula (clientul primește email, ora se eliberează): întâi o întrebare.
    if (booking.status !== 'pending') return notPending();
    await sendButtons(`Sigur refuzi cererea lui ${who} (${booking.service})?\n\nClientul primește email și ora se eliberează.`, [
      { id: `no!:${token}`, title: 'Da, refuz' },
      { id: `keep:${token}`, title: 'Nu, las-o' },
    ]);
  } else if (action === 'no!') {
    const done = await orlandoDecides(booking, 'decline', origin);
    if (!done) return notPending();
    await sendText(`❌ Refuzată: ${who}. Ora s-a eliberat.\n${emailNote(done.booking, done.emailed)}`);
  } else if (action === 'keep') {
    await sendText(`Bine. Cererea lui ${who} rămâne în așteptare.`);
  }
}

const emailNote = (b: Booking, emailed: boolean) =>
  emailed ? 'Clientul a primit email.' : `Clientul nu a primit email. Anunță-l tu: ${b.phone}`;
