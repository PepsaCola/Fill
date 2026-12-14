/** Назва для порівняння: без лапок, зайвих пробілів і великих літер. */
function normalizeTitle(text: string): string {
    return text
        .replace(/[«»"'“”„’]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase('uk-UA');
}

/** Ціль із точно такою самою назвою (без урахування регістру й лапок). */
export function findGoalByExactTitle<T extends { title: string }>(goals: T[], title: string): T | undefined {
    const wanted = normalizeTitle(title);
    if (!wanted) return undefined;
    return goals.find((goal) => normalizeTitle(goal.title) === wanted);
}

/**
 * Ціль за назвою, як її назвав користувач: спершу точний збіг, потім частковий
 * («англійська» → «Англійська мова»), але лише якщо такий збіг один.
 */
export function findGoalByTitle<T extends { title: string }>(goals: T[], title: string): T | undefined {
    const exact = findGoalByExactTitle(goals, title);
    if (exact) return exact;
    const wanted = normalizeTitle(title);
    if (!wanted) return undefined;
    const partial = goals.filter((goal) => {
        const name = normalizeTitle(goal.title);
        return name.includes(wanted) || wanted.includes(name);
    });
    return partial.length === 1 ? partial[0] : undefined;
}