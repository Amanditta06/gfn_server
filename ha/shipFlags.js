// =========================================================================
// ha/shipFlags.js — HEAVY AIR Naval: country flags for the stern flagstaff (free for everybody, unlocked from the start).
// Pure data + 2D drawing, no THREE / DOM: the server imports it to validate flag codes, the client draws the flags onto a canvas
// (ship model texture + yard picker thumbnails). Every flag is a short list of drawing ops on a 3 x 2 unit canvas.
//   F fill | H / V bands (colours, weights) | R rect | C circle | E ellipse | S star | P polygon | M crescent | L line | D diamond
//   + cross | X saltire | UJ union jack in a rectangle | RING ring | K arc stroke | T text-less trident etc. are built from the above
// Colours are palette keys (see PAL) or any CSS colour.
// =========================================================================

const PAL = {
  r: "#CE1126", dr: "#9B1B30", w: "#FFFFFF", b: "#0A3C93", nb: "#00205B", lb: "#4AA3DF", sb: "#75AADB", g: "#009A44", dg: "#006B3F", y: "#FFD100",
  o: "#FF8200", k: "#111111", gy: "#8A8D91", br: "#7B4B2A", cy: "#00A3C4", mr: "#8D1B3D", lg: "#78BE20", go: "#E8B923"
};
const col = (c) => PAL[c] || c;

// ------------------------------------------------------------------ flag table: [code, English name, Portuguese name, extra search words, ops] ------------
function usaOps() {
  const ops = [["H", ["r", "w", "r", "w", "r", "w", "r", "w", "r", "w", "r", "w", "r"]], ["R", 0, 0, 1.2, 1.077, "#3C3B6E"]];
  for (let row = 0; row < 9; row++) {
    const n = row % 2 === 0 ? 6 : 5;
    for (let i = 0; i < n; i++) ops.push(["S", 0.1 + (row % 2 === 0 ? i * 0.2 : 0.1 + i * 0.2), 0.1 + row * 0.1075, 0.05, "w"]);
  }
  return ops;
}
function euOps() {
  const ops = [["F", "#003399"]];
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; ops.push(["S", 1.5 + Math.cos(a) * 0.62, 1 + Math.sin(a) * 0.62, 0.11, "#FFCC00"]); }
  return ops;
}
function malaysiaOps() {
  const ops = [["H", ["r", "w", "r", "w", "r", "w", "r", "w", "r", "w", "r", "w", "r", "w"]], ["R", 0, 0, 1.5, 1.0, "#010066"], ["C", 0.58, 0.5, 0.3, "#FFCC00"], ["C", 0.66, 0.5, 0.25, "#010066"], ["S", 0.98, 0.5, 0.24, "#FFCC00", 0, 14, 0.5]];
  return ops;
}
const LEAF = [[0, -0.55], [0.12, -0.32], [0.24, -0.4], [0.2, -0.14], [0.42, -0.24], [0.36, -0.02], [0.5, 0.04], [0.22, 0.2], [0.26, 0.34], [0.04, 0.28], [0.04, 0.55], [-0.04, 0.55], [-0.04, 0.28], [-0.26, 0.34], [-0.22, 0.2], [-0.5, 0.04], [-0.36, -0.02], [-0.42, -0.24], [-0.2, -0.14], [-0.24, -0.4], [-0.12, -0.32]];
const leaf = (cx, cy, s, c) => ["P", LEAF.map(([x, y]) => [cx + x * s, cy + y * s]), c];
const tri = (a, b, c, k) => ["P", [a, b, c], k];
const tnorth = (c) => ["P", [[0, 0], [1.35, 1], [0, 2]], c];                       // hoist triangle
const quarters = (a, b, c, d) => [["R", 0, 0, 1.5, 1, a], ["R", 1.5, 0, 1.5, 1, b], ["R", 0, 1, 1.5, 1, c], ["R", 1.5, 1, 1.5, 1, d]];
const dots = (cx, cy, rad, n, r, c, a0 = 0, a1 = Math.PI * 2) => { const o = []; for (let i = 0; i < n; i++) { const a = a0 + (n === 1 ? 0 : i / (n - 1)) * (a1 - a0); o.push(["S", cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, r, c]); } return o; };
const nordic = (bg, c1, th1, c2, th2) => { const o = [["F", bg], ["+", 1.1, 1, th1, c1]]; if (c2) o.push(["+", 1.1, 1, th2, c2]); return o; };
const hbands = (cols, w) => [["H", cols, w]];
const vbands = (cols, w) => [["V", cols, w]];

