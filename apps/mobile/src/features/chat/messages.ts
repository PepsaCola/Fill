import type { EventProposal } from '@/features/calendar/event-proposal';

import type { ChatMessage, ChatRole } from './types';

export function createMessage(
    role: ChatRole,
    text: string,
    options: { isError?: boolean; eventProposal?: EventProposal } = {},
): ChatMessage {
    return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role,
        text,
        createdAt: Date.now(),
        isError: options.isError,
        eventProposal: options.eventProposal,
    };
}

export function greetingMessage(): ChatMessage {
    return createMessage(
        'fill',
        'Привіт! Я Fill, твій особистий асистент. Можу допомогти скласти план, а якщо дозволиш доступ до календаря (Налаштування → Доступи), підкажу, що в тебе заплановано, і додам нові події. З чого почнемо?',
    );
}