import type { SheetOption } from '@/components/ui/option-sheet';
import type { CalendarId } from '@/features/calendar/event-store';
import type { PhoneCalendar } from '@/features/calendar/phone-event-store';
import type { useTheme } from '@/hooks/use-theme';

/** «Робота · iCloud»: у різних облікових записах календарі часто звуться однаково. */
export function calendarLabel({ title, account }: Pick<PhoneCalendar, 'title' | 'account'>): string {
    return account && account !== title ? `${title} · ${account}` : title;
}

/** Список для вибору календаря: Fill і всі доступні календарі телефона. */
export function calendarOptions(
    calendars: PhoneCalendar[],
    theme: ReturnType<typeof useTheme>,
): SheetOption<CalendarId>[] {
    return [
        { value: null, label: 'Fill', hint: 'Видно на всіх твоїх пристроях', color: theme.highlight },
        ...calendars.map(({ id, title, account, color }) => ({
            value: id,
            label: title,
            hint: account,
            color: color ?? theme.inactive,
        })),
    ];
}
