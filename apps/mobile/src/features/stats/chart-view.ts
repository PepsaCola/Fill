import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

/** Як показувати кожну статистику. Вибір запам'ятовується на пристрої. */
export type ChartViews = {
    /** «Куди пішли гроші»: смужки або кільце. */
    money: 'bars' | 'donut';
    /** Підсумки цілей: стовпчики або календар. */
    goals: 'bars' | 'calendar';
};

const STORAGE_KEY = 'fill.chart-views.v1';

const DEFAULT_VIEWS: ChartViews = { money: 'bars', goals: 'bars' };

const ALLOWED: { [K in keyof ChartViews]: readonly ChartViews[K][] } = {
    money: ['bars', 'donut'],
    goals: ['bars', 'calendar'],
};

async function loadViews(): Promise<ChartViews> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_VIEWS;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_VIEWS;
        const r = data as Record<string, unknown>;
        const pick = <K extends keyof ChartViews>(name: K): ChartViews[K] =>
            (ALLOWED[name] as readonly unknown[]).includes(r[name]) ? (r[name] as ChartViews[K]) : DEFAULT_VIEWS[name];
        return { money: pick('money'), goals: pick('goals') };
    } catch {
        return DEFAULT_VIEWS;
    }
}

async function saveView<K extends keyof ChartViews>(name: K, value: ChartViews[K]): Promise<void> {
    const next = { ...(await loadViews()), [name]: value };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

/** Вибраний вигляд статистики і функція, щоб його змінити й запам'ятати. */
export function useChartView<K extends keyof ChartViews>(name: K): [ChartViews[K], (value: ChartViews[K]) => void] {
    const [view, setView] = useState<ChartViews[K]>(DEFAULT_VIEWS[name]);

    useEffect(() => {
        let active = true;
        loadViews().then((views) => {
            if (active) setView(views[name]);
        });
        return () => {
            active = false;
        };
    }, [name]);

    const change = useCallback(
        (value: ChartViews[K]) => {
            setView(value);
            saveView(name, value).catch(() => {
                // Не вдалося запам'ятати: вигляд зміниться лише до перезапуску.
            });
        },
        [name],
    );

    return [view, change];
}