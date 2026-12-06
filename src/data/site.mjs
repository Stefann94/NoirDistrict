// Adresa publică a site-ului: canonical, sitemap și Open Graph o preiau automat.
// La build pe Netlify, URL e adresa principală a proiectului (domeniul propriu, dacă e legat,
// altfel *.netlify.app). În rest (local), domeniul final.
// Codul de pe server folosește valoarea din momentul build-ului (import.meta.env.SITE).
const netlify = process.env.NETLIFY === 'true' ? process.env.URL : undefined;

export const SITE_URL = netlify || 'https://ndobarbershop.ro';
