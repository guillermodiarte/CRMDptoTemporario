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
