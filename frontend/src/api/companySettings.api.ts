import apiClient from './client';
import type { ApiResponse } from '../types/api';
import type { CompanySettings, UpdateCompanySettingsPayload } from '../types/companySettings';

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: 'MelaDesk',
  address: 'Dire Dawa, Sabian',
  contactEmail: null,
  contactPhone: null,
  hasLogo: false,
  logoUrl: null,
  updatedAt: null,
};

export function resolveCompanyLogoUrl(logoUrl: string | null): string | null {
  if (!logoUrl) return null;
  if (logoUrl.startsWith('http://') || logoUrl.startsWith('https://') || logoUrl.startsWith('blob:')) {
    return logoUrl;
  }
  const base = apiClient.defaults.baseURL || '/api';
  if (base.startsWith('http://') || base.startsWith('https://')) {
    const origin = new URL(base).origin;
    return `${origin}${logoUrl}`;
  }
  return logoUrl;
}

export const companySettingsApi = {
  async getCompanySettings(): Promise<CompanySettings> {
    const res = await apiClient.get<ApiResponse<{ settings: CompanySettings }>>('/company');
    return res.data.data?.settings ?? DEFAULT_COMPANY_SETTINGS;
  },

  async updateCompanySettings(payload: UpdateCompanySettingsPayload): Promise<CompanySettings> {
    const res = await apiClient.put<ApiResponse<{ settings: CompanySettings }>>('/company', payload);
    if (!res.data.data?.settings) {
      throw new Error(res.data.message || 'Failed to update company settings');
    }
    return res.data.data.settings;
  },

  async uploadCompanyLogo(file: File): Promise<CompanySettings> {
    const formData = new FormData();
    formData.append('logo', file);

    const res = await apiClient.post<ApiResponse<{ settings: CompanySettings }>>(
      '/company/logo',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );

    if (!res.data.data?.settings) {
      throw new Error(res.data.message || 'Failed to upload company logo');
    }
    return res.data.data.settings;
  },

  async removeCompanyLogo(): Promise<CompanySettings> {
    const res = await apiClient.delete<ApiResponse<{ settings: CompanySettings }>>('/company/logo');
    if (!res.data.data?.settings) {
      throw new Error(res.data.message || 'Failed to remove company logo');
    }
    return res.data.data.settings;
  },
};
