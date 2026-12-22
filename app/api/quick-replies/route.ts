import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { getSiteConfig } from "@/lib/site-config-loader";
import { DEFAULT_QUICK_REPLIES, DEFAULT_QUICK_REPLIES_SETTINGS, QuickReply, QuickRepliesSettings } from "@/lib/site.config";

function parseQuickRepliesConfig(raw: unknown): QuickRepliesSettings {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return {
        enabledUsers: Array.isArray((parsed as any).enabledUsers)
          ? (parsed as any).enabledUsers
          : ["guillermo.diarte@gmail.com"],
        userReplies:
          typeof (parsed as any).userReplies === "object" && (parsed as any).userReplies
            ? (parsed as any).userReplies
            : { "guillermo.diarte@gmail.com": DEFAULT_QUICK_REPLIES },
      };
    }
  } catch {}
  return {
    enabledUsers: [...DEFAULT_QUICK_REPLIES_SETTINGS.enabledUsers],
    userReplies: { ...DEFAULT_QUICK_REPLIES_SETTINGS.userReplies },
  };
}

function findUserReplies(
  userReplies: Record<string, QuickReply[]>,
  userEmail: string
): QuickReply[] | undefined {
  const entry = Object.entries(userReplies).find(
    ([key]) => key.toLowerCase().trim() === userEmail
  );
  return entry ? entry[1] : undefined;
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.email) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const userEmail = session.user.email.toLowerCase().trim();
  const isSuperAdmin =
    userEmail === "guillermo.diarte@gmail.com" ||
    (session.user as any)?.isSuperAdmin === true;

  try {
    const siteConfig = await getSiteConfig();
    const settings = parseQuickRepliesConfig(siteConfig.quickReplies);
    const enabled =
      isSuperAdmin ||
      settings.enabledUsers.some((e) => e.toLowerCase().trim() === userEmail);

    if (!enabled) {
      return NextResponse.json({ enabled: false, replies: [] });
    }

    const ownReplies = findUserReplies(settings.userReplies, userEmail);
    return NextResponse.json({
      enabled: true,
      replies: Array.isArray(ownReplies) ? ownReplies : DEFAULT_QUICK_REPLIES,
    });
  } catch (error) {
    console.error("Error fetching user quick replies:", error);
    return NextResponse.json({ error: "Error al obtener respuestas rápidas" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.email) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const userEmail = session.user.email.toLowerCase().trim();
  const isSuperAdmin =
    userEmail === "guillermo.diarte@gmail.com" ||
    (session.user as any)?.isSuperAdmin === true;

  try {
    const body = await req.json();
    const replies = body?.replies as QuickReply[] | undefined;

    if (!Array.isArray(replies)) {
      return NextResponse.json({ error: "Formato inválido" }, { status: 400 });
    }

    const siteConfig = await getSiteConfig();
    let settings: QuickRepliesSettings = {
      enabledUsers: [...DEFAULT_QUICK_REPLIES_SETTINGS.enabledUsers],
      userReplies: { ...DEFAULT_QUICK_REPLIES_SETTINGS.userReplies },
    };

    try {
      const parsed =
        typeof siteConfig.quickReplies === "string"
          ? JSON.parse(siteConfig.quickReplies)
          : siteConfig.quickReplies;

      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        settings = {
          enabledUsers: Array.isArray(parsed.enabledUsers)
            ? parsed.enabledUsers
            : ["guillermo.diarte@gmail.com"],
          userReplies:
            typeof parsed.userReplies === "object" && parsed.userReplies
              ? parsed.userReplies
              : { "guillermo.diarte@gmail.com": DEFAULT_QUICK_REPLIES },
        };
      }
    } catch {}

    const isEnabled = settings.enabledUsers.some(
      (e) => e.toLowerCase().trim() === userEmail
    );

    if (!isSuperAdmin && !isEnabled) {
      return NextResponse.json(
        { error: "No tienes habilitado el módulo de Respuestas Rápidas" },
        { status: 403 }
      );
    }

    // Update only the current user's replies (preserving enabledUsers and other users)
    const cleanedUserReplies: Record<string, QuickReply[]> = {};
    for (const [k, v] of Object.entries(settings.userReplies)) {
      if (k.toLowerCase().trim() !== userEmail) {
        cleanedUserReplies[k] = v;
      }
    }
    cleanedUserReplies[userEmail] = replies;

    const updatedSettings: QuickRepliesSettings = {
      enabledUsers: settings.enabledUsers,
      userReplies: cleanedUserReplies,
    };

    const existing = await prisma.systemSettings.findFirst({
      where: { key: "site_quick_replies", sessionId: null },
    });

    if (existing) {
      await prisma.systemSettings.update({
        where: { id: existing.id },
        data: {
          value: JSON.stringify(updatedSettings),
          updatedBy: session.user.email,
        },
      });
    } else {
      await prisma.systemSettings.create({
        data: {
          key: "site_quick_replies",
          value: JSON.stringify(updatedSettings),
          updatedBy: session.user.email,
          sessionId: null,
        },
      });
    }

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/settings");

    return NextResponse.json({ success: true, quickReplies: updatedSettings });
  } catch (error) {
    console.error("Error updating user quick replies:", error);
    return NextResponse.json({ error: "Error al guardar respuestas rápidas" }, { status: 500 });
  }
}
