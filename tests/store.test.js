// Free tests for saving. They use a temporary file, never your real data/jobfit.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createStore } from "../src/storage/store.js";

async function tempStore() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jobfit-test-"));
  const file = path.join(dir, "jobfit.json");
  return { store: createStore(file), file, dir };
}

test("first run: no file means empty data", async () => {
  const { store } = await tempStore();
  assert.deepEqual(await store.read(), { baseCv: "", history: [], research: {} });
});

test("saves the base CV and versions, newest first, and survives a restart", async () => {
  const { store, file } = await tempStore();
  await store.saveBaseCv("my cv");
  await store.saveVersion({ id: "1", role: "A" });
  await store.saveVersion({ id: "2", role: "B" });
  await store.saveVersion({ id: "1", role: "A edited" }); // same id → replaced, not duplicated

  const again = createStore(file); // like closing and reopening the app
  const d = await again.read();
  assert.equal(d.baseCv, "my cv");
  assert.deepEqual(d.history.map((h) => h.role), ["B", "A edited"]);
});

test("delete removes only that version", async () => {
  const { store } = await tempStore();
  await store.saveVersion({ id: "1" });
  await store.saveVersion({ id: "2" });
  assert.equal(await store.deleteVersion("1"), true);
  assert.equal(await store.deleteVersion("nope"), false);
  assert.deepEqual((await store.read()).history.map((h) => h.id), ["2"]);
});

test("many saves at the same time are all kept (no lost writes)", async () => {
  const { store } = await tempStore();
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.saveVersion({ id: String(i) })));
  assert.equal((await store.read()).history.length, 20);
});

test("a broken file is backed up, not deleted", async () => {
  const { store, file, dir } = await tempStore();
  await fs.writeFile(file, "{ this is not json");
  assert.deepEqual((await store.read()).history, []);
  const files = await fs.readdir(dir);
  assert.ok(files.some((f) => f.startsWith("jobfit.json.broken-")));
});

test("import from the browser adds only new versions and keeps an existing CV", async () => {
  const { store } = await tempStore();
  await store.saveBaseCv("file cv");
  await store.saveVersion({ id: "100" });
  const n = await store.importFromBrowser({ cv: "browser cv", hist: [{ id: "100" }, { id: "200" }] });
  const d = await store.read();
  assert.equal(n, 1);
  assert.equal(d.baseCv, "file cv");
  assert.deepEqual(d.history.map((h) => h.id), ["200", "100"]);
});
