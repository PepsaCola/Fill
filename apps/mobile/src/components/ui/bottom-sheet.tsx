import type { ReactNode } from 'react';
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button3D } from '@/components/ui/button-3d';
import { Depth, Fonts, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { sheetIn } from '@/lib/motion';

type Props = {
    visible: boolean;
    title: string;
    onClose: () => void;
    /** Вміст створюється заново при кожному відкритті, тож його стан починається з поточного значення. */
    children: ReactNode;
};

/** Вікно поверх екрана: знизу на телефоні, посередині на широкому екрані. Торкання фону закриває. */
export function BottomSheet({ visible, title, onClose, children }: Props) {
    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            {visible ? (
                <SheetFrame title={title} onClose={onClose}>
                    {children}
                </SheetFrame>
            ) : undefined}
        </Modal>
    );
}

function SheetFrame({ title, onClose, children }: Omit<Props, 'visible'>) {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;

    return (
        // Коли відкрита клавіатура, вікно піднімається над нею, а не ховається під неї.
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            // Зверху лишаємо місце під статус-бар: високе вікно не залазить під годинник, а стискається.
            style={[styles.backdrop, wide ? styles.backdropWide : undefined, { paddingTop: insets.top + Spacing.three }]}>
            <Pressable accessibilityLabel="Закрити" style={StyleSheet.absoluteFill} onPress={onClose} />
            {/* Фон проявляється, а вікно плавно виїжджає знизу (на широкому екрані — трохи піднімається). */}
            <Animated.View
                entering={sheetIn(wide)}
                style={[
                    styles.sheet,
                    wide ? styles.sheetWide : { paddingBottom: Math.max(insets.bottom, Spacing.three) },
                    { backgroundColor: theme.background, borderColor: theme.border },
                ]}>
                <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
                {children}
            </Animated.View>
        </KeyboardAvoidingView>
    );
}

/** Кнопки внизу вікна: «Готово» і «Скасувати». */
export function SheetButtons({ onConfirm, onClose }: { onConfirm: () => void; onClose: () => void }) {
    return (
        <View style={styles.buttons}>
            <Button3D flex title="Готово" variant="primary" onPress={onConfirm} />
            <Button3D flex title="Скасувати" variant="secondary" onPress={onClose} />
        </View>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(10, 6, 30, 0.45)',
    },
    backdropWide: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    sheet: {
        // Якщо вміст не вміщається, вікно стискається до висоти екрана, а не виходить за нього.
        flexShrink: 1,
        gap: Spacing.three,
        padding: Spacing.three,
        paddingTop: Spacing.four,
        borderTopLeftRadius: Radius.xl,
        borderTopRightRadius: Radius.xl,
        borderWidth: 1.5,
        borderBottomWidth: 0,
    },
    sheetWide: {
        width: 380,
        borderRadius: Radius.xl,
        borderBottomWidth: 1.5 + Depth,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
        textAlign: 'center',
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
});