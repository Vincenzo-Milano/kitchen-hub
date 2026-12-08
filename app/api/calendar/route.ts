import { NextResponse } from 'next/server';

type ParsedEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
};

const FAMILY_TZ = process.env.FAMILY_TIMEZONE || 'America/Toronto';

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second)
  );
  return asUtc - date.getTime();
}

function zonedWallTimeToUtc(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  ss: number,
  timeZone: string
): Date {
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  const offset1 = getTimeZoneOffsetMs(utcGuess, timeZone);
  const adjusted = new Date(utcGuess.getTime() - offset1);
  const offset2 = getTimeZoneOffsetMs(adjusted, timeZone);
  return new Date(utcGuess.getTime() - offset2);
}

function parseIcsDate(
  raw: string,
  tzidParam?: string
): { date: Date; allDay: boolean } | null {
  const clean = raw.trim();

  // All-day format: YYYYMMDD -> anchor at noon local time so it never drifts across days
  if (/^\d{8}$/.test(clean)) {
    const year = Number(clean.slice(0, 4));
    const month = Number(clean.slice(4, 6));
    const day = Number(clean.slice(6, 8));
    return {
      date: zonedWallTimeToUtc(year, month, day, 12, 0, 0, FAMILY_TZ),
      allDay: true,
    };
  }

  // Date-time format: YYYYMMDDTHHMMSS or YYYYMMDDTHHMMSSZ
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!match) return null;

  const [, y, m, d, hh, mm, ss, z] = match;
  if (z === 'Z') {
    return {
      date: new Date(
        Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      ),
      allDay: false,
    };
  }

  // Resolve wall time in the event's TZID (or fallback to FAMILY_TZ) instead of Vercel's UTC
  let targetTz = FAMILY_TZ;
  if (tzidParam) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tzidParam });
      targetTz = tzidParam;
    } catch {
      targetTz = FAMILY_TZ;
    }
  }

  return {
    date: zonedWallTimeToUtc(
      Number(y),
      Number(m),
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss),
      targetTz
    ),
    allDay: false,
  };
}

function parseIcsFeed(icsText: string, sourceIndex: number): ParsedEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events: ParsedEvent[] = [];
  let inEvent = false;
  let uid = '';
  let summary = '';
  let dtStart = '';
  let dtStartTz = '';
  let dtEnd = '';
  let dtEndTz = '';

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      dtStart = '';
      dtStartTz = '';
      dtEnd = '';
      dtEndTz = '';
      continue;
    }

    if (line === 'END:VEVENT' && inEvent) {
      inEvent = false;
      const startParsed = parseIcsDate(dtStart, dtStartTz);
      if (!startParsed) continue;

      const endParsed = dtEnd ? parseIcsDate(dtEnd, dtEndTz || dtStartTz) : startParsed;
      events.push({
        id: `${sourceIndex}-${uid || `${dtStart}-${summary}`}`,
        title:
          summary
            .replace(/\\,/g, ',')
            .replace(/\\;/g, ';')
            .replace(/\\n/gi, ' ')
            .trim() || 'Busy',
        start: startParsed.date.toISOString(),
        end: (endParsed ? endParsed.date : startParsed.date).toISOString(),
        allDay: startParsed.allDay,
      });
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const keyPart = line.slice(0, colonIdx);
    const valuePart = line.slice(colonIdx + 1);
    const [rawProp, ...params] = keyPart.split(';');
    const propName = rawProp.toUpperCase();

    const tzParam = params
      .find((p) => p.toUpperCase().startsWith('TZID='))
      ?.slice(5)
      .replace(/^"|"$/g, '');

    if (propName === 'UID') uid = valuePart;
    else if (propName === 'SUMMARY') summary = valuePart;
    else if (propName === 'DTSTART') {
      dtStart = valuePart;
      if (tzParam) dtStartTz = tzParam;
    } else if (propName === 'DTEND') {
      dtEnd = valuePart;
      if (tzParam) dtEndTz = tzParam;
    }
  }

  return events;
}

export async function GET() {
  const rawUrls = [
    ...(process.env.FAMILY_CALENDAR_ICS_URL || '').split(','),
    process.env.APPLE_CALENDAR_ICS_URL || '',
  ]
    .map((u) => u.trim().replace(/^webcal:\/\//i, 'https://'))
    .filter(Boolean);

  if (rawUrls.length === 0) {
    return NextResponse.json({ events: [] });
  }

  try {
    const results = await Promise.allSettled(
      rawUrls.map(async (url, idx) => {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return [];
        const text = await res.text();
        return parseIcsFeed(text, idx);
      })
    );

    const allEvents = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

    // Compute current week window anchored in FAMILY_TZ
    const now = new Date();
    const localNowStr = now.toLocaleString('en-US', { timeZone: FAMILY_TZ });
    const localNow = new Date(localNowStr);
    const day = localNow.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;

    const windowStart = zonedWallTimeToUtc(
      localNow.getFullYear(),
      localNow.getMonth() + 1,
      localNow.getDate() + diffToMonday - 1,
      0,
      0,
      0,
      FAMILY_TZ
    );
    const windowEnd = zonedWallTimeToUtc(
      localNow.getFullYear(),
      localNow.getMonth() + 1,
      localNow.getDate() + diffToMonday + 7,
      23,
      59,
      59,
      FAMILY_TZ
    );

    const weekEvents = allEvents
      .filter((ev) => {
        const d = new Date(ev.start);
        return d >= windowStart && d <= windowEnd;
      })
      .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

    return NextResponse.json({ events: weekEvents });
  } catch (error) {
    console.error('Calendar fetch error:', error);
    return NextResponse.json({ events: [] });
  }
}