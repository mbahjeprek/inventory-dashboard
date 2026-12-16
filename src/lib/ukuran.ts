// Pipe / fitting sizes are written many ways in the master (1,5" · 1.5 IN · 1 1/2 INCH · 2'' ...), so a search for one
// misses the others. The form for a new barang suggests one way: inch sizes as fractions with a double quote, e.g.
// ELBOW PVC 1,5 IN -> ELBOW PVC 1 1/2". Returns the name unchanged when there's nothing to tidy.
const PECAHAN: Record<string, string> = { "25": "1/4", "5": "1/2", "50": "1/2", "75": "3/4" };

export function rapikanUkuran(nama: string): string {
  return (
    nama
      // 1,5 / 1.5 / 0,75 followed by an inch mark -> 1 1/2" / 3/4"
      .replace(/\b(\d+)[.,](25|5|50|75)\s*(?:"|''|INCH\b|INCI\b|IN\b(?!\s*\d)|INC\b)/gi, (_m, bulat: string, des: string) =>
        `${bulat === "0" ? "" : `${bulat} `}${PECAHAN[des]}"`
      )
      // 2 INCH / 2 IN / 2'' / 1 1/2 INCH -> 2" / 1 1/2"
      .replace(/\b(\d+(?:\s+\d\/\d)?|\d\/\d)\s*(?:''|INCH\b|INCI\b|IN\b(?!\s*\d)|INC\b)/gi, (_m, n: string) => `${n}"`)
      // 2 " -> 2"
      .replace(/(\d)\s+"/g, '$1"')
      .replace(/\s+/g, " ")
      .trim()
  );
}
