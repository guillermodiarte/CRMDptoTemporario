import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, readFile, unlink } from "fs/promises";
import path from "path";
import os from "os";
import crypto from "crypto";

const execFileAsync = promisify(execFile);

/**
 * Converts any uploaded video buffer into an optimized WebM (VP9 + Opus) file using ffmpeg.
 * Falls back to keeping original format if ffmpeg is unavailable on the host.
 */
export async function optimizeVideoToWebm(
  inputBuffer: Buffer,
  originalFileName: string
): Promise<{ buffer: Buffer; extension: string }> {
  const tmpId = crypto.randomBytes(8).toString("hex");
  const origExt = path.extname(originalFileName).toLowerCase() || ".mp4";
  const tmpInput = path.join(os.tmpdir(), `crm-in-${tmpId}${origExt}`);
  const tmpOutput = path.join(os.tmpdir(), `crm-out-${tmpId}.webm`);

  try {
    await writeFile(tmpInput, inputBuffer);

    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        tmpInput,
        "-vf",
        "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease",
        "-c:v",
        "libvpx-vp9",
        "-crf",
        "32",
        "-b:v",
        "0",
        "-deadline",
        "realtime",
        "-cpu-used",
        "4",
        "-c:a",
        "libopus",
        "-b:a",
        "96k",
        tmpOutput,
      ],
      { timeout: 55000 }
    );

    const outBuffer = await readFile(tmpOutput);
    return { buffer: outBuffer, extension: "webm" };
  } catch (err) {
    console.warn("No se pudo convertir video a WebM con ffmpeg, usando formato original:", err);
    const cleanExt = origExt.replace(/^\./, "") || "mp4";
    return { buffer: inputBuffer, extension: cleanExt };
  } finally {
    await unlink(tmpInput).catch(() => {});
    await unlink(tmpOutput).catch(() => {});
  }
}

/**
 * Converts a local video file (e.g. .webm in uploads) to a WhatsApp-compatible
 * MP4 (H.264 + AAC + yuv420p + faststart) buffer for one-time client caching.
 */
export async function convertVideoFileToMp4(inputFilePath: string): Promise<Buffer> {
  const tmpId = crypto.randomBytes(8).toString("hex");
  const tmpOutput = path.join(os.tmpdir(), `crm-wa-${tmpId}.mp4`);

  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputFilePath,
        "-vf",
        "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "26",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        tmpOutput,
      ],
      { timeout: 55000 }
    );

    return await readFile(tmpOutput);
  } finally {
    await unlink(tmpOutput).catch(() => {});
  }
}
