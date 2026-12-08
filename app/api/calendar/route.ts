import { NextResponse } from 'next/server';
import ical from 'node-ical';

export async function GET() {
  const icsUrl = process.env.FAMILY_CALENDAR_ICS_URL;
  if (!icsUrl) {
    return NextResponse.json({ events: [] });
  }

  try {
    const data = await ical.async.fromURL(icsUrl);
    const now = new Date();
    // Calculate Monday of current week
    const dayOfWeek = now.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(endOfWeek.getDate() + 7);

    const upcoming: { id: string; title: string; start: string; end: string; allDay: boolean }[] = [];

    for (const key of Object.keys(data)) {
      const ev = data[key];
      if (!ev || ev.type !== 'VEVENT') continue;

      const isAllDay = ev.datetype === 'date';
      const title =
        typeof ev.summary === 'string'
          ? ev.summary
          : (ev.summary as { val?: string })?.val || 'Untitled Event';

      if (ev.rrule) {
        const dates = ev.rrule.between(startOfWeek, endOfWeek, true);
        const duration = ev.end && ev.start ? ev.end.getTime() - ev.start.getTime() : 0;
        for (const dt of dates) {
          upcoming.push({
            id: `${ev.uid}-${dt.toISOString()}`,
            title,
            start: dt.toISOString(),
            end: new Date(dt.getTime() + duration).toISOString(),
            allDay: isAllDay,
          });
        }
      } else if (ev.start) {
        const start = new Date(ev.start);
        const end = ev.end ? new Date(ev.end) : start;
        if (end >= startOfWeek && start < endOfWeek) {
          upcoming.push({
            id: ev.uid || key,
            title,
            start: start.toISOString(),
            end: end.toISOString(),
            allDay: isAllDay,
          });
        }
      }
    }

    upcoming.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

    return NextResponse.json({ events: upcoming });
  } catch (err) {
    console.error('Failed to fetch ICS:', err);
    return NextResponse.json({ events: [] }, { status: 500 });
  }
}