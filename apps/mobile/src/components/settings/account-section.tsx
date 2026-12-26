import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Fonts, Spacing } from '@/constants/theme';
import { useAccount } from '@/features/account/use-account';
import { useTheme } from '@/hooks/use-theme';

import { settingsText } from './settings-section';

/** Акаунт у налаштуваннях: хто ввійшов і кнопка на екран входу. */
export function AccountSection() {
    const theme = useTheme();
    const account = useAccount();
    const hint = [settingsText.hint, { color: theme.textSecondary }];
    const open = () => router.push('/account');

    switch (account.status) {
        case 'loading':
            return <ActivityIndicator color={theme.accent} />;
        case 'off':
            return <Text style={hint}>Вхід ще не налаштовано: у файлі apps/mobile/.env немає ключів Supabase.</Text>;
        case 'signed-in':
            return (
                <>
                    <View style={styles.row}>
                        <Icon name="check" size={16} weight="bold" color={theme.success} />
                        <Text style={[styles.email, { color: theme.text }]} numberOfLines={1}>
                            {account.email}
                        </Text>
                    </View>
                    <Button3D title="Керувати акаунтом" variant="secondary" onPress={open} />
                </>
            );
        case 'offline':
            return <Text style={hint}>Немає зв’язку із сервером, тому перевірити вхід поки не вдалося.</Text>;
        case 'signed-out':
            return (
                <>
                    <Text style={hint}>
                        Fill працює і без акаунта. Він знадобиться для синхронізації між пристроями.
                    </Text>
                    <Button3D title="Увійти або створити акаунт" onPress={open} />
                </>
            );
    }
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    email: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 16,
    },
});