import { useState } from 'react';

export const BRAND_LOGO_URL = '/assets/aistudio/malacanang_vices_app_icon_q88_54758678.jpg';

export function BrandMark({
  className = 'w-24 h-24',
  rounded = 'rounded-full',
}: {
  className?: string;
  rounded?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${className} ${rounded} aspect-square bg-[#FAF3E0] border-2 border-[#D4AF37] flex flex-col items-center justify-center p-2 text-center select-none`}
      >
        <span className="text-[9px] font-bold tracking-widest text-[#0F3D1E] uppercase">
          Buong N.E.
        </span>
        <span className="text-xs font-display font-extrabold text-[#0F3D1E] leading-tight">
          MALACAÑANG
        </span>
        <span className="text-[9px] font-bold tracking-wider text-[#9E7B1C] uppercase">
          Vices · Trusted Plug
        </span>
      </div>
    );
  }

  return (
    <img
      src={BRAND_LOGO_URL}
      alt="Buong N.E. Malacañang Vices — Trusted Plug Official App Icon"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${rounded} aspect-square object-cover border border-[#D4AF37]/60 bg-[#071910] shadow-lg`}
    />
  );
}
