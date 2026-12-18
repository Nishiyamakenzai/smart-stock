"use client";
/** 天気予報（/api/weather・出典：気象庁）を画面で使う。1つの読み込みを画面間で使い回す */
import { useEffect, useState } from "react";
import type { DayWeather } from "../domain/schedule";

export interface WeatherData {
  days: DayWeather[];
  source?: string;
  report?: string;
  error?: string;
}
let cache: { at: number; p: Promise<WeatherData> } | null = null;

function load(): Promise<WeatherData> {
  if (cache && Date.now() - cache.at < 30 * 60 * 1000) return cache.p;
  const p = fetch("/api/weather")
    .then((r) => r.json() as Promise<WeatherData>)
    .catch(() => ({ days: [], error: "予報を取得できませんでした" }));
  cache = { at: Date.now(), p };
  return p;
}

export function useWeather(): WeatherData | null {
  const [w, setW] = useState<WeatherData | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((x) => live && setW(x));
    return () => {
      live = false;
    };
  }, []);
  return w;
}

export function weatherIcon(w?: DayWeather): string {
  if (!w) return "";
  const t = w.weather ?? "";
  if (/雪/.test(t)) return "❄";
  if (/雨/.test(t) || (w.pop ?? 0) >= 50) return "☂";
  if (/晴/.test(t.split(" ")[0] ?? "") || (w.pop ?? 100) < 20) return "☀";
  return "☁";
}
