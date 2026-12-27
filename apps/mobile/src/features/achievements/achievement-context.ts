import { localDateKey } from '@/features/proactive/morning-settings';
import { loadAccess } from '@/features/settings/access-storage';

import { type AchievementKey, type AchievementState, GROUP_LABELS, TIER_LABELS } from './achievements';
import { syncAchievements } from './achievements-repo';

// У цих нагородах показник — найдовша серія за весь час, а не та, що триває зараз.
const STREAK_KEYS = new Set<AchievementKey>(['streak_start', 'streak', 'money_week']);

function describeProgress(state: AchievementState, threshold: number): string {
    // Для разових нагород «0 з 1» нічого не пояснює.
    if (threshold <= 1) return '';
    // Скільки днів лишилося, з найдовшої серії не порахувати: після перерви лік починається знову.
    if (STREAK_KEYS.has(state.key)) return ` — найдовша серія ${state.value} з ${threshold}`;
    return ` — зараз ${state.value} з ${threshold}, лишилося ${Math.max(0, threshold - state.value)}`;
}

/** «• Справу зроблено (Задачі): Виконай 100 задач — зараз 31 з 100, лишилося 69; срібло, балів: 25». */
function describeNext(state: AchievementState): string | null {
    const { next } = state;
    if (!next) return null;
    return `• ${state.title} (${GROUP_LABELS[state.group]}): ${next.description}${describeProgress(state, next.threshold)}; ${TIER_LABELS[next.tier]}, балів: ${next.points}`;
}

/** «• Без пропусків: бронза — Записуй щось у цілі 7 днів поспіль; 2026-12-24». */
function describeEarned(state: AchievementState): string[] {
    return state.steps.flatMap((step) =>
        step.earnedAt === null
            ? []
            : [`• ${state.title}: ${TIER_LABELS[step.tier]} — ${step.description}; ${localDateKey(new Date(step.earnedAt))}`],
    );
}

/** Рівень і нагороди для системного промпту. null, якщо їх не вдалося порахувати. */
export async function getAchievementsContext(now: Date = new Date()): Promise<string | null> {
    try {
        const [{ states: all, level }, access] = await Promise.all([syncAchievements(now), loadAccess()]);
        // Progress of these achievements tells about finances: without access to them the AI does not see it.
        const states = access.finance ? all : all.filter((state) => state.group !== 'money');
        const earned = states.flatMap(describeEarned);
        // Спершу ті, до яких лишилося найменше.
        const next = [...states]
            .sort((a, b) => b.share - a.share)
            .map(describeNext)
            .filter((line) => line !== null);
        const levelLine =
            level.pointsLeft === null
                ? `Рівень ${level.level}, найвищий; балів: ${level.points}.`
                : `Рівень ${level.level}; балів: ${level.points}; до рівня ${level.level + 1} лишилося балів: ${level.pointsLeft}.`;

        return `Досягнення користувача: нагороди за серії, цілі, задачі й фінанси. Бали дають лише нагороди, з балів складається рівень. Усе рахує застосунок: ти не можеш дати нагороду, додати бали чи змінити рівень. Повний список є на вкладці «Цілі» → картка рівня.
На питання «який у мене рівень», «які в мене нагороди» чи «що лишилося до наступного рівня» відповідай за даними нижче, сам нічого не перераховуй. Для наступного рівня назви, скільки балів бракує, і одну-дві найближчі нагороди, яких на це вистачить, а не весь список.
Коли користувач здобуває нагороду, застосунок сам показує вікно, тому не обіцяй і не оголошуй нових нагород. Якщо людина сама ділиться успіхом, коротко порадій разом із нею. Не починай розмову про нагороди без приводу й не підганяй ними; здобуте не зникає, навіть коли серія перервалася.
«Найдовша серія» — найкраща за весь час, а не нинішня: нинішню серію цілей дивись серед цілей, і від неї рахуй, скільки днів лишилося.
Дні нижче — коли Fill зарахував нагороду; для давніших успіхів це може бути пізніше, ніж вони сталися насправді.${access.finance ? '' : '\nНагород за фінанси в списку немає, бо доступ до фінансів у чаті вимкнено; їхні бали в рівні враховано.'}

<achievements>
${levelLine}
${earned.length ? `Здобуто:\n${earned.join('\n')}` : 'Нагород ще немає.'}
${next.length ? `Наступні, від найближчої:\n${next.join('\n')}` : 'Усі нагороди здобуто.'}
</achievements>`;
    } catch {
        return null;
    }
}
