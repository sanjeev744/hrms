const fs = require("fs");
const path = require("path");
const https = require("https");

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          get(new URL(res.headers.location, url).href).then(resolve).catch(reject);
          return;
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode, type: res.headers["content-type"], body: Buffer.concat(chunks) })
        );
      })
      .on("error", reject);
  });
}

const candidates = [
  "https://ekrocx.com/Logo/Ekrocx%20Logo.png",
  "https://ekrocx.com/Logo/Ekrocx Logo.png",
  "https://ekrocx.com/Logo/logo.png",
  "https://ekrocx.com/Logo/Ekrocx%20Logo%20Black.png",
  "https://ekrocx.com/Logo/Ekrocx%20Logo%20Dark.png",
  "https://ekrocx.com/Logo/Ekrocx%20Logo%20Colour.png",
  "https://ekrocx.com/Logo/Ekrocx%20Logo%20Color.png",
  "https://ekrocx.com/images/logo.png",
  "https://ekrocx.com/assets/images/logo.png",
  "https://ekrocx.com/icon.png",
  "https://ekrocx.com/thumbnail.png",
];

(async () => {
  // Also scrape directory-like paths from homepage for non-white logos
  const home = await get("https://ekrocx.com/");
  const found = [...home.body.toString("utf8").matchAll(/["']([^"']*Logo[^"']*\.(?:png|jpg|jpeg|svg|webp))["']/gi)].map(
    (m) => (m[1].startsWith("http") ? m[1] : "https://ekrocx.com" + (m[1].startsWith("/") ? m[1] : "/" + m[1]))
  );
  const all = [...new Set([...found, ...candidates])].filter((u) => !/white/i.test(u));
  console.log("trying", all);

  const outPublic = path.join(process.cwd(), "public", "letterhead");
  const outUploads = path.join(process.cwd(), "uploads", "letterhead");

  for (const url of all) {
    try {
      const res = await get(url);
      console.log(res.status, res.type, res.body.length, url);
      if (res.status !== 200 || res.body.length < 800) continue;
      if (!/image|png|jpeg|jpg|webp/i.test(res.type || "") && !/\.(png|jpe?g|webp)$/i.test(url)) continue;
      if (/svg/i.test(res.type || "")) continue;

      const ext = /jpeg|jpg/i.test(res.type || "") || /\.jpe?g$/i.test(url) ? ".jpeg" : ".png";
      fs.writeFileSync(path.join(outPublic, `ekrocx-logo-dark${ext}`), res.body);
      fs.writeFileSync(path.join(outUploads, `ekrocx-logo-dark${ext}`), res.body);
      fs.writeFileSync(path.join(outPublic, "logo.png"), res.body);
      fs.writeFileSync(path.join(outUploads, "logo.png"), res.body);
      // keep jpeg alias for loaders that expect jpeg
      fs.writeFileSync(path.join(outPublic, "logo.jpeg"), res.body);
      fs.writeFileSync(path.join(outUploads, "logo.jpeg"), res.body);
      console.log("SAVED dark logo from", url);
      return;
    } catch (e) {
      console.log("fail", url, e.message);
    }
  }

  // Fallback: use original Word-extracted colored logo
  const fallback = path.join(outPublic, "image1.jpeg");
  if (fs.existsSync(fallback)) {
    const buf = fs.readFileSync(fallback);
    fs.writeFileSync(path.join(outPublic, "logo.jpeg"), buf);
    fs.writeFileSync(path.join(outUploads, "logo.jpeg"), buf);
    console.log("fallback to image1.jpeg");
  }
})();
