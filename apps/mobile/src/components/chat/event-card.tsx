import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { calendarLabel, calendarOptions } from '@/components/calendar/calendar-options';
import { Chip } from '@/components/settings/settings-section';
import { Button3D } from '@/components/ui/button-3d';
import { Icon, type IconName } from '@/components/ui/icon';
import { OptionSheet } from '@/components/ui/option-sheet';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import {
    type EventAction,
    type EventProposal,
    formatEventWhen,
    proposalAction,
} from '@/features/calendar/event-proposal';
import { describeEventRepeat } from '@/features/calendar/event-repeat';
import type { CalendarId } from '@/features/calendar/event-store';
import type { PhoneCalendar } from '@/features/calendar/phone-event-store';
import { useTheme } from '@/hooks/use-theme';

export type EventDecision = 'add' | 'cancel';

const LABELS: Record<EventAction, { icon: IconName; caption: string; confirm: string; done: string }> = {
    create: { icon: 'calendar', caption: 'Нова подія', confirm: 'Додати', done: 'Додано в календар Fill' },
    update: { icon: 'edit', caption: 'Зміна події', confirm: 'Змінити', done: 'Змінено в календарі' },
    delete: { icon: 'trash', caption: 'Видалення події', confirm: 'Видалити', done: 'Видалено з календаря' },
};

type Props = {
    proposal: EventProposal;
    /** Зміна саме зараз записується в календар. */
    isBusy: boolean;
    /** false — поки триває інша дія, кнопки неактивні. */
    canDecide: boolean;
    onDecision: (decision: EventDecision) => void;
    /** Календарі телефона, у які можна додати нову подію. Порожньо — лише календар Fill. */
    calendars: PhoneCalendar[];
    /** Куди подія потрапить, якщо натиснути «Додати». */
    calendarId: CalendarId;
    onPickCalendar: (calendarId: CalendarId) => void;
};

/** Картка зміни календаря: користувач сам вирішує, додати, змінити чи видалити подію. */
export function EventCard({
    proposal,
    isBusy,
    canDecide,
    onDecision,
    calendars,
    calendarId,
    onPickCalendar,
}: Props) {
    const theme = useTheme();
    const [isPicking, setIsPicking] = useState(false);
    const action = proposalAction(proposal);
    const labels = LABELS[action];
    const isPending = proposal.status === 'pending';
    const isDone = proposal.status === 'added';
    const buttonsDisabled = !canDecide && !isBusy;
    const before = proposal.before;
    const canPick = action === 'create' && isPending && calendars.length > 0;
    const picked = calendars.find((calendar) => calendar.id === calendarId);
    const done = action === 'create' && proposal.calendar ? `Додано: ${proposal.calendar.label}` : labels.done;

    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    opacity: isPending ? 1 : 0.85,
                },
            ]}>
            <View style={styles.header}>
                <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
                    <Icon name={labels.icon} size={15} weight="semibold" color={theme.accent} />
                </View>
                <Text style={[styles.caption, { color: theme.accent }]}>{labels.caption}</Text>
            </View>

            {before ? (
                <Text style={[styles.detail, styles.struck, { color: theme.textSecondary }]}>
                    Було: {before.title}, {formatEventWhen(before)}
                    {before.location ? `, ${before.location}` : ''}
                </Text>
            ) : undefined}

            <Text style={[styles.title, { color: theme.text }, action === 'delete' && styles.struck]}>
                {proposal.title}
            </Text>
            <View style={styles.detailRow}>
                <Icon name="clock" size={16} color={theme.textSecondary} />
                <Text style={[styles.detail, styles.detailText, { color: theme.text }]}>{formatEventWhen(proposal)}</Text>
            </View>
            {proposal.repeat ? (
                <View style={styles.detailRow}>
                    <Icon name="repeat" size={16} color={theme.textSecondary} />
                    <Text style={[styles.detail, styles.detailText, { color: theme.text }]}>
                        Повтор {describeEventRepeat(proposal.repeat, proposal.startMs)}
                    </Text>
                </View>
            ) : undefined}
            {proposal.location ? (
                <View style={styles.detailRow}>
                    <Icon name="location" size={16} color={theme.textSecondary} />
                    <Text style={[styles.detail, styles.detailText, { color: theme.textSecondary }]}>
                        {proposal.location}
                    </Text>
                </View>
            ) : undefined}
            {proposal.notes && action !== 'delete' ? (
                <Text style={[styles.detail, { color: theme.textSecondary }]}>{proposal.notes}</Text>
            ) : undefined}
            {proposal.recurring && isPending ? (
                <View style={styles.detailRow}>
                    <Icon name="repeat" size={14} color={theme.textSecondary} />
                    <Text style={[styles.note, styles.detailText, { color: theme.textSecondary }]}>
                        Повторювана подія: {action === 'delete' ? 'видалиться' : 'зміниться'} лише цей раз.
                    </Text>
                </View>
            ) : undefined}

            {canPick ? (
                <View style={styles.calendar}>
                    <Text style={[styles.note, { color: theme.textSecondary }]}>Календар</Text>
                    <Chip
                        label={picked ? calendarLabel(picked) : 'Fill'}
                        icon="calendar"
                        selected={false}
                        onPress={() => {
                            if (!isBusy) setIsPicking(true);
                        }}
                    />
                    <OptionSheet
                        visible={isPicking}
                        title="Куди додати подію"
                        options={calendarOptions(calendars, theme)}
                        value={calendarId}
                        onPick={(id: CalendarId) => {
                            onPickCalendar(id);
                            setIsPicking(false);
                        }}
                        onClose={() => setIsPicking(false)}
                    />
                </View>
            ) : undefined}

            {isPending ? (
                <View style={styles.buttons}>
                    <Button3D
                        flex
                        title={labels.confirm}
                        variant={action === 'delete' ? 'danger' : 'primary'}
                        loading={isBusy}
                        disabled={buttonsDisabled}
                        onPress={() => onDecision('add')}
                    />
                    <Button3D
                        flex
                        title="Скасувати"
                        variant="secondary"
                        disabled={buttonsDisabled || isBusy}
                        onPress={() => onDecision('cancel')}
                    />
                </View>
            ) : (
                <View
                    style={[
                        styles.status,
                        { backgroundColor: isDone ? theme.accentSoft : theme.surface },
                    ]}>
                    {isDone ? <Icon name="check" size={16} weight="bold" color={theme.success} /> : undefined}
                    <Text style={[styles.statusText, { color: isDone ? theme.success : theme.textSecondary }]}>
                        {isDone ? done : 'Скасовано'}
                    </Text>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        width: 300,
        maxWidth: '100%',
        gap: Spacing.one,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginBottom: Spacing.one,
    },
    badge: {
        width: 28,
        height: 28,
        borderRadius: Radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
    },
    caption: {
        fontFamily: Fonts.bold,
        fontSize: 13,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    struck: {
        textDecorationLine: 'line-through',
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    detail: {
        fontFamily: Fonts.regular,
        fontSize: 15,
        lineHeight: 21,
    },
    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    detailText: {
        flexShrink: 1,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    calendar: {
        gap: Spacing.one,
        marginTop: Spacing.one,
        alignItems: 'flex-start',
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
    status: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: Spacing.two,
        marginTop: Spacing.two,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        alignItems: 'center',
    },
    statusText: {
        fontFamily: Fonts.bold,
        fontSize: 14,
        flexShrink: 1,
    },
});