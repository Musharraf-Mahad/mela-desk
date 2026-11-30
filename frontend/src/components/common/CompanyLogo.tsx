import { useState } from 'react';
import { Headphones, MapPin, Mail, Phone } from 'lucide-react';
import { useCompanySettings } from '../../context/CompanySettingsContext';

interface CompanyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  previewUrl?: string | null;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; icon: string }> = {
  sm: { box: 'w-8 h-8 rounded-lg', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5' },
  lg: { box: 'w-16 h-16 rounded-2xl', icon: 'w-8 h-8' },
};

export function CompanyLogo({ size = 'sm', previewUrl, className = '' }: CompanyLogoProps) {
  const { settings, resolvedLogoUrl } = useCompanySettings();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const src = previewUrl !== undefined ? previewUrl : resolvedLogoUrl;
  const imgError = Boolean(src && failedSrc === src);

  const dims = SIZE_CLASSES[size];

  if (src && !imgError) {
    return (
      <div
        className={`${dims.box} overflow-hidden bg-white border border-slate-200 flex items-center justify-center shrink-0 shadow-2xs ${className}`}
      >
        <img
          src={src}
          alt={settings.companyName}
          className="w-full h-full object-contain p-0.5"
          onError={() => setFailedSrc(src)}
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims.box} bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-2xs ${className}`}
      aria-label={settings.companyName}
    >
      <Headphones className={dims.icon} />
    </div>
  );
}

interface CompanyContactInfoProps {
  variant?: 'light' | 'dark';
  className?: string;
}

export function CompanyContactInfo({ variant = 'light', className = '' }: CompanyContactInfoProps) {
  const { settings } = useCompanySettings();
  const items = [
    settings.address ? { icon: MapPin, text: settings.address, key: 'address' } : null,
    settings.contactEmail ? { icon: Mail, text: settings.contactEmail, key: 'email' } : null,
    settings.contactPhone ? { icon: Phone, text: settings.contactPhone, key: 'phone' } : null,
  ].filter((item): item is { icon: typeof MapPin; text: string; key: string } => item !== null);

  if (items.length === 0) return null;

  const textColor = variant === 'dark' ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs ${textColor} ${className}`}>
      {items.map(({ icon: Icon, text, key }) => (
        <span key={key} className="inline-flex items-center gap-1">
          <Icon className="w-3.5 h-3.5 shrink-0 opacity-75" />
          <span>{text}</span>
        </span>
      ))}
    </div>
  );
}
