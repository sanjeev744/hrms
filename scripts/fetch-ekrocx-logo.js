const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");

function get(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    lib
      .get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          get(res.headers.location).then(resolve).catch(reject);
          return;
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
        );
      })
      .on("error", reject);
  });
}

(async () => {
  const htmlRes = await get("https://ekrocx.com/");
  const html = htmlRes.body.toString("utf8");
  const urls = [
    ...html.matchAll(/(?:src|href)=["']([^"']+\.(?:png|svg|jpg|jpeg|webp|ico))["']/gi),
  ].map((m) => m[1]);
  const abs = urls.map((u) => {
    if (u.startsWith("http")) return u;
    if (u.startsWith("//")) return "https:" + u;
    if (u.startsWith("/")) return "https://ekrocx.com" + u;
    return "https://ekrocx.com/" + u;
  });
  const preferred = abs.filter((u) => /logo|brand|header|ekrocx/i.test(u));
  console.log("candidates:", preferred.length ? preferred : abs.slice(0, 15));

  const tryUrls = [
    ...preferred,
    "https://ekrocx.com/logo.png",
    "https://ekrocx.com/logo.svg",
    "https://ekrocx.com/images/logo.png",
    "https://ekrocx.com/assets/logo.png",
    "https://ekrocx.com/wp-content/uploads/logo.png",
    "https://ekrocx.com/favicon.ico",
    "https://ekrocx.com/thumbnail.png",
    ...abs.slice(0, 20),
  ];

  const outDirPublic = path.join(process.cwd(), "public", "letterhead");
  const outDirUploads = path.join(process.cwd(), "uploads", "letterhead");
  fs.mkdirSync(outDirPublic, { recursive: true });
  fs.mkdirSync(outDirUploads, { recursive: true });

  for (const url of [...new Set(tryUrls)]) {
    try {
      const res = await get(url);
      const type = (res.headers["content-type"] || "").toLowerCase();
      if (res.status !== 200 || res.body.length < 500) continue;
      if (!/image|svg|octet-stream|png|jpeg|jpg|webp/i.test(type) && !/\.(png|jpe?g|svg|webp|ico)$/i.test(url)) {
        continue;
      }
      let ext = ".png";
      if (/svg/i.test(type) || url.endsWith(".svg")) ext = ".svg";
      else if (/jpeg|jpg/i.test(type) || /\.jpe?g$/i.test(url)) ext = ".jpeg";
      else if (/webp/i.test(type) || url.endsWith(".webp")) ext = ".webp";
      else if (/png/i.test(type) || url.endsWith(".png")) ext = ".png";

      // Prefer raster for jsPDF
      if (ext === ".svg" || ext === ".ico") {
        console.log("skip non-raster", url, type, res.body.length);
        continue;
      }

      const fileName = `ekrocx-logo${ext}`;
      fs.writeFileSync(path.join(outDirPublic, fileName), res.body);
      fs.writeFileSync(path.join(outDirUploads, fileName), res.body);
      // Also set as primary logo.jpeg/png
      const primary = ext === ".png" ? "logo.png" : "logo.jpeg";
      fs.writeFileSync(path.join(outDirPublic, primary), res.body);
      fs.writeFileSync(path.join(outDirUploads, primary), res.body);
      // Keep logo.jpeg alias for PDF loader
      if (ext === ".png") {
        fs.writeFileSync(path.join(outDirPublic, "logo.png"), res.body);
        fs.writeFileSync(path.join(outDirUploads, "logo.png"), res.body);
      }
      console.log("saved", url, "->", fileName, res.body.length, type);
      return;
    } catch (e) {
      console.log("fail", url, e.message);
    }
  }
  console.log("No logo downloaded");
})();
