import { StyleSheet, Text, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Icon, type IconName } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import {
    type EventAction,
    type EventProposal,
    formatEventWhen,
    proposalAction,
} from '@/features/calendar/event-proposal';
import { useTheme } from '@/hooks/use-theme';

export type EventDecision = 'add' | 'cancel';

const LABELS: Record<EventAction, { icon: IconName; caption: string; confirm: string; done: string }> = {
    create: { icon: 'calendar', caption: 'Нова подія', confirm: 'Додати', done: 'Додано в календар' },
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
};

/** Картка зміни календаря: користувач сам вирішує, додати, змінити чи видалити подію. */
export function EventCard({ proposal, isBusy, canDecide, onDecision }: Props) {
    const theme = useTheme();
    const action = proposalAction(proposal);
    const labels = LABELS[action];
    const isPending = proposal.status === 'pending';
    const isDone = proposal.status === 'added';
    const buttonsDisabled = !canDecide && !isBusy;
    const before = proposal.before;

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
                        {isDone ? labels.done : 'Скасовано'}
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
    },
});