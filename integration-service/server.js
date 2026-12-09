require("dotenv").config();
const express = require("express");
const nobar = require("./nobar");
const pahamin = require("./pahamin");

const app = express();
app.use(express.json({ limit: "256kb" }));

const PORT = process.env.PORT || 4001;
const INTEGRATION_API_KEY = process.env.INTEGRATION_API_KEY || "";

function requireApiKey(req, res, next) {
  const key = req.header("x-api-key") || req.header("X-API-Key") || "";
  if (!INTEGRATION_API_KEY || key !== INTEGRATION_API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// ---- NobarIlmu: daftar video (curated + youtube fallback) ----
app.get("/videos", requireApiKey, async (req, res) => {
  const objectName = String(req.query.object || "").trim();
  const topicHint = String(req.query.topic || "").trim();
  if (!objectName) {
    return res.status(400).json({ error: "Query param 'object' wajib diisi" });
  }
  try {
    const r = await nobar.getVideosStatus(objectName, topicHint);
    res.json({
      object: objectName,
      curated: r.curated,
      youtube: r.youtube,
      youtubeStatus: r.youtubeStatus,
      status: r.status,
    });
  } catch (e) {
    res.json({
      object: objectName,
      curated: [],
      youtube: [],
      youtubeStatus: "unavailable",
      status: "unavailable",
    });
  }
});

// ---- PahamIn Bagian A: FAQ / Q&A (existing, tidak berubah) ----
app.get("/faq", requireApiKey, async (req, res) => {
  const topic = String(req.query.topic || "").trim();
  if (!topic) {
    return res.status(400).json({ error: "Query param 'topic' wajib diisi" });
  }
  try {
    const r = await pahamin.getQaStatus(topic);
    res.json({ topic, items: r.items, status: r.status });
  } catch (e) {
    res.json({ topic, items: [], status: "unavailable" });
  }
});

// ---- PahamIn Bagian B: sesi belajar dengan pertanyaan bebas ----

app.post("/sesi", requireApiKey, async (req, res) => {
  const externalUserId = String(req.body.externalUserId || "").trim();
  const topic = String(req.body.topic || "").trim();
  const question = String(req.body.question || "").trim();
  if (!externalUserId || !topic || !question) {
    return res
      .status(400)
      .json({ error: "externalUserId, topic, dan question wajib diisi" });
  }
  const r = await pahamin.mulaiSesi(externalUserId, topic, question);
  res.json(r);
});

app.post("/sesi/:id/checkpoint", requireApiKey, async (req, res) => {
  const externalUserId = String(req.body.externalUserId || "").trim();
  const summary = String(req.body.summary || "").trim();
  if (!externalUserId || !summary) {
    return res
      .status(400)
      .json({ error: "externalUserId dan summary wajib diisi" });
  }
  const r = await pahamin.kirimRingkasan(externalUserId, req.params.id, summary);
  res.json(r);
});

app.get("/sesi/:id", requireApiKey, async (req, res) => {
  const externalUserId = String(req.query.externalUserId || "").trim();
  if (!externalUserId) {
    return res.status(400).json({ error: "Query param 'externalUserId' wajib diisi" });
  }
  const r = await pahamin.detailSesi(externalUserId, req.params.id);
  res.json(r);
});

app.get("/sesi", requireApiKey, async (req, res) => {
  const externalUserId = String(req.query.externalUserId || "").trim();
  if (!externalUserId) {
    return res.status(400).json({ error: "Query param 'externalUserId' wajib diisi" });
  }
  const r = await pahamin.riwayatSesi(externalUserId);
  res.json(r);
});

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.listen(PORT, () => {
  console.log(`integration-service listening on port ${PORT}`);
});