'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase, KitchenItem } from '@/lib/supabase';
import {
  Home,
  Wifi,
  Sun,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudSun,
  Plus,
  Check,
  Trash2,
  Lock,
  RefreshCw,
  Timer,
  Pause,
  Play,
  X,
  ExternalLink,
  Clock,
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

type KitchenTimer = {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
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
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [now, setNow] = useState<Date | null>(null);
  const [items, setItems] = useState<KitchenItem[]>([]);
  const [groceryInput, setGroceryInput] = useState('');
  const [showReminderInput, setShowReminderInput] = useState(false);
  const [reminderInput, setReminderInput] = useState('');

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);

  // Kitchen Timers state
  const [timers, setTimers] = useState<KitchenTimer[]>([
    {
      id: 'default-1',
      label: 'Dinner Timer',
      totalSeconds: 900,
      remainingSeconds: 765,
      running: false,
    },
  ]);
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [newTimerLabel, setNewTimerLabel] = useState('');
  const [newTimerMins, setNewTimerMins] = useState('15');
  const audioCtxRef = useRef<AudioContext | null>(null);

  const requiredPin = process.env.NEXT_PUBLIC_FAMILY_PIN || '1234';

  const playChime = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.8);
    } catch {
      // Ignore audio block if no interaction yet
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('kitchen_hub_pin');
    if (saved === requiredPin) setUnlocked(true);

    setNow(new Date());
    const interval = setInterval(() => {
      setNow(new Date());
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running || t.remainingSeconds <= 0) return t;
          if (t.remainingSeconds === 1) {
            playChime();
            return { ...t, remainingSeconds: 0, running: false };
          }
          return { ...t, remainingSeconds: t.remainingSeconds - 1 };
        })
      );
    }, 1000);

    return () => clearInterval(interval);
  }, [requiredPin, playChime]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === requiredPin) {
      localStorage.setItem('kitchen_hub_pin', pinInput);
      setUnlocked(true);
      setPinError(false);
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  const fetchItems = useCallback(async () => {
    const { data } = await supabase
      .from('kitchen_items')
      .select('*')
      .order('completed', { ascending: true })
      .order('created_at', { ascending: false });
    if (data) setItems(data as KitchenItem[]);
  }, []);

  useEffect(() => {
    if (!unlocked) return;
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
  }, [unlocked, fetchItems]);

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
    if (!unlocked) return;
    fetchExternalData();
    const interval = setInterval(fetchExternalData, 1000 * 60 * 15);
    return () => clearInterval(interval);
  }, [unlocked, fetchExternalData]);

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

  const addTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(1, parseInt(newTimerMins || '10', 10));
    const total = mins * 60;
    setTimers((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: newTimerLabel.trim() || `${mins} Min Timer`,
        totalSeconds: total,
        remainingSeconds: total,
        running: true,
      },
    ]);
    setNewTimerLabel('');
    setShowTimerModal(false);
  };

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#F5F7F9] text-slate-900 flex items-center justify-center p-6">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm bg-white border border-slate-200 rounded-3xl p-8 space-y-5 shadow-sm"
        >
          <div className="flex items-center gap-3 text-slate-900">
            <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
              <Lock className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">KITCHEN HUB</h1>
              <p className="text-xs text-slate-500">Enter family PIN to unlock</p>
            </div>
          </div>
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="••••"
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-2xl tracking-[0.4em] text-center focus:outline-none focus:border-slate-400"
            autoFocus
          />
          {pinError && (
            <p className="text-rose-500 text-xs text-center">Incorrect PIN. Try again.</p>
          )}
          <button
            type="submit"
            className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-3 rounded-xl text-base transition"
          >
            Unlock Display
          </button>
        </form>
      </div>
    );
  }

  // Build Monday - Sunday week columns
  const current = now || new Date();
  const dayOfWeek = current.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(current.getFullYear(), current.getMonth(), current.getDate() + diffToMonday);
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

  return (
    <div className="min-h-screen bg-[#F5F7F9] text-slate-800 flex flex-col select-none">
      {/* TOP STATUS BAR */}
      <header className="bg-white border-b border-slate-200/80 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-700">
            <Home className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider text-slate-900 uppercase">
              KITCHEN HUB
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
              Connected · Live Sync
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
          <Wifi className="w-4 h-4 text-slate-500" />
          {weather && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/70 px-2.5 py-1 rounded-lg">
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
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 transition"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1 p-5 md:p-6 max-w-[1440px] w-full mx-auto flex flex-col gap-5">
        {/* TOP ROW: CLOCK & WEATHER (LEFT) + WEEKLY CALENDAR (RIGHT) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* LEFT: CLOCK, GREETING & HOURLY WEATHER */}
          <div className="lg:col-span-4 flex flex-col justify-between px-1 py-1">
            <div>
              <div className="text-5xl xl:text-[54px] font-bold tracking-tight text-slate-900 leading-none tabular-nums">
                {now
                  ? now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                  : '--:--'}
              </div>
              <div className="text-sm text-slate-500 mt-1.5 font-medium">
                {now
                  ? now.toLocaleDateString([], {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : ''}
              </div>
              <div className="text-xl font-semibold text-slate-800 mt-4">
                {greeting}, Kitchen Hub
              </div>
            </div>

            {weather && (
              <div className="mt-5">
                <div className="flex items-center gap-3.5">
                  <MainWeatherIcon className={`w-11 h-11 ${weatherMeta?.color}`} />
                  <div>
                    <div className="text-lg font-bold text-slate-900">
                      {weather.temp}°C · {weatherMeta?.label}
                    </div>
                    <div className="text-xs text-slate-500 font-medium">
                      High {weather.high}° · Low {weather.low}°
                    </div>
                  </div>
                </div>

                {weather.hourly.length > 0 && (
                  <div className="grid grid-cols-4 gap-2 mt-4 pt-3.5 border-t border-slate-200/80">
                    {weather.hourly.map((slot) => {
                      const SlotIcon = getWeatherInfo(slot.code).Icon;
                      const slotColor = getWeatherInfo(slot.code).color;
                      return (
                        <div key={slot.label} className="text-center">
                          <div className="text-[11px] text-slate-400 font-medium">
                            {slot.label}
                          </div>
                          <div className="flex items-center justify-center gap-1 mt-1">
                            <SlotIcon className={`w-3.5 h-3.5 ${slotColor}`} />
                            <span className="text-sm font-bold text-slate-800">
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

          {/* RIGHT: 7-DAY WEEKLY CALENDAR CARD */}
          <section className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-800">
                  WEEKLY CALENDAR
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{weekRangeLabel}</p>
              </div>

              <a
                href="https://calendar.google.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Event
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            </div>

            <div className="grid grid-cols-7 gap-2 flex-1">
              {weekDays.map((day) => {
                const isToday = day.toDateString() === current.toDateString();
                const isPast =
                  day < new Date(current.getFullYear(), current.getMonth(), current.getDate());

                const dayEvents = events.filter(
                  (ev) => new Date(ev.start).toDateString() === day.toDateString()
                );

                return (
                  <div
                    key={day.toISOString()}
                    className={`rounded-xl p-2.5 flex flex-col border transition ${
                      isToday
                        ? 'bg-[#F4F7FA] border-slate-400 shadow-xs'
                        : 'bg-[#F9FAFB] border-slate-200/70'
                    }`}
                  >
                    <div className="text-center pb-2 border-b border-slate-200/60">
                      <div
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          isToday ? 'text-slate-800' : 'text-slate-400'
                        }`}
                      >
                        {isToday
                          ? 'TODAY'
                          : day.toLocaleDateString([], { weekday: 'short' })}
                      </div>
                      <div className="text-lg font-bold text-slate-900 leading-tight mt-0.5">
                        {day.getDate()}
                      </div>
                    </div>

                    <div className="mt-2 space-y-2 overflow-y-auto flex-1">
                      {dayEvents.length === 0 ? (
                        <div className="text-[11px] text-slate-300 text-center pt-3">
                          —
                        </div>
                      ) : (
                        dayEvents.map((ev) => (
                          <div key={ev.id} className="leading-snug">
                            <div
                              className={`text-[10px] font-bold ${
                                isPast ? 'text-slate-400' : 'text-slate-700'
                              }`}
                            >
                              {ev.allDay
                                ? 'All Day'
                                : new Date(ev.start).toLocaleTimeString([], {
                                    hour: 'numeric',
                                    minute: '2-digit',
                                  })}
                            </div>
                            <div
                              className={`text-xs font-medium line-clamp-2 ${
                                isPast ? 'text-slate-400' : 'text-slate-800'
                              }`}
                            >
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
        </div>

        {/* BOTTOM ROW: REMINDERS + GROCERY LIST + KITCHEN TIMERS */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
          {/* COL 1: REMINDERS (4 COLS) */}
          <section className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-800">
                  REMINDERS
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {completedRemindersCount} / {reminders.length} completed
                </p>
              </div>

              <button
                onClick={() => setShowReminderInput((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition"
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
                className="flex gap-1.5 mb-3"
              >
                <input
                  type="text"
                  value={reminderInput}
                  onChange={(e) => setReminderInput(e.target.value)}
                  placeholder="Type reminder..."
                  className="flex-1 bg-[#F8FAFC] border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-slate-400"
                  autoFocus
                />
                <button
                  type="submit"
                  className="bg-slate-900 text-white text-xs font-semibold px-3.5 rounded-xl"
                >
                  Save
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
              {reminders.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">
                  No reminders right now.
                </p>
              ) : (
                reminders.map((rem) => (
                  <div
                    key={rem.id}
                    onClick={() => toggleItem(rem)}
                    className="py-3 flex items-start justify-between gap-3 cursor-pointer group"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border transition ${
                          rem.completed
                            ? 'bg-slate-400 border-slate-400 text-white'
                            : 'border-slate-300 bg-white group-hover:border-slate-400'
                        }`}
                      >
                        {rem.completed && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div>
                        <div
                          className={`text-sm font-medium ${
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
                      className="text-slate-300 hover:text-rose-500 p-1 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* COL 2: GROCERY LIST (4 COLS) */}
          <section className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-800">
                  GROCERY LIST
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeGroceriesCount} {activeGroceriesCount === 1 ? 'item' : 'items'}
                </p>
              </div>

              {hasCheckedGroceries && (
                <button
                  onClick={clearCompletedGroceries}
                  className="text-xs font-medium text-rose-500 hover:text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg transition"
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
                  placeholder="Add to list..."
                  className="w-full bg-[#F8FAFC] border border-slate-200/90 rounded-xl pl-9 pr-14 py-2.5 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-400 focus:bg-white transition"
                />
                {groceryInput.trim() && (
                  <button
                    type="submit"
                    className="absolute right-2 text-xs font-semibold bg-slate-900 text-white px-2.5 py-1 rounded-lg"
                  >
                    Add
                  </button>
                )}
              </div>
            </form>

            <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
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
                      className="py-2.5 flex items-center justify-between gap-2 cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border transition ${
                            item.completed
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-300 bg-white group-hover:border-slate-400'
                          }`}
                        >
                          {item.completed && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span
                          className={`text-sm truncate ${
                            item.completed
                              ? 'line-through text-slate-400'
                              : 'font-medium text-slate-800'
                          }`}
                        >
                          {item.text}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cat.style}`}
                        >
                          {cat.label}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteItem(item.id);
                          }}
                          className="text-slate-300 hover:text-rose-500 p-1 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* COL 3: KITCHEN TIMERS & QUICK PRESETS (4 COLS) */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold tracking-wider uppercase text-slate-800">
                KITCHEN TIMERS
              </h2>
              <button
                onClick={() => setShowTimerModal((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Timer
              </button>
            </div>

            {showTimerModal && (
              <form
                onSubmit={addTimer}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTimerLabel}
                    onChange={(e) => setNewTimerLabel(e.target.value)}
                    placeholder="Label (e.g. Air Fryer)"
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs focus:outline-none"
                  />
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={newTimerMins}
                    onChange={(e) => setNewTimerMins(e.target.value)}
                    className="w-16 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-center font-semibold"
                  />
                  <span className="text-xs text-slate-400 self-center">min</span>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTimerModal(false)}
                    className="text-xs text-slate-500 px-2.5 py-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="text-xs font-semibold bg-slate-900 text-white px-3 py-1.5 rounded-lg"
                  >
                    Start Timer
                  </button>
                </div>
              </form>
            )}

            {/* ACTIVE TIMERS LIST */}
            <div className="space-y-3 flex-1">
              {timers.map((t) => {
                const mins = Math.floor(t.remainingSeconds / 60);
                const secs = t.remainingSeconds % 60;
                const formatted = `${mins}:${secs.toString().padStart(2, '0')}`;
                const pct =
                  t.totalSeconds > 0
                    ? Math.round(((t.totalSeconds - t.remainingSeconds) / t.totalSeconds) * 100)
                    : 100;

                return (
                  <div
                    key={t.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                      <span className="font-bold uppercase tracking-wider flex items-center gap-1.5 text-slate-600">
                        <Timer className="w-3.5 h-3.5 text-slate-500" />
                        {t.remainingSeconds === 0 ? 'TIME UP!' : 'ACTIVE TIMER'}
                      </span>
                    </div>

                    <div className="text-sm font-bold text-slate-900">
                      {t.label} —{' '}
                      <span className="tabular-nums">
                        {t.remainingSeconds === 0 ? 'Done' : `${formatted} remaining`}
                      </span>
                    </div>

                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden my-3">
                      <div
                        className={`h-full transition-all duration-500 ${
                          t.remainingSeconds === 0 ? 'bg-rose-500' : 'bg-slate-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          setTimers((prev) =>
                            prev.map((item) =>
                              item.id === t.id ? { ...item, running: !item.running } : item
                            )
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg transition"
                      >
                        {t.running ? (
                          <>
                            <Pause className="w-3.5 h-3.5" /> Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" /> Resume
                          </>
                        )}
                      </button>

                      <button
                        onClick={() =>
                          setTimers((prev) => prev.filter((item) => item.id !== t.id))
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-50 border border-rose-200/80 px-3 py-1.5 rounded-lg transition"
                      >
                        <X className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* QUICK PRESET BUTTONS CARD (MATCHES BOTTOM-RIGHT GRID IN MOCKUP) */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  QUICK COOKING PRESETS
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'Boil Eggs', mins: 10 },
                    { label: 'Air Fryer', mins: 15 },
                    { label: 'Pasta', mins: 12 },
                    { label: 'Oven Roast', mins: 30 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      onClick={() =>
                        setTimers((prev) => [
                          ...prev,
                          {
                            id: crypto.randomUUID(),
                            label: preset.label,
                            totalSeconds: preset.mins * 60,
                            remainingSeconds: preset.mins * 60,
                            running: true,
                          },
                        ])
                      }
                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200/70 text-left transition"
                    >
                      <div className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-600 shrink-0">
                        <Timer className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          {preset.label}
                        </div>
                        <div className="text-[11px] text-slate-400">{preset.mins} mins</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}