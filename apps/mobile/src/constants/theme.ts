// Дизайн-система Fill, стиль B: фіолетовий основний колір, кораловий для головних дій,
// «об'ємні» кнопки з тінню-підставкою, округлий шрифт Nunito.

export type Theme = {
  text: string;
  textSecondary: string;
  background: string;
  /** Плашки, бульбашки Fill, поля вводу. */
  surface: string;
  border: string;
  /** Основний колір: бульбашки користувача, активні вкладки. */
  accent: string;
  /** Тінь-підставка під фіолетовими кнопками. */
  accentShadow: string;
  /** М'який фіолетовий фон: вибрані пункти, підказки. */
  accentSoft: string;
  onAccent: string;
  /** Кораловий для головної дії на екрані та серій днів. */
  highlight: string;
  highlightShadow: string;
  onHighlight: string;
  success: string;
  danger: string;
  dangerShadow: string;
  /** Неактивні вкладки й іконки. */
  inactive: string;
  /** Фон бічної панелі на широких екранах. */
  sidebar: string;
};

export const Colors: { light: Theme; dark: Theme } = {
  light: {
    text: '#1E1B2E',
    textSecondary: '#6E6A85',
    background: '#FFFFFF',
    surface: '#F4F1FF',
    border: '#E8E3FF',
    accent: '#6D4AFF',
    accentShadow: '#4F2FD9',
    accentSoft: '#EEE9FF',
    onAccent: '#FFFFFF',
    highlight: '#FF6B4A',
    highlightShadow: '#D94F31',
    onHighlight: '#FFFFFF',
    success: '#1FA774',
    danger: '#E5484D',
    dangerShadow: '#B8343A',
    inactive: '#A9A5BD',
    sidebar: '#F8F6FF',
  },
  dark: {
    text: '#F2F0FA',
    textSecondary: '#A19DB8',
    background: '#121019',
    surface: '#1F1B2C',
    border: '#2D2840',
    accent: '#8B70FF',
    accentShadow: '#5A3EDB',
    accentSoft: '#2A2342',
    onAccent: '#FFFFFF',
    highlight: '#FF7A5C',
    highlightShadow: '#C9512F',
    onHighlight: '#FFFFFF',
    success: '#3CCB95',
    danger: '#FF6369',
    dangerShadow: '#C2434A',
    inactive: '#6E6A85',
    sidebar: '#17141F',
  },
};

/**
 * Шрифти Nunito. Для тексту задаємо fontFamily замість fontWeight:
 * у кожної товщини свій файл шрифту.
 */
export const Fonts = {
  regular: 'Nunito_400Regular',
  semibold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  extrabold: 'Nunito_800ExtraBold',
} as const;

export const Spacing = {
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
} as const;

export const Radius = {
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
} as const;

/** Висота тіні-підставки під «об'ємними» кнопками й картками. */
export const Depth = 3;

/** З якої ширини екрана навігація переходить у бічну панель. */
export const WideBreakpoint = 768;

export const SidebarWidth = 240;

export const MaxContentWidth = 720;