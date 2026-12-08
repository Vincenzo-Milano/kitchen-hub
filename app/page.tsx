'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase, KitchenItem } from '@/lib/supabase';
import {
  Home,
  Sun,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudSun,
  Plus,
  Check,
  Trash2,
  RefreshCw,
  ExternalLink,
  Clock,
  Calendar as CalendarIcon,
} from 'lucide-react';

type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
};

type HourlySlot = {
  label: string;
  temp: number;
  code: number;
};

type WeatherData = {
  temp: number;
  high: number;
  low: number;
  code: number;
  hourly: HourlySlot[];
};

function getWeatherInfo(code: number) {
  if (code === 0) return { label: 'Clear Sky', Icon: Sun, color: 'text-amber-500' };
  if (code <= 3) return { label: 'Partly Sunny', Icon: CloudSun, color: 'text-amber-500' };
  if (code <= 48) return { label: 'Cloudy', Icon: Cloud, color: 'text-slate-400' };
  if (code <= 67 || (code >= 80 && code <= 82))
    return { label: 'Rain', Icon: CloudRain, color: 'text-sky-500' };
  if (code <= 86) return { label: 'Snow', Icon: CloudSnow, color: 'text-sky-400' };
  return { label: 'Cloudy', Icon: CloudSun, color: 'text-amber-500' };
}

