import { Stack, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
    type AiSettings,
    type ProviderId,
    PROVIDERS,
    getProvider,
    isAiConfigured,
    settingsForProvider,
} from '@fill/ai';

import { AccessSection } from '@/components/settings/access-section';
import { AccountSection } from '@/components/settings/account-section';
import { CurrencySection } from '@/components/settings/currency-section';
import { ExportSection } from '@/components/settings/export-section';
import { InitiativesSection } from '@/components/settings/initiatives-section';
import { MemorySection } from '@/components/settings/memory-section';
import { ModelPicker } from '@/components/settings/model-picker';
import { Chip, SettingsSection, TextLink, settingsText } from '@/components/settings/settings-section';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Fonts, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { loadAiSettings, saveAiSettings } from '@/features/settings/ai-settings-storage';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';

// На iOS 26 шапка за замовчуванням прозора і налазить на вміст, тому робимо її звичайною.
const SCREEN_OPTIONS = {
    headerShown: true,
    title: 'Налаштування',
    headerTransparent: false,
    headerBackTitle: 'Назад',
} as const;

export default function SettingsScreen() {
    const theme = useTheme();
    const [draft, setDraft] = useState<AiSettings | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        loadAiSettings().then((settings) => {
            if (active) setDraft(settings);
        });
        return () => {
            active = false;
        };
    }, []);

    if (!draft) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Stack.Screen options={SCREEN_OPTIONS} />
                <ActivityIndicator color={theme.accent} />
            </View>
        );
    }

    const current = draft;
    const provider = getProvider(current.providerId);
    const ready = isAiConfigured(current);

    const update = (patch: Partial<AiSettings>) => setDraft({ ...current, ...patch });

    const selectProvider = (id: ProviderId) => {
        if (id !== current.providerId) setDraft(settingsForProvider(id));
    };

    const handleSave = async () => {
        setIsSaving(true);
        setError(null);
        try {
            await saveAiSettings({
                ...current,
                model: current.model.trim(),
                baseUrl: current.baseUrl.trim(),
                apiKey: current.apiKey.trim(),
            });
            successHaptic();
            if (router.canGoBack()) router.back();
            else router.replace('/');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Не вдалося зберегти налаштування');
        } finally {
            setIsSaving(false);
        }
    };

    const inputStyle = [
        settingsText.input,
        { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
    ];

    return (
        <ScrollView
            style={{ backgroundColor: theme.background }}
            contentContainerStyle={styles.scrollContent}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled">
            <Stack.Screen options={SCREEN_OPTIONS} />

            <View style={styles.content}>
                <SettingsSection
                    icon="lock"
                    title="Акаунт"
                    description="Вхід поштою й паролем. Необов’язковий.">
                    <AccountSection />
                </SettingsSection>

                <SettingsSection
                    icon="ai"
                    title="Штучний інтелект"
                    description="Який ШІ відповідає за Fill. Можна підключити будь-який.">
                    <Text style={[settingsText.label, { color: theme.text }]}>Провайдер</Text>
                    <View style={styles.chips}>
                        {PROVIDERS.map((p) => (
                            <Chip
                                key={p.id}
                                label={p.label}
                                selected={p.id === current.providerId}
                                onPress={() => selectProvider(p.id)}
                            />
                        ))}
                    </View>
                    {provider.note ? (
                        <Text style={[settingsText.hint, { color: theme.textSecondary }]}>{provider.note}</Text>
                    ) : undefined}

                    {provider.kind === 'openai-compatible' ? (
                        <>
                            <Text style={[settingsText.label, { color: theme.text }]}>Адреса API (Base URL)</Text>
                            <TextInput
                                style={inputStyle}
                                value={current.baseUrl}
                                onChangeText={(baseUrl) => update({ baseUrl })}
                                placeholder="https://…/v1"
                                placeholderTextColor={theme.textSecondary}
                                autoCapitalize="none"
                                autoCorrect={false}
                                keyboardType="url"
                            />
                        </>
                    ) : undefined}

                    <Text style={[settingsText.label, { color: theme.text }]}>
                        API-ключ{provider.needsApiKey ? '' : ' (необов’язково)'}
                    </Text>
                    <TextInput
                        style={inputStyle}
                        value={current.apiKey}
                        onChangeText={(apiKey) => update({ apiKey })}
                        placeholder="вставте ключ"
                        placeholderTextColor={theme.textSecondary}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry
                    />
                    {provider.apiKeyUrl ? (
                        <TextLink label="Де взяти ключ →" onPress={() => void Linking.openURL(provider.apiKeyUrl ?? '')} />
                    ) : undefined}
                    <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                        Ключ зберігається лише на цьому пристрої і нікуди не надсилається, крім обраного
                        провайдера ШІ.
                    </Text>

                    <Text style={[settingsText.label, { color: theme.text }]}>Модель</Text>
                    <ModelPicker settings={current} onSelect={(model) => update({ model })} />
                    <Text style={[settingsText.hint, { color: theme.textSecondary }]}>Або впиши назву вручну:</Text>
                    <TextInput
                        style={inputStyle}
                        value={current.model}
                        onChangeText={(model) => update({ model })}
                        placeholder="назва моделі"
                        placeholderTextColor={theme.textSecondary}
                        autoCapitalize="none"
                        autoCorrect={false}
                    />

                    <View
                        style={[
                            styles.status,
                            { backgroundColor: ready ? theme.accentSoft : theme.background, borderColor: theme.border },
                        ]}>
                        {ready ? <Icon name="check" size={16} weight="bold" color={theme.success} /> : undefined}
                        <Text style={[styles.statusText, { color: ready ? theme.success : theme.textSecondary }]}>
                            {ready ? 'Усе заповнено' : 'Заповни ключ і модель, щоб Fill міг відповідати'}
                        </Text>
                    </View>
                    {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

                    <View style={styles.saveRow}>
                        <Button3D title="Зберегти" loading={isSaving} onPress={() => void handleSave()} />
                    </View>
                </SettingsSection>

                <SettingsSection
                    icon="money"
                    title="Основна валюта"
                    description="У ній Fill показує підсумки, ліміти й прогноз. Зміна діє одразу.">
                    <CurrencySection />
                </SettingsSection>

                <SettingsSection
                    icon="shield"
                    title="Доступи"
                    description="До яких даних телефона Fill може зазирати. Зміни діють одразу.">
                    <AccessSection />
                </SettingsSection>

                <SettingsSection
                    icon="sparkles"
                    title="Ініціативи Fill"
                    description="Що Fill робить сам, без запиту. Кожну можна вимкнути.">
                    <InitiativesSection />
                </SettingsSection>

                <SettingsSection
                    icon="brain"
                    title="Пам’ять"
                    description="Що Fill знає про тебе з розмов. Видно в усіх чатах.">
                    <MemorySection />
                </SettingsSection>

                <SettingsSection
                    icon="folder"
                    title="Твої дані"
                    description="Збережи копію у файл: для себе чи для іншої програми.">
                    <ExportSection />
                </SettingsSection>
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    scrollContent: {
        padding: Spacing.three,
        paddingBottom: Spacing.five,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        gap: Spacing.four,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    status: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1,
    },
    statusText: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    saveRow: {
        marginTop: Spacing.one,
    },
});
