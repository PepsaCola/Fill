import { router, usePathname } from 'expo-router';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';

import { levelFor } from '@/features/achievements/achievements';
import {
    type AchievementsSnapshot,
    markAchievementsSeen,
    syncAchievements,
} from '@/features/achievements/achievements-repo';

import { AchievementPopup, type NewAward } from './achievement-popup';

// Зміни в цих таблицях можуть дати нагороду.
const WATCHED_TABLES = new Set(['goals', 'goal_logs', 'tasks', 'money_entries', 'savings_goals', 'savings_moves']);
// Чекаємо, доки зміни вщухнуть: імпорт виписки додає сотні записів поспіль.
const CHECK_DELAY_MS = 700;

type Celebration = {
    awards: NewAward[];
    newLevel: number | null;
};

/** Що показати: ще не бачені нагороди й новий рівень, якщо вони його підняли. */
function toCelebration({ states, level, unseen }: AchievementsSnapshot): Celebration | null {
    const fresh = new Set(unseen.map((row) => `${row.key}:${row.step}`));
    const awards = states.flatMap((state) =>
        state.steps
            .filter((step) => fresh.has(`${state.key}:${step.step}`))
            .map((step): NewAward => ({ key: state.key, title: state.title, step })),
    );
    if (awards.length === 0) return null;
    const gained = awards.reduce((sum, award) => sum + award.step.points, 0);
    const before = levelFor(level.points - gained).level;
    return { awards, newLevel: level.level > before ? level.level : null };
}

/**
 * Стежить за змінами в базі й вітає з новими нагородами, де б їх не здобули: на вкладках чи в чаті.
 * Стоїть один раз у кореневому макеті, поверх усіх екранів.
 */
export function AchievementHost() {
    const pathname = usePathname();
    // Під час знайомства з Fill не відволікаємо: нагороди покажуться після нього.
    const paused = pathname === '/onboarding';
    const [celebration, setCelebration] = useState<Celebration | null>(null);
    // Поки вікно відкрите, нові нагороди чекають: після закриття перевіряємо ще раз.
    const showing = useRef(false);
    const [round, setRound] = useState(0);

    useEffect(() => {
        if (paused) return;
        let active = true;
        let timeout: ReturnType<typeof setTimeout> | undefined;

        const check = async () => {
            if (showing.current) return;
            try {
                const next = toCelebration(await syncAchievements());
                if (!active || showing.current || !next) return;
                showing.current = true;
                Keyboard.dismiss();
                setCelebration(next);
            } catch {
                // Не вдалося порахувати: спробуємо після наступної зміни.
            }
        };
        const schedule = () => {
            clearTimeout(timeout);
            timeout = setTimeout(() => void check(), CHECK_DELAY_MS);
        };

        schedule();
        const changes = addDatabaseChangeListener(({ tableName }) => {
            if (WATCHED_TABLES.has(tableName)) schedule();
        });
        // «Місяць у межах лімітів» настає сам, без змін у базі, тож перевіряємо й після повернення.
        const appState = AppState.addEventListener('change', (state) => {
            if (state === 'active') schedule();
        });
        return () => {
            active = false;
            clearTimeout(timeout);
            changes.remove();
            appState.remove();
        };
    }, [paused, round]);

    if (!celebration) return null;

    const close = () => {
        const steps = celebration.awards.map((award) => ({ key: award.key, step: award.step.step }));
        setCelebration(null);
        markAchievementsSeen(steps)
            .then(() => setRound((n) => n + 1))
            // Не вдалося позначити: одразу не перевіряємо, щоб те саме вікно не відкривалося по колу.
            .catch(() => {})
            .finally(() => {
                showing.current = false;
            });
    };

    return (
        <AchievementPopup
            awards={celebration.awards}
            newLevel={celebration.newLevel}
            onClose={close}
            onOpenAll={
                pathname === '/achievements'
                    ? null
                    : () => {
                        close();
                        router.push('/achievements');
                    }
            }
        />
    );
}