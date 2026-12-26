import fs from "node:fs";
import path from "node:path";

const DEBUG_PORT = 9223;
const outDir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targetResponse = await fetch(
  `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent("http://127.0.0.1:5173/.motion-check/preview.html")}`,
  { method: "PUT" }
);
if (!targetResponse.ok) throw new Error(`new target failed: ${targetResponse.status}`);
const target = await targetResponse.json();

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

let nextId = 0;
const pending = new Map();
const consoleMessages = [];
const exceptions = [];

socket.addEventListener("message", async (event) => {
  let raw = event.data;
  if (raw instanceof Blob) raw = await raw.text();
  else if (raw instanceof ArrayBuffer) raw = Buffer.from(raw).toString("utf8");
  const message = JSON.parse(raw);
  if (message.id) {
    const entry = pending.get(message.id);
    if (entry) {
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
    }
    return;
  }
  if (message.method === "Runtime.consoleAPICalled") {
    consoleMessages.push({
      type: message.params.type,
      text: message.params.args.map((arg) => arg.value ?? arg.description).join(" "),
    });
  }
  if (message.method === "Runtime.exceptionThrown") {
    exceptions.push(message.params.exceptionDetails.text);
  }
});

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};

const screenshot = async (name) => {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const filePath = path.join(outDir, name);
  fs.writeFileSync(filePath, Buffer.from(shot.data, "base64"));
  console.log(`Screenshot saved: ${filePath}`);
};

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  console.log("Connected to", target.id);
  await send("Page.navigate", {
    url: "http://127.0.0.1:5173/.motion-check/preview.html",
  });
  await sleep(1400);

  await screenshot("desktop-initial.png");
  const layout = await evaluate(`(() => {
    const rect = (el) => el ? (({x,y,width,height}) => ({x,y,width,height}))(el.getBoundingClientRect()) : null;
    const scroll = document.querySelector('[data-chat-scroll]');
    return {
      viewport: { width: innerWidth, height: innerHeight },
      title: document.title,
      rootChildren: document.querySelector('#root')?.children.length,
      dialogCount: document.querySelectorAll('dialog').length,
      sidebar: rect(document.querySelector('aside')),
      scrollContainer: rect(scroll),
      scrollMetrics: scroll ? {scrollTop: scroll.scrollTop, scrollHeight: scroll.scrollHeight, clientHeight: scroll.clientHeight} : null,
      lastMessageClass: document.querySelector('[data-message-id]:last-of-type')?.className || null,
      messageCount: document.querySelectorAll('[data-message-id]').length,
      bottomGap: scroll ? scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight : null,
      bodyText: document.body.innerText.slice(0, 500),
    };
  })()`);
  console.log(JSON.stringify({ layout, consoleMessages, exceptions }, null, 2));
} finally {
  socket.close();
  await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/close/${target.id}`).catch(() => {});
  process.exit(0);
}
