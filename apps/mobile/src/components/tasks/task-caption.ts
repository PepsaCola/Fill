import type { Goal } from '@/features/goals/goals-repo';
import { describeRepeat } from '@/features/tasks/task-repeat';
import { formatReminderWhen } from '@/features/tasks/task-tools';
import type { Task } from '@/features/tasks/tasks-repo';
import { formatDayWeekday } from '@/lib/day-key';

import { describeGoalLink } from './goal-link';
import type { CaptionLine } from './task-row';

/** Підпис під задачею: дата, час нагадування, повтор і ціль, кожне з іконкою. */
export function taskCaption(task: Task, showDate: boolean, goals: Goal[]): CaptionLine[] | undefined {
    if (task.completedAt !== null) return undefined;
    const lines: CaptionLine[] = [];
    if (task.remindAt !== null) {
        lines.push({ icon: 'alarm', text: formatReminderWhen(task.remindAt) });
        if (task.repeat) lines.push({ icon: 'repeat', text: describeRepeat(task.repeat, task.remindAt) });
    } else if (showDate && task.dueDate) {
        lines.push({ icon: 'calendar', text: formatDayWeekday(task.dueDate) });
    }
    const goal = task.goalId !== null ? goals.find((g) => g.id === task.goalId) : undefined;
    if (goal) lines.push({ icon: 'goals', text: describeGoalLink(goal, task.goalAmount) });
    return lines.length > 0 ? lines : undefined;
}
