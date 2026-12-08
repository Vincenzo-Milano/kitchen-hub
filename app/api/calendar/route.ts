import { NextResponse } from 'next/server';

type ParsedEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
};

function parseIcsDate(raw: string): { date: Date; allDay: boolean } | null {
  const value = raw.split(':').pop()?.trim() || '';
  if (!value) return null;

  // All-day date format: YYYYMMDD
  if (/^\d{8}$/.test(value)) {
    const y = parseInt(value.slice(0, 4), 10);
    const m = parseInt(value.slice(4, 6), 10) - 1;
    const d = parseInt(value.slice(6, 8), 10);
    return { date: new Date(y, m, d), allDay: true };
  }

  // Date-time format: YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const match = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (match) {
    const [, y, m, d, hh, mm, ss, z] = match;
    const date = z
      ? new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss))
      : new Date(+y, +m - 1, +d, +hh, +mm, +ss);
    return { date, allDay: false };
  }

  return null;
}

export async function GET() {
  const icsUrl = process.env.FAMILY_CALENDAR_ICS_URL;
  if (!icsUrl) {
    return NextResponse.json({ events: [] });
  }

  try {
    const res = await fetch(icsUrl, { cache: 'no-store' });
    if (!res.ok) {
      return NextResponse.json({ events: [] }, { status: 500 });
    }

    // Unfold folded ICS lines (RFC 5545)
    const rawText = (await res.text()).replace(/\r?\n[ \t]/g, '');
    const lines = rawText.split(/\r?\n/);

    const now = new Date();
    const dayOfWeek = now.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const startOfWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + diffToMonday
    );
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(endOfWeek.getDate() + 7);

    const upcoming: ParsedEvent[] = [];
    let inEvent = false;
    let uid = '';
    let summary = 'Untitled Event';
    let dtStartRaw = '';
    let dtEndRaw = '';

    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') {
        inEvent = true;
        uid = '';
        summary = 'Untitled Event';
        dtStartRaw = '';
        dtEndRaw = '';
      } else if (line === 'END:VEVENT' && inEvent) {
        inEvent = false;
        const startParsed = parseIcsDate(dtStartRaw);
        if (startParsed) {
          const endParsed = parseIcsDate(dtEndRaw) || startParsed;
          if (endParsed.date >= startOfWeek && startParsed.date < endOfWeek) {
            upcoming.push({
              id: uid || `${summary}-${startParsed.date.toISOString()}`,
              title: summary.replace(/\\,/g, ',').replace(/\\n/g, ' '),
              start: startParsed.date.toISOString(),
              end: endParsed.date.toISOString(),
              allDay: startParsed.allDay,
            });
          }
        }
      } else if (inEvent) {
        if (line.startsWith('UID:')) uid = line.slice(4).trim();
        else if (line.startsWith('SUMMARY:')) summary = line.slice(8).trim();
        else if (line.startsWith('DTSTART')) dtStartRaw = line;
        else if (line.startsWith('DTEND')) dtEndRaw = line;
      }
    }

    upcoming.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
    return NextResponse.json({ events: upcoming });
  } catch (err) {
    console.error('Failed to fetch ICS:', err);
    return NextResponse.json({ events: [] }, { status: 500 });
  }
}