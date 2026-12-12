import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const backendRoot = path.resolve(__dirname, "..");
const srcDir = path.join(backendRoot, "src");
const distDir = path.join(backendRoot, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(srcDir, distDir, { recursive: true });
console.log(`Built backend: ${srcDir} -> ${distDir}`);
