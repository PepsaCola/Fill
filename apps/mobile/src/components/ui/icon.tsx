import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { type ColorValue, Text } from 'react-native';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

// Іконки застосунку: SF Symbols на iPhone, Material Symbols на Android і в браузері.
// Замість емодзі в інтерфейсі використовуємо лише їх, щоб усе було в одному стилі.
const ICONS = {
    // Вкладки
    chat: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
    chatActive: { ios: 'bubble.left.and.bubble.right.fill', android: 'forum', web: 'forum' },
    tasks: { ios: 'checklist', android: 'checklist', web: 'checklist' },
    tasksActive: { ios: 'checklist.checked', android: 'task_alt', web: 'task_alt' },
    goals: { ios: 'flag', android: 'flag', web: 'flag' },
    goalsActive: { ios: 'flag.fill', android: 'flag', web: 'flag' },
    money: { ios: 'creditcard', android: 'account_balance_wallet', web: 'account_balance_wallet' },
    moneyActive: { ios: 'creditcard.fill', android: 'account_balance_wallet', web: 'account_balance_wallet' },
    // Дії
    settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
    newChat: { ios: 'square.and.pencil', android: 'edit_square', web: 'edit_square' },
    send: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
    down: { ios: 'arrow.down', android: 'arrow_downward', web: 'arrow_downward' },
    add: { ios: 'plus', android: 'add', web: 'add' },
    check: { ios: 'checkmark', android: 'check', web: 'check' },
    undo: { ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' },
    edit: { ios: 'pencil', android: 'edit', web: 'edit' },
    trash: { ios: 'trash', android: 'delete', web: 'delete' },
    play: { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' },
    stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
    chevronDown: { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' },
    chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
    // Предмети
    calendar: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
    clock: { ios: 'clock', android: 'schedule', web: 'schedule' },
    alarm: { ios: 'alarm', android: 'alarm', web: 'alarm' },
    repeat: { ios: 'repeat', android: 'repeat', web: 'repeat' },
    timer: { ios: 'timer', android: 'timer', web: 'timer' },
    location: { ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' },
    folder: { ios: 'folder', android: 'folder', web: 'folder' },
    recent: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
    flame: { ios: 'flame.fill', android: 'local_fire_department', web: 'local_fire_department' },
    chart: { ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' },
    donut: { ios: 'chart.pie', android: 'donut_large', web: 'donut_large' },
    lock: { ios: 'lock', android: 'lock', web: 'lock' },
    shield: { ios: 'lock.shield', android: 'shield_lock', web: 'shield_lock' },
    ai: { ios: 'cpu', android: 'memory', web: 'memory' },
    brain: { ios: 'brain', android: 'psychology', web: 'psychology' },
    sparkles: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
    sun: { ios: 'sun.max', android: 'wb_sunny', web: 'wb_sunny' },
    wave: { ios: 'hand.wave', android: 'waving_hand', web: 'waving_hand' },
    warning: { ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' },
    info: { ios: 'info.circle', android: 'info', web: 'info' },
    // Досягнення
    trophy: { ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' },
    target: { ios: 'target', android: 'track_changes', web: 'track_changes' },
    savings: { ios: 'banknote', android: 'savings', web: 'savings' },
} satisfies Record<string, SymbolName>;

export type IconName = keyof typeof ICONS;

// Запасні символи, якщо іконку не вдалося показати.
const FALLBACK: Record<IconName, string> = {
    chat: '…',
    chatActive: '…',
    tasks: '☑︎',
    tasksActive: '☑︎',
    goals: '⚑',
    goalsActive: '⚑',
    money: '₴',
    moneyActive: '₴',
    settings: '⚙︎',
    newChat: '✎',
    send: '↑',
    down: '↓',
    add: '+',
    check: '✓',
    undo: '↶',
    edit: '✎',
    trash: '×',
    play: '▶︎',
    stop: '■',
    chevronDown: '▾',
    chevronRight: '▸',
    calendar: '▦',
    clock: '◷',
    alarm: '◷',
    repeat: '↻',
    timer: '◷',
    location: '•',
    folder: '▭',
    recent: '↺',
    flame: '•',
    chart: '▤',
    donut: '◔',
    lock: '•',
    shield: '•',
    ai: '•',
    brain: '•',
    sparkles: '•',
    sun: '☼',
    wave: '•',
    warning: '!',
    info: 'i',
    trophy: '★',
    target: '◎',
    savings: '₴',
};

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