function getGroceryCategory(text: string): { label: string; style: string } {
  const lower = text.toLowerCase();
  if (/(milk|egg|yogurt|cheese|butter|cream|whey)/.test(lower))
    return { label: 'Dairy', style: 'bg-sky-50 text-sky-600 border-sky-200/80' };
  if (/(bread|bagel|bun|tortilla|croissant|muffin|pita)/.test(lower))
    return { label: 'Bakery', style: 'bg-amber-50 text-amber-700 border-amber-200/80' };
  if (
    /(apple|banana|berr|strawberr|blueberr|avocado|spinach|kale|lettuce|tomato|potato|onion|garlic|pepper|fruit|veg|broccoli|carrot)/.test(
      lower
    )
  )
    return { label: 'Produce', style: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' };
  if (/(chicken|beef|pork|steak|turkey|salmon|tuna|fish|meat|bacon|sausage)/.test(lower))
    return { label: 'Meat & Poultry', style: 'bg-rose-50 text-rose-600 border-rose-200/80' };
  return { label: 'Pantry', style: 'bg-orange-50 text-orange-700 border-orange-200/80' };
}

export default function KitchenDashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [selectedMobileDayIndex, setSelectedMobileDayIndex] = useState<number | null>(null);
  const [items, setItems] = useState<KitchenItem[]>([]);
  const [groceryInput, setGroceryInput] = useState('');
  const [showReminderInput, setShowReminderInput] = useState(false);
  const [reminderInput, setReminderInput] = useState('');

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);

  useEffect(() => {
    const initial = new Date();
    setNow(initial);
    const dow = initial.getDay();
    setSelectedMobileDayIndex(dow === 0 ? 6 : dow - 1);

    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const fetchItems = useCallback(async () => {
    const { data } = await supabase
      .from('kitchen_items')
      .select('*')
      .order('completed', { ascending: true })
      .order('created_at', { ascending: false });
    if (data) setItems(data as KitchenItem[]);
  }, []);

  useEffect(() => {
    fetchItems();

    const channel = supabase
      .channel('kitchen-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'kitchen_items' },
        () => fetchItems()
      )
      .subscribe();

    const heartbeat = setInterval(fetchItems, 1000 * 60 * 60 * 12);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(heartbeat);
    };
  }, [fetchItems]);

  const fetchExternalData = useCallback(async () => {
    try {
      const calRes = await fetch('/api/calendar');
      if (calRes.ok) {
        const calData = await calRes.json();
        setEvents(calData.events || []);
      }
    } catch (e) {
      console.error(e);
    }

    try {
      const lat = process.env.NEXT_PUBLIC_LAT || '43.4643';
      const lon = process.env.NEXT_PUBLIC_LON || '-80.5204';
      const wRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2`
      );
      if (wRes.ok) {
        const wData = await wRes.json();
        const currentHourIndex = new Date().getHours();
        const hourlySlots: HourlySlot[] = [];
        for (let offset = 2; offset <= 8; offset += 2) {
          const idx = currentHourIndex + offset;
          if (wData.hourly?.time?.[idx]) {
            const dt = new Date(wData.hourly.time[idx]);
            hourlySlots.push({
              label: dt.toLocaleTimeString([], { hour: 'numeric' }),
              temp: Math.round(wData.hourly.temperature_2m[idx]),
              code: wData.hourly.weather_code[idx],
            });
          }
        }

        setWeather({
          temp: Math.round(wData.current.temperature_2m),
          code: wData.current.weather_code,
          high: Math.round(wData.daily.temperature_2m_max[0]),
          low: Math.round(wData.daily.temperature_2m_min[0]),
          hourly: hourlySlots,
        });
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    fetchExternalData();
    const interval = setInterval(fetchExternalData, 1000 * 60 * 15);
    return () => clearInterval(interval);
  }, [fetchExternalData]);

  const addItem = async (type: 'grocery' | 'reminder', text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (type === 'grocery') setGroceryInput('');
    if (type === 'reminder') {
      setReminderInput('');
      setShowReminderInput(false);
    }
    await supabase.from('kitchen_items').insert({ type, text: trimmed });
  };

  const toggleItem = async (item: KitchenItem) => {
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, completed: !i.completed } : i))
    );
    await supabase
      .from('kitchen_items')
      .update({ completed: !item.completed })
      .eq('id', item.id);
  };

  const deleteItem = async (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    await supabase.from('kitchen_items').delete().eq('id', id);
  };

  const clearCompletedGroceries = async () => {
    const completedIds = items
      .filter((i) => i.type === 'grocery' && i.completed)
      .map((i) => i.id);
    if (completedIds.length === 0) return;
    setItems((prev) => prev.filter((i) => !completedIds.includes(i.id)));
    await supabase.from('kitchen_items').delete().in('id', completedIds);
  };

  if (!now) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] flex items-center justify-center text-slate-400 text-sm">
        Loading Kitchen Hub...
      </div>
    );
  }

  // Build Monday - Sunday week columns
  const current = now;
  const dayOfWeek = current.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate() + diffToMonday
  );
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });

  const sunday = weekDays[6];
  const weekRangeLabel = `${monday.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  })} – ${sunday.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;

  const hour = current.getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const groceries = items.filter((i) => i.type === 'grocery');
  const reminders = items.filter((i) => i.type === 'reminder');
  const completedRemindersCount = reminders.filter((r) => r.completed).length;
  const activeGroceriesCount = groceries.filter((g) => !g.completed).length;
  const hasCheckedGroceries = groceries.some((g) => g.completed);

  const weatherMeta = weather ? getWeatherInfo(weather.code) : null;
  const MainWeatherIcon = weatherMeta?.Icon || CloudSun;

  const activeMobileIndex =
    selectedMobileDayIndex !== null ? selectedMobileDayIndex : dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const activeMobileDay = weekDays[activeMobileIndex] || weekDays[0];
  const mobileDayEvents = events
    .filter((ev) => new Date(ev.start).toDateString() === activeMobileDay.toDateString())
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

  return (
    <div className="min-h-screen bg-[#F5F7F9] text-slate-800 flex flex-col select-none overflow-x-hidden">
      {/* TOP STATUS BAR */}
      <header className="bg-white border-b border-slate-200/80 px-4 sm:px-6 py-3 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-700 shrink-0">
            <Home className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider text-slate-900 uppercase">
              KITCHEN HUB
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
              Live Sync
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-4 text-xs font-medium text-slate-600">
          {weather && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/70 px-2.5 py-1.5 rounded-lg">
              <MainWeatherIcon className={`w-4 h-4 ${weatherMeta?.color}`} />
              <span className="font-semibold text-slate-800">{weather.temp}°C</span>
            </div>
          )}
          <button
            onClick={() => {
              fetchItems();
              fetchExternalData();
            }}
            title="Sync Now"
            className="p-2 rounded-lg hover:bg-slate-100 active:bg-slate-200 text-slate-500 transition"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1 p-4 sm:p-5 md:p-6 max-w-[1440px] w-full mx-auto flex flex-col gap-4 sm:gap-5">
        {/* TOP STRIP: CLOCK + DATE (LEFT) & WEATHER FORECAST (RIGHT) */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:px-6 sm:py-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-5">
            <div className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-none tabular-nums">
              {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </div>
            <div className="mt-1 sm:mt-0">
              <div className="text-sm font-semibold text-slate-800">
                {greeting}, Family
              </div>
              <div className="text-xs text-slate-500">
                {now.toLocaleDateString([], {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </div>
            </div>
          </div>

          {weather && (
            <div className="flex flex-wrap items-center justify-between md:justify-end gap-4 sm:gap-6 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
              <div className="flex items-center gap-3">
                <MainWeatherIcon className={`w-9 h-9 ${weatherMeta?.color}`} />
                <div>
                  <div className="text-base font-bold text-slate-900">
                    {weather.temp}°C · {weatherMeta?.label}
                  </div>
                  <div className="text-xs text-slate-500 font-medium">
                    H: {weather.high}° · L: {weather.low}°
                  </div>
                </div>
              </div>

              {weather.hourly.length > 0 && (
                <div className="flex items-center gap-3 sm:gap-4 pl-0 sm:pl-5 sm:border-l border-slate-200/80">
                  {weather.hourly.map((slot) => {
                    const SlotIcon = getWeatherInfo(slot.code).Icon;
                    const slotColor = getWeatherInfo(slot.code).color;
                    return (
                      <div key={slot.label} className="text-center min-w-[42px]">
                        <div className="text-[11px] text-slate-400 font-medium">
                          {slot.label}
                        </div>
                        <div className="flex items-center justify-center gap-1 mt-0.5">
                          <SlotIcon className={`w-3.5 h-3.5 ${slotColor}`} />
                          <span className="text-xs sm:text-sm font-bold text-slate-800">
                            {slot.temp}°
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* FULL-WIDTH WEEKLY CALENDAR (PRIMARY FOCUS) */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-slate-800 flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-slate-500" />
                WEEKLY CALENDAR
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{weekRangeLabel}</p>
            </div>

            <a
              href="https://calendar.google.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-200 px-3 py-2 rounded-xl transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Event
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>
          </div>

          {/* MOBILE CALENDAR VIEW (< md): DAY PILL SELECTOR + FULL-WIDTH AGENDA */}
          <div className="md:hidden flex flex-col gap-3">
            <div className="grid grid-cols-7 gap-1.5">
              {weekDays.map((day, idx) => {
                const isToday = day.toDateString() === current.toDateString();
                const isSelected = idx === activeMobileIndex;
                const count = events.filter(
                  (ev) => new Date(ev.start).toDateString() === day.toDateString()
                ).length;

                return (
                  <button
                    key={day.toISOString()}
                    onClick={() => setSelectedMobileDayIndex(idx)}
                    className={`py-2 px-1 rounded-xl flex flex-col items-center border transition ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : isToday
                        ? 'bg-slate-100 text-slate-900 border-slate-300'
                        : 'bg-[#F9FAFB] text-slate-700 border-slate-200/70'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold uppercase ${
                        isSelected
                          ? 'text-slate-300'
                          : isToday
                          ? 'text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {day.toLocaleDateString([], { weekday: 'short' })}
                    </span>
                    <span className="text-base font-bold mt-0.5">{day.getDate()}</span>
                    <div className="h-1.5 mt-1 flex items-center gap-0.5">
                      {count > 0 && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-emerald-400' : 'bg-slate-400'
                          }`}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Day Events List on Mobile */}
            <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center justify-between">
                <span>
                  {activeMobileDay.toDateString() === current.toDateString()
                    ? `Today · ${activeMobileDay.toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}`
                    : activeMobileDay.toLocaleDateString([], {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                      })}
                </span>
                <span>
                  {mobileDayEvents.length}{' '}
                  {mobileDayEvents.length === 1 ? 'event' : 'events'}
                </span>
              </div>

              {mobileDayEvents.length === 0 ? (
                <div className="text-sm text-slate-400 text-center py-6">
                  No events scheduled for this day.
                </div>
              ) : (
                <div className="space-y-2">
                  {mobileDayEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="bg-white border border-slate-200/90 rounded-xl p-3 flex items-start justify-between gap-3 shadow-2xs"
                    >
                      <div className="text-sm font-semibold text-slate-900 leading-snug">
                        {ev.title}
                      </div>
                      <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg shrink-0">
                        {ev.allDay
                          ? 'All Day'
                          : new Date(ev.start).toLocaleTimeString([], {
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* IPAD / DESKTOP CALENDAR VIEW (>= md): FULL 7-COLUMN GRID WITH FULL TITLES */}
          <div className="hidden md:grid grid-cols-7 gap-2.5">
            {weekDays.map((day) => {
              const isToday = day.toDateString() === current.toDateString();
              const isPast =
                day <
                new Date(current.getFullYear(), current.getMonth(), current.getDate());

              const dayEvents = events
                .filter((ev) => new Date(ev.start).toDateString() === day.toDateString())
                .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

              return (
                <div
                  key={day.toISOString()}
                  className={`rounded-xl p-3 flex flex-col border min-h-[250px] max-h-[360px] transition ${
                    isToday
                      ? 'bg-[#F4F7FA] border-slate-400 shadow-xs'
                      : 'bg-[#F9FAFB] border-slate-200/80'
                  }`}
                >
                  <div className="text-center pb-2.5 border-b border-slate-200/70 shrink-0">
                    <div
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isToday ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {isToday
                        ? 'TODAY'
                        : day.toLocaleDateString([], { weekday: 'short' })}
                    </div>
                    <div className="text-xl font-bold text-slate-900 leading-tight mt-0.5">
                      {day.getDate()}
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-2 overflow-y-auto pr-0.5 flex-1">
                    {dayEvents.length === 0 ? (
                      <div className="text-xs text-slate-300 text-center pt-6">—</div>
                    ) : (
                      dayEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className={`rounded-lg p-2 border transition ${
                            isPast
                              ? 'bg-white/60 border-slate-200/50 text-slate-400'
                              : isToday
                              ? 'bg-white border-slate-300/90 text-slate-900 shadow-2xs'
                              : 'bg-white border-slate-200/80 text-slate-800'
                          }`}
                        >
                          <div
                            className={`text-[11px] font-bold ${
                              isPast ? 'text-slate-400' : 'text-sky-700'
                            }`}
                          >
                            {ev.allDay
                              ? 'All Day'
                              : new Date(ev.start).toLocaleTimeString([], {
                                  hour: 'numeric',
                                  minute: '2-digit',
                                })}
                          </div>
                          <div className="text-xs font-semibold leading-snug mt-0.5 break-words">
                            {ev.title}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* BOTTOM ROW: GROCERY LIST + REMINDERS (2 EQUAL COLUMNS ON IPAD/DESKTOP, STACKED ON MOBILE) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 flex-1">
          {/* COL 1: GROCERY LIST */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-slate-800">
                  GROCERY LIST
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeGroceriesCount} {activeGroceriesCount === 1 ? 'item' : 'items'}
                </p>
              </div>

              {hasCheckedGroceries && (
                <button
                  onClick={clearCompletedGroceries}
                  className="text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg transition"
                >
                  Clear Checked
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                addItem('grocery', groceryInput);
              }}
              className="mb-3"
            >
              <div className="relative flex items-center">
                <Plus className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={groceryInput}
                  onChange={(e) => setGroceryInput(e.target.value)}
                  placeholder="Add to grocery list..."
                  className="w-full bg-[#F8FAFC] border border-slate-200/90 rounded-xl pl-10 pr-16 py-3 text-base text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-400 focus:bg-white transition"
                />
                {groceryInput.trim() && (
                  <button
                    type="submit"
                    className="absolute right-2 text-xs font-semibold bg-slate-900 text-white px-3 py-1.5 rounded-lg"
                  >
                    Add
                  </button>
                )}
              </div>
            </form>

            <div className="divide-y divide-slate-100 overflow-y-auto flex-1 max-h-[380px]">
              {groceries.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">
                  Grocery list is empty.
                </p>
              ) : (
                groceries.map((item) => {
                  const cat = getGroceryCategory(item.text);
                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleItem(item)}
                      className="py-3 flex items-center justify-between gap-2.5 cursor-pointer group active:bg-slate-50 rounded-lg px-1"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-md shrink-0 flex items-center justify-center border transition ${
                            item.completed
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-300 bg-white group-hover:border-slate-400'
                          }`}
                        >
                          {item.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <span
                          className={`text-sm sm:text-[15px] truncate ${
                            item.completed
                              ? 'line-through text-slate-400'
                              : 'font-medium text-slate-800'
                          }`}
                        >
                          {item.text}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${cat.style}`}
                        >
                          {cat.label}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteItem(item.id);
                          }}
                          aria-label="Delete grocery item"
                          className="text-slate-300 hover:text-rose-500 p-1.5 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* COL 2: REMINDERS */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-slate-800">
                  REMINDERS
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {completedRemindersCount} / {reminders.length} completed
                </p>
              </div>

              <button
                onClick={() => setShowReminderInput((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-200 px-3 py-2 rounded-xl transition"
              >
                <Plus className="w-3.5 h-3.5" />
                New Reminder
              </button>
            </div>

            {showReminderInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addItem('reminder', reminderInput);
                }}
                className="flex gap-2 mb-3"
              >
                <input
                  type="text"
                  value={reminderInput}
                  onChange={(e) => setReminderInput(e.target.value)}
                  placeholder="Type reminder..."
                  className="flex-1 bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-base text-slate-800 focus:outline-none focus:border-slate-400"
                  autoFocus
                />
                <button
                  type="submit"
                  className="bg-slate-900 text-white text-xs font-semibold px-4 rounded-xl"
                >
                  Save
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 overflow-y-auto flex-1 max-h-[380px]">
              {reminders.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">
                  No reminders right now.
                </p>
              ) : (
                reminders.map((rem) => (
                  <div
                    key={rem.id}
                    onClick={() => toggleItem(rem)}
                    className="py-3 flex items-start justify-between gap-3 cursor-pointer group active:bg-slate-50 rounded-lg px-1"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 w-5 h-5 rounded-md shrink-0 flex items-center justify-center border transition ${
                          rem.completed
                            ? 'bg-slate-400 border-slate-400 text-white'
                            : 'border-slate-300 bg-white group-hover:border-slate-400'
                        }`}
                      >
                        {rem.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                      <div>
                        <div
                          className={`text-sm sm:text-[15px] font-medium ${
                            rem.completed
                              ? 'line-through text-slate-400'
                              : 'text-slate-800'
                          }`}
                        >
                          {rem.text}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {rem.completed ? 'Completed' : 'Active'}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteItem(rem.id);
                      }}
                      aria-label="Delete reminder"
                      className="text-slate-300 hover:text-rose-500 p-1.5 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}