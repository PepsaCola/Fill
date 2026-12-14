import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { type ColorValue, Text } from 'react-native';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

// Іконки застосунку: SF Symbols на iPhone, Material Symbols на Android і в браузері.
const ICONS = {
    chat: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
    chatActive: { ios: 'bubble.left.and.bubble.right.fill', android: 'forum', web: 'forum' },
    tasks: { ios: 'checklist', android: 'checklist', web: 'checklist' },
    tasksActive: { ios: 'checklist.checked', android: 'task_alt', web: 'task_alt' },
    settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
    newChat: { ios: 'square.and.pencil', android: 'edit_square', web: 'edit_square' },
    send: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
    down: { ios: 'arrow.down', android: 'arrow_downward', web: 'arrow_downward' },
    add: { ios: 'plus', android: 'add', web: 'add' },
    check: { ios: 'checkmark', android: 'check', web: 'check' },
    goals: { ios: 'flag', android: 'flag', web: 'flag' },
    goalsActive: { ios: 'flag.fill', android: 'flag', web: 'flag' },
    undo: { ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' },
    edit: { ios: 'pencil', android: 'edit', web: 'edit' },
    money: { ios: 'creditcard', android: 'account_balance_wallet', web: 'account_balance_wallet' },
    moneyActive: { ios: 'creditcard.fill', android: 'account_balance_wallet', web: 'account_balance_wallet' },
} satisfies Record<string, SymbolName>;

// Запасні символи, якщо іконку не вдалося показати.
const FALLBACK: Record<IconName, string> = {
    chat: '💬',
    chatActive: '💬',
    tasks: '☑︎',
    tasksActive: '☑︎',
    settings: '⚙︎',
    newChat: '✎',
    send: '↑',
    down: '↓',
    add: '+',
    check: '✓',
    goals: '⚑',
    goalsActive: '⚑',
    undo: '↶',
    edit: '✎',
    money: '₴',
    moneyActive: '₴',
};

export type IconName = keyof typeof ICONS;

type Props = {
    name: IconName;
    size?: number;
    color: ColorValue;
    /** Товщина ліній на iPhone. */
    weight?: 'regular' | 'medium' | 'semibold' | 'bold';
};

export function Icon({ name, size = 24, color, weight = 'medium' }: Props) {
    return (
        <SymbolView
            name={ICONS[name]}
            size={size}
            tintColor={color}
            weight={weight}
            fallback={<Text style={{ fontSize: size * 0.8, color, lineHeight: size }}>{FALLBACK[name]}</Text>}
            style={{ width: size, height: size }}
        />
    );
}