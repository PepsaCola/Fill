import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { type PhoneCalendarState, showPhoneEvents } from '@/features/calendar/phone-events';
import { useTheme } from '@/hooks/use-theme';

type Props = {
    state: PhoneCalendarState;
    /** Доступ змінився: екран має перечитати події. */
    onChange: () => void;
};

/** Пропозиція показати поруч із задачами події з календаря телефона. */
export function PhoneCalendarCard({ state, onChange }: Props) {
    const theme = useTheme();
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (state !== 'off' && state !== 'blocked') return null;
    const isBlocked = state === 'blocked';

    const connect = async () => {
        setIsBusy(true);
        setError(null);
        try {
            const next = await showPhoneEvents();
            if (next === 'off') setError('Доступ не надано.');
            onChange();
        } catch {
            setError('Не вдалося відкрити календар телефона.');
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.accentSoft, borderColor: theme.border }]}>
            <Text style={[styles.title, { color: theme.text }]}>Події з календаря телефона</Text>
            <Text style={[styles.text, { color: theme.textSecondary }]}>
                {isBlocked
                    ? 'Доступ до календаря заборонено. Його можна увімкнути в налаштуваннях телефона.'
                    : 'Fill покаже їх поруч із задачами, і їх можна буде змінювати. Події лишаються на телефоні й через цю вкладку в ШІ не йдуть.'}
            </Text>
            {error ? <Text style={[styles.text, { color: theme.danger }]}>{error}</Text> : undefined}
            <Button3D
                title={isBlocked ? 'Відкрити налаштування' : 'Показати події'}
                icon={isBlocked ? 'settings' : 'calendar'}
                variant="secondary"
                loading={isBusy}
                onPress={() => void (isBlocked ? Linking.openSettings() : connect())}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        marginTop: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 19,
    },
});
