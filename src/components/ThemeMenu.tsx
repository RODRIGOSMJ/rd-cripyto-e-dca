import React, { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { THEMES, ThemeId } from '../config/themes';

interface ThemeMenuProps {
  theme: ThemeId;
  onSelectTheme: (theme: ThemeId) => void;
}

/**
 * Menu de cores do cabeçalho: troca a cor de destaque do app inteiro
 * (vermelho, verde, azul, roxo ou grafite escuro neutro).
 * A escolha é salva no aparelho pelo App (localStorage 'rg-theme').
 */
export const ThemeMenu: React.FC<ThemeMenuProps> = ({ theme, onSelectTheme }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={`Cor do aplicativo: ${current.nome}. Toque para trocar.`}
        aria-label={`Cor do aplicativo: ${current.nome}. Toque para trocar.`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 transition-colors whitespace-nowrap shrink-0"
      >
        <Palette className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
        <span className="hidden sm:inline">Cores</span>
        <span
          className="w-3 h-3 rounded-full border border-white/30 shrink-0"
          style={{ backgroundColor: current.swatch }}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Escolher a cor do aplicativo"
          className="rg-fade-up absolute right-0 mt-2 w-64 rounded-xl bg-[var(--rg-surface)] border border-red-950/80 shadow-2xl py-1.5 z-50 text-xs"
        >
          <p className="px-4 pt-2 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Cor do aplicativo
          </p>
          {THEMES.map((item) => {
            const active = item.id === theme;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelectTheme(item.id);
                  setOpen(false);
                }}
                className={`w-full text-left px-4 py-2.5 flex items-center gap-3 whitespace-nowrap transition-colors ${
                  active ? 'bg-red-950/40 text-white' : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <span
                  className="w-6 h-6 rounded-full border border-white/25 shrink-0 flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${item.swatch} 0%, ${item.swatch} 55%, ${item.swatchBg} 56%, ${item.swatchBg} 100%)`
                  }}
                  aria-hidden="true"
                />
                <span className="flex-1 min-w-0">
                  <span className="block font-bold">{item.nome}</span>
                  <span className="block text-[11px] text-slate-400 truncate">{item.descricao}</span>
                </span>
                {active && <Check className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
          <p className="px-4 py-2 text-[11px] leading-relaxed text-slate-500 border-t border-slate-800 mt-1">
            A cor fica salva neste aparelho. As cores das moedas não mudam.
          </p>
        </div>
      )}
    </div>
  );
};

