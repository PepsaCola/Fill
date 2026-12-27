import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip, ToggleRow, settingsText } from '@/components/settings/settings-section';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Calendar } from '@/components/ui/calendar';
import { OptionList } from '@/components/ui/option-sheet';
import { TimePicker } from '@/components/ui/time-sheet';
import { Fonts, Spacing } from '@/constants/theme';
import {
    type EventForm,
    draftOfForm,
    formOfEvent,
    moveStart,
    newEventForm,
    reminderOptions,
    setAllDay,
} from '@/features/calendar/event-form';
import {
    REPEAT_OPTIONS,
    type RepeatEvery,
    describeEventRepeat,
    formatUntil,
    sameRepeat,
} from '@/features/calendar/event-repeat';
import {
    type CalendarId,
    type EventSource,
    changeProblem,
    sourceCalendar,
    sourceDraft,
} from '@/features/calendar/event-store';
import {
    type EventDraft,
    type EventScope,
    MAX_EVENT_LOCATION,
    MAX_EVENT_NOTES,
    MAX_EVENT_TITLE,
} from '@/features/calendar/events-repo';
import type { PhoneCalendar } from '@/features/calendar/phone-event-store';
import { formatClock } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayWeekday, parseDayKey } from '@/lib/day-key';
import { warningHaptic } from '@/lib/haptics';

import { calendarLabel, calendarOptions } from './calendar-options';

/** Що відкрито: нова подія на цей день або зміна наявної — Fill чи календаря телефона. */
export type EventSheetTarget = { day: string } | EventSource;

type Props = {
    /** null — вікно закрите. */
    target: EventSheetTarget | null;
    /** Календарі телефона, у які можна додати чи перенести подію. Порожньо — лише календар Fill. */
    calendars: PhoneCalendar[];
    /** Куди додавали востаннє: пропонуємо для нової події. */
    destination: CalendarId;
    /** calendarId — календар, у якому подія має бути тепер. */
    onSave: (draft: EventDraft, target: EventSheetTarget, calendarId: CalendarId, scope: EventScope) => void;
    onDelete: (source: EventSource, scope: EventScope) => void;
    onClose: () => void;
};

/** Вікно події: назва, коли, повтор, календар, нагадування, місце й нотатка. */
export function EventSheet({ target, onClose, ...props }: Props) {
    const isNew = target !== null && 'day' in target;
    return (
        <BottomSheet visible={target !== null} title={isNew ? 'Нова подія' : 'Подія'} onClose={onClose}>
            {target ? <EventBody target={target} onClose={onClose} {...props} /> : undefined}
        </BottomSheet>
    );
}

/** Що зараз вибираємо замість форми: друге вікно поверх першого відкривається не всюди. */
type Picking =
    | 'startDay'
    | 'startClock'
    | 'endDay'
    | 'endClock'
    | 'repeat'
    | 'until'
    | 'calendar'
    | 'saveScope'
    | 'deleteScope';

