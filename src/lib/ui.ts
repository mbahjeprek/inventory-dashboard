// The look of the page's buttons, one for each role, so a page has one clear main action:
// utama - the page's main action (one per page), solid green;
// biasa - every other action, white with a line;
// halus - a quiet action inside a card or a row.
export const btnUtama =
  "inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg bg-[var(--primary)] text-white shadow-sm hover:bg-[#185a39] disabled:opacity-50";
export const btnBiasa =
  "inline-flex items-center gap-1.5 text-sm font-medium px-3.5 py-2 rounded-lg border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50";
export const btnHalus = "inline-flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]";
