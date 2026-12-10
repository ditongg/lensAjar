// src/db.js
// Lapisan penyimpanan SQLite untuk katalog LensAjar (OBJECTS & MODULES).
//
// Desain sengaja dibuat "low-risk": data di-load SEKALI ke memori saat
// server start (loadObjects/loadModules), lalu sisa kode server.js
// (findObject, findModule, mergeTopics, dst) tetap jalan di atas array
// in-memory itu persis seperti sebelumnya. Jadi perilaku tiap request
// tidak berubah sama sekali — yang berubah hanya ASAL datanya (dulu
// hardcoded di source code, sekarang di file database data/lensajar.db).
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "lensajar.db");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS objects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL,
    aliases TEXT NOT NULL,   -- JSON array of string
    topics TEXT NOT NULL     -- JSON array of string (id modul)
  );

  CREATE TABLE IF NOT EXISTS modules (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    level TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    summary TEXT NOT NULL,
    keyPoints TEXT NOT NULL, -- JSON array of string
    activity TEXT NOT NULL,
    quiz TEXT NOT NULL,      -- JSON array of {q, options, answer}
    resources TEXT NOT NULL  -- JSON array of {title, url}
  );
`);

function seedIfEmpty(seedObjects, seedModules) {
  const objCount = db.prepare("SELECT COUNT(*) AS n FROM objects").get().n;
  if (objCount === 0) {
    const insert = db.prepare(
      "INSERT INTO objects (id, name, emoji, aliases, topics) VALUES (@id, @name, @emoji, @aliases, @topics)"
    );
    const tx = db.transaction((rows) => {
      for (const o of rows) {
        insert.run({
          id: o.id,
          name: o.name,
          emoji: o.emoji,
          aliases: JSON.stringify(o.aliases),
          topics: JSON.stringify(o.topics),
        });
      }
    });
    tx(seedObjects);
    console.log(`[db] seeded ${seedObjects.length} objects ke ${DB_PATH}`);
  }

  const modCount = db.prepare("SELECT COUNT(*) AS n FROM modules").get().n;
  if (modCount === 0) {
    const insert = db.prepare(
      `INSERT INTO modules (id, title, subject, level, minutes, summary, keyPoints, activity, quiz, resources)
       VALUES (@id, @title, @subject, @level, @minutes, @summary, @keyPoints, @activity, @quiz, @resources)`
    );
    const tx = db.transaction((rows) => {
      for (const m of rows) {
        insert.run({
          id: m.id,
          title: m.title,
          subject: m.subject,
          level: m.level,
          minutes: m.minutes,
          summary: m.summary,
          keyPoints: JSON.stringify(m.keyPoints),
          activity: m.activity,
          quiz: JSON.stringify(m.quiz),
          resources: JSON.stringify(m.resources),
        });
      }
    });
    tx(seedModules);
    console.log(`[db] seeded ${seedModules.length} modules ke ${DB_PATH}`);
  }
}

function loadObjects() {
  return db.prepare("SELECT * FROM objects").all().map((r) => ({
    id: r.id,
    name: r.name,
    emoji: r.emoji,
    aliases: JSON.parse(r.aliases),
    topics: JSON.parse(r.topics),
  }));
}

function loadModules() {
  return db.prepare("SELECT * FROM modules").all().map((r) => ({
    id: r.id,
    title: r.title,
    subject: r.subject,
    level: r.level,
    minutes: r.minutes,
    summary: r.summary,
    keyPoints: JSON.parse(r.keyPoints),
    activity: r.activity,
    quiz: JSON.parse(r.quiz),
    resources: JSON.parse(r.resources),
  }));
}

module.exports = { seedIfEmpty, loadObjects, loadModules, db, DB_PATH };
