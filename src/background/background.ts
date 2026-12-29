interface FrameCapture {
  count?: number;
  fields?: number;
  record?: Record<string, string>;
  customFields?: Record<string, string>;
}

interface FrameReply {
  reachable: boolean;
  result?: FrameCapture;
}

const BLOCKED_URL = /^(chrome|edge|about|chrome-extension|devtools|view-source|moz-extension|opera):\/\//i;

async function sendToActiveTab(
  message: Record<string, unknown>,
): Promise<{ tabId: number; frames: FrameReply[] }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || BLOCKED_URL.test(tab.url)) {
    throw new Error("This page does not allow autofill.");
  }
  const tabId = tab.id;
  const frameResults = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => true,
  });
  const frameIds = Array.from(new Set(
    frameResults
      .map((frame) => frame.frameId)
      .filter((frameId): frameId is number => typeof frameId === "number"),
  ));
  const frames = await Promise.all(frameIds.map(async (frameId): Promise<FrameReply> => {
    try {
      const result = await chrome.tabs.sendMessage(tabId, message, { frameId });
      if (!result || typeof result !== "object") return { reachable: false };
      return { reachable: true, result: result as FrameCapture };
    } catch {
      return { reachable: false };
    }
  }));
  return { tabId, frames };
}

async function handleFill(record: Record<string, unknown>): Promise<unknown> {
  const fillable = { ...record };
  delete fillable.photo;
  const { frames } = await sendToActiveTab({ type: "AUTOFILL_RECORD", record: fillable });
  const reachable = frames.filter((frame) => frame.reachable);
  if (!reachable.length) {
    return {
      ok: false,
      error: "Could not reach any page frames. Reload the page and try again.",
    };
  }
  return {
    ok: true,
    count: reachable.reduce((sum, frame) => sum + (frame.result?.count ?? 0), 0),
    frames: reachable.length,
    failedFrames: frames.length - reachable.length,
  };
}

async function handleCapture(): Promise<unknown> {
  const { frames } = await sendToActiveTab({ type: "CAPTURE_FORM" });
  const reachable = frames.filter((frame) => frame.reachable);
  if (!reachable.length) {
    return {
      ok: false,
      error: "Could not reach any page frames. Reload the page and try again.",
    };
  }
  const record: Record<string, string> = {};
  const customFields: Record<string, string> = {};
  let fields = 0;
  for (const frame of reachable) {
    for (const [key, value] of Object.entries(frame.result?.record ?? {})) {
      if (typeof value === "string" && value.trim() && !(key in record)) {
        record[key] = value;
        fields += 1;
      }
    }
    for (const [key, value] of Object.entries(frame.result?.customFields ?? {})) {
      if (typeof value === "string" && value.trim() && !(key in customFields)) {
        customFields[key] = value;
      }
    }
  }
  return {
    ok: true,
    count: fields + Object.keys(customFields).length,
    fields,
    record,
    customFields,
    frames: reachable.length,
    failedFrames: frames.length - reachable.length,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const type = (message as { type?: string }).type;
  if (type !== "FILL_ACTIVE_TAB" && type !== "CAPTURE_ACTIVE_TAB") return;

  const task = type === "FILL_ACTIVE_TAB"
    ? handleFill((message as { payload: Record<string, unknown> }).payload)
    : handleCapture();

  void task
    .then((result) => sendResponse(result))
    .catch((error: unknown) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Could not access the active tab.",
      });
    });
  return true;
});
