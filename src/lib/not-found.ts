// Răspuns 404 cu pagina obișnuită a site-ului (pentru adresele de administrare greșite: arată ca orice pagină inexistentă).
export async function notFound(url: URL) {
  let page = 'Pagina nu există.';
  try {
    const r = await fetch(new URL(import.meta.env.DEV ? '/404/' : '/404.html', url));
    if ((r.headers.get('content-type') ?? '').includes('text/html')) page = await r.text();
  } catch {
    /* rămâne textul simplu */
  }
  return new Response(page, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** Adresa cerută e chiar administrarea (/<ADMIN_PATH>/ sau, fără ea, /admin/)? */
export const isAdminParam = (param: string | undefined, home: string) => !!param && `/${param}/` === home;
