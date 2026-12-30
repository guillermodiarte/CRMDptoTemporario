"use client";

import { useState, useEffect } from "react";
import { useTheme } from "next-themes";
import { Department, Expense } from "@prisma/client";
import { Pencil, Trash2, Plus, Trash, Image as ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpenseForm } from "./expense-form";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useRef } from "react";
import { toPng } from "html-to-image";
import jsPDF from "jspdf";
import { PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, LabelList } from 'recharts';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { MonthSelector } from "./month-selector";
import { FinanceActions } from "./finance-actions";
import { formatCurrency, formatAxisNumber } from "@/lib/utils";
import { useRouter } from "next/navigation";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface FinanceViewProps {
  expenses: (Expense & { department: { name: string } | null; paymentReceiver?: { id: string; name: string } | null })[];
  departments: Department[];
  monthlyStats: any[];
  distribution: any[];
  summary: { totalIncome: number; totalExpense: number; netProfit: number };
  reservations?: any[];
  role?: string;
  date?: Date;
  platformStats?: any[];
  departmentStats?: any[];
  startYear?: number;
  endYear?: number;
  receivers?: { id: string; name: string; accountInfo?: string | null }[];
  globalCashBalance?: number;
}

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042'];

const PLATFORM_COLORS: Record<string, string> = {
  'AIRBNB': '#FF5A5F', // Airbnb Red
  'BOOKING': '#003580', // Booking Blue
  'DIRECT': '#10b981',  // Green
  'OTHER': '#888888'
};

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-xl text-sm">
        {label && <p className="font-semibold text-slate-800 dark:text-slate-100 mb-1">{label}</p>}
        {payload.map((entry: any, i: number) => (
          <p key={i} style={{ color: entry.color }} className="">
            {entry.name}: {typeof entry.value === 'number' ? formatCurrency(entry.value) : entry.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

export function FinanceView({ expenses, departments, monthlyStats, distribution, summary, role, date = new Date(), departmentStats = [], platformStats = [], startYear, endYear, reservations = [], receivers = [], globalCashBalance = 0 }: FinanceViewProps) {

  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<any>(null);
  const isVisualizer = role === 'VISUALIZER';

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const tooltipCursorFill = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';

  const [isPdfExporting, setIsPdfExporting] = useState(false);
  const pdfRef = useRef<HTMLDivElement>(null);

  const handleExportPDF = async () => {
    if (!pdfRef.current) return;
    setIsPdfExporting(true);
    // Wait for render updates (labels, hiding buttons)
    await new Promise(resolve => setTimeout(resolve, 500));

    try {
      const dataUrl = await toPng(pdfRef.current, {
        cacheBust: true,
        pixelRatio: 2, // Improve quality
        backgroundColor: "#ffffff",
        // filter out elements if needed, but we handle it via state
      });

      const pdf = new jsPDF("p", "mm", "a4");
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      const imgProps = pdf.getImageProperties(dataUrl);
      const imgWidth = pdfWidth;
      const imgHeight = (imgProps.height * imgWidth) / imgProps.width;

      let heightLeft = imgHeight;
      let position = 0;

      pdf.addImage(dataUrl, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pdfHeight;

      while (heightLeft >= 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pdfHeight;
      }

      const fileName = `Finanzas_${format(date, "MMMM_yyyy", { locale: es })}.pdf`;
      pdf.save(fileName);

    } catch (err) {
      console.error("Error exporting PDF", err);
      alert("Error al exportar PDF");
    } finally {
      setIsPdfExporting(false);
    }
  };

  const supplyExpenses = expenses.filter(e => e.type === 'SUPPLY');
  const taxExpenses = expenses.filter(e => e.type === 'TAX');
  const commissionExpenses = expenses.filter(e => e.type === 'COMMISSION');

  const onEdit = (expense: any) => {
    setEditingExpense(expense);
    setOpen(true);
  };

  const onDelete = async (id: string) => {
    setIsDeleting(true);
    try {
      await fetch(`/api/expenses/${id}`, { method: "DELETE" });
      router.refresh();
      setDeleteId(null);
    } catch (error) {
      alert("Error eliminando");
    } finally {
      setIsDeleting(false);
    }
  };

  const onAddWithType = (type: string) => {
    setEditingExpense({
      type,
      description: "",
      amount: 0,
      quantity: 1,
      unitPrice: 0,
      departmentId: "global",
    });
    setOpen(true);
  };


  const cleaningExpensesList = reservations
    .filter(r => r.paymentStatus === 'PAID' && r.status !== 'NO_SHOW' && (r.cleaningFee || 0) > 0)
    .map(r => ({
      id: r.id,
      date: r.checkIn,
      description: r.guestName,
      department: departments.find(d => d.id === r.departmentId),
      amount: r.cleaningFee,
      isCleaning: true
    }));

  const renderExpenseTable = (list: any[], title: string, showDetails: boolean = false, defaultType?: string, isCleaning: boolean = false) => {
    const totalAmount = list.reduce((acc, curr) => acc + (curr.amount || 0), 0);
    
    return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-lg">{title}</CardTitle>
        {!isVisualizer && defaultType && !isPdfExporting && (
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => onAddWithType(defaultType)}>
            <Plus className="h-3 w-3" /> <span className="sr-only sm:not-sr-only sm:inline-block">Agregar</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className={`p-0 ${isPdfExporting ? '' : 'overflow-auto max-h-[400px]'}`}>
        {/* Desktop Table */}
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[80px]">Fecha</TableHead>
                <TableHead>Detalle</TableHead>
                {showDetails && <TableHead className="text-right text-xs">Cant.</TableHead>}
                {showDetails && <TableHead className="text-right text-xs">P. Unit</TableHead>}
                <TableHead className="text-right">Total</TableHead>
                {!isVisualizer && !isPdfExporting && !isCleaning && <TableHead className="w-[90px]"></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((exp) => (
                <TableRow key={exp.id} className="group">
                  <TableCell className="text-xs">{format(new Date(exp.date), "dd/MM")}</TableCell>
                  <TableCell className="text-xs">
                    <div className="font-medium truncate max-w-[120px] lg:max-w-none">{exp.description}</div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className="text-muted-foreground text-[10px]">{exp.department?.name || "Global"}</span>
                      {exp.paidFromCash && (
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-medium">
                          💵 Caja
                        </span>
                      )}
                      {!exp.paidFromCash && exp.paymentReceiver && (
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-medium">
                          {exp.paymentReceiver.name}
                        </span>
                      )}
                      {exp.receiptImage && (
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt({ url: exp.receiptImage, title: exp.description })}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-sky-50 hover:bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 font-medium cursor-pointer transition-colors"
                          title="Ver comprobante"
                        >
                          <ImageIcon className="w-2.5 h-2.5" />
                          Comprobante
                        </button>
                      )}
                    </div>
                  </TableCell>
                  {showDetails && <TableCell className="text-right text-xs">{exp.quantity || 1}</TableCell>}
                  {showDetails && <TableCell className="text-right text-xs">{formatCurrency(exp.unitPrice || 0)}</TableCell>}
                  <TableCell className="text-right text-xs font-medium">{formatCurrency(exp.amount)}</TableCell>
                  {!isVisualizer && !isPdfExporting && !isCleaning && (
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onEdit(exp)}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-red-500 hover:text-red-600" onClick={() => setDeleteId(exp.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {list.length === 0 && (
                <TableRow>
                  <TableCell colSpan={showDetails ? (isVisualizer ? 5 : 6) : (isVisualizer ? 3 : 4)} className="text-center text-xs text-muted-foreground h-16">
                    Sin movimientos
                  </TableCell>
                </TableRow>
              )}
              {list.length > 0 && (
                <TableRow className="bg-muted/50 font-medium">
                  <TableCell colSpan={showDetails ? 4 : 2} className="text-right">Total:</TableCell>
                  <TableCell className="text-right text-red-600">-{formatCurrency(totalAmount)}</TableCell>
                  {!isVisualizer && !isPdfExporting && !isCleaning && <TableCell></TableCell>}
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile List View - Hide on PDF */}
        <div className={`md:hidden ${isPdfExporting ? 'hidden' : ''}`}>
          {list.map((exp) => (
            <div key={exp.id} className="p-3 border-b last:border-0 flex justify-between items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm whitespace-normal break-words leading-tight">{exp.description}</div>
                <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground mt-0.5">
                  <span>{format(new Date(exp.date), "dd/MM")} • {exp.department?.name || "Global"}</span>
                  {exp.paidFromCash && (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-medium">
                      💵 Caja
                    </span>
                  )}
                  {!exp.paidFromCash && exp.paymentReceiver && (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-medium">
                      {exp.paymentReceiver.name}
                    </span>
                  )}
                  {exp.receiptImage && (
                    <button
                      type="button"
                      onClick={() => setPreviewReceipt({ url: exp.receiptImage, title: exp.description })}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-sky-50 hover:bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 font-medium cursor-pointer"
                    >
                      <ImageIcon className="w-2.5 h-2.5" />
                      Comprobante
                    </button>
                  )}
                </div>
                {showDetails && ((exp.quantity || 0) > 1 || (exp.unitPrice || 0) > 0) && (
                  <div className="text-[10px] text-muted-foreground mt-1">
                    {exp.quantity || 1} x {formatCurrency(exp.unitPrice || 0)}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="font-bold text-sm text-red-600">-${exp.amount}</div>
                {!isVisualizer && !isCleaning && (
                  <div className="flex justify-end gap-1 mt-1">
                    <Button variant="outline" size="sm" onClick={() => onEdit(exp)} className="h-8 px-3 text-xs">
                      Editar
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => setDeleteId(exp.id)} className="h-8 w-8 p-0">
                      <Trash className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {list.length === 0 && (
            <div className="text-center py-6 text-xs text-muted-foreground">
              Sin movimientos
            </div>
          )}
          {list.length > 0 && (
            <div className="p-3 border-t bg-muted/30 flex justify-between items-center">
              <div className="font-bold text-sm">Total</div>
              <div className="font-bold text-sm text-red-600">-{formatCurrency(totalAmount)}</div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

  // Determine default date for new expenses
  const today = new Date();
  const isCurrentMonth = date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
  const formDefaultDate = isCurrentMonth ? today : date;

  return (
    <div className="space-y-6" ref={pdfRef}>
      <div className="flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="w-full md:w-auto">
          {isPdfExporting && (
            <h1 className="text-2xl font-bold text-center mb-4 uppercase">
              Finanzas mes de {format(date, "MMMM", { locale: es })} del año {format(date, "yyyy")}
            </h1>
          )}
          {!isPdfExporting && <h2 className="text-3xl font-bold tracking-tight">Finanzas</h2>}
          <div className="mt-2 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {!isPdfExporting && <MonthSelector startYear={startYear} endYear={endYear} />}
            {!isPdfExporting && !isVisualizer && (
              <FinanceActions expenses={expenses} departments={departments} receivers={receivers} date={date} onExportPDF={handleExportPDF} />
            )}
          </div>
        </div>

        <div className={isPdfExporting ? "hidden" : "w-full md:w-auto"}>
          {!isVisualizer && isMounted && (
            <Dialog open={open} onOpenChange={(val) => {
              setOpen(val);
              if (!val) setEditingExpense(null);
            }}>
              <DialogTrigger asChild>
                <Button onClick={() => setEditingExpense(null)} className="w-full md:w-auto">
                  <Plus className="mr-2 h-4 w-4" /> Agregar Gasto
                </Button>
              </DialogTrigger>
              <DialogContent
                className="sm:max-w-xl md:max-w-2xl"
                onCloseAutoFocus={(e) => e.preventDefault()}
                onPointerDownOutside={(e) => e.preventDefault()}
                onInteractOutside={(e) => e.preventDefault()}
                onEscapeKeyDown={(e) => e.preventDefault()}
              >
                <DialogHeader>
                  <DialogTitle>{editingExpense?.id ? "Editar Gasto" : "Agregar Gasto"}</DialogTitle>
                </DialogHeader>
                <ExpenseForm
                  departments={departments}
                  setOpen={setOpen}
                  initialData={editingExpense}
                  defaultDate={formDefaultDate}
                  receivers={receivers}
                  globalCashBalance={globalCashBalance}
                />
              </DialogContent>
            </Dialog>
          )}
        </div>

        {isMounted && previewReceipt && (
          <div
            className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4"
            onClick={() => setPreviewReceipt(null)}
          >
            <button
              type="button"
              onClick={() => setPreviewReceipt(null)}
              className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-2 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="max-w-3xl max-h-[85vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
              <img
                src={previewReceipt.url}
                alt={previewReceipt.title}
                className="max-w-full max-h-[78vh] object-contain rounded-xl shadow-2xl bg-black"
              />
              <p className="text-white/80 text-xs sm:text-sm font-medium bg-black/50 px-3 py-1 rounded-full">
                {previewReceipt.title}
              </p>
            </div>
          </div>
        )}

        {isMounted && (
          <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
            <AlertDialogContent onCloseAutoFocus={(e) => e.preventDefault()}>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar gasto?</AlertDialogTitle>
                <AlertDialogDescription>Esta acción no se puede deshacer.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={() => deleteId && onDelete(deleteId)} className="bg-red-600">
                  {isDeleting ? "Eliminando..." : "Eliminar"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid gap-2 grid-cols-3 md:gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="p-2 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-base md:text-sm font-bold leading-tight md:leading-none text-center md:text-left">
              <span className="md:hidden">Ingresos</span>
              <span className="hidden md:inline">Ingresos Totales (Mes)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2 md:p-6 pt-0 md:pt-0 text-center md:text-left">
            <div className="text-xl md:text-2xl font-bold text-green-600 truncate tracking-tight">
              <span className="md:hidden">+{formatCurrency(summary.totalIncome, 'ARS', 0)}</span>
              <span className="hidden md:inline">+{formatCurrency(summary.totalIncome)}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-2 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-base md:text-sm font-bold leading-tight md:leading-none text-center md:text-left">
              <span className="md:hidden">Gastos</span>
              <span className="hidden md:inline">Gastos Totales (Mes)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2 md:p-6 pt-0 md:pt-0 text-center md:text-left">
            <div className="text-xl md:text-2xl font-bold text-red-600 truncate tracking-tight">
              <span className="md:hidden">-{formatCurrency(summary.totalExpense, 'ARS', 0)}</span>
              <span className="hidden md:inline">-{formatCurrency(summary.totalExpense)}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-2 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-base md:text-sm font-bold leading-tight md:leading-none text-center md:text-left">
              <span className="md:hidden">Ganancia</span>
              <span className="hidden md:inline">Ganancia Neta (Mes)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2 md:p-6 pt-0 md:pt-0 text-center md:text-left">
            <div className="text-xl md:text-2xl font-bold text-blue-600 truncate tracking-tight">
              <span className="md:hidden">{formatCurrency(summary.netProfit, 'ARS', 0)}</span>
              <span className="hidden md:inline">{formatCurrency(summary.netProfit)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top Charts Row */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Ganancia por Departamento (Mes)</CardTitle>
          </CardHeader>
          <CardContent className="pl-2">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={departmentStats}>
                <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => formatAxisNumber(value)} width={80} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: tooltipCursorFill }} />
                <Legend />
                <Bar dataKey="income" name="Ingresos" fill="#22c55e" radius={[4, 4, 0, 0]} isAnimationActive={!isPdfExporting}>
                  {isPdfExporting && <LabelList dataKey="income" position="top" formatter={(val: any) => `$${val}`} fontSize={10} />}
                </Bar>
                <Bar dataKey="profit" name="Ganancia" fill="#3b82f6" radius={[4, 4, 0, 0]} isAnimationActive={!isPdfExporting}>
                  {isPdfExporting && <LabelList dataKey="profit" position="top" formatter={(val: any) => `$${val}`} fontSize={10} />}
                </Bar>
                <Bar dataKey="expense" name="Gastos" fill="#ef4444" radius={[4, 4, 0, 0]} isAnimationActive={!isPdfExporting}>
                  {isPdfExporting && <LabelList dataKey="expense" position="top" formatter={(val: any) => `$${val}`} fontSize={10} />}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Gastos por Tipo (Mes)</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={distribution.map(d => ({
                    ...d,
                    name: d.name === "COMMISSION" ? "Comisión" :
                      d.name === "TAX" ? "Impuestos" :
                        d.name === "SUPPLY" ? "Insumos" :
                          d.name === "Limpieza" ? "Limpieza" : d.name
                  }))}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  fill="#8884d8"
                  paddingAngle={5}
                  dataKey="value"
                  label={isPdfExporting ? (props: any) => {
                    const { name, percent, value, x, y, cx } = props;
                    return (
                      <text x={x} y={y} fill="#333" textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" fontSize={10}>
                        <tspan x={x} dy="-0.5em" fontWeight="bold">{`${name} ${(percent * 100).toFixed(0)}%`}</tspan>
                        <tspan x={x} dy="1.2em">{formatCurrency(value)}</tspan>
                      </text>
                    );
                  } : undefined}
                  isAnimationActive={!isPdfExporting}
                >
                  {distribution.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: any) => formatCurrency(value)} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Global Anual (Ingresos vs Gastos)</CardTitle>
          </CardHeader>
          <CardContent className="pl-2">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={monthlyStats}>
                <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => formatAxisNumber(value)} width={80} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: tooltipCursorFill }} />
                <Legend />
                <Bar dataKey="income" name="Ingresos" fill="#22c55e" radius={[4, 4, 0, 0]} isAnimationActive={!isPdfExporting}>
                </Bar>
                <Bar dataKey="expense" name="Gastos" fill="#ef4444" radius={[4, 4, 0, 0]} isAnimationActive={!isPdfExporting}>
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Middle Row: Platform Chart, Tax, Commission */}
      <div className="grid gap-4 md:grid-cols-1 lg:grid-cols-3">
        {/* Platform Pie Chart */}
        <Card className="col-span-1">
          <CardHeader>
            <CardTitle>Reservas por Plataforma</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={platformStats}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  fill="#8884d8"
                  paddingAngle={5}
                  dataKey="value"
                  label={isPdfExporting ? (props: any) => {
                    const { name, percent, value, x, y, cx } = props;
                    return (
                      <text x={x} y={y} fill="#333" textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" fontSize={10}>
                        <tspan x={x} dy="-0.5em" fontWeight="bold">{`${name} ${(percent * 100).toFixed(0)}%`}</tspan>
                        <tspan x={x} dy="1.2em">{value} reservas</tspan>
                      </text>
                    );
                  } : undefined}
                  isAnimationActive={!isPdfExporting}
                >
                  {platformStats.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={PLATFORM_COLORS[entry.name] || PLATFORM_COLORS['OTHER']}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: any, name: any) => [
                    `${value} reservas`,
                    name === 'AIRBNB' ? 'Airbnb' : name === 'BOOKING' ? 'Booking' : name === 'DIRECT' ? 'Directo' : name
                  ]}
                />
                <Legend formatter={(val) => {
                  const label = val === 'AIRBNB' ? 'Airbnb' : val === 'BOOKING' ? 'Booking' : val === 'DIRECT' ? 'Directo' : val;
                  const count = platformStats.find(p => p.name === val)?.value || 0;
                  return `${label} (${count})`;
                }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Tax Table */}
        <div className="col-span-1">
          {renderExpenseTable(taxExpenses, "Impuestos y Servicios", false, "TAX")}
        </div>

        {/* Commission Table */}
        <div className="col-span-1">
          {renderExpenseTable(commissionExpenses, "Comisiones Booking/Airbnb", false, "COMMISSION")}
        </div>

        {/* Supply Table (Span 2 columns) */}
        <div className="col-span-1 lg:col-span-2">
          {renderExpenseTable(supplyExpenses, "Insumos y Mantenimiento", true, "SUPPLY")}
        </div>

        {/* Cleaning Table */}
        <div className="col-span-1">
          {renderExpenseTable(cleaningExpensesList, "Gastos de Limpieza", false, undefined, true)}
        </div>
      </div>
    </div>
  );
}
