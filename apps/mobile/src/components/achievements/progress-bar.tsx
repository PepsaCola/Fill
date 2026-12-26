
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type Props = {
    /** Скільки заповнено, від 0 до 1. */
    share: number;
    height?: number;
    /** Колір незаповненої частини, якщо звичайний зливається з тлом. */
    trackColor?: string;
};

/** Смужка прогресу нагороди або рівня. Число поруч пише той, хто її показує. */
export function ProgressBar({ share, height = 8, trackColor }: Props) {
    const theme = useTheme();
    const percent = Math.round(Math.max(0, Math.min(1, share)) * 100);
    return (
        <View style={[styles.track, { height, borderRadius: height / 2, backgroundColor: trackColor ?? theme.border }]}>
            <View
                style={{
                    width: `${percent}%`,
                    height,
                    borderRadius: height / 2,
                    backgroundColor: theme.accent,
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    track: {
        width: '100%',
        overflow: 'hidden',
    },
});