import { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, Sparkles } from 'lucide-react';
import {
  buildEphphathaDeepLink,
  fetchTodaysSyroMalabarDay,
  ParishLiturgyDay,
} from '../../lib/parishLiturgyFeed';

export function TodaysReadingsCard() {
  const [day, setDay] = useState<ParishLiturgyDay | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchTodaysSyroMalabarDay().then((result) => {
      if (active && result) setDay(result);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!day || !day.readings || day.readings.length === 0) return null;

  const summaryRefs = day.readings
    .slice(0, 3)
    .map((r) => r.reference)
    .join(' · ');

  return (
    <section
      aria-label="Today's Syro-Malabar Holy Qurbana Readings"
      className="rounded-2xl border border-parish-navy/15 bg-white shadow-2xs"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-parish-navy/10 text-parish-navy">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-parish-gold-ink">
                Today&apos;s Qurbana Readings
              </span>
              {day.is_obligation && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                  Obligation
                </span>
              )}
              {day.is_fast_day && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  Fast Day
                </span>
              )}
            </div>
            <p className="truncate text-xs font-bold text-parish-ink">{day.day_title_en}</p>
            {!expanded && (
              <p className="truncate text-[11px] text-parish-muted">{summaryRefs}</p>
            )}
          </div>
        </div>

        <span className="shrink-0 text-parish-muted" aria-hidden="true">
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {expanded && (
        <div className="space-y-2.5 border-t border-parish-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-parish-muted">
            <span className="inline-flex items-center gap-1 font-semibold text-parish-navy">
              <Sparkles className="h-3 w-3 text-parish-gold" />
              {day.season_name_en}
              {day.season_name_ml ? ` (${day.season_name_ml})` : ''}
            </span>
            {day.day_title_ml && (
              <span lang="ml" className="font-medium text-parish-ink">
                {day.day_title_ml}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {day.readings.map((reading, idx) => (
              <a
                key={`${reading.type}-${idx}`}
                href={buildEphphathaDeepLink(reading.reference, reading.label)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-xl border border-parish-border bg-parish-canvas/65 px-3 py-2 transition-colors hover:border-parish-navy/35 hover:bg-parish-canvas"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-parish-gold-ink">
                    {reading.label}
                  </p>
                  <p className="truncate text-xs font-bold text-parish-navy">{reading.reference}</p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-parish-muted" />
              </a>
            ))}
          </div>

          <p className="text-[11px] text-parish-muted">
            Tap any passage to read side-by-side English &amp; Malayalam multi-translation Scripture in Ephphatha.
          </p>
        </div>
      )}
    </section>
  );
}