const RAW = [
  // ---- Americas
  ["br", "Brazil", "Brasil", "brasileira brasileiro verde amarela", [["F", "#009C3B"], ["D", 0.2, 0.16, 2.6, 1.68, "#FFDF00"], ["C", 1.5, 1, 0.55, "#002776"],
    ["BANDA"], ...dots(1.5, 1, 0.3, 7, 0.032, "w", 3.4, 6.0), ...dots(1.5, 1, 0.45, 5, 0.03, "w", 0.4, 2.5)]],
  ["ar", "Argentina", "Argentina", "argentino", [["H", ["sb", "w", "sb"]], ["C", 1.5, 1, 0.2, "#F6B40E"], ...dots(1.5, 1, 0.3, 16, 0.03, "#F6B40E")]],
  ["us", "United States", "Estados Unidos", "usa eua america americana stars stripes", usaOps],
  ["ca", "Canada", "Canadá", "canadense maple", [["V", ["r", "w", "r"], [1, 2, 1]], leaf(1.5, 1, 0.8, "r")]],
  ["mx", "Mexico", "México", "mexicana", [["V", ["#006847", "w", "#CE1126"]], ["C", 1.5, 1, 0.26, "#8C6A2E"], ["E", 1.5, 1.28, 0.24, 0.07, "#006847"]]],
  ["cl", "Chile", "Chile", "chilena", [["H", ["w", "r"]], ["R", 0, 0, 1, 1, "#0039A6"], ["S", 0.5, 0.5, 0.3, "w"]]],
  ["co", "Colombia", "Colômbia", "colombiana", [["H", ["y", "#003893", "r"], [2, 1, 1]]]],
  ["ve", "Venezuela", "Venezuela", "venezuelana", [["H", ["y", "#00247D", "r"]], ...dots(1.5, 1.7, 0.75, 8, 0.07, "w", Math.PI * 1.17, Math.PI * 1.83)]],
  ["pe", "Peru", "Peru", "peruana", [["V", ["r", "w", "r"]], ["C", 1.5, 1, 0.16, "#7A8C3B"]]],
  ["uy", "Uruguay", "Uruguai", "uruguaia", [["H", ["w", "#0038A8", "w", "#0038A8", "w", "#0038A8", "w", "#0038A8", "w"]], ["R", 0, 0, 1.1, 1.1, "w"], ["C", 0.55, 0.55, 0.24, "#FCD116"], ["C", 0.55, 0.55, 0.14, "#FFE680"]]],
  ["py", "Paraguay", "Paraguai", "paraguaia", [["H", ["#D52B1E", "w", "#0038A8"]], ["C", 1.5, 1, 0.2, "#D9C27A"], ["C", 1.5, 1, 0.14, "w"]]],
  ["bo", "Bolivia", "Bolívia", "boliviana", [["H", ["#D52B1E", "#F9E300", "#007A33"]]]],
  ["ec", "Ecuador", "Equador", "equatoriana", [["H", ["y", "#034EA2", "#ED1C24"], [2, 1, 1]], ["C", 1.5, 1, 0.22, "#8C6A2E"]]],
  ["cu", "Cuba", "Cuba", "cubana", [["H", ["#002A8F", "w", "#002A8F", "w", "#002A8F"]], tnorth("#CF142B"), ["S", 0.44, 1, 0.26, "w"]]],
  ["pa", "Panama", "Panamá", "panamenha", [...quarters("w", "#D21034", "#005293", "w"), ["S", 0.75, 0.5, 0.26, "#005293"], ["S", 2.25, 1.5, 0.26, "#D21034"]]],
  ["cr", "Costa Rica", "Costa Rica", "costarriquenha", [["H", ["#002B7F", "w", "#CE1126", "w", "#002B7F"], [1, 1, 2, 1, 1]]]],
  ["do", "Dominican Republic", "República Dominicana", "dominicana", [...quarters("#002D62", "#CE1126", "#CE1126", "#002D62"), ["+", 1.5, 1, 0.3, "w"], ["R", 1.3, 0.8, 0.4, 0.4, "#2E7D32"]]],
  ["jm", "Jamaica", "Jamaica", "jamaicana", [["F", "k"], tri([0, 0], [3, 0], [1.5, 1], "#009B3A"), tri([0, 2], [3, 2], [1.5, 1], "#009B3A"), ["X", "#FED100", 0.34]]],
  ["ht", "Haiti", "Haiti", "haitiana", [["H", ["#00209F", "#D21034"]], ["R", 1.05, 0.62, 0.9, 0.76, "w"], ["R", 1.3, 0.82, 0.4, 0.36, "#2E7D32"]]],
  ["gt", "Guatemala", "Guatemala", "guatemalteca", [["V", ["#4997D0", "w", "#4997D0"]], ["RING", 1.5, 1, 0.24, 0.05, "#2E7D32"]]],
  ["hn", "Honduras", "Honduras", "hondurenha", [["H", ["#0073CF", "w", "#0073CF"]], ...[[-0.5, 0], [0.5, 0], [0, 0], [-0.25, 0.14], [0.25, 0.14]].map(([dx, dy]) => ["S", 1.5 + dx * 0.9, 1 + dy * 0.9 - 0.07, 0.09, "#0073CF"])]],
  ["sv", "El Salvador", "El Salvador", "salvadorenha", [["H", ["#0F47AF", "w", "#0F47AF"]], ["RING", 1.5, 1, 0.2, 0.04, "#2E7D32"]]],
  ["ni", "Nicaragua", "Nicarágua", "nicaraguense", [["H", ["#0067C6", "w", "#0067C6"]], tri([1.25, 1.2], [1.75, 1.2], [1.5, 0.78], "#C9A227"), ["RING", 1.5, 1, 0.22, 0.03, "#2E7D32"]]],
  ["bs", "Bahamas", "Bahamas", "bahamas", [["H", ["#00778B", "#FFC72C", "#00778B"]], tnorth("k")]],
  ["tt", "Trinidad and Tobago", "Trinidad e Tobago", "trinidad tobago", [["F", "#CE1126"], ["L", -0.2, -0.1, 3.2, 2.1, 0.62, "w"], ["L", -0.2, -0.1, 3.2, 2.1, 0.4, "k"]]],
  ["bb", "Barbados", "Barbados", "barbadiana", [["V", ["#00267F", "#FFC726", "#00267F"]], ["L", 1.5, 0.6, 1.5, 1.4, 0.07, "k"], ["L", 1.32, 0.62, 1.32, 1.0, 0.05, "k"], ["L", 1.68, 0.62, 1.68, 1.0, 0.05, "k"]]],
  ["ag", "Antigua and Barbuda", "Antígua e Barbuda", "antigua", [["F", "r"], tri([0, 0], [3, 0], [1.5, 1.1], "k"), tri([0.6, 1.1], [2.4, 1.1], [1.5, 0.45], "#0072C6"), tri([0.6, 1.1], [2.4, 1.1], [1.5, 1.45], "w"), tri([0.2, 2], [2.8, 2], [1.5, 1.1], "#0072C6"), ["C", 1.5, 0.85, 0.2, "y"]]],
  ["gd", "Grenada", "Granada", "grenada", [["F", "#CE1126"], ["R", 0.28, 0.28, 2.44, 1.44, "#FCD116"], tri([0.28, 0.28], [2.72, 0.28], [1.5, 1], "#007A5E"), tri([0.28, 1.72], [2.72, 1.72], [1.5, 1], "#007A5E"), ["C", 1.5, 1, 0.3, "#CE1126"], ["S", 1.5, 1, 0.2, "y"]]],
  // ---- Europe
  ["gb", "United Kingdom", "Reino Unido", "uk great britain inglaterra britain british britanica union jack", [["UJ", 0, 0, 3, 2]]],
  ["gb-eng", "England", "Inglaterra", "st george", [["F", "w"], ["+", 1.5, 1, 0.4, "#CE1124"]]],
  ["gb-sct", "Scotland", "Escócia", "escocia saltire st andrew", [["F", "#0065BD"], ["X", "w", 0.34]]],
  ["gb-wls", "Wales", "País de Gales", "gales dragon", [["H", ["w", "#00AB39"]], ["E", 1.5, 1.05, 0.55, 0.28, "#D30731"], tri([1.9, 0.62], [2.3, 0.35], [2.15, 0.85], "#D30731"), tri([1.1, 1.15], [0.45, 1.6], [0.95, 1.0], "#D30731"), tri([1.2, 0.85], [0.9, 0.5], [1.35, 0.75], "#D30731")]],
  ["gb-ens", "White Ensign (Royal Navy)", "Pavilhão Naval Britânico (White Ensign)", "royal navy ensign marinha britanica", [["F", "w"], ["+", 1.5, 1, 0.3, "#CE1124"], ["UJ", 0, 0, 1.5, 1]]],
  ["fr", "France", "França", "francesa", [["V", ["#0055A4", "w", "#EF4135"]]]],
  ["de", "Germany", "Alemanha", "deutschland alema", [["H", ["k", "#DD0000", "#FFCE00"]]]],
  ["it", "Italy", "Itália", "italiana italia", [["V", ["#009246", "w", "#CE2B37"]]]],
  ["es", "Spain", "Espanha", "españa espanhola", [["H", ["#AA151B", "#F1BF00", "#AA151B"], [1, 2, 1]], ["R", 0.62, 0.8, 0.3, 0.4, "#AA151B"]]],
  ["pt", "Portugal", "Portugal", "portuguesa", [["V", ["#006600", "#FF0000"], [2, 3]], ["C", 1.2, 1, 0.38, "#FFE000"], ["C", 1.2, 1, 0.26, "#FFFFFF"], ["R", 1.05, 0.85, 0.3, 0.3, "#FF0000"]]],
  ["nl", "Netherlands", "Países Baixos", "holanda holandesa netherlands", [["H", ["#AE1C28", "w", "#21468B"]]]],
  ["be", "Belgium", "Bélgica", "belga", [["V", ["k", "#FAE042", "#ED2939"]]]],
  ["lu", "Luxembourg", "Luxemburgo", "luxemburguesa", [["H", ["#EF3340", "w", "#00A3E0"]]]],
  ["ch", "Switzerland", "Suíça", "suica suiça helvetica", [["F", "#DA291C"], ["R", 1.28, 0.45, 0.44, 1.1, "w"], ["R", 0.95, 0.78, 1.1, 0.44, "w"]]],
  ["at", "Austria", "Áustria", "austriaca", [["H", ["#ED2939", "w", "#ED2939"]]]],
  ["ie", "Ireland", "Irlanda", "irlandesa", [["V", ["#169B62", "w", "#FF883E"]]]],
  ["is", "Iceland", "Islândia", "islandesa islandia", nordic("#02529C", "w", 0.5, "#DC1E35", 0.26)],
  ["no", "Norway", "Noruega", "norueguesa", nordic("#BA0C2F", "w", 0.5, "#00205B", 0.26)],
  ["se", "Sweden", "Suécia", "sueca suecia", nordic("#006AA7", "#FECC00", 0.4)],
  ["dk", "Denmark", "Dinamarca", "dinamarquesa", nordic("#C8102E", "w", 0.34)],
  ["fi", "Finland", "Finlândia", "finlandesa", nordic("w", "#003580", 0.5)],
  ["pl", "Poland", "Polônia", "polonia polonesa", [["H", ["w", "#DC143C"]]]],
  ["cz", "Czechia", "Tchéquia", "tcheca republica checa czech republic", [["H", ["w", "#D7141A"]], tnorth("#11457E")]],
  ["sk", "Slovakia", "Eslováquia", "eslovaca", [["H", ["w", "#0B4EA2", "#EE1C25"]], ["R", 0.55, 0.45, 0.6, 0.8, "#EE1C25"], ["+", 0.85, 0.85, 0.12, "w", 0.5]]],
  ["hu", "Hungary", "Hungria", "hungara", [["H", ["#CD2A3E", "w", "#436F4D"]]]],
  ["ro", "Romania", "Romênia", "romena romenia", [["V", ["#002B7F", "#FCD116", "#CE1126"]]]],
  ["bg", "Bulgaria", "Bulgária", "bulgara", [["H", ["w", "#00966E", "#D62612"]]]],
  ["gr", "Greece", "Grécia", "grega", [["H", ["#0D5EAF", "w", "#0D5EAF", "w", "#0D5EAF", "w", "#0D5EAF", "w", "#0D5EAF"]], ["R", 0, 0, 1.111, 1.111, "#0D5EAF"], ["R", 0.444, 0, 0.222, 1.111, "w"], ["R", 0, 0.444, 1.111, 0.222, "w"]]],
  ["rs", "Serbia", "Sérvia", "servia", [["H", ["#C6363C", "#0C4076", "w"]], ["R", 0.5, 0.55, 0.5, 0.9, "#C6363C"]]],
  ["hr", "Croatia", "Croácia", "croata", [["H", ["#FF0000", "w", "#171796"]], ["R", 1.3, 0.8, 0.4, 0.4, "#FF0000"], ["R", 1.3, 0.8, 0.13, 0.13, "w"], ["R", 1.56, 0.8, 0.13, 0.13, "w"], ["R", 1.43, 0.93, 0.13, 0.13, "w"], ["R", 1.3, 1.06, 0.13, 0.13, "w"], ["R", 1.56, 1.06, 0.13, 0.13, "w"]]],
  ["si", "Slovenia", "Eslovênia", "eslovenia", [["H", ["w", "#005DA4", "#ED1C24"]], ["R", 0.4, 0.4, 0.45, 0.6, "#005DA4"], ["R", 0.47, 0.47, 0.31, 0.2, "w"]]],
  ["ba", "Bosnia and Herzegovina", "Bósnia e Herzegovina", "bosnia", [["F", "#002395"], tri([0.85, 0], [2.45, 0], [2.45, 2], "#FECB00"), ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ["S", 0.75 + i * 0.22, -0.05 + i * 0.28 + 0.1, 0.1, "w"])]],
  ["al", "Albania", "Albânia", "albanesa", [["F", "#E41E20"], ["P", [[1.5, 0.45], [1.75, 0.75], [2.2, 0.62], [1.85, 1.0], [2.0, 1.55], [1.5, 1.3], [1.0, 1.55], [1.15, 1.0], [0.8, 0.62], [1.25, 0.75]], "k"]]],
  ["mk", "North Macedonia", "Macedônia do Norte", "macedonia", [["F", "#D20000"], ["S", 1.5, 1, 0.62, "#FFE600", 0, 8, 0.15], ["C", 1.5, 1, 0.2, "#FFE600"], ["RING", 1.5, 1, 0.2, 0.05, "#D20000"]]],
  ["me", "Montenegro", "Montenegro", "", [["F", "#C40308"], ["RING", 1.5, 1, 0, 0, "#D3AE3B"], ["R", 0, 0, 3, 0.1, "#D3AE3B"], ["R", 0, 1.9, 3, 0.1, "#D3AE3B"], ["R", 0, 0, 0.1, 2, "#D3AE3B"], ["R", 2.9, 0, 0.1, 2, "#D3AE3B"], ["E", 1.5, 1, 0.3, 0.38, "#D3AE3B"]]],
  ["xk", "Kosovo", "Kosovo", "", [["F", "#244AA5"], ["P", [[0.9, 1.2], [1.2, 0.7], [1.6, 0.62], [2.0, 0.75], [2.15, 1.1], [1.8, 1.25], [1.4, 1.3]], "#D0A650"], ...[0, 1, 2, 3, 4, 5].map((i) => ["S", 0.65 + i * 0.34, 0.4, 0.09, "w"])]],
  ["ua", "Ukraine", "Ucrânia", "ucraniana", [["H", ["#0057B7", "#FFD700"]]]],
  ["by", "Belarus", "Bielorrússia", "belarus bielorussia", [["H", ["#C8313E", "#4AA657"], [2, 1]], ["R", 0, 0, 0.3, 2, "w"], ["R", 0.04, 0.1, 0.22, 0.06, "#C8313E"], ["R", 0.04, 0.4, 0.22, 0.06, "#C8313E"], ["R", 0.04, 0.7, 0.22, 0.06, "#C8313E"], ["R", 0.04, 1.0, 0.22, 0.06, "#C8313E"], ["R", 0.04, 1.3, 0.22, 0.06, "#C8313E"], ["R", 0.04, 1.6, 0.22, 0.06, "#C8313E"]]],
  ["ru", "Russia", "Rússia", "russa federation federacao", [["H", ["w", "#0039A6", "#D52B1E"]]]],
  ["su", "Soviet Union (USSR)", "União Soviética (URSS)", "ussr cccp sovietica soviet urss", [["F", "#CC0000"], ["S", 0.55, 0.36, 0.17, "#FFD700"], ["ARC", 0.55, 0.88, 0.26, Math.PI * 0.55, Math.PI * 2.05, 0.07, "#FFD700"], ["L", 0.32, 0.72, 0.82, 1.1, 0.06, "#FFD700"], ["L", 0.7, 0.66, 0.9, 0.82, 0.11, "#FFD700"]]],
  ["md", "Moldova", "Moldávia", "moldavia", [["V", ["#003DA5", "#FFD100", "#CC092F"]], ["E", 1.5, 1, 0.22, 0.3, "#8C6A2E"]]],
  ["lt", "Lithuania", "Lituânia", "lituania", [["H", ["#FDB913", "#006A44", "#C1272D"]]]],
  ["lv", "Latvia", "Letônia", "letonia", [["H", ["#9E3039", "w", "#9E3039"], [2, 1, 2]]]],
  ["ee", "Estonia", "Estônia", "estonia", [["H", ["#0072CE", "k", "w"]]]],
  ["mt", "Malta", "Malta", "maltesa", [["V", ["w", "#CF142B"]], ["R", 0.1, 0.1, 0.35, 0.35, "#B0B3B8"]]],
  ["cy", "Cyprus", "Chipre", "cipriota", [["F", "w"], ["E", 1.5, 0.85, 0.7, 0.28, "#D57800"], ["L", 0.95, 1.5, 2.05, 1.5, 0.07, "#4E5B31"], ["L", 1.1, 1.62, 1.9, 1.62, 0.07, "#4E5B31"]]],
  ["ad", "Andorra", "Andorra", "", [["V", ["#10069F", "#FEDD00", "#D50032"], [1, 1, 1]], ["R", 1.3, 0.8, 0.4, 0.4, "#C09A2E"]]],
  ["mc", "Monaco", "Mônaco", "monaco", [["H", ["#CE1126", "w"]]]],
  ["sm", "San Marino", "San Marino", "", [["H", ["w", "#5EB6E4"]], ["C", 1.5, 1, 0.2, "#8C6A2E"]]],
  ["va", "Vatican City", "Vaticano", "cidade do vaticano", [["V", ["#FFE000", "w"]], ["L", 2.0, 0.75, 2.5, 1.25, 0.08, "#B8860B"], ["L", 2.5, 0.75, 2.0, 1.25, 0.08, "#B8860B"]]],
  ["li", "Liechtenstein", "Liechtenstein", "", [["H", ["#002B7F", "#CE1126"]], ["C", 0.55, 0.5, 0.2, "#FFD83D"]]],
  ["ge", "Georgia", "Geórgia", "georgia", [["F", "w"], ["+", 1.5, 1, 0.34, "#FF0000"], ...[[0.75, 0.5], [2.25, 0.5], [0.75, 1.5], [2.25, 1.5]].map(([x, y]) => ["+", x, y, 0.1, "#FF0000", 0.34])]],
  ["am", "Armenia", "Armênia", "armenia", [["H", ["#D90012", "#0033A0", "#F2A800"]]]],
  ["az", "Azerbaijan", "Azerbaijão", "azerbaijao azeri", [["H", ["#00B5E2", "#EF3340", "#509E2F"]], ["M", 1.45, 1, 0.3, "w", "#EF3340"], ["S", 1.78, 1, 0.1, "w", 0, 8, 0.45]]],
  ["eu", "European Union", "União Europeia", "europe europa ue", euOps],
  // ---- Asia
  ["jp", "Japan", "Japão", "japonesa japao nippon", [["F", "w"], ["C", 1.5, 1, 0.6, "#BC002D"]]],
  ["jp-navy", "Japan Maritime Self-Defense Force ensign", "Pavilhão da Marinha do Japão", "rising sun sol nascente imperial navy marinha", [["F", "w"], ...[...Array(16).keys()].map((i) => { const a = i / 16 * Math.PI * 2 + 0.05; return ["P", [[1.1, 1], [1.1 + Math.cos(a - 0.098) * 4, 1 + Math.sin(a - 0.098) * 4], [1.1 + Math.cos(a + 0.098) * 4, 1 + Math.sin(a + 0.098) * 4]], "#BC002D"]; }), ["C", 1.1, 1, 0.42, "#BC002D"]]],
  ["cn", "China", "China", "chinesa", [["F", "#EE1C25"], ["S", 0.5, 0.5, 0.3, "#FFFF00"], ["S", 1.0, 0.2, 0.09, "#FFFF00", 0.3], ["S", 1.2, 0.4, 0.09, "#FFFF00", 0.6], ["S", 1.2, 0.68, 0.09, "#FFFF00", 0.1], ["S", 1.0, 0.88, 0.09, "#FFFF00", 0.4]]],
  ["tw", "Taiwan", "Taiwan", "formosa", [["F", "#FE0000"], ["R", 0, 0, 1.5, 1, "#000095"], ["S", 0.75, 0.5, 0.36, "w", 0, 12, 0.6], ["C", 0.75, 0.5, 0.2, "#000095"], ["C", 0.75, 0.5, 0.16, "w"]]],
  ["kr", "South Korea", "Coreia do Sul", "korea coreia", [["F", "w"], ["C", 1.5, 1, 0.5, "#CD2E3A"], ["K", 1.5, 1, 0.5, 0, Math.PI, 0.5, "#0047A0", "fill"],
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => ["L", 1.5 + sx * 0.96, 1 + sy * 0.55, 1.5 + sx * 1.1, 1 + sy * 0.75, 0.09, "k"])]],
  ["kp", "North Korea", "Coreia do Norte", "korea coreia dprk", [["F", "#024FA2"], ["R", 0, 0.28, 3, 1.44, "w"], ["R", 0, 0.38, 3, 1.24, "#ED1C27"], ["C", 1.0, 1, 0.42, "w"], ["S", 1.0, 1, 0.34, "#ED1C27"]]],
  ["in", "India", "Índia", "indiana", [["H", ["#FF9933", "w", "#138808"]], ["RING", 1.5, 1, 0.26, 0.04, "#000080"], ...[...Array(12).keys()].map((i) => { const a = i / 12 * Math.PI * 2; return ["L", 1.5, 1, 1.5 + Math.cos(a) * 0.26, 1 + Math.sin(a) * 0.26, 0.025, "#000080"]; })]],
  ["pk", "Pakistan", "Paquistão", "paquistao paquistanesa", [["F", "#01411C"], ["R", 0, 0, 0.75, 2, "w"], ["M", 1.9, 1, 0.5, "w", "#01411C"], ["S", 2.05, 0.72, 0.17, "w", 0.4]]],
  ["bd", "Bangladesh", "Bangladesh", "", [["F", "#006A4E"], ["C", 1.35, 1, 0.55, "#F42A41"]]],
  ["lk", "Sri Lanka", "Sri Lanka", "ceilao", [["F", "#8D153A"], ["R", 0.12, 0.12, 0.28, 1.76, "#EB7400"], ["R", 0.4, 0.12, 0.28, 1.76, "#00534E"], ["R", 0.85, 0.12, 2.03, 1.76, "#8D153A"], ["RING", 1.85, 1, 0.9, 0.03, "#FFBE29"], ["R", 1.4, 0.7, 0.9, 0.6, "#FFBE29"]]],
  ["np", "Nepal", "Nepal", "nepalesa", [["P", [[0.05, 0.02], [2.2, 0.95], [1.0, 0.95], [2.5, 1.98], [0.05, 1.98]], "#003893"], ["P", [[0.18, 0.2], [1.8, 0.9], [0.62, 0.9], [2.0, 1.85], [0.18, 1.85]], "#DC143C"], ["C", 0.58, 0.9, 0.14, "w"], ["C", 0.58, 1.45, 0.2, "w"]]],
  ["bt", "Bhutan", "Butão", "bhutan butao", [["F", "#FF8000"], tri([0, 2], [3, 2], [3, 0], "#FFD520"), ["L", 0, 2, 3, 0, 0.12, "w"]]],
  ["mv", "Maldives", "Maldivas", "", [["F", "#D21034"], ["R", 0.4, 0.4, 2.2, 1.2, "#007E3A"], ["M", 1.55, 1, 0.38, "w", "#007E3A", 0.14]]],
  ["th", "Thailand", "Tailândia", "tailandia tailandesa", [["H", ["#A51931", "#F4F5F8", "#2D2A4A", "#F4F5F8", "#A51931"], [1, 1, 2, 1, 1]]]],
  ["vn", "Vietnam", "Vietnã", "vietna vietnamita", [["F", "#DA251D"], ["S", 1.5, 1.05, 0.62, "#FFFF00"]]],
  ["la", "Laos", "Laos", "", [["H", ["#CE1126", "#002868", "#CE1126"], [1, 2, 1]], ["C", 1.5, 1, 0.38, "w"]]],
  ["kh", "Cambodia", "Camboja", "", [["H", ["#032EA1", "#E00025", "#032EA1"], [1, 2, 1]], ["R", 1.15, 0.78, 0.7, 0.3, "w"], ["P", [[1.25, 0.78], [1.5, 0.45], [1.75, 0.78]], "w"]]],
  ["mm", "Myanmar", "Mianmar", "birmania myanmar burma", [["H", ["#FECB00", "#34B233", "#EA2839"]], ["S", 1.5, 1.06, 0.7, "w"]]],
  ["my", "Malaysia", "Malásia", "malaia", malaysiaOps],
  ["sg", "Singapore", "Singapura", "", [["H", ["#EF3340", "w"]], ["C", 0.55, 0.5, 0.3, "w"], ["C", 0.66, 0.5, 0.26, "#EF3340"], ...[[0.9, 0.3], [1.1, 0.46], [1.03, 0.7], [0.77, 0.7], [0.7, 0.46]].map(([x, y]) => ["S", x, y, 0.07, "w"])]],
  ["id", "Indonesia", "Indonésia", "indonesia", [["H", ["#E70011", "w"]]]],
  ["ph", "Philippines", "Filipinas", "filipina", [["H", ["#0038A8", "#CE1126"]], tri([0, 0], [0, 2], [1.7, 1], "w"), ["C", 0.6, 1, 0.23, "#FCD116"], ["S", 0.14, 0.2, 0.1, "#FCD116"], ["S", 0.14, 1.8, 0.1, "#FCD116"], ["S", 1.5, 1, 0.1, "#FCD116"]]],
  ["bn", "Brunei", "Brunei", "", [["F", "#F7E017"], ["P", [[0, 0.1], [0, 0.65], [3, 1.5], [3, 0.95]], "w"], ["P", [[0, 0.7], [0, 1.2], [3, 2.0], [3, 1.45]], "k"], ["C", 1.5, 1, 0.34, "#CF1126"]]],
  ["mn", "Mongolia", "Mongólia", "mongolia", [["V", ["#C4272F", "#015197", "#C4272F"]], ["C", 0.5, 0.65, 0.12, "#F9CF02"], ["R", 0.4, 0.8, 0.2, 0.55, "#F9CF02"]]],
  ["kz", "Kazakhstan", "Cazaquistão", "cazaquistao", [["F", "#00AFCA"], ["C", 1.5, 0.85, 0.34, "#FEC50C"], ["E", 1.5, 1.5, 0.55, 0.12, "#FEC50C"]]],
  ["uz", "Uzbekistan", "Uzbequistão", "uzbequistao", [["H", ["#1EB53A", "w", "#0099B5"]], ["R", 0, 0, 3, 0.64, "#0099B5"], ["R", 0, 0.64, 3, 0.05, "#CE1126"], ["R", 0, 0.69, 3, 0.62, "w"], ["R", 0, 1.31, 3, 0.05, "#CE1126"], ["R", 0, 1.36, 3, 0.64, "#1EB53A"], ["M", 0.5, 0.32, 0.2, "w", "#0099B5"]]],
  ["kg", "Kyrgyzstan", "Quirguistão", "quirguistao", [["F", "#E8112D"], ["C", 1.5, 1, 0.5, "#FFEF00"], ["C", 1.5, 1, 0.3, "#E8112D"]]],
  ["tj", "Tajikistan", "Tajiquistão", "tajiquistao", [["H", ["#CC0000", "w", "#006600"], [2, 3, 2]], ["C", 1.5, 1, 0.2, "#F8C300"]]],
  ["tm", "Turkmenistan", "Turcomenistão", "turcomenistao", [["F", "#00843D"], ["R", 0.35, 0, 0.45, 2, "#D22630"], ["M", 1.2, 0.5, 0.25, "w", "#00843D"]]],
  ["af", "Afghanistan", "Afeganistão", "afeganistao", [["V", ["k", "#D32011", "#007A36"]], ["C", 1.5, 1, 0.3, "w"]]],
  ["ir", "Iran", "Irã", "ira persia", [["H", ["#239F40", "w", "#DA0000"]], ["RING", 1.5, 1, 0.2, 0.06, "#DA0000"]]],
  ["iq", "Iraq", "Iraque", "", [["H", ["#CE1126", "w", "k"]], ["R", 1.0, 0.8, 1.0, 0.4, "#007A3D"]]],
  ["sy", "Syria", "Síria", "siria", [["H", ["#CE1126", "w", "k"]], ["S", 0.9, 1, 0.17, "#007A3D"], ["S", 2.1, 1, 0.17, "#007A3D"]]],
  ["lb", "Lebanon", "Líbano", "libano", [["H", ["#ED1C24", "w", "#ED1C24"], [1, 2, 1]], tri([1.5, 0.45], [1.15, 1.35], [1.85, 1.35], "#00A651"), ["R", 1.46, 1.3, 0.08, 0.2, "#7B4B2A"]]],
  ["jo", "Jordan", "Jordânia", "jordania", [["H", ["k", "w", "#007A3D"]], tnorth("#CE1126"), ["S", 0.5, 1, 0.16, "w", 0, 7, 0.45]]],
  ["il", "Israel", "Israel", "israelense", [["F", "w"], ["R", 0, 0.18, 3, 0.3, "#0038B8"], ["R", 0, 1.52, 3, 0.3, "#0038B8"], tri([1.5, 0.48], [1.12, 1.15], [1.88, 1.15], "#0038B8"), tri([1.5, 1.52], [1.12, 0.85], [1.88, 0.85], "#0038B8")]],
  ["ps", "Palestine", "Palestina", "", [["H", ["k", "w", "#009736"]], tnorth("#EE2A35")]],
  ["sa", "Saudi Arabia", "Arábia Saudita", "arabia saudita saudi", [["F", "#006C35"], ["L", 0.85, 1.5, 2.15, 1.5, 0.07, "w"], ["R", 0.9, 0.58, 1.2, 0.2, "w"], ["R", 1.05, 0.9, 0.9, 0.12, "w"]]],
  ["ae", "United Arab Emirates", "Emirados Árabes Unidos", "emirados uae dubai", [["H", ["#00732F", "w", "k"]], ["R", 0, 0, 0.75, 2, "#FF0000"]]],
  ["qa", "Qatar", "Catar", "qatar", [["F", "#8A1538"], ["P", [[0, 0], [0.9, 0], [1.1, 0.12], [0.9, 0.24], [1.1, 0.36], [0.9, 0.48], [1.1, 0.6], [0.9, 0.72], [1.1, 0.84], [0.9, 0.96], [1.1, 1.08], [0.9, 1.2], [1.1, 1.32], [0.9, 1.44], [1.1, 1.56], [0.9, 1.68], [1.1, 1.8], [0.9, 2], [0, 2]], "w"]]],
  ["kw", "Kuwait", "Kuwait", "", [["H", ["#007A3D", "w", "#CE1126"]], ["P", [[0, 0], [0.9, 0.62], [0.9, 1.38], [0, 2]], "k"]]],
  ["bh", "Bahrain", "Bahrein", "bahrain", [["F", "#CE1126"], ["P", [[0, 0], [0.9, 0], [1.2, 0.2], [0.9, 0.4], [1.2, 0.6], [0.9, 0.8], [1.2, 1.0], [0.9, 1.2], [1.2, 1.4], [0.9, 1.6], [1.2, 1.8], [0.9, 2], [0, 2]], "w"]]],
  ["om", "Oman", "Omã", "oma", [["H", ["w", "#DB161B", "#008000"]], ["R", 0, 0, 0.8, 2, "#DB161B"]]],
  ["ye", "Yemen", "Iêmen", "iemen", [["H", ["#CE1126", "w", "k"]]]],
  ["tr", "Turkey", "Turquia", "turca türkiye turkiye", [["F", "#E30A17"], ["M", 1.15, 1, 0.5, "w", "#E30A17", 0.1], ["S", 1.62, 1, 0.19, "w", 0]]],
  // ---- Africa
  ["eg", "Egypt", "Egito", "egipcia", [["H", ["#CE1126", "w", "k"]], ["R", 1.38, 0.76, 0.24, 0.5, "#C09300"]]],
  ["za", "South Africa", "África do Sul", "africa do sul sul-africana", [["H", ["#DE3831", "#002395"]], ["L", -0.1, -0.1, 1.1, 1, 0.62, "w"], ["L", -0.1, 2.1, 1.1, 1, 0.62, "w"], ["L", 1.0, 1, 3.1, 1, 0.62, "w"], ["L", -0.1, -0.1, 1.1, 1, 0.4, "#007A4D"], ["L", -0.1, 2.1, 1.1, 1, 0.4, "#007A4D"], ["L", 1.0, 1, 3.1, 1, 0.4, "#007A4D"], tri([0, 0.12], [0, 1.88], [1.1, 1], "#FFB612"), tri([0, 0.32], [0, 1.68], [0.88, 1], "k")]],
  ["ng", "Nigeria", "Nigéria", "nigeriana", [["V", ["#008751", "w", "#008751"]]]],
  ["gh", "Ghana", "Gana", "ghana", [["H", ["#CE1126", "#FCD116", "#006B3F"]], ["S", 1.5, 1.02, 0.36, "k"]]],
  ["ke", "Kenya", "Quênia", "kenia", [["H", ["k", "#BB0000", "#006600"], [1, 1, 1]], ["R", 0, 0.58, 3, 0.07, "w"], ["R", 0, 1.35, 3, 0.07, "w"], ["E", 1.5, 1, 0.22, 0.52, "#BB0000"], ["L", 1.5, 0.5, 1.5, 1.5, 0.05, "w"]]],
  ["et", "Ethiopia", "Etiópia", "etiopia", [["H", ["#078930", "#FCDD09", "#DA121A"]], ["C", 1.5, 1, 0.4, "#0F47AF"], ["S", 1.5, 1, 0.3, "#FCDD09"]]],
  ["tz", "Tanzania", "Tanzânia", "tanzania", [["F", "#1EB53A"], tri([0, 2], [3, 0], [3, 2], "#00A3DD"), ["L", -0.1, 2.1, 3.1, -0.1, 0.62, "#FCD116"], ["L", -0.1, 2.1, 3.1, -0.1, 0.4, "k"]]],
  ["ug", "Uganda", "Uganda", "", [["H", ["k", "#FCDC04", "#D90000", "k", "#FCDC04", "#D90000"]], ["C", 1.5, 1, 0.34, "w"], ["C", 1.5, 1, 0.16, "#7B7B7B"]]],
  ["dz", "Algeria", "Argélia", "argelia argelina", [["V", ["#006233", "w"]], ["M", 1.5, 1, 0.45, "#D21034", "w", 0.12], ["S", 1.58, 1, 0.16, "#D21034"]]],
  ["ma", "Morocco", "Marrocos", "marroquina", [["F", "#C1272D"], ["S", 1.5, 1.05, 0.5, "#006233", 0, 5, 0.4], ["S", 1.5, 1.05, 0.34, "#C1272D", 0, 5, 0.4]]],
  ["tn", "Tunisia", "Tunísia", "tunisia", [["F", "#E70013"], ["C", 1.5, 1, 0.5, "w"], ["M", 1.5, 1, 0.34, "#E70013", "w", 0.1], ["S", 1.55, 1, 0.14, "#E70013"]]],
  ["ly", "Libya", "Líbia", "libia", [["H", ["#E70013", "k", "#239E46"], [1, 2, 1]], ["M", 1.45, 1, 0.3, "w", "k"], ["S", 1.7, 1, 0.1, "w"]]],
  ["sn", "Senegal", "Senegal", "", [["V", ["#00853F", "#FDEF42", "#E31B23"]], ["S", 1.5, 1.05, 0.28, "#00853F"]]],
  ["ci", "Ivory Coast", "Costa do Marfim", "cote d ivoire", [["V", ["#F77F00", "w", "#009E60"]]]],
  ["cm", "Cameroon", "Camarões", "camaroes", [["V", ["#007A5E", "#CE1126", "#FCD116"]], ["S", 1.5, 1.05, 0.28, "#FCD116"]]],
  ["ml", "Mali", "Mali", "", [["V", ["#14B53A", "#FCD116", "#CE1126"]]]],
  ["gn", "Guinea", "Guiné", "guine", [["V", ["#CE1126", "#FCD116", "#009460"]]]],
  ["bf", "Burkina Faso", "Burkina Faso", "", [["H", ["#EF2B2D", "#009E49"]], ["S", 1.5, 1.05, 0.4, "#EFC31B"]]],
  ["ne", "Niger", "Níger", "niger", [["H", ["#E05206", "w", "#0DB02B"]], ["C", 1.5, 1, 0.22, "#E05206"]]],
  ["td", "Chad", "Chade", "tchad", [["V", ["#002664", "#FECB00", "#C60C30"]]]],
  ["sd", "Sudan", "Sudão", "sudao", [["H", ["#D21034", "w", "k"]], tnorth("#007229")]],
  ["ss", "South Sudan", "Sudão do Sul", "sudao do sul", [["H", ["k", "w", "#DA121A"]], ["R", 0, 0.62, 3, 0.76, "#DA121A"], ["R", 0, 0, 3, 0.58, "k"], ["R", 0, 0.58, 3, 0.04, "w"], ["R", 0, 0.62, 3, 0.76, "#DA121A"], ["R", 0, 1.38, 3, 0.04, "w"], ["R", 0, 1.42, 3, 0.58, "#078930"], tnorth("#0F47AF"), ["S", 0.4, 1, 0.2, "#FCDD09"]]],
  ["ao", "Angola", "Angola", "", [["H", ["#CC092F", "k"]], ["C", 1.5, 1, 0.34, "#FFCB00"], ["S", 1.5, 1, 0.16, "k"]]],
  ["mz", "Mozambique", "Moçambique", "mocambique", [["H", ["#007168", "k", "#FCE100"], [3, 1.2, 3]], ["R", 0, 0.62, 3, 0.04, "w"], ["R", 0, 1.34, 3, 0.04, "w"], tnorth("#D21034"), ["S", 0.42, 1, 0.26, "#FCE100"]]],
  ["zw", "Zimbabwe", "Zimbábue", "zimbabue", [["H", ["#319B2B", "#FFD200", "#DE2010", "k", "#DE2010", "#FFD200", "#319B2B"]], tri([0, 0], [0, 2], [1.2, 1], "w"), tri([0, 0.1], [0, 1.9], [1.05, 1], "k"), ["S", 0.4, 1, 0.22, "#DE2010"]]],
  ["zm", "Zambia", "Zâmbia", "zambia", [["F", "#198A00"], ["R", 2.0, 0.8, 0.3, 1.2, "#DE2010"], ["R", 2.3, 0.8, 0.3, 1.2, "k"], ["R", 2.6, 0.8, 0.4, 1.2, "#EF7D00"]]],
  ["bw", "Botswana", "Botsuana", "botswana", [["H", ["#75AADB", "w", "k", "w", "#75AADB"], [3, 0.3, 1.2, 0.3, 3]]]],
  ["na", "Namibia", "Namíbia", "namibia", [["F", "#009543"], tri([0, 2], [3, 0], [0, 0], "#003580"), tri([0, 2], [3, 0], [3, 2], "#009543"), ["L", -0.1, 2.1, 3.1, -0.1, 0.6, "#D21034"], ["L", -0.1, 2.1, 3.1, -0.1, 0.45, "#D21034"], ["C", 0.5, 0.5, 0.22, "#FFCE00"]]],
  ["mg", "Madagascar", "Madagascar", "", [["F", "#FC3D32"], ["R", 0, 0, 1.0, 2, "w"], ["R", 1.0, 1.0, 2.0, 1.0, "#007E3A"]]],
  ["cd", "DR Congo", "RD Congo", "congo democratic republic republica democratica", [["F", "#007FFF"], ["L", -0.1, 2.1, 3.1, -0.1, 0.55, "#F7D618"], ["L", -0.1, 2.1, 3.1, -0.1, 0.4, "#CE1021"], ["S", 0.4, 0.4, 0.28, "#F7D618"]]],
  ["cg", "Republic of the Congo", "Congo", "congo brazzaville", [["F", "#FBDE4A"], tri([0, 2], [2, 2], [0, 0], "#009543"), tri([3, 0], [1, 0], [3, 2], "#DC241F")]],
  ["ga", "Gabon", "Gabão", "gabao", [["H", ["#009E60", "#FCD116", "#3A75C4"]]]],
  ["rw", "Rwanda", "Ruanda", "", [["H", ["#00A1DE", "#FAD201", "#20603D"], [2, 1, 1]], ["S", 2.5, 0.5, 0.3, "#E5BE01", 0, 24, 0.7]]],
  ["so", "Somalia", "Somália", "somalia", [["F", "#4189DD"], ["S", 1.5, 1.02, 0.5, "w"]]],
  ["cv", "Cape Verde", "Cabo Verde", "", [["H", ["#003893", "w", "#CF2027", "w", "#003893"], [4, 0.4, 0.4, 0.4, 3.2]], ...dots(1.25, 1.0, 0.5, 10, 0.07, "#F7D116")]],
  ["mu", "Mauritius", "Maurício", "mauricio", [["H", ["#EA2839", "#1A206D", "#FFD500", "#00A551"]]]],
  ["sc", "Seychelles", "Seicheles", "", [["F", "#003F87"], tri([0, 2], [0, 0], [1.1, 0], "#FCD856"), tri([0, 2], [1.1, 0], [3, 0], "#D62828"), tri([0, 2], [3, 0], [3, 0.8], "w"), tri([0, 2], [3, 0.8], [3, 1.4], "#D62828"), tri([0, 2], [3, 1.4], [3, 2], "#007A3D")]],
  ["ls", "Lesotho", "Lesoto", "", [["H", ["#00209F", "w", "#009543"], [3, 4, 3]], ["R", 1.4, 0.75, 0.2, 0.5, "k"]]],
  ["sz", "Eswatini", "Essuatíni", "suazilandia swaziland", [["H", ["#3E5EB9", "#FFD900", "#B10C0C", "#FFD900", "#3E5EB9"], [1, 0.3, 3, 0.3, 1]], ["E", 1.5, 1, 0.6, 0.3, "w"]]],
  ["gm", "Gambia", "Gâmbia", "gambia", [["H", ["#CE1126", "w", "#0C1C8C", "w", "#3A7728"], [3, 0.4, 2, 0.4, 3]]]],
  ["mr", "Mauritania", "Mauritânia", "mauritania", [["F", "#006233"], ["R", 0, 0, 3, 0.28, "#D01C1F"], ["R", 0, 1.72, 3, 0.28, "#D01C1F"], ["M", 1.5, 0.95, 0.5, "#FFC400", "#006233", 0.12]]],
  ["er", "Eritrea", "Eritreia", "", [["H", ["#12AD2B", "#4189DD"]], ["P", [[0, 0], [3, 1], [0, 2]], "#EA0437"], ["RING", 0.5, 1, 0.3, 0.04, "#FFC726"]]],
  // ---- Oceania
  ["au", "Australia", "Austrália", "australiana", [["F", "#00008B"], ["UJ", 0, 0, 1.5, 1], ["S", 0.75, 1.55, 0.3, "w", 0, 7, 0.45], ["S", 2.25, 0.35, 0.16, "w", 0, 7, 0.45], ["S", 2.6, 0.8, 0.16, "w", 0, 7, 0.45], ["S", 2.05, 1.0, 0.16, "w", 0, 7, 0.45], ["S", 2.4, 1.6, 0.18, "w", 0, 7, 0.45], ["S", 2.5, 1.14, 0.08, "w"]]],
  ["nz", "New Zealand", "Nova Zelândia", "nova zelandia", [["F", "#00247D"], ["UJ", 0, 0, 1.5, 1], ["S", 2.25, 0.5, 0.2, "#CC142B"], ["S", 2.6, 0.95, 0.2, "#CC142B"], ["S", 2.0, 1.15, 0.2, "#CC142B"], ["S", 2.3, 1.65, 0.24, "#CC142B"], ...[[2.25, 0.5], [2.6, 0.95], [2.0, 1.15], [2.3, 1.65]].map(([x, y]) => ["S", x, y, 0.1, "w"])]],
  ["fj", "Fiji", "Fiji", "fiji", [["F", "#68BFE5"], ["UJ", 0, 0, 1.5, 1], ["R", 2.0, 0.5, 0.8, 1.0, "#CE1126"]]],
  ["pg", "Papua New Guinea", "Papua-Nova Guiné", "papua", [["F", "k"], tri([0, 0], [3, 0], [3, 2], "#CE1126"), ["S", 0.6, 1.5, 0.17, "w"], ["S", 0.45, 1.1, 0.1, "w"], ["S", 0.78, 1.15, 0.1, "w"], ["S", 0.6, 1.85, 0.1, "w"], ["S", 0.35, 1.55, 0.1, "w"]]],
  ["ws", "Samoa", "Samoa", "", [["F", "#CE1126"], ["R", 0, 0, 1.5, 1.1, "#002B7F"], ["S", 0.5, 0.55, 0.14, "w"], ["S", 0.9, 0.3, 0.12, "w"], ["S", 0.9, 0.85, 0.12, "w"], ["S", 1.2, 0.55, 0.12, "w"]]],
  ["to", "Tonga", "Tonga", "", [["F", "#C10000"], ["R", 0, 0, 1.2, 1.0, "w"], ["+", 0.6, 0.5, 0.24, "#C10000", 0.9]]],
  // ---- misc
  ["un", "United Nations", "Organização das Nações Unidas", "onu nacoes unidas", [["F", "#5B92E5"], ["C", 1.5, 1, 0.5, "w"], ["RING", 1.5, 1, 0.56, 0.05, "w"], ["RING", 1.5, 1, 0.3, 0.03, "#5B92E5"], ["L", 1.5, 0.5, 1.5, 1.5, 0.03, "#5B92E5"], ["L", 1.0, 1, 2.0, 1, 0.03, "#5B92E5"]]]
];

