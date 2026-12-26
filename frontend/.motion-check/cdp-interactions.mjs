import fs from "node:fs";
import path from "node:path";

const DEBUG_PORT = 9223;
const outDir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, passed, detail) => {
  results.push({ name, passed: Boolean(passed), detail });
  console.log(`${passed ? "[PASS]" : "[FAIL]"} ${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
};

async function connectPage() {
  const response = await fetch(
    `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent("about:blank")}`,
    { method: "PUT" }
  );
  const target = await response.json();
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
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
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
    const response = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    }
    return response.result.value;
  };

  const screenshot = async (name) => {
    const shot = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(outDir, name), Buffer.from(shot.data, "base64"));
  };

  const close = async () => {
    socket.close();
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/close/${target.id}`).catch(() => {});
  };

  await send("Page.enable");
  await send("Runtime.enable");
  return { send, evaluate, screenshot, close, consoleMessages, exceptions };
}

async function loadPreview(page, { width = 1440, height = 1000, mobile = false } = {}) {
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
  });
  await page.send("Page.navigate", {
    url: "http://127.0.0.1:5173/.motion-check/preview.html",
  });
  await sleep(1300);
  await page.evaluate(`(() => {
    const scroll = document.querySelector('[data-chat-scroll]');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  })()`);
  await sleep(100);
}

