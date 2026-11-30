export interface CompanySettings {
  companyName: string;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  hasLogo: boolean;
  logoUrl: string | null;
  updatedAt: string | null;
}

export interface UpdateCompanySettingsPayload {
  companyName: string;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
}
