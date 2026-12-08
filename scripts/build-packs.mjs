// Compiles the hand-editable JSON in packs/_source/<pack>/ into Foundry compendium packs in packs/<pack>/.
// Run by the release workflow (needs: npm i @foundryvtt/foundryvtt-cli). Safe to run by hand to test.
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "packs", "_source");
for (const name of fs.readdirSync(src)) {
  const dir = path.join(src, name);
  if (!fs.statSync(dir).isDirectory()) continue;
  // each source file must be valid JSON with an _id and a _key like "!actors!<_id>"
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".json"))) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (!/^[A-Za-z0-9]{16}$/.test(d._id ?? "")) throw new Error(`${name}/${f}: _id must be 16 letters or digits`);
    if (d._key !== `!actors!${d._id}`) throw new Error(`${name}/${f}: _key must be "!actors!${d._id}"`);
  }
  const out = path.join(root, "packs", name);
  fs.rmSync(out, { recursive: true, force: true });
  await compilePack(dir, out, { log: true });
}