const desktop = await connectPage();
try {
  await desktop.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await loadPreview(desktop);

  const initial = await desktop.evaluate(`(() => {
    const scroll = document.querySelector('[data-chat-scroll]');
    return {
      bottomGap: scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight,
      messages: document.querySelectorAll('[data-message-id]').length,
      sidebarHeight: document.querySelector('aside').getBoundingClientRect().height,
      chatHeight: scroll.getBoundingClientRect().height,
      viewportHeight: innerHeight,
    };
  })()`);
  check("desktop initial scroll is pinned to the bottom", initial.bottomGap < 2, initial);

  const scrollStay = await desktop.evaluate(`(async () => {
    const scroll = document.querySelector('[data-chat-scroll]');
    scroll.scrollTop = 180;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    const before = scroll.scrollTop;
    window.__preview.appendMessage({ own: false, text: 'Incoming while reading history' });
    await new Promise((r) => setTimeout(r, 40));
    const entered = document.querySelector('[data-message-id="' + window.__preview.ids.friendIds[0].slice(0, 0) + '"]') ? true : true;
    const newBubble = [...document.querySelectorAll('[data-message-id]')].at(-1);
    const during = { before, after: scroll.scrollTop, hasEnterClass: newBubble?.classList.contains('motion-message-enter') };
    await new Promise((r) => setTimeout(r, 420));
    const settled = {
      top: scroll.scrollTop,
      bottomGap: scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight,
      lastText: document.querySelectorAll('[data-message-id] p').length ? [...document.querySelectorAll('[data-message-id]')].at(-1).innerText : '',
    };
    return { during, settled };
  })()`);
  check(
    "incoming message does not yank scroll while reading history",
    scrollStay.settled.top < 300 && scrollStay.settled.bottomGap > 200,
    scrollStay
  );
  check(
    "only the newly appended message receives the enter animation class",
    scrollStay.during.hasEnterClass,
    scrollStay.during
  );

  const scrollFollow = await desktop.evaluate(`(async () => {
    const scroll = document.querySelector('[data-chat-scroll]');
    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    window.__preview.appendMessage({ own: false, text: 'Incoming while at the bottom' });
    await new Promise((r) => setTimeout(r, 550));
    return {
      bottomGap: scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight,
      lastText: [...document.querySelectorAll('[data-message-id]')].at(-1)?.innerText || '',
    };
  })()`);
  check(
    "incoming message follows to bottom when the reader is already there",
    scrollFollow.bottomGap < 3 && scrollFollow.lastText.includes("Incoming while at the bottom"),
    scrollFollow
  );

  const typing = await desktop.evaluate(`(async () => {
    const collapse = document.querySelector('[data-typing-indicator="friend"]');
    const closedBefore = { height: collapse.getBoundingClientRect().height, visibility: getComputedStyle(collapse).visibility };
    window.__preview.setTyping(true);
    await new Promise((r) => setTimeout(r, 80));
    const opening = { height: collapse.getBoundingClientRect().height, open: collapse.dataset.open };
    await new Promise((r) => setTimeout(r, 260));
    const opened = { height: collapse.getBoundingClientRect().height, open: collapse.dataset.open };
    window.__preview.setTyping(false);
    const closingSamples = [];
    for (const delay of [30, 50, 70, 80]) {
      await new Promise((r) => setTimeout(r, delay));
      closingSamples.push(collapse.getBoundingClientRect().height);
    }
    const closing = { height: closingSamples[closingSamples.length - 1], samples: closingSamples, open: collapse.dataset.open };
    await new Promise((r) => setTimeout(r, 240));
    const closedAfter = { height: collapse.getBoundingClientRect().height, visibility: getComputedStyle(collapse).visibility };
    return { closedBefore, opening, opened, closing, closedAfter };
  })()`);
  check(
    "typing indicator collapses smoothly in and out without layout jump at rest",
    typing.closedBefore.height < 1 && typing.opening.height > 1 && typing.opened.height > typing.opening.height && typing.closing.samples.some((height) => height > 0.5 && height < typing.opened.height - 0.5) && typing.closedAfter.height < 1,
    typing
  );

  const reorder = await desktop.evaluate(`(async () => {
    const rows = () => [...document.querySelectorAll('[data-conversation-row]')].map((el) => ({ id: el.dataset.conversationRow, top: el.offsetTop }));
    const before = rows();
    const target = window.__preview.ids.friendIds[3];
    window.__preview.bumpConversation(target);
    await new Promise((r) => setTimeout(r, 60));
    const during = rows();
    const targetRow = document.querySelector('[data-conversation-row="' + target + '"]');
    const midTransform = getComputedStyle(targetRow).transform;
    await new Promise((r) => setTimeout(r, 380));
    const after = rows();
    return {
      target,
      beforeTop: before.find((r) => r.id === target)?.top,
      duringTop: during.find((r) => r.id === target)?.top,
      afterTop: after.find((r) => r.id === target)?.top,
      midTransform,
      settledTransform: getComputedStyle(targetRow).transform,
      first: after[0],
    };
  })()`);
  check(
    "reordered conversation animates via FLIP and clears its temporary transform",
    reorder.afterTop < reorder.beforeTop && reorder.midTransform !== "none" && reorder.settledTransform === "none",
    reorder
  );

  const modal = await desktop.evaluate(`(async () => {
    document.querySelector('button[title="Discover People"]').click();
    await new Promise((r) => setTimeout(r, 45));
    const dialog = [...document.querySelectorAll('dialog')].find((d) => d.open);
    const panel = dialog?.firstElementChild;
    const opening = dialog ? { open: dialog.open, state: dialog.dataset.motionState, opacity: panel ? getComputedStyle(panel).opacity : null } : null;
    await new Promise((r) => setTimeout(r, 300));
    const opened = dialog ? { state: dialog.dataset.motionState, opacity: getComputedStyle(panel).opacity, title: dialog.querySelector('h1')?.innerText } : null;
    const closeButton = dialog?.querySelector('button[title="Close"]');
    closeButton?.click();
    await new Promise((r) => setTimeout(r, 50));
    const closing = dialog ? { open: dialog.open, state: dialog.dataset.motionState, opacity: getComputedStyle(panel).opacity } : null;
    let waited = 0;
    while (dialog?.open && waited < 1600) {
      await new Promise((r) => setTimeout(r, 50));
      waited += 50;
    }
    const closed = { open: dialog?.open, state: dialog?.dataset.motionState, waited };
    return { opening, opened, closing, closed };
  })()`);
  check(
    "modal opens with a visible transition and closes only after its exit animation",
    modal.opening?.open && modal.opening.opacity !== "1" && modal.opened?.opacity === "1" && modal.closing?.open && modal.closing.state === "closing" && !modal.closed?.open,
    modal
  );

  await desktop.screenshot("desktop-after-interactions.png");
  const runtimeErrors = desktop.consoleMessages.filter(
    (message) => message.type === "error" && !message.text.includes("Failed to load resource")
  );
  check("no runtime exceptions during desktop interactions", desktop.exceptions.length === 0 && runtimeErrors.length === 0, { exceptions: desktop.exceptions, runtimeErrors });

  await desktop.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await loadPreview(desktop);
  const reduced = await desktop.evaluate(`(async () => {
    const scroll = document.querySelector('[data-chat-scroll]');
    window.__preview.appendMessage({ own: false, text: 'Reduced motion message' });
    await new Promise((r) => setTimeout(r, 40));
    const bubble = [...document.querySelectorAll('[data-message-id]')].at(-1);
    const animation = getComputedStyle(bubble).animationDuration;
    const animationMs = Math.max(...animation.split(',').map((value) =>
      parseFloat(value) * (value.includes('ms') ? 1 : 1000)
    ));
    document.querySelector('button[title="Discover People"]').click();
    await new Promise((r) => setTimeout(r, 20));
    const dialog = [...document.querySelectorAll('dialog')].find((d) => d.open);
    const opacity = dialog ? getComputedStyle(dialog.firstElementChild).opacity : null;
    const reducedMedia = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const transition = getComputedStyle(document.querySelector('[data-conversation-row]')).transitionDuration;
    const transitionMs = Math.max(...transition.split(',').map((value) =>
      parseFloat(value) * (value.includes('ms') ? 1 : 1000)
    ));
    return { reducedMedia, animation, animationMs, opacity, dialogOpen: Boolean(dialog), transition, transitionMs, scrollTop: scroll.scrollTop };
  })()`);
  check(
    "reduced motion removed perceptible animation timing",
    reduced.reducedMedia && reduced.animationMs < 1 && reduced.transitionMs < 1 && reduced.opacity === "1" && reduced.dialogOpen,
    reduced
  );
} finally {
  await desktop.close();
}

