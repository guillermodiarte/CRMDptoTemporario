import prisma from "@/lib/prisma";

/**
 * Format a Date object to iCalendar DATE format (YYYYMMDD)
 */
function formatDateToIcal(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * Parses an iCal date string (YYYYMMDD or YYYYMMDDTHHMMSSZ) to UTC Date
 */
function parseIcalDate(val: string): Date | null {
  if (!val) return null;
  const clean = val.trim().replace(/^VALUE=DATE:/i, "").replace(/^.*:/, "");

  if (clean.length === 8 && /^\d{8}$/.test(clean)) {
    const y = parseInt(clean.substring(0, 4), 10);
    const m = parseInt(clean.substring(4, 6), 10) - 1;
    const d = parseInt(clean.substring(6, 8), 10);
    return new Date(Date.UTC(y, m, d, 12, 0, 0));
  }

  // Handle datetime with T: e.g. 20261105T180000Z
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (match) {
    const [, y, m, d, hh, mm, ss] = match;
    return new Date(Date.UTC(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10), parseInt(hh, 10), parseInt(mm, 10), parseInt(ss, 10)));
  }

  const parsed = new Date(clean);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export interface IcalEvent {
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  description?: string;
  status?: string;
}

/**
 * Generates RFC 5545 iCalendar content for exporting department reservations
 * (to be consumed by Booking.com or Airbnb to block dates)
 */
export function generateIcalExport(departmentName: string, reservations: Array<{
  id: string;
  checkIn: Date;
  checkOut: Date;
  guestName: string;
  status: string;
  source: string;
}>): string {
  const now = new Date();
  const dtstamp = formatDateToIcal(now) + "T120000Z";

  let ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Alojamientos Di'Arte//CRM Dpto Temporario//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:Alojamientos Di'Arte - ${departmentName}`,
  ];

  for (const res of reservations) {
    // Only export active dates (do not export cancelled)
    if (res.status === "CANCELLED" || res.status === "NO_SHOW") continue;

    const startStr = formatDateToIcal(new Date(res.checkIn));
    const endStr = formatDateToIcal(new Date(res.checkOut));
    const uid = `res-${res.id}@alojamientosdiarte.com`;
    const summary = "Reservado (Alojamientos Di'Arte)";

    ics.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${startStr}`,
      `DTEND;VALUE=DATE:${endStr}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:Reserva confirmada en CRM Alojamientos Di'Arte`,
      "STATUS:CONFIRMED",
      "END:VEVENT"
    );
  }

  ics.push("END:VCALENDAR");
  return ics.join("\r\n");
}

/**
 * Robust parser for external .ics feeds (Booking.com / Airbnb)
 */
export function parseIcalContent(content: string): IcalEvent[] {
  const events: IcalEvent[] = [];
  // Unfold folded lines (RFC 5545 allows lines ending in CRLF followed by space or tab)
  const unfolded = content.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  let inEvent = false;
  let currentEvent: Partial<IcalEvent> = {};

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      currentEvent = {};
      continue;
    }

    if (line === "END:VEVENT") {
      if (currentEvent.uid && currentEvent.start && currentEvent.end) {
        events.push({
          uid: currentEvent.uid,
          start: currentEvent.start,
          end: currentEvent.end,
          summary: currentEvent.summary || "Reserva Externa (Booking.com)",
          description: currentEvent.description,
          status: currentEvent.status || "CONFIRMED",
        });
      }
      inEvent = false;
      currentEvent = {};
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const keyPart = line.substring(0, colonIdx).toUpperCase();
    const valPart = line.substring(colonIdx + 1);

    if (keyPart === "UID") {
      currentEvent.uid = valPart;
    } else if (keyPart.startsWith("DTSTART")) {
      const parsed = parseIcalDate(valPart);
      if (parsed) currentEvent.start = parsed;
    } else if (keyPart.startsWith("DTEND")) {
      const parsed = parseIcalDate(valPart);
      if (parsed) currentEvent.end = parsed;
    } else if (keyPart === "SUMMARY") {
      currentEvent.summary = valPart;
    } else if (keyPart === "DESCRIPTION") {
      currentEvent.description = valPart;
    } else if (keyPart === "STATUS") {
      currentEvent.status = valPart.toUpperCase();
    }
  }

  return events;
}

/**
 * Synchronizes external calendars (Booking.com & Airbnb) for a department
 */
