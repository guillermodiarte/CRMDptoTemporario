import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { auth } from "@/auth";
import { requireSessionId } from "@/lib/auth-helper";
import { syncDepartmentCalendars } from "@/lib/ical-utils";
import { revalidatePath } from "next/cache";

export async function POST(req: Request) {
  const session = await auth();
  if (!session) return new NextResponse("Unauthorized", { status: 401 });

  try {
    const sessionId = await requireSessionId();
    const body = await req.json().catch(() => ({}));
    const { departmentId } = body;

    let targetDepartments: string[] = [];
    if (departmentId) {
      targetDepartments = [departmentId];
    } else {
      const depts = await prisma.department.findMany({
        where: {
          sessionId,
          isActive: true,
          OR: [
            { bookingIcalUrl: { not: null } },
            { airbnbIcalUrl: { not: null } },
          ],
        },
        select: { id: true },
      });
      targetDepartments = depts.map((d) => d.id);
    }

    if (targetDepartments.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No hay departamentos con calendarios externos configurados.",
        created: 0,
        updated: 0,
      });
    }

    let totalCreated = 0;
    let totalUpdated = 0;
    let totalFound = 0;
    const allErrors: string[] = [];

    for (const dId of targetDepartments) {
      const res = await syncDepartmentCalendars(dId);
      totalCreated += res.created;
      totalUpdated += res.updated;
      totalFound += res.totalFound;
      if (res.errors.length > 0) {
        allErrors.push(...res.errors);
      }
    }

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    revalidatePath("/dashboard/reservations");
    revalidatePath("/dashboard/approvals");

    return NextResponse.json({
      success: true,
      created: totalCreated,
      updated: totalUpdated,
      totalFound,
      errors: allErrors,
    });
  } catch (error) {
    console.error("[CALENDAR_SYNC_ERROR]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}