// ------------------------------------------------------------------ public tables ----------------------------------------------------------------------
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export const FLAGS = RAW.map(([code, en, pt, words, spec]) => ({ code, name: en, pt, spec, hay: norm(`${code} ${en} ${pt} ${words}`), nname: norm(en), npt: norm(pt) }));
export const FLAG_BY_CODE = Object.fromEntries(FLAGS.map((f) => [f.code, f]));
export const isFlagCode = (c) => typeof c === "string" && Object.prototype.hasOwnProperty.call(FLAG_BY_CODE, c);
export const NATION_FLAG = { usa: "us", germany: "de", ussr: "su", britain: "gb-ens", japan: "jp-navy", china: "cn" };
export const BOT_FLAG_POOL = ["us", "gb", "de", "fr", "it", "jp", "ru", "br", "ca", "au", "es", "nl", "pl", "se", "no", "tr", "in", "kr", "ar", "mx", "pt", "gr", "ua", "cl", "za", "ch", "fi", "dk"];

/** Search by name (English or Portuguese), alias or code. Empty query → everything (alphabetical). Accent / case insensitive, every word must match. */
export function searchFlags(query) {
  const q = norm(query).trim();
  const alpha = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (!q) return FLAGS.slice().sort(alpha);
  const toks = q.split(/\s+/).filter(Boolean), out = [];
  for (const f of FLAGS) {
    let s = 0, ok = true;
    for (const t of toks) {
      if (f.code === t || f.nname === t || f.npt === t) s += -4;
      else if (f.nname.startsWith(t) || f.npt.startsWith(t)) s += -2;
      else if ((" " + f.hay + " ").includes(" " + t + " ")) s += -2.5;
      else if ((" " + f.hay).includes(" " + t)) s += -1;
      else if (f.hay.includes(t)) s += 1;
      else { ok = false; break; }
    }
    if (ok) out.push({ f, s });
  }
  out.sort((a, b) => a.s - b.s || alpha(a.f, b.f));
  return out.map((o) => o.f);
}

