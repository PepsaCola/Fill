import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AiError, type AiSettings, canListModels, checkModel, classifyCheckError, getProvider, listModels } from '@fill/ai';

import { Icon } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import {
    type ModelChecks,
    loadModelChecks,
    modelStatus,
    saveModelChecks,
    verifyModels,
} from '@/features/settings/model-checks';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

import { TextLink, settingsText } from './settings-section';

// Більші списки (як в OpenRouter, де сотні моделей) не перевіряємо наперед:
// це забагато запитів. Там модель перевіряється, коли її вибирають.
const MAX_VERIFIED_LIST = 40;

type Props = {
    settings: AiSettings;
    onSelect: (model: string) => void;
};

/**
 * Випадаючий список моделей, який завантажується прямо з API провайдера.
 * Кожна модель отримує пробний запит, і показуються лише ті, що відповіли.
 * Результати запам'ятовуються, тож наступного разу список відкривається одразу.
 */
export function ModelPicker({ settings, onSelect }: Props) {
    const theme = useTheme();
    const provider = getProvider(settings.providerId);
    const canList = canListModels(settings);

    const [isOpen, setIsOpen] = useState(false);
    const [models, setModels] = useState<string[] | null>(null);
    const [checks, setChecks] = useState<ModelChecks>({});
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Перевірка списку: скільки моделей уже перевірено і скільки не вдалося через ліміт чи мережу.
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [skipped, setSkipped] = useState(0);
    // Модель, яку перевіряємо під час вибору (лише у великих списках), і чому не вдалося.
    const [checking, setChecking] = useState<string | null>(null);
    const [checkError, setCheckError] = useState<string | null>(null);
    // Номер останнього запиту: відповідь на застарілий запит просто ігноруємо.
    const requestId = useRef(0);

    // Список залежить від провайдера, адреси й ключа. Якщо щось із цього змінилось,
    // завантажений раніше список уже не дійсний.
    const sourceKey = `${settings.providerId}|${settings.baseUrl.trim()}|${settings.apiKey.trim()}`;
    useEffect(() => {
        requestId.current += 1;
        setModels(null);
        setChecks({});
        setError(null);
        setIsLoading(false);
        setProgress(null);
        setSkipped(0);
        setChecking(null);
        setCheckError(null);
    }, [sourceKey]);

    // Закриваємо перевірки, якщо екран налаштувань закрили.
    useEffect(() => {
        return () => {
            requestId.current += 1;
        };
    }, []);

    const shouldVerify = (list: string[]) => provider.kind === 'openai-compatible' && list.length <= MAX_VERIFIED_LIST;

    const load = async () => {
        const id = ++requestId.current;
        const isStale = () => id !== requestId.current;
        setIsLoading(true);
        setError(null);
        setSkipped(0);
        try {
            const [list, known] = await Promise.all([listModels(settings), loadModelChecks(settings)]);
            if (isStale()) return;
            setChecks(known);
            setModels(list);
            setIsLoading(false);
            if (!shouldVerify(list)) return;

            const unknown = list.filter((model) => modelStatus(known[model]) === 'unknown');
            if (unknown.length === 0) return;
            let done = 0;
            setProgress({ done, total: unknown.length });
            await verifyModels(settings, unknown, {
                isCancelled: isStale,
                onResult: (model, check) => {
                    done += 1;
                    setProgress({ done, total: unknown.length });
                    if (check) setChecks((prev) => ({ ...prev, [model]: check }));
                    else setSkipped((n) => n + 1);
                },
            });
        } catch (e) {
            if (!isStale()) setError(e instanceof AiError ? e.message : 'Не вдалося завантажити список моделей.');
        } finally {
            if (!isStale()) {
                setIsLoading(false);
                setProgress(null);
            }
        }
    };

    const toggle = () => {
        tapHaptic();
        const next = !isOpen;
        setIsOpen(next);
        if (next && canList && models === null && !isLoading) void load();
    };

    const select = async (model: string) => {
        if (checking) return;
        tapHaptic();
        setCheckError(null);
        // Перевірена модель вибирається одразу. Без ключа перевірити не можна:
        // тоді це рекомендовані моделі провайдера.
        if (!canList || modelStatus(checks[model]) === 'working') {
            onSelect(model);
            setIsOpen(false);
            return;
        }
        const id = requestId.current;
        setChecking(model);
        try {
            await checkModel({ ...settings, model });
            const check = { ok: true, at: Date.now() };
            await saveModelChecks(settings, { [model]: check });
            if (id !== requestId.current) return;
            setChecks((prev) => ({ ...prev, [model]: check }));
            onSelect(model);
            setIsOpen(false);
        } catch (e) {
            if (id !== requestId.current) return;
            const message = e instanceof AiError ? e.message : 'Не вдалося перевірити модель.';
            if (classifyCheckError(e) === 'broken') {
                const check = { ok: false, at: Date.now() };
                await saveModelChecks(settings, { [model]: check });
                setChecks((prev) => ({ ...prev, [model]: check }));
                setCheckError(`${message} Цю модель прибрано зі списку.`);
            } else {
                setCheckError(message);
            }
        } finally {
            if (id === requestId.current) setChecking(null);
        }
    };

    const verified = models !== null && shouldVerify(models);
    // Поки список не завантажено (немає ключа), показуємо рекомендовані моделі провайдера.
    // Якщо список перевіряється, показуємо лише моделі, що відповіли; інакше — всі, крім непрацюючих.
    const options =
        models === null
            ? canList
                ? []
                : provider.suggestedModels
            : models.filter((model) => {
                const status = modelStatus(checks[model]);
                return verified ? status === 'working' : status !== 'broken';
            });
    const current = settings.model.trim();
    const currentBroken = modelStatus(checks[current]) === 'broken';
    const isMissing =
        models !== null && current !== '' && progress === null && !isLoading && !options.includes(current);
    return (
        <View style={styles.container}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel="Вибрати модель"
                accessibilityState={{ expanded: isOpen }}
                onPress={toggle}
                style={({ pressed }) => [
                    styles.field,
                    {
                        backgroundColor: theme.background,
                        borderColor: isOpen ? theme.accent : theme.border,
                        opacity: pressed ? 0.7 : 1,
                    },
                ]}>
                <Text
                    numberOfLines={1}
                    style={[styles.value, { color: settings.model ? theme.text : theme.textSecondary }]}>
                    {settings.model || 'Обери модель'}
                </Text>
                <Text style={[styles.arrow, { color: theme.accent }]}>{isOpen ? '▴' : '▾'}</Text>
            </Pressable>

            {isOpen ? (
                <View style={[styles.dropdown, { backgroundColor: theme.background, borderColor: theme.border }]}>
                    {!canList ? (
                        <Text style={[settingsText.hint, styles.padded, { color: theme.textSecondary }]}>
                            Введи ключ API вище, щоб побачити всі доступні моделі.
                        </Text>
                    ) : undefined}

                    {isLoading ? <ActivityIndicator color={theme.accent} style={styles.loading} /> : undefined}

                    {error ? (
                        <View style={[styles.padded, styles.errorBox]}>
                            <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text>
                            <TextLink label="Спробувати ще раз" onPress={() => void load()} />
                        </View>
                    ) : undefined}

                    {checking ? (
                        <Text style={[settingsText.hint, styles.padded, { color: theme.textSecondary }]}>
                            Перевіряю, чи відповідає «{checking}»…
                        </Text>
                    ) : undefined}

                    {checkError ? (
                        <Text style={[settingsText.error, styles.padded, { color: theme.danger }]}>{checkError}</Text>
                    ) : undefined}

                    {progress ? (
                        <View style={[styles.padded, styles.progressRow]}>
                            <ActivityIndicator size="small" color={theme.accent} />
                            <Text style={[settingsText.hint, styles.progressText, { color: theme.textSecondary }]}>
                                Перевіряю, які моделі працюють: {progress.done} з {progress.total}…
                            </Text>
                        </View>
                    ) : undefined}

                    {!progress && skipped > 0 ? (
                        <View style={[styles.padded, styles.errorBox]}>
                            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                                Не вдалося перевірити моделей: {skipped} (ліміт запитів чи мережа), тож їх поки не
                                показано.
                            </Text>
                            <TextLink label="Перевірити ще раз" onPress={() => void load()} />
                        </View>
                    ) : undefined}

                    {models !== null && !progress && options.length === 0 ? (
                        <Text style={[settingsText.hint, styles.padded, { color: theme.textSecondary }]}>
                            Немає жодної моделі, яка відповідає з цим ключем.
                        </Text>
                    ) : undefined}

                    <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {options.map((model) => {
                            const selected = model === settings.model;
                            const isChecking = model === checking;
                            return (
                                <Pressable
                                    key={model}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected, busy: isChecking, disabled: checking !== null }}
                                    disabled={checking !== null}
                                    onPress={() => void select(model)}
                                    style={({ pressed }) => [
                                        styles.option,
                                        {
                                            backgroundColor: selected
                                                ? theme.accentSoft
                                                : pressed
                                                    ? theme.surface
                                                    : 'transparent',
                                        },
                                    ]}>
                                    <Text
                                        numberOfLines={1}
                                        style={[
                                            styles.optionText,
                                            { color: selected ? theme.accent : theme.text },
                                            selected && styles.optionSelected,
                                        ]}>
                                        {model}
                                    </Text>
                                    {isChecking ? (
                                        <ActivityIndicator size="small" color={theme.accent} />
                                    ) : selected ? (
                                        <Icon name="check" size={16} weight="bold" color={theme.accent} />
                                    ) : undefined}
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                </View>
            ) : undefined}

            {isMissing ? (
                <Text style={[settingsText.error, { color: theme.danger }]}>
                    {currentBroken
                        ? `Модель «${current}» не працює. Обери іншу.`
                        : `Моделі «${current}» немає у списку провайдера. Обери іншу.`}
                </Text>
            ) : undefined}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
    field: {
        minHeight: 46,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        paddingHorizontal: Spacing.three,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    value: {
        flex: 1,
        fontFamily: Fonts.semibold,
        fontSize: 16,
    },
    arrow: {
        fontSize: 16,
    },
    dropdown: {
        borderWidth: 1.5,
        borderRadius: Radius.md,
        padding: Spacing.one,
    },
    list: {
        maxHeight: 280,
    },
    option: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.sm,
    },
    optionText: {
        flex: 1,
        fontFamily: Fonts.regular,
        fontSize: 15,
    },
    optionSelected: {
        fontFamily: Fonts.bold,
    },
    padded: {
        padding: Spacing.two,
    },
    errorBox: {
        gap: Spacing.one,
    },
    progressRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    progressText: {
        flex: 1,
    },
    loading: {
        paddingVertical: Spacing.three,
    },
});