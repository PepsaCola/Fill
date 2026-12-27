import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Fonts, Radius, Spacing } from '@/constants/theme';
import { proposalCalendar } from '@/features/calendar/event-destination';
import type { CalendarId } from '@/features/calendar/event-store';
import type { PhoneCalendar } from '@/features/calendar/phone-event-store';
import type { ChatMessage } from '@/features/chat/types';
import { useTheme } from '@/hooks/use-theme';
import { popIn } from '@/lib/motion';

import { type EventDecision, EventCard } from './event-card';

/** Анімуємо лише нові повідомлення, а не всю історію під час відкриття чату. */
const FRESH_MS = 5000;

type Props = {
    message: ChatMessage;
    /** id повідомлення, подія з якого саме додається в календар. */
    busyMessageId?: string | null;
    onEventDecision?: (messageId: string, decision: EventDecision) => void;
    /** Календарі телефона, які можна вибрати на картці нової події. */
    calendars?: PhoneCalendar[];
    /** Куди додавали подію востаннє: пропонуємо, доки на картці не вибрали інше. */
    destination?: CalendarId;
    onPickCalendar?: (messageId: string, calendarId: CalendarId) => void;
};

/** Кружечок з літерою F поруч із повідомленнями Fill. */
export function FillAvatar() {
    const theme = useTheme();
    return (
        <View style={[styles.avatar, { backgroundColor: theme.accent, borderBottomColor: theme.accentShadow }]}>
            <Text style={[styles.avatarText, { color: theme.onAccent }]}>F</Text>
        </View>
    );
}

export function MessageBubble({
    message,
    busyMessageId,
    onEventDecision,
    calendars = [],
    destination = null,
    onPickCalendar,
}: Props) {
    const theme = useTheme();
    const isUser = message.role === 'user';
    const isFresh = Date.now() - message.createdAt < FRESH_MS;

    const bubbleColors = message.isError
        ? { backgroundColor: 'transparent', borderColor: theme.danger, borderBottomColor: theme.danger }
        : isUser
            ? { backgroundColor: theme.accent, borderColor: theme.accent, borderBottomColor: theme.accentShadow }
            : { backgroundColor: theme.surface, borderColor: theme.border, borderBottomColor: theme.border };
    const textColor = message.isError ? theme.danger : isUser ? theme.onAccent : theme.text;

    return (
        <Animated.View
            entering={isFresh ? popIn() : undefined}
            style={[styles.row, isUser ? styles.rowUser : styles.rowFill]}>
            {isUser ? undefined : <FillAvatar />}
            <View style={[styles.column, isUser ? styles.alignUser : styles.alignFill]}>
                {message.text ? (
                    <View
                        style={[
                            styles.bubble,
                            isUser ? styles.bubbleUser : styles.bubbleFill,
                            bubbleColors,
                        ]}>
                        <Text style={[styles.text, { color: textColor }]}>{message.text}</Text>
                    </View>
                ) : undefined}

                {message.eventProposal ? (
                    <EventCard
                        proposal={message.eventProposal}
                        isBusy={busyMessageId === message.id}
                        canDecide={!busyMessageId && !!onEventDecision}
                        onDecision={(decision) => onEventDecision?.(message.id, decision)}
                        calendars={calendars}
                        calendarId={proposalCalendar(message.eventProposal, calendars, destination)}
                        onPickCalendar={(calendarId) => onPickCalendar?.(message.id, calendarId)}
                    />
                ) : undefined}
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: Spacing.two,
        marginVertical: Spacing.one,
    },
    rowUser: {
        justifyContent: 'flex-end',
    },
    rowFill: {
        justifyContent: 'flex-start',
    },
    column: {
        flexShrink: 1,
        maxWidth: '85%',
        gap: Spacing.two,
    },
    alignUser: {
        alignItems: 'flex-end',
    },
    alignFill: {
        alignItems: 'flex-start',
    },
    avatar: {
        width: 30,
        height: 30,
        borderRadius: 15,
        borderBottomWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 2,
    },
    avatarText: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    bubble: {
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 3,
    },
    bubbleUser: {
        borderBottomRightRadius: Radius.sm,
    },
    bubbleFill: {
        borderBottomLeftRadius: Radius.sm,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 16,
        lineHeight: 23,
    },
});