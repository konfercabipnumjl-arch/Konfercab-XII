import React from 'react';

interface KonfercabLogoProps {
  variant?: 'default' | 'on-dark';
  size?: 'sm' | 'md' | 'lg' | 'hero';
  className?: string;
}

const LOGO_PATH = '/assets/aistudio/Desain_tanpa_judul_20261212_015819_0000_9e9ed3bc.png';

export const KonfercabLogo: React.FC<KonfercabLogoProps> = ({
  variant = 'default',
  size = 'md',
  className = '',
}) => {
  const dimensions: Record<NonNullable<KonfercabLogoProps['size']>, string> = {
    sm: 'h-9 w-[124px]',
    md: 'h-11 w-[154px]',
    lg: 'h-16 w-[224px]',
    hero: 'h-24 w-[336px] sm:h-28 sm:w-[392px]',
  };

  const imgElement = (
    <div
      className={`relative overflow-hidden shrink-0 select-none ${dimensions[size]} ${
        variant === 'on-dark' ? '' : className
      }`}
    >
      <img
        src={LOGO_PATH}
        alt="Logo Resmi Konfercab XII PC IPNU Kabupaten Majalengka"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover object-[50%_48%] pointer-events-none"
      />
    </div>
  );

  if (variant === 'on-dark') {
    return (
      <div
        className={`inline-flex items-center justify-center bg-white rounded-xl px-3.5 py-2 shadow-sm border border-white/20 shrink-0 ${className}`}
      >
        {imgElement}
      </div>
    );
  }

  return imgElement;
};