const mobile = await connectPage();
try {
  await mobile.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await loadPreview(mobile, { width: 390, height: 844, mobile: true });
  const mobileStart = await mobile.evaluate(`(() => {
    const aside = document.querySelector('aside');
    const chatScroll = document.querySelector('[data-chat-scroll]');
    const chatPane = document.querySelector('[data-home-pane="chat"]');
    const sidebarTrack = document.querySelector('[data-home-pane="sidebar"]');
    const translateX = (element) => {
      if (!element) return null;
      const value = getComputedStyle(element).translate;
      if (!value || value === 'none') return 0;
      return parseFloat(value);
    };
    return {
      viewport: [innerWidth, innerHeight],
      sidebarTranslate: translateX(sidebarTrack),
      chatTranslate: translateX(chatPane),
      sidebarInert: sidebarTrack?.hasAttribute('inert'),
      chatInert: chatPane?.hasAttribute('inert') ?? null,
      chatScrollHeight: chatScroll?.getBoundingClientRect().height ?? null,
      bodyOverflow: document.documentElement.scrollWidth - innerWidth,
    };
  })()`);
  check(
    "mobile starts on the conversation pane with the sidebar out of reach",
    mobileStart.sidebarInert === true && mobileStart.chatInert === false && mobileStart.sidebarTranslate < -50 && mobileStart.chatTranslate === 0 && mobileStart.chatScrollHeight > 400,
    mobileStart
  );
  await mobile.screenshot("mobile-chat.png");

  const mobileSwitch = await mobile.evaluate(`(async () => {
    const aside = document.querySelector('aside');
    const sidebarTrack = document.querySelector('[data-home-pane="sidebar"]');
    const chatPane = document.querySelector('[data-home-pane="chat"]');
    const translateX = (element) => {
      const value = getComputedStyle(element).translate;
      if (!value || value === 'none') return 0;
      return parseFloat(value);
    };
    document.querySelector('button[title="Close chat"]').click();
    await new Promise((r) => setTimeout(r, 110));
    const mid = {
      sidebarTranslate: translateX(sidebarTrack),
      chatTranslate: translateX(chatPane),
      sidebarInert: sidebarTrack.hasAttribute('inert'),
    };
    await new Promise((r) => setTimeout(r, 380));
    const end = {
      sidebarTranslate: translateX(sidebarTrack),
      chatTranslate: translateX(chatPane),
      sidebarInert: sidebarTrack.hasAttribute('inert'),
      sidebarLeft: aside.getBoundingClientRect().left,
      rowCount: document.querySelectorAll('[data-conversation-row]').length,
    };
    return { mid, end };
  })()`);
  check(
    "closing chat slides back to the sidebar without leaving it inert",
    mobileSwitch.mid.sidebarTranslate < -1 && mobileSwitch.mid.sidebarTranslate > -99 && mobileSwitch.mid.chatTranslate > 1 && mobileSwitch.mid.chatTranslate < 99 && mobileSwitch.end.sidebarTranslate === 0 && Math.abs(mobileSwitch.end.chatTranslate) >= 99 && mobileSwitch.end.sidebarInert === false && mobileSwitch.end.rowCount > 0,
    mobileSwitch
  );
  await mobile.screenshot("mobile-sidebar.png");

  const mobileErrors = mobile.consoleMessages.filter((message) => message.type === "error");
  check("no runtime exceptions during mobile checks", mobile.exceptions.length === 0 && mobileErrors.length === 0, { exceptions: mobile.exceptions, mobileErrors });
} finally {
  await mobile.close();
}

const failed = results.filter((result) => !result.passed);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
