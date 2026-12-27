/** Розділи екрана «Досягнення». */
export type AchievementGroup = 'streaks' | 'goals' | 'tasks' | 'money';

export type AchievementTier = 'bronze' | 'silver' | 'gold';

/** Показники, з яких рахуються нагороди. */
export type AchievementStats = {
    /** Найдовша серія днів із записами цілей за весь час. */
    longestStreak: number;
    /** Скільки всього днів були записи цілей. */
    activeDays: number;
    /** Скільки цілей створено (разом з архівними). */
    goals: number;
    /** Скільки повних годин записано в цілі. */
    goalHours: number;
    /** Скільки разів ціль виконано за її період (день, тиждень чи місяць). */
    goalHits: number;
    /** Скільки задач виконано; кожен раз повторюваної рахується окремо. */
    tasksDone: number;
    /** Найдовша серія днів із витратами чи доходами, записаними не з виписки. */
    moneyStreak: number;
    /** 1 — минулий місяць пройшов у межах усіх лімітів. */
    budgetMonth: number;
    /** Скільки зроблено внесків у накопичення. */
    savingsDeposits: number;
    /** Скільки накопичень хоч раз зібрано повністю. */
    savingsReached: number;
};

export type AchievementStep = {
    tier: AchievementTier;
    /** Від якого значення показника нагороду здобуто. */
    threshold: number;
};

type AchievementDef = {
    group: AchievementGroup;
    title: string;
    /** Що треба зробити для ступеня з таким порогом. */
    describe: (threshold: number) => string;
    stat: keyof AchievementStats;
    /** Ступені від найлегшого. */
    steps: AchievementStep[];
};

/** Бали за ступінь: з них складається рівень. */
export const TIER_POINTS: Record<AchievementTier, number> = { bronze: 10, silver: 25, gold: 50 };

export const TIER_LABELS: Record<AchievementTier, string> = { bronze: 'бронза', silver: 'срібло', gold: 'золото' };

export const GROUP_LABELS: Record<AchievementGroup, string> = {
    streaks: 'Серії',
    goals: 'Цілі',
    tasks: 'Задачі',
    money: 'Фінанси',
};

function single(tier: AchievementTier, threshold: number): AchievementStep[] {
    return [{ tier, threshold }];
}

function tiers(bronze: number, silver: number, gold: number): AchievementStep[] {
    return [
        { tier: 'bronze', threshold: bronze },
        { tier: 'silver', threshold: silver },
        { tier: 'gold', threshold: gold },
    ];
}

