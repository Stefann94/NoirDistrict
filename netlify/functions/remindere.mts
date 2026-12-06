// Funcție programată Netlify: în fiecare zi la 15:00 UTC (17:00 / 18:00 ora României) pornește
// mementourile pentru programările de mâine și ștergerea datelor vechi (src/pages/api/cron/remindere.ts).
// Rulează doar pe versiunea publicată (production), nu pe previzualizări.
export default async () => {
  const site = process.env.URL ?? 'https://ndobarbershop.ro';
  const res = await fetch(new URL('/api/cron/remindere/', site), {
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET ?? ''}` },
  });
  console.info(`Mementouri: HTTP ${res.status} ${await res.text()}`);
};

export const config = { schedule: '0 15 * * *' };
