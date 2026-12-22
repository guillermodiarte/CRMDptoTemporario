import { NextRequest, NextResponse } from "next/server";
import { readFile, stat } from "fs/promises";
import { auth } from "@/auth";
import { resolveUploadUrl } from "@/lib/uploads-path";
import { convertVideoFileToMp4 } from "@/lib/video-optimizer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const url = searchParams.get("url") || "";

    const filePath = resolveUploadUrl(url);
    if (!filePath) {
      return NextResponse.json({ error: "Ruta de video inválida" }, { status: 400 });
    }

    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat || !fileStat.isFile()) {
      return NextResponse.json({ error: "Video no encontrado" }, { status: 404 });
    }

    const isAlreadyMp4 = url.toLowerCase().endsWith(".mp4");
    const mp4Buffer = isAlreadyMp4
      ? await readFile(filePath)
      : await convertVideoFileToMp4(filePath);

    return new NextResponse(new Uint8Array(mp4Buffer), {
      status: 200,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(mp4Buffer.byteLength),
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    console.error("Error converting video for WhatsApp:", error);
    return NextResponse.json(
      { error: "No se pudo convertir el video a MP4" },
      { status: 500 }
    );
  }
}
