import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Upload, Trash2, X, CheckCircle2 } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../common/Card';
import { Input } from '../common/Input';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { Badge } from '../common/Badge';
import { CompanyLogo } from '../common/CompanyLogo';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import { companySettingsApi } from '../../api/companySettings.api';
import type { CompanySettings } from '../../types/companySettings';

const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2MB
const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_LOGO_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

interface CompanyProfileFormProps {
  settings: CompanySettings;
  resolvedLogoUrl: string | null;
  onUpdated: (updated: CompanySettings) => void;
}

function CompanyProfileForm({ settings, resolvedLogoUrl, onUpdated }: CompanyProfileFormProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [companyName, setCompanyName] = useState(settings.companyName);
  const [address, setAddress] = useState(settings.address ?? '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(settings.contactPhone ?? '');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isRemovingLogo, setIsRemovingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const clearSelectedFile = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setSuccessMessage(null);

    const file = e.target.files?.[0];
    if (!file) return;

    const hasValidType = ALLOWED_LOGO_TYPES.has(file.type) || ALLOWED_LOGO_EXTENSIONS.test(file.name);
    if (!hasValidType) {
      setError(t('companySettings.invalidFileType'));
      e.target.value = '';
      return;
    }

    if (file.size > MAX_LOGO_SIZE_BYTES) {
      setError(t('companySettings.fileTooLarge'));
      e.target.value = '';
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const validateForm = (): string | null => {
    if (!companyName.trim()) {
      return t('companySettings.companyNameRequired');
    }
    const trimmedEmail = contactEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return t('companySettings.invalidEmail');
    }
    const trimmedPhone = contactPhone.trim();
    if (trimmedPhone && !/^[+\d\s().-]+$/.test(trimmedPhone)) {
      return t('companySettings.invalidPhone');
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    try {
      let latestSettings = await companySettingsApi.updateCompanySettings({
        companyName: companyName.trim(),
        address: address.trim() || null,
        contactEmail: contactEmail.trim() || null,
        contactPhone: contactPhone.trim() || null,
      });

      if (selectedFile) {
        latestSettings = await companySettingsApi.uploadCompanyLogo(selectedFile);
        clearSelectedFile();
      }

      onUpdated(latestSettings);
      setSuccessMessage(t('companySettings.savedSuccess'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('companySettings.saveError'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveLogo = async () => {
    setError(null);
    setSuccessMessage(null);
    setIsRemovingLogo(true);
    try {
      const updated = await companySettingsApi.removeCompanyLogo();
      clearSelectedFile();
      onUpdated(updated);
      setSuccessMessage(t('companySettings.logoRemovedSuccess'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('companySettings.removeLogoError'));
    } finally {
      setIsRemovingLogo(false);
    }
  };

  const displayedPreviewUrl = previewUrl ?? resolvedLogoUrl;

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && <Alert type="error">{error}</Alert>}
      {successMessage && (
        <Alert type="success">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        </Alert>
      )}

      {/* Logo Upload & Preview Section */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-4 rounded-xl bg-slate-50/80 border border-slate-200">
        <div className="flex items-center gap-4">
          <CompanyLogo size="lg" previewUrl={displayedPreviewUrl} />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[#0F172A]">
                {t('companySettings.logoLabel')}
              </span>
              {previewUrl ? (
                <Badge variant="blue">{t('companySettings.previewBadge')}</Badge>
              ) : !settings.hasLogo ? (
                <Badge variant="slate">{t('companySettings.defaultLogoBadge')}</Badge>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 max-w-md">
              {t('companySettings.logoHint')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
            aria-label={t('companySettings.logoLabel')}
          />

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Upload className="w-4 h-4" />}
            onClick={() => fileInputRef.current?.click()}
            disabled={isSaving || isRemovingLogo}
          >
            {settings.hasLogo || selectedFile
              ? t('companySettings.replaceLogo')
              : t('companySettings.chooseLogo')}
          </Button>

          {selectedFile && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<X className="w-4 h-4" />}
              onClick={clearSelectedFile}
              disabled={isSaving || isRemovingLogo}
            >
              {t('companySettings.cancelSelection')}
            </Button>
          )}

          {settings.hasLogo && !selectedFile && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Trash2 className="w-4 h-4" />}
              onClick={handleRemoveLogo}
              disabled={isSaving || isRemovingLogo}
            >
              {isRemovingLogo ? t('companySettings.removingLogo') : t('companySettings.removeLogo')}
            </Button>
          )}
        </div>
      </div>

      {/* Company Information Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Input
          id="company-name"
          label={t('companySettings.companyNameLabel')}
          placeholder={t('companySettings.companyNamePlaceholder')}
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          maxLength={120}
          required
        />

        <Input
          id="company-address"
          label={t('companySettings.addressLabel')}
          placeholder={t('companySettings.addressPlaceholder')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          maxLength={255}
        />

        <Input
          id="company-email"
          type="email"
          label={t('companySettings.contactEmailLabel')}
          placeholder={t('companySettings.contactEmailPlaceholder')}
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          maxLength={255}
        />

        <Input
          id="company-phone"
          type="tel"
          label={t('companySettings.contactPhoneLabel')}
          placeholder={t('companySettings.contactPhonePlaceholder')}
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          maxLength={50}
        />
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100">
        <Button type="submit" disabled={isSaving || isRemovingLogo}>
          {isSaving ? t('companySettings.saving') : t('companySettings.saveButton')}
        </Button>
      </div>
    </form>
  );
}

export function CompanyProfileSettingsCard() {
  const { t } = useTranslation();
  const { settings, resolvedLogoUrl, updateLocalSettings } = useCompanySettings();

  const formKey = `${settings.updatedAt ?? 'initial'}-${settings.companyName}-${settings.hasLogo}`;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center border border-blue-100">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <CardTitle>{t('companySettings.sectionTitle')}</CardTitle>
            <p className="text-xs text-[#64748B] mt-0.5">
              {t('companySettings.sectionSubtitle')}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <CompanyProfileForm
          key={formKey}
          settings={settings}
          resolvedLogoUrl={resolvedLogoUrl}
          onUpdated={updateLocalSettings}
        />
      </CardContent>
    </Card>
  );
}
