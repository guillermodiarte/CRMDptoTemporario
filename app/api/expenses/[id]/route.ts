import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { NextResponse } from "next/server";
import { requireSessionId } from "@/lib/auth-helper";
import { revalidatePath } from "next/cache";
import { parseFlexibleNumber } from "@/lib/utils";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    // @ts-ignore
    if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 });

    const { id } = await params;
    const body = await req.json();
    const { type, description, amount, departmentId, date, quantity, unitPrice, isDeleted, paymentReceiverId, paidFromCash, receiptImage } = body;


    const sessionId = await requireSessionId();
    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing || existing.sessionId !== sessionId) {
      return new NextResponse("Not Found or Access Denied", { status: 404 });
    }

    let cleanIsDeleted: boolean | undefined = undefined;
    if (typeof isDeleted === "boolean") {
      cleanIsDeleted = isDeleted;
    } else if (typeof isDeleted === "string") {
      const s = isDeleted.trim().toUpperCase();
      cleanIsDeleted = s === "SI" || s === "SÍ" || s === "YES" || s === "TRUE" || s === "1";
    }

    const expense = await prisma.expense.update({
      where: { id },
      data: {
        type,
        description,
        amount: parseFlexibleNumber(amount),
        quantity: quantity !== undefined && quantity !== null && quantity !== "" ? parseFlexibleNumber(quantity) : null,
        unitPrice: unitPrice !== undefined && unitPrice !== null && unitPrice !== "" ? parseFlexibleNumber(unitPrice) : null,
        departmentId: departmentId || null,
        paymentReceiverId: paidFromCash ? null : (paymentReceiverId !== undefined ? (paymentReceiverId || null) : undefined),
        paidFromCash: paidFromCash !== undefined ? !!paidFromCash : undefined,
        receiptImage: receiptImage !== undefined ? (receiptImage || null) : undefined,
        date: date ? new Date(`${date}T12:00:00`) : undefined,
        isDeleted: cleanIsDeleted,
      },
    });

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/finance");
    revalidatePath("/dashboard/balance");

    return NextResponse.json(expense);
  } catch (error) {
    console.log("[EXPENSE_PATCH]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    // @ts-ignore
    if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 });

    const { id } = await params;

    const sessionId = await requireSessionId();
    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing || existing.sessionId !== sessionId) {
      return new NextResponse("Not Found or Access Denied", { status: 404 });
    }

    // Hard delete
    const expense = await prisma.expense.delete({
      where: { id },
    });

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/finance");
    revalidatePath("/dashboard/balance");

    return NextResponse.json(expense);
  } catch (error) {
    console.log("[EXPENSE_DELETE]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
