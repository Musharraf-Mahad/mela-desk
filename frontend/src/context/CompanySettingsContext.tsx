import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  companySettingsApi,
  DEFAULT_COMPANY_SETTINGS,
  resolveCompanyLogoUrl,
} from '../api/companySettings.api';
import type { CompanySettings } from '../types/companySettings';

interface CompanySettingsContextType {
  settings: CompanySettings;
  resolvedLogoUrl: string | null;
  isLoading: boolean;
  refreshSettings: () => Promise<CompanySettings>;
  updateLocalSettings: (updated: CompanySettings) => void;
}

const CompanySettingsContext = createContext<CompanySettingsContextType | undefined>(undefined);

export function CompanySettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshSettings = useCallback(async (): Promise<CompanySettings> => {
    try {
      const fetched = await companySettingsApi.getCompanySettings();
      setSettings(fetched);
      return fetched;
    } catch {
      setSettings(DEFAULT_COMPANY_SETTINGS);
      return DEFAULT_COMPANY_SETTINGS;
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const fetched = await companySettingsApi.getCompanySettings();
        if (isMounted) {
          setSettings(fetched);
        }
      } catch {
        if (isMounted) {
          setSettings(DEFAULT_COMPANY_SETTINGS);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (settings.companyName) {
      document.title = `${settings.companyName} — Support`;
    }
  }, [settings.companyName]);

  const updateLocalSettings = useCallback((updated: CompanySettings) => {
    setSettings(updated);
  }, []);

  const resolvedLogoUrl = settings.hasLogo ? resolveCompanyLogoUrl(settings.logoUrl) : null;

  return (
    <CompanySettingsContext.Provider
      value={{
        settings,
        resolvedLogoUrl,
        isLoading,
        refreshSettings,
        updateLocalSettings,
      }}
    >
      {children}
    </CompanySettingsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCompanySettings(): CompanySettingsContextType {
  const context = useContext(CompanySettingsContext);
  if (!context) {
    throw new Error('useCompanySettings must be used within a CompanySettingsProvider');
  }
  return context;
}
