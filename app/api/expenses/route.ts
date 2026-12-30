import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { NextResponse } from "next/server";
import { requireSessionId } from "@/lib/auth-helper";
import { revalidatePath } from "next/cache";
import { parseFlexibleNumber } from "@/lib/utils";

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session) return new NextResponse("Unauthorized", { status: 401 });

    const sessionId = await requireSessionId();
    const expenses = await prisma.expense.findMany({
      where: { sessionId, isDeleted: false },

      orderBy: { date: 'desc' },
      include: { department: { select: { name: true } } }
    });

    return NextResponse.json(expenses);
  } catch (error) {
    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    // @ts-ignore
    if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 });

    const body = await req.json();
    const sessionId = await requireSessionId();
    const { type, description, amount, departmentId, date, quantity, unitPrice, isDeleted, paymentReceiverId, paidFromCash, receiptImage } = body;

    let cleanIsDeleted = false;
    if (typeof isDeleted === "boolean") {
      cleanIsDeleted = isDeleted;
    } else if (typeof isDeleted === "string") {
      const s = isDeleted.trim().toUpperCase();
      cleanIsDeleted = s === "SI" || s === "SÍ" || s === "YES" || s === "TRUE" || s === "1";
    }

    const expense = await prisma.expense.create({
      data: {
        type,
        description,
        amount: parseFlexibleNumber(amount),
        quantity: quantity ? parseFlexibleNumber(quantity) : 1,
        unitPrice: unitPrice ? parseFlexibleNumber(unitPrice) : null,
        departmentId: departmentId || null,
        paymentReceiverId: paidFromCash ? null : (paymentReceiverId || null),
        paidFromCash: !!paidFromCash,
        receiptImage: receiptImage || null,
        date: date ? new Date(`${date}T12:00:00`) : new Date(),
        isDeleted: cleanIsDeleted,
        sessionId
      }
    });

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/finance");
    revalidatePath("/dashboard/balance");

    return NextResponse.json(expense);
  } catch (error) {
    console.log("[EXPENSE_POST]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
