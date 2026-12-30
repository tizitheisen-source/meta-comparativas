interface MetaLogoProps {
  inverted?: boolean;
  compact?: boolean;
}

export function MetaLogo({ inverted = false, compact = false }: MetaLogoProps) {
  return (
    <div className="flex items-center gap-3 shrink-0 select-none">
      <div
        className={`flex items-center justify-center rounded-lg font-extrabold text-white shrink-0 ${
          compact ? 'w-9 h-9 text-[17px]' : 'w-10 h-10 text-lg'
        } bg-gradient-to-br from-[#0070B8] via-[#0070B8] to-[#82C31A] shadow-[0_2px_8px_rgba(0,112,184,0.35)]`}
        aria-hidden="true"
      >
        M
      </div>
      <div className="leading-tight">
        <div
          className={`font-extrabold tracking-tight whitespace-nowrap ${
            compact ? 'text-[15px]' : 'text-[17px]'
          } ${inverted ? 'text-white' : 'text-[#162C56]'}`}
        >
          META Comparativas
        </div>
        {inverted && (
          <div className="text-[10px] font-semibold tracking-[0.06em] uppercase text-[#82C31A]">
            Droguería META
          </div>
        )}
      </div>
    </div>
  );
}
