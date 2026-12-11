// Headere pentru paginile și rutele care rulează pe server (programări, administrare, API).
// Pe Netlify, regulile din netlify.toml se aplică doar fișierelor statice, nu și funcțiilor.
import { defineMiddleware } from 'astro:middleware';
import { adminHome } from './lib/admin-auth';

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};
// Pagini cu linkuri private (tokenul e în adresă): fără cache, fără Google, fără Referer.
const PRIVATE = /^\/(api|programare|confirmare)\//;

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  if (context.isPrerendered) return response;
  // Unele răspunsuri (ex. redirecturile) au headere „imutabile”: le copiem.
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  const path = context.url.pathname;
  // Administrarea (adresa ascunsă din ADMIN_PATH): nici ea nu trebuie să ajungă în Referer sau în Google.
  const admin = path.startsWith(adminHome());
  if (admin || PRIVATE.test(path)) {
    out.headers.set('Cache-Control', 'no-store');
    out.headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (admin || !path.startsWith('/api/')) out.headers.set('Referrer-Policy', 'no-referrer');
  }
  return out;
});
