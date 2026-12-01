import ExcelJS from "exceljs";
import fs from "fs";

const path = process.argv[2] || "E:/ekrocx/Downloads/attendance-matrix-2026-11.xlsx";
if (!fs.existsSync(path)) {
  console.error("File not found:", path);
  process.exit(1);
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path);

for (const ws of wb.worksheets) {
  console.log("SHEET:", ws.name, "rows=", ws.rowCount, "cols=", ws.columnCount);
  const maxR = Math.min(ws.rowCount || 0, 12);
  const maxC = Math.min(ws.columnCount || 0, 50);

  function cellText(cell) {
    let v = cell.value;
    if (v == null) return "";
    if (typeof v === "object") {
      if ("richText" in v) return v.richText.map((t) => t.text).join("");
      if ("text" in v) return String(v.text);
      if ("result" in v) return String(v.result ?? "");
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      return JSON.stringify(v);
    }
    return String(v);
  }

  for (let r = 1; r <= maxR; r++) {
    const row = ws.getRow(r);
    const vals = [];
    for (let c = 1; c <= maxC; c++) {
      const t = cellText(row.getCell(c));
      if (t !== "") vals.push(`${c}:${t.slice(0, 48)}`);
    }
    console.log(`R${r}`, vals.join(" | "));
  }

  console.log("--- header fills ---");
  const h = ws.getRow(1);
  for (let c = 1; c <= Math.min(20, maxC); c++) {
    const cell = h.getCell(c);
    const fill = cell.fill?.fgColor?.argb || cell.fill?.fgColor?.theme || "";
    console.log(`H${c}`, cellText(cell), "fill=", fill, "font=", cell.font?.color?.argb || "");
  }

  if ((ws.rowCount || 0) > 1) {
    console.log("--- row2 fills ---");
    const d = ws.getRow(2);
    for (let c = 1; c <= Math.min(25, maxC); c++) {
      const cell = d.getCell(c);
      const fill = cell.fill?.fgColor?.argb || "";
      const t = cellText(cell);
      if (t || fill) console.log(`D${c}`, t, "fill=", fill);
    }
  }

  console.log("--- last 12 headers ---");
  for (let c = Math.max(1, (ws.columnCount || 1) - 11); c <= (ws.columnCount || 1); c++) {
    console.log(`H${c}`, cellText(h.getCell(c)));
  }

  // Collect unique status codes from data area
  const codes = new Map();
  for (let r = 2; r <= Math.min(ws.rowCount || 0, 50); r++) {
    const row = ws.getRow(r);
    for (let c = 3; c <= Math.min((ws.columnCount || 1) - 7, 40); c++) {
      const t = cellText(row.getCell(c)).trim();
      if (!t) continue;
      const fill = row.getCell(c).fill?.fgColor?.argb || "";
      if (!codes.has(t)) codes.set(t, fill);
    }
  }
  console.log("--- unique day codes ---");
  for (const [k, v] of codes) console.log(k, v);

  console.log("views", JSON.stringify(ws.views));
  console.log("autoFilter", JSON.stringify(ws.autoFilter));
}
