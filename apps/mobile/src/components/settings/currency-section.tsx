import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { changeBaseCurrency } from '@/features/money/base-currency';
import { CURRENCIES, CURRENCY_NAMES, type Currency, currencySign } from '@/features/money/money-format';
import { useBaseCurrency } from '@/hooks/use-base-currency';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';

import { Chip, settingsText } from './settings-section';

/** Вибір основної валюти: у ній Fill показує підсумки, ліміти й прогноз. */
export function CurrencySection() {
    const theme = useTheme();
    const current = useBaseCurrency();
    // Валюта, на яку переходимо, поки завантажуються курси.
    const [pending, setPending] = useState<Currency | null>(null);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const hint = [settingsText.hint, { color: theme.textSecondary }];

    const choose = async (currency: Currency) => {
        if (pending || currency === current) return;
        setPending(currency);
        setProgress(null);
        setError(null);
        try {
            const changed = await changeBaseCurrency(currency, (done, total) => setProgress({ done, total }));
            if (changed) successHaptic();
            else setError('Не вдалося отримати курси НБУ. Перевір інтернет і спробуй ще раз.');
        } catch {
            setError('Не вдалося змінити валюту. Спробуй ще раз.');
        } finally {
            setPending(null);
        }
    };

    return (
        <>
            <View style={styles.chips}>
                {CURRENCIES.map((currency) => (
                    <Chip
                        key={currency}
                        label={`${currencySign(currency)} ${CURRENCY_NAMES[currency].title}`}
                        selected={currency === (pending ?? current)}
                        onPress={() => void choose(currency)}
                    />
                ))}
            </View>
            {pending ? (
                <Text accessibilityLiveRegion="polite" style={hint}>
                    {progress ? `Завантажую курси НБУ: ${progress.done} з ${progress.total}…` : 'Завантажую курси НБУ…'}
                </Text>
            ) : undefined}
            {error ? (
                <Text accessibilityRole="alert" style={[settingsText.error, { color: theme.danger }]}>
                    {error}
                </Text>
            ) : undefined}
            <Text style={hint}>
                Самі записи не змінюються: Fill переводить їх за курсом НБУ на день запису, а ліміти — за сьогоднішнім.
                Валюту можна змінити назад будь-коли. Наявні накопичення лишаються у своїй валюті.
            </Text>
        </>
    );
}

const styles = StyleSheet.create({
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
});
