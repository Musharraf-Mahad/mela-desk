import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../common/LanguageSelector';
import { CompanyLogo, CompanyContactInfo } from '../common/CompanyLogo';
import { useCompanySettings } from '../../context/CompanySettingsContext';

export function UtilityLayout() {
  const { t } = useTranslation();
  const { settings } = useCompanySettings();

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4 z-20">
        <LanguageSelector variant="auth" />
      </div>

      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-2xl p-8 sm:p-12 text-center shadow-xs">
          <div className="flex items-center justify-center gap-2.5 mb-6">
            <CompanyLogo size="sm" />
            <span className="text-xl font-bold text-[#0F172A] tracking-tight">{settings.companyName}</span>
          </div>
          <Outlet />
        </div>
      </div>
      <div className="text-center text-xs text-slate-400 py-3 space-y-1">
        <p>{settings.companyName} — {t('companySettings.footerSuffix', 'Customer Support Ticketing System')}</p>
        <CompanyContactInfo />
      </div>
    </div>
  );
}
