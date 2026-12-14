import { useState } from 'react';
import { Easing, FadeIn, FadeInDown, ReduceMotion, SlideInDown, ZoomIn } from 'react-native-reanimated';

// Спільні анімації появи: м'яка пружина, яка «випливає» знизу.
// Якщо в телефоні ввімкнено «Зменшення руху», анімації вимикаються самі (ReduceMotion.System).

/** Пауза між сусідніми елементами, що з'являються разом, і найбільша сумарна затримка. */
const STAGGER_MS = 45;
const MAX_STAGGER_STEPS = 8;
/** Елементи, змонтовані в межах цього часу, вважаються однією «хвилею». */
const BURST_WINDOW_MS = 250;

let burstStartedAt = 0;
let burstIndex = 0;

/** Затримка для наступного елемента хвилі: перший без затримки, далі по черзі. */
function nextStaggerDelay(now = Date.now()): number {
    if (now - burstStartedAt > BURST_WINDOW_MS) {
        burstStartedAt = now;
        burstIndex = 0;
    }
    const delay = Math.min(burstIndex, MAX_STAGGER_STEPS) * STAGGER_MS;
    burstIndex += 1;
    return delay;
}

/** Картка чи рядок випливає знизу з легкою пружиною. */
export function popIn(delay = 0) {
    return FadeInDown.springify().damping(18).stiffness(220).delay(delay).reduceMotion(ReduceMotion.System);
}

/** Невеликий елемент (значок, порожній стан) «надувається» з меншого розміру. */
export function zoomPop(delay = 0) {
    return ZoomIn.springify().damping(14).stiffness(240).delay(delay).reduceMotion(ReduceMotion.System);
}

/** Тихе проявлення без руху: для дрібниць усередині картки. */
export function softFade(delay = 0) {
    return FadeIn.duration(180).delay(delay).reduceMotion(ReduceMotion.System);
}

/** Плавне сповільнення в кінці руху, без підскоку: як системні вікна iOS. */
const SHEET_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);
const SHEET_MS = 320;

/**
 * Вікно плавно виїжджає знизу й м'яко зупиняється, без пружини.
 * На широкому екрані вікно посередині, тож воно лише трохи піднімається й проявляється.
 */
export function sheetIn(wide = false) {
    const animation = wide ? FadeInDown.duration(220) : SlideInDown.duration(SHEET_MS);
    return animation.easing(SHEET_EASING).reduceMotion(ReduceMotion.System);
}

/**
 * Анімація появи для елемента списку. Елементи, що з'являються разом
 * (наприклад, коли відкривається вкладка), випливають по черзі, а не всі одразу.
 * Затримка рахується один раз, коли елемент з'являється.
 */
export function usePopIn() {
    const [animation] = useState(() => popIn(nextStaggerDelay()));
    return animation;
}