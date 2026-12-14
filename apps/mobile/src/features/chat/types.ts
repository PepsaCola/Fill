import type { EventProposal } from '@/features/calendar/event-proposal';

export type ChatRole = 'user' | 'fill';

export type ChatMessage = {
    id: string;
    role: ChatRole;
    text: string;
    createdAt: number;
    /** Повідомлення про помилку: показується в чаті, але не надсилається ШІ. */
    isError?: boolean;
    /** Картка з пропозицією додати подію в календар. */
    eventProposal?: EventProposal;
};