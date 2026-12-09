// Layanan integrasi LensAjar — berjalan TERPISAH dari STB (misal di laptop
// panitia/demo), sesuai rubrik TST-5: "layanan integrasi harus di luar STB".
//
// Server utama (src/server.js di STB) TIDAK lagi memanggil nobar.js/pahamin.js
// secara langsung (require in-process). Sebagai gantinya ia memanggil HTTP ke
// layanan ini lewat src/integrationClient.js.
//
// Cara pakai:
//   1. npm install
//   2. cp .env.example .env   (lalu isi key NOBAR_API_KEY / PAHAMIN_API_KEY)
//   3. npm start
//
// Env var (isi di .env, JANGAN di-commit ke git):
//   PORT                 = 4001 (default)
//   INTEGRATION_API_KEY  = key bebas, dicocokkan dengan STB (header x-api-key)
//   NOBAR_API_URL / NOBAR_API_KEY
//   PAHAMIN_API_URL / PAHAMIN_API_KEY

require("dotenv").config();
const express = require("express");
const nobar = require("./nobar");
const pahamin = require("./pahamin");

const app = express();
const PORT = process.env.PORT || 4001;
const SERVICE_KEY = process.env.INTEGRATION_API_KEY || "lensajar-integration-key";

function requireApiKey(req, res, next) {
  const key = req.header("x-api-key");
  if (!key || key !== SERVICE_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

// Health check TANPA auth, supaya gampang dicek saat demo / troubleshoot.
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "lensajar-integration-service",
    nobarEnabled: nobar.isEnabled(),
    pahaminEnabled: pahamin.isEnabled(),
    time: new Date().toISOString(),
  });
});

app.get("/videos", requireApiKey, async (req, res) => {
  const object = String(req.query.object || "").trim();
  if (!object) return res.status(400).json({ error: "object required" });
  try {
    const { videos, status } = await nobar.getVideosStatus(object);
    res.json({ object, videos, status });
  } catch (e) {
    console.warn("[integration-service] /videos gagal:", e.message);
    res.json({ object, videos: [], status: "unavailable" });
  }
});

app.get("/faq", requireApiKey, async (req, res) => {
  const topic = String(req.query.topic || "").trim();
  if (!topic) return res.status(400).json({ error: "topic required" });
  try {
    const { items, status } = await pahamin.getQaStatus(topic);
    res.json({ topic, items, status });
  } catch (e) {
    console.warn("[integration-service] /faq gagal:", e.message);
    res.json({ topic, items: [], status: "unavailable" });
  }
});

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.listen(PORT, () => {
  console.log(`[integration-service] jalan di port ${PORT}`);
  console.log(`[integration-service] NobarIlmu enabled: ${nobar.isEnabled()}`);
  console.log(`[integration-service] PahamIn enabled: ${pahamin.isEnabled()}`);
});