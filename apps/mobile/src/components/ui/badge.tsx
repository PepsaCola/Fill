import { SymbolView } from 'expo-symbols';
import { Text, View, useColorScheme } from 'react-native';

import { Radius } from '@/constants/theme';
import { type BadgeKey, badgeColor, badgeSymbol, toBadge } from '@/features/badges/badges';

type Props = {
    /** Збережений значок: ключ значка або старий емодзі. */
    value: string | null | undefined;
    /** Розмір плашки; для plain — розмір самої іконки. */
    size?: number;
    /** Що показати, якщо значок невідомий. */
    fallback?: BadgeKey;
    /** Лише іконка, без кольорової плашки: для кнопок і рядків тексту. */
    plain?: boolean;
};

/** Значок цілі чи категорії: іконка свого кольору на м'якому фоні того ж кольору. */
export function Badge({ value, size = 44, fallback, plain = false }: Props) {
    const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
    const key = toBadge(value, fallback);
    const color = badgeColor(key, scheme);
    const iconSize = plain ? size : Math.round(size * 0.5);

    const icon = (
        <SymbolView
            name={badgeSymbol(key)}
            size={iconSize}
            tintColor={color}
            weight="medium"
            fallback={<Text style={{ fontSize: iconSize * 0.8, lineHeight: iconSize, color }}>•</Text>}
            style={{ width: iconSize, height: iconSize }}
        />
    );
    if (plain) return icon;

    return (
        <View
            style={{
                width: size,
                height: size,
                borderRadius: size >= 40 ? Radius.md : Radius.sm,
                // Той самий колір, але напівпрозорий: у темній темі трохи насиченіший.
                backgroundColor: `${color}${scheme === 'dark' ? '33' : '1F'}`,
                alignItems: 'center',
                justifyContent: 'center',
            }}>
            {icon}
        </View>
    );
}