function EventBody({
    target,
    calendars,
    destination,
    onSave,
    onDelete,
    onClose,
}: Omit<Props, 'target'> & { target: EventSheetTarget }) {
    const theme = useTheme();
    const source = 'day' in target ? null : target;
    const phone = source && 'phone' in source ? source.phone : null;
    const before = source ? sourceDraft(source) : null;
    const [form, setForm] = useState<EventForm>(() =>
        'day' in target ? newEventForm(target.day) : formOfEvent(sourceDraft(target)),
    );
    // undefined — ще не вибирали: тоді пропонуємо останній, навіть якщо його прочитали вже після відкриття вікна.
    const [picked, setPicked] = useState<CalendarId | undefined>(undefined);
    const wanted = picked !== undefined ? picked : source ? sourceCalendar(source) : destination;
    // Вибраний раніше календар могли прибрати з телефона: тоді додаємо у Fill.
    const calendar = calendars.find((item) => item.id === wanted);
    const calendarId = calendar?.id ?? (phone ? wanted : null);
    const [picking, setPicking] = useState<Picking | null>(null);
    const [error, setError] = useState<string | null>(null);
    // Видалення — у два натискання, щоб не стерти подію випадково.
    const [confirmDelete, setConfirmDelete] = useState(false);

    const { repeat } = form;
    const isSeries = before !== null && before.repeat !== null && !phone?.detached;
    const startMs = parseDayKey(form.startDay).getTime();

    const change = (next: EventForm) => {
        setForm(next);
        setError(null);
    };

    const save = (scope: EventScope) => {
        setPicking(null);
        const draft = draftOfForm(form);
        const problem =
            typeof draft === 'string' ? draft : source ? changeProblem(source, draft, calendarId, scope) : null;
        if (typeof draft === 'string' || problem) setError(problem);
        else onSave(draft, target, calendarId, scope);
    };

    const confirm = () => {
        if (phone?.detached) save('this');
        // Новий повтор стосується всіх наступних разів, тож і питати немає про що.
        else if (!isSeries || isRepeatChanged(before.repeat, repeat)) save('future');
        else if (typeof draftOfForm(form) === 'string') save('future');
        else setPicking('saveScope');
    };

    if (picking === 'startDay' || picking === 'endDay') {
        const day = form[picking];
        return (
            <>
                <Calendar
                    mode="day"
                    value={{ start: day, end: day }}
                    minDay={picking === 'endDay' ? form.startDay : undefined}
                    onChange={({ start }) =>
                        change(picking === 'startDay' ? moveStart(form, start, form.startClock) : { ...form, endDay: start })
                    }
                />
                <Button3D title="Готово" onPress={() => setPicking(null)} />
            </>
        );
    }
    if (picking === 'startClock' || picking === 'endClock') {
        return (
            <TimePicker
                value={form[picking]}
                onConfirm={(clock) => {
                    change(picking === 'startClock' ? moveStart(form, form.startDay, clock) : { ...form, endClock: clock });
                    setPicking(null);
                }}
                onClose={() => setPicking(null)}
            />
        );
    }
    if (picking === 'repeat') {
        const custom = before?.repeat === 'custom' ? [{ value: 'custom' as const, label: CUSTOM_REPEAT }] : [];
        return (
            <>
                <OptionList<RepeatEvery | 'custom' | null>
                    options={[{ value: null, label: 'Не повторювати' }, ...custom, ...REPEAT_OPTIONS]}
                    value={repeat === null || repeat === 'custom' ? repeat : repeat.every}
                    onPick={(every) => {
                        const until = repeat && repeat !== 'custom' ? repeat.until : null;
                        change({ ...form, repeat: every === null || every === 'custom' ? every : { every, until } });
                        setPicking(null);
                    }}
                />
                <Button3D title="Назад" variant="secondary" onPress={() => setPicking(null)} />
            </>
        );
    }
    if (picking === 'until' && repeat && repeat !== 'custom') {
        const day = repeat.until ?? form.startDay;
        return (
            <>
                <Calendar
                    mode="day"
                    value={{ start: day, end: day }}
                    minDay={form.startDay}
                    onChange={({ start }) => change({ ...form, repeat: { ...repeat, until: start } })}
                />
                <Button3D title="Готово" onPress={() => setPicking(null)} />
                <Button3D
                    title="Повторювати без кінця"
                    variant="secondary"
                    onPress={() => {
                        change({ ...form, repeat: { ...repeat, until: null } });
                        setPicking(null);
                    }}
                />
            </>
        );
    }
    if (picking === 'calendar') {
        return (
            <>
                <OptionList
                    options={calendarOptions(calendars, theme)}
                    value={calendarId}
                    onPick={(id: CalendarId) => {
                        setPicked(id);
                        setError(null);
                        setPicking(null);
                    }}
                />
                <Button3D title="Назад" variant="secondary" onPress={() => setPicking(null)} />
            </>
        );
    }
    if (source && (picking === 'saveScope' || picking === 'deleteScope')) {
        const isDelete = picking === 'deleteScope';
        const apply = (scope: EventScope) => (isDelete ? onDelete(source, scope) : save(scope));
        const loses = !isDelete && phone && calendarId !== phone.calendarId;
        return (
            <>
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Подія повторюється. {isDelete ? 'Що видалити?' : 'Що змінити?'}
                    {loses ? ' Рази, які раніше змінили чи видалили окремо, у новому календарі стануть звичайними.' : ''}
                </Text>
                <Button3D
                    title="Лише цей раз"
                    variant={isDelete ? 'danger' : 'primary'}
                    onPress={() => apply('this')}
                />
                <Button3D
                    title="Цей і всі наступні"
                    variant={isDelete ? 'danger' : 'primary'}
                    onPress={() => apply('future')}
                />
                <Button3D title="Назад" variant="secondary" onPress={() => setPicking(null)} />
            </>
        );
    }

    const input = [
        settingsText.input,
        { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
    ];
    const hint = [settingsText.hint, { color: theme.textSecondary }];
    const label = [styles.label, { color: theme.textSecondary }];
    // Час, заданий у чаті чи на іншому пристрої, може не збігатися з готовими варіантами: показуємо і його.
    const options = reminderOptions(form.allDay);
    const hasOption = options.some((option) => option.minutes === form.remindMinutes);
    // Поки подія лишається на телефоні, її нагадуваннями керує він.
    const keepsAlarms = phone !== null && calendarId !== null;

    const when = (title: string, day: 'startDay' | 'endDay', clock: 'startClock' | 'endClock') => (
        <View style={styles.when}>
            <Text style={label}>{title}</Text>
            <View style={styles.chips}>
                <Chip
                    label={formatDayWeekday(form[day])}
                    icon="calendar"
                    selected={false}
                    onPress={() => setPicking(day)}
                />
                {form.allDay ? undefined : (
                    <Chip
                        label={formatClock(form[clock].hour, form[clock].minute)}
                        icon="clock"
                        selected={false}
                        onPress={() => setPicking(clock)}
                    />
                )}
            </View>
        </View>
    );

    return (
        <>
            {/* На телефоні з клавіатурою форму можна гортати, а кнопки лишаються внизу. */}
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.form}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <TextInput
                    accessibilityLabel="Назва події"
                    value={form.title}
                    onChangeText={(title) => change({ ...form, title })}
                    placeholder="Що буде, наприклад «Стоматолог»"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={calendarId !== null || phone ? undefined : MAX_EVENT_TITLE}
                    autoFocus={source === null}
                    style={input}
                />

                <ToggleRow title="Весь день" value={form.allDay} onChange={(allDay) => change(setAllDay(form, allDay))} />
                {when('Початок', 'startDay', 'startClock')}
                {when('Кінець', 'endDay', 'endClock')}

                {phone?.detached ? undefined : (
                    <View style={styles.when}>
                        <Text style={label}>Повтор</Text>
                        <View style={styles.chips}>
                            <Chip
                                label={repeatLabel(repeat, startMs)}
                                icon="repeat"
                                selected={false}
                                onPress={() => setPicking('repeat')}
                            />
                            {repeat && repeat !== 'custom' ? (
                                <Chip
                                    label={repeat.until === null ? 'Без кінця' : `До ${formatUntil(repeat.until)}`}
                                    selected={false}
                                    onPress={() => setPicking('until')}
                                />
                            ) : undefined}
                        </View>
                        {isSeries && isRepeatChanged(before.repeat, repeat) ? (
                            <Text style={hint}>Зміниться для цього і всіх наступних разів.</Text>
                        ) : undefined}
                    </View>
                )}

                {calendars.length > 0 ? (
                    <View style={styles.when}>
                        <Text style={label}>Календар</Text>
                        {phone?.hasGuests ? (
                            <Text style={hint}>
                                {calendar ? calendarLabel(calendar) : 'Календар телефона'}. У події є запрошені: календар може
                                повідомити їх про зміни, а перенести її в інший не можна.
                            </Text>
                        ) : (
                            <View style={styles.chips}>
                                <Chip
                                    label={calendar ? calendarLabel(calendar) : 'Fill'}
                                    icon="calendar"
                                    selected={false}
                                    onPress={() => setPicking('calendar')}
                                />
                            </View>
                        )}
                        {calendarId !== null ? (
                            <Text style={hint}>
                                {keepsAlarms
                                    ? 'Подія в календарі телефона: на сайті Fill її не видно, нагадування лишаться як були.'
                                    : 'Подія буде в календарі телефона: на сайті Fill її не видно, а нагадає сам телефон.'}
                            </Text>
                        ) : undefined}
                    </View>
                ) : undefined}

                {keepsAlarms ? undefined : (
                    <View style={styles.when}>
                        <Text style={label}>Нагадати на телефоні</Text>
                        <View style={styles.chips}>
                            {options.map((option) => (
                                <Chip
                                    key={option.label}
                                    label={option.label}
                                    selected={option.minutes === form.remindMinutes}
                                    onPress={() => change({ ...form, remindMinutes: option.minutes })}
                                />
                            ))}
                            {hasOption || form.remindMinutes === null ? undefined : (
                                <Chip
                                    label={form.remindMinutes > 0 ? `За ${form.remindMinutes} хв` : 'У свій час'}
                                    selected
                                    onPress={() => undefined}
                                />
                            )}
                        </View>
                    </View>
                )}

                <TextInput
                    accessibilityLabel="Місце"
                    value={form.location}
                    onChangeText={(location) => change({ ...form, location })}
                    placeholder="Місце (за бажанням)"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={calendarId !== null || phone ? undefined : MAX_EVENT_LOCATION}
                    style={input}
                />
                <TextInput
                    accessibilityLabel="Нотатка"
                    value={form.notes}
                    onChangeText={(notes) => change({ ...form, notes })}
                    placeholder="Нотатка (за бажанням)"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={calendarId !== null || phone ? undefined : MAX_EVENT_NOTES}
                    multiline
                    style={[input, styles.notes]}
                />

                {source ? (
                    <Button3D
                        title={confirmDelete ? 'Точно видалити? Натисни ще раз' : 'Видалити подію'}
                        variant={confirmDelete ? 'danger' : 'secondary'}
                        onPress={() => {
                            // У серії спершу питаємо, що видалити: це і є підтвердження.
                            if (isSeries) {
                                setPicking('deleteScope');
                            } else if (confirmDelete) {
                                onDelete(source, phone?.detached ? 'this' : 'future');
                            } else {
                                warningHaptic();
                                setConfirmDelete(true);
                            }
                        }}
                    />
                ) : undefined}
            </ScrollView>

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={confirm} onClose={onClose} />
        </>
    );
}

const CUSTOM_REPEAT = 'Складний повтор';

/** «Щовівторка», «Не повторювати». */
function repeatLabel(repeat: EventForm['repeat'], startMs: number): string {
    if (repeat === null) return 'Не повторювати';
    if (repeat === 'custom') return CUSTOM_REPEAT;
    const text = describeEventRepeat({ every: repeat.every, until: null }, startMs);
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function isRepeatChanged(before: EventForm['repeat'], after: EventForm['repeat']): boolean {
    if (before === null || after === null || before === 'custom' || after === 'custom') return before !== after;
    return !sameRepeat(before, after);
}

const styles = StyleSheet.create({
    scroll: {
        flexShrink: 1,
    },
    form: {
        gap: Spacing.three,
    },
    when: {
        gap: Spacing.one + 2,
    },
    label: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    notes: {
        minHeight: 72,
        textAlignVertical: 'top',
    },
});
