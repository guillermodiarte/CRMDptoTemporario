import { QuickReply } from "@/lib/site.config";

const MEDIA_CACHE_NAME = "crm-quick-replies-media-v1";

/**
 * Fetches an image or video URL using the browser's Cache Storage API.
 * Checks local cache first so repeated clicks consume 0 network data.
 * Only downloads from the server if missing from the local cache.
 */
export async function fetchMediaWithLocalCache(
  url: string
): Promise<{ blob: Blob; fromCache: boolean }> {
  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const cachedResponse = await cache.match(url);
      if (cachedResponse && cachedResponse.ok) {
        const blob = await cachedResponse.blob();
        if (blob.size > 0) {
          return { blob, fromCache: true };
        }
      }

      const networkResponse = await fetch(url);
      if (!networkResponse.ok) {
        throw new Error(`No se pudo descargar el archivo (${networkResponse.status})`);
      }

      // Store a clone in Cache Storage before consuming the body
      await cache.put(url, networkResponse.clone());
      const blob = await networkResponse.blob();
      return { blob, fromCache: false };
    } catch (err) {
      // Fallback to regular fetch if Cache API is unavailable/blocked
      console.warn("Cache Storage fallback:", err);
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo cargar el archivo (${res.status})`);
  }
  return { blob: await res.blob(), fromCache: false };
}

/**
 * Converts any cached/fetched image Blob into a PNG Blob in memory,
 * which is required by navigator.clipboard.write(ClipboardItem).
 */
async function convertImageBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") {
    return blob;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo decodificar la imagen"));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width || 800;
    const height = img.naturalHeight || img.height || 600;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("No se pudo inicializar el lienzo para copiar");
    }
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((pngBlob) => {
        if (pngBlob) resolve(pngBlob);
        else reject(new Error("No se pudo convertir la imagen a PNG"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface CopyQuickReplyResult {
  kind: "image" | "video-shared" | "video-downloaded" | "text";
  fromCache: boolean;
}

/**
 * Copies/shares a QuickReply (text, image, or video) using local cache for media.
 */
export async function copyQuickReplyToClipboard(
  reply: QuickReply
): Promise<CopyQuickReplyResult> {
  // 1. Video Quick Reply (uses local cache + Web Share on mobile or instant local save on PC)
  if (reply.videoUrl) {
    const { blob, fromCache } = await fetchMediaWithLocalCache(reply.videoUrl);
    const ext = reply.videoUrl.split(".").pop()?.split("?")[0] || "webm";
    const safeTitle = (reply.title || "video")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const fileName = `${safeTitle || "video"}.${ext}`;
    const mimeType = blob.type || (ext === "mp4" ? "video/mp4" : "video/webm");
    const file = new File([blob], fileName, { type: mimeType });

    // Try native Share Sheet with file (works on Android/iOS/macOS Safari -> WhatsApp)
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title: reply.title,
        });
        return { kind: "video-shared", fromCache };
      } catch (shareErr: any) {
        // If user cancelled the share sheet, don't force a download
        if (shareErr?.name === "AbortError") {
          return { kind: "video-shared", fromCache };
        }
        // Otherwise fall through to local download
      }
    }

    // Fallback (PC browsers): save instantly from local Cache Storage (0 network data)
    const blobUrl = URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    }

    return { kind: "video-downloaded", fromCache };
  }

  // 2. Image Quick Reply (uses local cache + ClipboardItem image/png)
  if (reply.imageUrl) {
    if (!navigator.clipboard || typeof ClipboardItem === "undefined" || !window.isSecureContext) {
      throw new Error("Copiar imágenes al portapapeles requiere HTTPS o localhost.");
    }

    let usedCache = false;
    const pngBlobPromise = fetchMediaWithLocalCache(reply.imageUrl).then(
      ({ blob, fromCache }) => {
        usedCache = fromCache;
        return convertImageBlobToPng(blob);
      }
    );

    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": pngBlobPromise,
      }),
    ]);
    return { kind: "image", fromCache: usedCache };
  }

  // 3. Text Quick Reply
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(reply.content || "");
  } else {
    const textArea = document.createElement("textarea");
    textArea.value = reply.content || "";
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    document.execCommand("copy");
    textArea.remove();
  }
  return { kind: "text", fromCache: true };
}
