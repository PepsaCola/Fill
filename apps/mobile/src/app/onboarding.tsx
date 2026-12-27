import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isAiConfigured } from '@fill/ai';

import { Chip, ToggleRow } from '@/components/settings/settings-section';
import { Button3D } from '@/components/ui/button-3d';
import { Icon, type IconName } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { setFirstBaseCurrency, suggestBaseCurrency } from '@/features/money/base-currency';
import { CURRENCIES, CURRENCY_NAMES, type Currency, currencySign } from '@/features/money/money-format';
import { markOnboardingDone } from '@/features/onboarding/onboarding-storage';
import { updateAccess } from '@/features/settings/access-storage';
import { loadAiSettings } from '@/features/settings/ai-settings-storage';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Slide = {
    icon: IconName;
    title: string;
    text: string;
    /** Приклади фраз, які можна написати Fill. */
    examples?: string[];
    /** Під текстом — вибір основної валюти. */
    picksCurrency?: boolean;
    /** Above the text, to be seen on small screens: whether the chat may see finances. */
    asksFinanceAccess?: boolean;
};

const SLIDES: Slide[] = [
    {
        icon: 'wave',
        title: 'Привіт, я Fill',
        text: 'Твій особистий помічник: допомагаю спланувати день, нагадую про важливе і сам підказую, коли щось варто зробити.',
    },
    {
        icon: 'chat',
        title: 'Просто напиши',
        text: 'Не треба шукати потрібну кнопку. Пиши як другу, а задачі, нагадування й події я оформлю сам.',
        examples: ['Нагадай о 18:00 купити хліб', 'Що в мене завтра?', 'Перенеси зустріч на п’ятницю'],
    },
    {
        icon: 'lock',
        title: 'Усе під твоїм контролем',
        text: 'Ключ ШІ зберігається лише на цьому пристрої. Разом із повідомленнями ШІ бачить твої задачі й цілі, а календар і фінанси — тільки коли ти дозволиш. Будь-яку мою ініціативу можна вимкнути, навіть просто попросивши в чаті.',
    },
    {
        icon: 'money',
        title: 'У якій валюті рахуємо?',
        text: 'У ній я показуватиму підсумки, ліміти й прогноз. Витрати можна записувати і в іншій, а змінити вибір — будь-коли в налаштуваннях.',
        picksCurrency: true,
    },
    {
        icon: 'shield',
        title: 'Показувати фінанси ШІ?',
        text: 'Якщо ввімкнути, я записуватиму витрати з чату, а підсумки й останні записи надсилатимуться обраному ШІ. Змінити вибір можна будь-коли в налаштуваннях.',
        asksFinanceAccess: true,
    },
    {
        icon: 'ai',
        title: 'Підключи ШІ',
        text: 'Я працюю з Claude, OpenAI, Gemini, OpenRouter або локальною Ollama. Потрібен лише ключ API, це займе хвилину.',
    },
];

const CURRENCY_STEP = SLIDES.findIndex(({ picksCurrency }) => picksCurrency);

