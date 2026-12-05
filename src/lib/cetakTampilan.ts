// Prints a part of the page as it looks on screen (colours, cards, charts) on A4 landscape: everything outside `el`
// (sidebar, other parts of the page) is left out, and `el` is first laid out at the paper's width for a moment so the
// charts (recharts ResponsiveContainer) redraw to fit before the print dialog opens. Buttons marked print:hidden stay
// off the paper. See index.css (html.cetak-tampilan).
export async function cetakTampilan(el: HTMLElement | null, lebar = 1040) {
  if (!el) return;
  const sembunyi: Element[] = [];
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement)
    for (const s of Array.from(n.parentElement?.children ?? []))
      if (s !== n) {
        s.setAttribute("data-cetak-sembunyi", "");
        sembunyi.push(s);
      }
  const lebarLama = el.style.width;
  el.setAttribute("data-cetak", "");
  el.style.width = `${lebar}px`;
  document.documentElement.classList.add("cetak-tampilan");
  let beres = false;
  const selesai = () => {
    if (beres) return;
    beres = true;
    document.documentElement.classList.remove("cetak-tampilan");
    el.removeAttribute("data-cetak");
    el.style.width = lebarLama;
    for (const s of sembunyi) s.removeAttribute("data-cetak-sembunyi");
  };
  // The charts redraw at the new width (a resize observer, then their own render).
  await new Promise((r) => setTimeout(r, 700));
  window.addEventListener("afterprint", selesai, { once: true });
  window.print();
  // Chrome / Edge return from print() once the dialog is closed; others fire afterprint.
  setTimeout(selesai, 500);
}
