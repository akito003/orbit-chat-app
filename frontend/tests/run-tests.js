import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const testFiles = fs
  .readdirSync(__dirname)
  .filter((file) => file.endsWith(".test.js"))
  .sort();

for (const file of testFiles) {
  console.log(`\n=== ${file} ===`);
  execFileSync(process.execPath, [path.join(__dirname, file)], {
    stdio: "inherit",
  });
}

console.log(`\nAll ${testFiles.length} frontend test suites passed.`);
