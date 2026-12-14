import { Alert, Platform } from 'react-native';

type ConfirmOptions = {
    title: string;
    message: string;
    confirmText: string;
};

/** Питає підтвердження. На телефоні це системне вікно, у браузері стандартний confirm. */
export function confirmAction({ title, message, confirmText }: ConfirmOptions): Promise<boolean> {
    if (Platform.OS === 'web') {
        const confirmFn = (globalThis as { confirm?: (text: string) => boolean }).confirm;
        return Promise.resolve(confirmFn ? confirmFn(`${title}\n\n${message}`) : true);
    }

    return new Promise((resolve) => {
        Alert.alert(
            title,
            message,
            [
                { text: 'Скасувати', style: 'cancel', onPress: () => resolve(false) },
                { text: confirmText, style: 'destructive', onPress: () => resolve(true) },
            ],
            { cancelable: true, onDismiss: () => resolve(false) },
        );
    });
}