export async function syncDepartmentCalendars(departmentId: string): Promise<{
  created: number;
  updated: number;
  totalFound: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let totalFound = 0;

  const department = await prisma.department.findUnique({
    where: { id: departmentId },
    include: { session: true },
  });

  if (!department) {
    return { created: 0, updated: 0, totalFound: 0, errors: ["Departamento no encontrado"] };
  }

  const sessionId = department.sessionId;
  if (!sessionId) {
    return { created: 0, updated: 0, totalFound: 0, errors: ["El departamento no tiene sesión asignada"] };
  }

  // Load Settings for Booking Approvals
  const [approvalSetting, hoursSetting, autoCancelSetting] = await Promise.all([
    prisma.systemSettings.findUnique({
      where: { sessionId_key: { sessionId, key: "BOOKING_APPROVAL_ENABLED" } },
    }),
    prisma.systemSettings.findUnique({
      where: { sessionId_key: { sessionId, key: "BOOKING_APPROVAL_HOURS" } },
    }),
    prisma.systemSettings.findUnique({
      where: { sessionId_key: { sessionId, key: "BOOKING_AUTO_CANCEL_EXPIRED" } },
    }),
  ]);

  const approvalEnabled = approvalSetting?.value === "true";
  const approvalHours = parseInt(hoursSetting?.value || "24", 10) || 24;

  const feedsToSync: Array<{ url: string; source: "BOOKING" | "AIRBNB" }> = [];
  if (department.bookingIcalUrl && department.bookingIcalUrl.trim().startsWith("http")) {
    feedsToSync.push({ url: department.bookingIcalUrl.trim(), source: "BOOKING" });
  }
  if (department.airbnbIcalUrl && department.airbnbIcalUrl.trim().startsWith("http")) {
    feedsToSync.push({ url: department.airbnbIcalUrl.trim(), source: "AIRBNB" });
  }

  if (feedsToSync.length === 0) {
    return { created: 0, updated: 0, totalFound: 0, errors: ["No hay URLs de calendario iCal configuradas para este departamento"] };
  }

  for (const feed of feedsToSync) {
    try {
      const res = await fetch(feed.url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; AlojamientosDiArteCRM/3.0; +https://alojamientosdiarte.com)",
        },
        cache: "no-store",
      });

      if (!res.ok) {
        errors.push(`Error al descargar calendario ${feed.source}: HTTP ${res.status}`);
        continue;
      }

      const icalText = await res.text();
      const events = parseIcalContent(icalText);
      totalFound += events.length;

      for (const ev of events) {
        // Look up by externalUid
        const existing = await prisma.reservation.findFirst({
          where: {
            externalUid: ev.uid,
            departmentId: department.id,
          },
        });

        // Calculate nights and estimated total amount based on basePrice
        const diffMs = ev.end.getTime() - ev.start.getTime();
        const nights = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
        const estimatedTotal = nights * (department.basePrice || 0);

        if (!existing) {
          // If status is explicitly cancelled in feed, skip creating
          if (ev.status === "CANCELLED") continue;

          // Guest name extraction from summary (Booking format usually "CLOSED - Not available" or "Booking.com - Nombre Huésped")
          let guestName = "Reserva Booking.com";
          if (ev.summary && ev.summary.toLowerCase().includes("not available")) {
            guestName = "Bloqueo Booking.com";
          } else if (ev.summary && ev.summary.trim()) {
            guestName = ev.summary.replace(/^(Booking\.com|Airbnb|CLOSED)\s*[-:]?\s*/i, "").trim() || "Reserva Booking.com";
          }

          // Deposit deadline if approvals is enabled
          const depositDeadline = approvalEnabled && feed.source === "BOOKING"
            ? new Date(Date.now() + approvalHours * 3600 * 1000)
            : null;

          const initialStatus = approvalEnabled && feed.source === "BOOKING"
            ? "PENDING_APPROVAL"
            : "CONFIRMED";

          await prisma.reservation.create({
            data: {
              departmentId: department.id,
              source: feed.source,
              status: initialStatus,
              guestName,
              guestPeopleCount: Math.min(2, department.maxPeople || 2),
              bedsRequired: 1,
              checkIn: ev.start,
              checkOut: ev.end,
              totalAmount: estimatedTotal,
              depositAmount: 0,
              cleaningFee: department.cleaningFee || 0,
              amenitiesFee: 0,
              paymentStatus: "UNPAID",
              notes: `Sincronizado vía iCal (${feed.source}). UID: ${ev.uid}`,
              externalUid: ev.uid,
              depositDeadline,
              sessionId,
            },
          });
          createdCount++;
        } else {
          // Check if dates changed or cancelled
          const datesChanged =
            existing.checkIn.getTime() !== ev.start.getTime() ||
            existing.checkOut.getTime() !== ev.end.getTime();

          if (ev.status === "CANCELLED" && existing.status !== "CANCELLED") {
            await prisma.reservation.update({
              where: { id: existing.id },
              data: { status: "CANCELLED" },
            });
            updatedCount++;
          } else if (datesChanged) {
            await prisma.reservation.update({
              where: { id: existing.id },
              data: {
                checkIn: ev.start,
                checkOut: ev.end,
                totalAmount: estimatedTotal,
              },
            });
            updatedCount++;
          }
        }
      }
    } catch (err: any) {
      console.error(`Error syncing ${feed.source}:`, err);
      errors.push(`Fallo al procesar ${feed.source}: ${err.message || String(err)}`);
    }
  }

  return { created: createdCount, updated: updatedCount, totalFound, errors };
}

