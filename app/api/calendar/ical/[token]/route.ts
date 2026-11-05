import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { generateIcalExport } from "@/lib/ical-utils";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    if (!token) {
      return new Response("Token requerido", { status: 400 });
    }

    const department = await prisma.department.findUnique({
      where: { icalToken: token },
      select: {
        id: true,
        name: true,
        alias: true,
      },
    });

    if (!department) {
      return new Response("Calendario no encontrado", { status: 404 });
    }

    // Fetch active reservations
    const reservations = await prisma.reservation.findMany({
      where: {
        departmentId: department.id,
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
      },
      select: {
        id: true,
        checkIn: true,
        checkOut: true,
        guestName: true,
        status: true,
        source: true,
      },
      orderBy: { checkIn: "asc" },
    });

    const icsContent = generateIcalExport(
      department.alias || department.name,
      reservations
    );

    return new Response(icsContent, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-cache, no-store, max-age=0, must-revalidate",
        "Content-Disposition": `inline; filename="calendario-${department.id}.ics"`,
      },
    });
  } catch (error) {
    console.error("[ICAL_EXPORT_ERROR]", error);
    return new Response("Error al generar calendario", { status: 500 });
  }
}

