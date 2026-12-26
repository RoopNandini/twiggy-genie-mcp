import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const base = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/";
const files = {
  "onnx/model_quantized.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
  "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
  "tokenizer_config.json": "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
};
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
await mkdir(".genie-model", { recursive: true });
for (const [path, hash] of Object.entries(files)) {
  const target = ".genie-model/" + path.split("/").at(-1);
  const cached = await readFile(target).catch(() => null);
  if (cached && digest(cached) === hash) continue;
  const res = await fetch(base + path, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw Error("Model download failed " + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (digest(bytes) !== hash) throw Error("Checksum mismatch for " + path);
  await writeFile(target, bytes);
}
console.log("Verified local MiniLM files.");
