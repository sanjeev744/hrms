const fs = require("fs");
const path = require("path");

const pdfPath = path.join(__dirname, "sample-pdf", "employee-certificate.pdf");
const outDir = path.join(__dirname, "sample-pdf");
const buf = fs.readFileSync(pdfPath);

let count = 0;
const start = Buffer.from([0xff, 0xd8, 0xff]);
const endMarker = Buffer.from([0xff, 0xd9]);
let idx = 0;

while ((idx = buf.indexOf(start, idx)) !== -1) {
  const end = buf.indexOf(endMarker, idx + 3);
  if (end === -1) break;
  const jpeg = buf.slice(idx, end + 2);
  if (jpeg.length > 2000) {
    count += 1;
    const out = path.join(outDir, `extracted-${count}.jpg`);
    fs.writeFileSync(out, jpeg);
    console.log("wrote", out, jpeg.length);
  }
  idx = end + 2;
}

// Also extract text-ish from streams for address clues
const text = buf.toString("latin1");
const matches = text.match(/Plot[^\n\r]{10,120}|E-MAIL[^\n\r]{5,80}|EMPLOYEE[^\n\r]{0,40}/gi) || [];
console.log("text clues:", matches.slice(0, 20));
console.log("total images", count);