/** Знайомство з Fill під час першого запуску. */
export default function OnboardingScreen() {
    const theme = useTheme();
    const [step, setStep] = useState(0);
    const [aiReady, setAiReady] = useState(false);
    // Спершу — здогад за регіоном пристрою; null, доки базу не прочитано.
    const [currency, setCurrency] = useState<Currency | null>(null);
    const [financeInChat, setFinanceInChat] = useState(false);
    const [isLeaving, setIsLeaving] = useState(false);

    // Якщо ШІ вже налаштовано, на останній картці просто переходимо в чат.
    useEffect(() => {
        let active = true;
        loadAiSettings()
            .then((settings) => {
                if (active) setAiReady(isAiConfigured(settings));
            })
            .catch(() => {});
        suggestBaseCurrency()
            .then((suggested) => {
                // Людина могла вже вибрати сама.
                if (active) setCurrency((chosen) => chosen ?? suggested);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

    const slide = SLIDES[step];
    const isLast = step === SLIDES.length - 1;

    const finish = async (openSettings: boolean) => {
        if (isLeaving) return;
        setIsLeaving(true);
        // Не вдалося зберегти валюту — знайомство не затримуємо: її можна вибрати в налаштуваннях.
        if (currency) await setFirstBaseCurrency(currency).catch(() => {});
        // If this is not saved, the chat does not see finances: the safe side.
        await updateAccess({ finance: financeInChat }).catch(() => {});
        await markOnboardingDone().catch(() => {});
        router.replace('/');
        if (openSettings) router.push('/settings');
    };

    const next = () => {
        if (isLast) void finish(!aiReady);
        else setStep((s) => s + 1);
    };

    return (
        <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
            <View style={styles.content}>
                <View style={styles.topRow}>
                    <View style={styles.dots}>
                        {SLIDES.map((s, index) => (
                            <View
                                key={s.title}
                                style={[
                                    styles.dot,
                                    {
                                        width: index === step ? 24 : 8,
                                        backgroundColor: index <= step ? theme.accent : theme.border,
                                    },
                                ]}
                            />
                        ))}
                    </View>
                    {step >= CURRENCY_STEP ? undefined : (
                        <Pressable
                            accessibilityRole="button"
                            hitSlop={12}
                            onPress={() => {
                                tapHaptic();
                                // Two questions are always shown: about the currency and about access to finances.
                                setStep(CURRENCY_STEP);
                            }}>
                            <Text style={[styles.skip, { color: theme.textSecondary }]}>Пропустити</Text>
                        </Pressable>
                    )}
                </View>

                <ScrollView contentContainerStyle={styles.slideScroll} showsVerticalScrollIndicator={false}>
                    <Animated.View
                        key={step}
                        entering={FadeInRight.duration(260)}
                        style={styles.slide}>
                        <View style={[styles.badge, { backgroundColor: theme.accentSoft, borderColor: theme.border }]}>
                            <Icon name={slide.icon} size={56} weight="medium" color={theme.accent} />
                        </View>
                        <Text style={[styles.title, { color: theme.text }]}>{slide.title}</Text>
                        {slide.asksFinanceAccess ? (
                            <View style={[styles.access, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                                <ToggleRow title="Фінанси у чаті" value={financeInChat} onChange={setFinanceInChat} />
                            </View>
                        ) : undefined}
                        <Text style={[styles.text, { color: theme.textSecondary }]}>{slide.text}</Text>
                        {slide.examples ? (
                            <View style={styles.examples}>
                                {slide.examples.map((example) => (
                                    <View
                                        key={example}
                                        style={[
                                            styles.example,
                                            { backgroundColor: theme.accent, borderBottomColor: theme.accentShadow },
                                        ]}>
                                        <Text style={[styles.exampleText, { color: theme.onAccent }]}>{example}</Text>
                                    </View>
                                ))}
                            </View>
                        ) : undefined}
                        {slide.picksCurrency ? (
                            <View style={styles.currencies}>
                                {CURRENCIES.map((item) => (
                                    <Chip
                                        key={item}
                                        label={`${currencySign(item)} ${CURRENCY_NAMES[item].title}`}
                                        selected={item === currency}
                                        onPress={() => setCurrency(item)}
                                    />
                                ))}
                            </View>
                        ) : undefined}
                    </Animated.View>
                </ScrollView>

                <View style={styles.buttons}>
                    <Button3D
                        title={isLast ? (aiReady ? 'Почати' : 'Налаштувати ШІ') : 'Далі'}
                        variant={isLast ? 'highlight' : 'primary'}
                        loading={isLeaving}
                        onPress={next}
                    />
                    {isLast && !aiReady ? (
                        <Button3D
                            title="Пізніше"
                            variant="secondary"
                            disabled={isLeaving}
                            onPress={() => void finish(false)}
                        />
                    ) : undefined}
                    {step > 0 && !isLast ? (
                        <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            onPress={() => setStep((s) => s - 1)}
                            style={styles.back}>
                            <Text style={[styles.skip, { color: theme.textSecondary }]}>Назад</Text>
                        </Pressable>
                    ) : undefined}
                </View>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    content: {
        flex: 1,
        width: '100%',
        maxWidth: 520,
        alignSelf: 'center',
        paddingHorizontal: Spacing.four,
        paddingBottom: Spacing.three,
    },
    topRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: 44,
    },
    dots: {
        flexDirection: 'row',
        gap: 6,
    },
    dot: {
        height: 8,
        borderRadius: 4,
    },
    skip: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    slideScroll: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingVertical: Spacing.four,
    },
    slide: {
        alignItems: 'center',
        gap: Spacing.three,
    },
    badge: {
        width: 128,
        height: 128,
        borderRadius: 64,
        borderWidth: 1.5,
        borderBottomWidth: 5,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 28,
        textAlign: 'center',
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 17,
        lineHeight: 25,
        textAlign: 'center',
    },
    examples: {
        alignSelf: 'stretch',
        alignItems: 'flex-end',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
    example: {
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.lg,
        borderBottomRightRadius: Radius.sm,
        borderBottomWidth: 3,
    },
    exampleText: {
        fontFamily: Fonts.semibold,
        fontSize: 15,
    },
    currencies: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
    access: {
        alignSelf: 'stretch',
        padding: Spacing.three,
        borderWidth: 1.5,
        borderRadius: Radius.lg,
    },
    buttons: {
        gap: Spacing.two,
    },
    back: {
        alignSelf: 'center',
        paddingVertical: Spacing.two,
    },
});