/** Українська множина: 1 раз, 2 рази, 5 разів. */
function count(n: number, one: string, few: string, many: string): string {
    const lastTwo = n % 100;
    const last = n % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${n} ${many}`;
    if (last === 1) return `${n} ${one}`;
    return `${n} ${last >= 2 && last <= 4 ? few : many}`;
}

function days(n: number): string {
    return count(n, 'день', 'дні', 'днів');
}

// Ключі зберігаються в базі, тож їх не перейменовуємо. Порядок тут — порядок на екрані.
const ACHIEVEMENTS = {
    streak_start: {
        group: 'streaks',
        title: 'Розгін',
        describe: (n) => `Записуй щось у цілі ${days(n)} поспіль`,
        stat: 'longestStreak',
        steps: single('bronze', 3),
    },
    streak: {
        group: 'streaks',
        title: 'Без пропусків',
        describe: (n) => `Записуй щось у цілі ${days(n)} поспіль`,
        stat: 'longestStreak',
        steps: tiers(7, 30, 100),
    },
    active_days: {
        group: 'streaks',
        title: 'Крок за кроком',
        describe: (n) => `Збери ${days(n)} із записами цілей, можна з перервами`,
        stat: 'activeDays',
        steps: tiers(10, 50, 200),
    },
    first_goal: {
        group: 'goals',
        title: 'Є мета',
        describe: () => 'Постав першу ціль',
        stat: 'goals',
        steps: single('bronze', 1),
    },
    goal_hours: {
        group: 'goals',
        title: 'Години практики',
        describe: (n) => `Запиши в цілі ${count(n, 'годину', 'години', 'годин')}`,
        stat: 'goalHours',
        steps: tiers(10, 50, 100),
    },
    goal_hits: {
        group: 'goals',
        title: 'Точно в ціль',
        describe: (n) => `Виконай цілі за їхній період ${count(n, 'раз', 'рази', 'разів')}`,
        stat: 'goalHits',
        steps: tiers(5, 25, 100),
    },
    first_task: {
        group: 'tasks',
        title: 'Початок покладено',
        describe: () => 'Виконай першу задачу',
        stat: 'tasksDone',
        steps: single('bronze', 1),
    },
    tasks_done: {
        group: 'tasks',
        title: 'Справу зроблено',
        describe: (n) => `Виконай ${count(n, 'задачу', 'задачі', 'задач')}`,
        stat: 'tasksDone',
        steps: tiers(25, 100, 500),
    },
    money_week: {
        group: 'money',
        title: 'Фінанси під наглядом',
        describe: (n) => `Записуй витрати чи доходи ${days(n)} поспіль: на вкладці «Фінанси» або в чаті`,
        stat: 'moneyStreak',
        steps: single('silver', 7),
    },
    budget_month: {
        group: 'money',
        title: 'У межах',
        describe: () => 'Заверши місяць, не перевищивши жодного ліміту',
        stat: 'budgetMonth',
        steps: single('silver', 1),
    },
    first_saving: {
        group: 'money',
        title: 'Перша цеглинка',
        describe: () => 'Відклади гроші в накопичення',
        stat: 'savingsDeposits',
        steps: single('bronze', 1),
    },
    savings_reached: {
        group: 'money',
        title: 'Назбирано',
        describe: (n) => `Збери повну суму: ${count(n, 'накопичення', 'накопичення', 'накопичень')}`,
        stat: 'savingsReached',
        steps: tiers(1, 3, 5),
    },
} satisfies Record<string, AchievementDef>;

export type AchievementKey = keyof typeof ACHIEVEMENTS;

export const ACHIEVEMENT_KEYS = Object.keys(ACHIEVEMENTS) as AchievementKey[];

function definition(key: AchievementKey): AchievementDef {
    return ACHIEVEMENTS[key];
}

/** Здобутий ступінь, як він лежить у базі. */
export type EarnedStep = {
    key: string;
    /** Номер ступеня, з 1. */
    step: number;
    earnedAt: number;
    /** Коли показано користувачу; null — ще ні. */
    seenAt: number | null;
};

export type AchievementStepState = AchievementStep & {
    step: number;
    description: string;
    points: number;
    /** Коли здобуто; null — ще ні. */
    earnedAt: number | null;
};

export type AchievementState = {
    key: AchievementKey;
    group: AchievementGroup;
    title: string;
    /** Поточне значення показника. */
    value: number;
    steps: AchievementStepState[];
    /** Найближчий нездобутий ступінь; null — здобуто всі. */
    next: AchievementStepState | null;
    /** Скільки пройдено до next, від 0 до 1; 1 — здобуто всі. */
    share: number;
};

/** Які ступені вже заслужено за показниками. */
export function reachedSteps(stats: AchievementStats): { key: AchievementKey; step: number }[] {
    return ACHIEVEMENT_KEYS.flatMap((key) => {
        const { stat, steps } = definition(key);
        return steps.flatMap(({ threshold }, index) => (stats[stat] >= threshold ? [{ key, step: index + 1 }] : []));
    });
}

/** Стан кожної нагороди: здобуті ступені й прогрес до наступного. */
export function achievementStates(stats: AchievementStats, earned: EarnedStep[]): AchievementState[] {
    const earnedAt = new Map(earned.map((row) => [`${row.key}:${row.step}`, row.earnedAt]));
    return ACHIEVEMENT_KEYS.map((key) => {
        const def = definition(key);
        const value = stats[def.stat];
        const steps = def.steps.map((step, index): AchievementStepState => ({
            ...step,
            step: index + 1,
            description: def.describe(step.threshold),
            points: TIER_POINTS[step.tier],
            earnedAt: earnedAt.get(`${key}:${index + 1}`) ?? null,
        }));
        const next = steps.find((step) => step.earnedAt === null) ?? null;
        const share = next ? Math.min(1, value / next.threshold) : 1;
        return { key, group: def.group, title: def.title, value, steps, next, share };
    });
}

// Скільки балів треба для кожного рівня, починаючи з першого. Останній — усі нагороди.
const LEVEL_POINTS = [0, 20, 50, 90, 140, 200, 270, 350, 450, 600];

export const MAX_LEVEL = LEVEL_POINTS.length;

export type LevelState = {
    /** Рівень, з 1. */
    level: number;
    points: number;
    /** Скільки балів лишилося до наступного рівня; null — рівень найвищий. */
    pointsLeft: number | null;
    /** Скільки пройдено від цього рівня до наступного, від 0 до 1. */
    share: number;
};

/** Рівень за сумою балів. */
export function levelFor(points: number): LevelState {
    const level = LEVEL_POINTS.filter((needed) => points >= needed).length;
    if (level >= MAX_LEVEL) return { level: MAX_LEVEL, points, pointsLeft: null, share: 1 };
    const from = LEVEL_POINTS[level - 1];
    const to = LEVEL_POINTS[level];
    return { level, points, pointsLeft: to - points, share: (points - from) / (to - from) };
}

/** Сума балів за здобуті ступені. */
export function earnedPoints(states: AchievementState[]): number {
    return states
        .flatMap((state) => state.steps)
        .reduce((sum, step) => (step.earnedAt === null ? sum : sum + step.points), 0);
}
