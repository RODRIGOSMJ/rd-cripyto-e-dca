/**
 * Temas de cor do RG Crypto DCA.
 *
 * A cor de destaque do app inteiro é controlada por variáveis CSS
 * (ver src/index.css): cada tema remapeia a paleta `red-*` do Tailwind
 * e as superfícies escuras (--rg-surface etc.) via `data-theme` no <html>.
 * As cores das moedas e dos gráficos NÃO mudam com o tema.
 * A escolha fica salva no aparelho (localStorage 'rg-theme').
 */

export type ThemeId = 'vermelho' | 'verde' | 'azul' | 'roxo' | 'grafite';

export interface ThemeDefinition {
  id: ThemeId;
  nome: string;
  descricao: string;
  /** Cores da amostra mostrada no menu (destaque, fundo). */
  swatch: string;
  swatchBg: string;
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'vermelho',
    nome: 'Vermelho',
    descricao: 'O clássico do RG Crypto',
    swatch: '#e11d2e',
    swatchBg: '#18070b'
  },
  {
    id: 'verde',
    nome: 'Verde',
    descricao: 'Verde escuro, clima de alta',
    swatch: '#10b981',
    swatchBg: '#07150f'
  },
  {
    id: 'azul',
    nome: 'Azul',
    descricao: 'Azul profundo e calmo',
    swatch: '#3b82f6',
    swatchBg: '#070d1a'
  },
  {
    id: 'roxo',
    nome: 'Roxo',
    descricao: 'Roxo noturno',
    swatch: '#8b5cf6',
    swatchBg: '#12071f'
  },
  {
    id: 'grafite',
    nome: 'Grafite',
    descricao: 'Escuro neutro, sem cor',
    swatch: '#a1a1aa',
    swatchBg: '#101012'
  }
];

export const THEME_STORAGE_KEY = 'rg-theme';
export const DEFAULT_THEME: ThemeId = 'vermelho';

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}

export function loadTheme(): ThemeId {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(theme: ThemeId): void {
  document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: ThemeId): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // localStorage indisponível: o tema vale só nesta sessão.
  }
  applyTheme(theme);
}