// ------------------------------------------------------------------ drawing -----------------------------------------------------------------------------
function starPath(g, x, y, r, rot, n, inner) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const rr = i % 2 ? r * inner : r, a = rot - Math.PI / 2 + i * Math.PI / n; const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
  g.closePath();
}
function bands(g, cols, weights, vertical) {
  const n = cols.length, w = weights || cols.map(() => 1), tot = w.reduce((a, b) => a + b, 0), L = vertical ? 3 : 2, T = vertical ? 2 : 3;
  let p = 0;
  for (let i = 0; i < n; i++) {
    const len = w[i] / tot * L; g.fillStyle = col(cols[i]);
    if (vertical) g.fillRect(p - 0.002, 0, len + 0.004, T); else g.fillRect(0, p - 0.002, T, len + 0.004);
    p += len;
  }
}
function unionJack(g, x, y, w, h) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.scale(w / 60, h / 30);
  g.fillStyle = "#012169"; g.fillRect(0, 0, 60, 30);
  g.strokeStyle = "#FFFFFF"; g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(60, 30); g.moveTo(60, 0); g.lineTo(0, 30); g.stroke();
  g.strokeStyle = "#C8102E"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(60, 30); g.moveTo(60, 0); g.lineTo(0, 30); g.stroke();
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 10, 60, 10); g.fillRect(25, 0, 10, 30);
  g.fillStyle = "#C8102E"; g.fillRect(0, 12, 60, 6); g.fillRect(27, 0, 6, 30);
  g.restore();
}
function runOp(g, op) {
  switch (op[0]) {
    case "F": g.fillStyle = col(op[1]); g.fillRect(0, 0, 3, 2); break;
    case "H": bands(g, op[1], op[2], false); break;
    case "V": bands(g, op[1], op[2], true); break;
    case "R": g.fillStyle = col(op[5]); g.fillRect(op[1], op[2], op[3], op[4]); break;
    case "C": g.fillStyle = col(op[4]); g.beginPath(); g.arc(op[1], op[2], op[3], 0, Math.PI * 2); g.fill(); break;
    case "E": g.fillStyle = col(op[5]); g.beginPath(); g.ellipse(op[1], op[2], op[3], op[4], 0, 0, Math.PI * 2); g.fill(); break;
    case "RING": g.strokeStyle = col(op[5]); g.lineWidth = op[4]; g.beginPath(); g.arc(op[1], op[2], Math.max(0.001, op[3]), 0, Math.PI * 2); g.stroke(); break;
    case "S": g.fillStyle = col(op[4]); starPath(g, op[1], op[2], op[3], op[5] || 0, op[6] || 5, op[7] || 0.382); g.fill(); break;
    case "P": g.fillStyle = col(op[2]); g.beginPath(); op[1].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); break;
    case "M": g.fillStyle = col(op[4]); g.beginPath(); g.arc(op[1], op[2], op[3], 0, Math.PI * 2); g.fill(); g.fillStyle = col(op[5]); g.beginPath(); g.arc(op[1] + (op[6] === undefined ? 0.17 : op[6]) * op[3] / 0.5, op[2], op[3] * 0.82, 0, Math.PI * 2); g.fill(); break;
    case "L": g.strokeStyle = col(op[6]); g.lineWidth = op[5]; g.beginPath(); g.moveTo(op[1], op[2]); g.lineTo(op[3], op[4]); g.stroke(); break;
    case "D": g.fillStyle = col(op[5]); g.beginPath(); g.moveTo(op[1] + op[3] / 2, op[2]); g.lineTo(op[1] + op[3], op[2] + op[4] / 2); g.lineTo(op[1] + op[3] / 2, op[2] + op[4]); g.lineTo(op[1], op[2] + op[4] / 2); g.closePath(); g.fill(); break;
    case "+": { g.fillStyle = col(op[4]); const th = op[3]; if (op[5]) { g.fillRect(op[1] - op[5] / 2, op[2] - th / 2, op[5], th); g.fillRect(op[1] - th / 2, op[2] - op[5] / 2, th, op[5]); } else { g.fillRect(0, op[2] - th / 2, 3, th); g.fillRect(op[1] - th / 2, 0, th, 2); } break; }
    case "X": g.strokeStyle = col(op[1]); g.lineWidth = op[2]; g.beginPath(); g.moveTo(-0.1, -0.07); g.lineTo(3.1, 2.07); g.moveTo(3.1, -0.07); g.lineTo(-0.1, 2.07); g.stroke(); break;
    case "ARC": g.strokeStyle = col(op[7]); g.lineWidth = op[6]; g.beginPath(); g.arc(op[1], op[2], op[3], op[4], op[5], false); g.stroke(); break;
    case "K": { g.fillStyle = col(op[7]); g.beginPath(); g.arc(op[1], op[2], op[3], op[4], op[5], false); g.closePath(); g.fill(); break; }
    case "UJ": unionJack(g, op[1], op[2], op[3], op[4]); break;
    case "BANDA": {                                                        // Brazil: the white "ORDEM E PROGRESSO" band across the blue disc
      g.save(); g.beginPath(); g.arc(1.5, 1, 0.55, 0, Math.PI * 2); g.clip(); g.translate(1.5, 1); g.rotate(-0.3);
      g.strokeStyle = "#FFFFFF"; g.lineWidth = 0.15; g.beginPath(); g.arc(0, 0.95, 1.1, Math.PI * 1.17, Math.PI * 1.83); g.stroke(); g.restore(); break;
    }
    default: break;
  }
}

/** Draw flag `code` filling a w x h canvas context (any aspect; the design is 3:2). Unknown code → grey placeholder. */
export function drawFlag(g, w, h, code) {
  const f = FLAG_BY_CODE[code];
  g.save();
  g.clearRect(0, 0, w, h);
  g.scale(w / 3, h / 2);
  if (!f) { g.fillStyle = "#475569"; g.fillRect(0, 0, 3, 2); g.restore(); return false; }
  const spec = typeof f.spec === "function" ? f.spec() : f.spec;
  for (const op of spec) { try { if (op && op.length) runOp(g, op); } catch (e) { /* a broken op must never take the whole flag down */ } }
  g.restore();
  return true;
}
export const FLAG_OPS = new Set(["F", "H", "V", "R", "C", "E", "RING", "S", "P", "M", "L", "D", "+", "X", "K", "ARC", "UJ", "BANDA"]);
