import { useTranslation } from 'react-i18next';
import { Star, MessageSquare, CheckCircle2, Percent, Users, Building2, AlertCircle } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../common/Card';
import { StatCard } from '../common/StatCard';
import { Badge } from '../common/Badge';
import type { CustomerSatisfactionReportData } from '../../types/reports';

interface CustomerSatisfactionReportViewProps {
  data: CustomerSatisfactionReportData | null;
  isLoading: boolean;
}

export function CustomerSatisfactionReportView({
  data,
  isLoading,
}: CustomerSatisfactionReportViewProps) {
  const { t } = useTranslation();

  if (isLoading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-100 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const { summary, distribution, agentPerformance, departmentPerformance } = data;
  const maxDistCount = Math.max(1, ...distribution.map((d) => d.count));

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={t('satisfaction.overallAverage')}
          value={summary.averageRating !== null ? `${summary.averageRating.toFixed(2)} / 5` : '—'}
          subtitle={
            summary.averageRating !== null
              ? t('satisfaction.outOfFive')
              : t('satisfaction.noRatingsAvailable')
          }
          icon={<Star className="w-5 h-5 text-amber-500 fill-amber-400" />}
        />

        <StatCard
          title={t('satisfaction.totalRatings')}
          value={summary.totalRatings}
          icon={<MessageSquare className="w-5 h-5 text-[#2563EB]" />}
        />

        <StatCard
          title={t('satisfaction.totalRatedTickets')}
          value={summary.totalRatedTickets}
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
        />

        <StatCard
          title={t('satisfaction.ratingResponseRate')}
          value={`${summary.ratingPercentage}%`}
          subtitle={`${summary.totalRatedTickets} / ${summary.totalTickets}`}
          icon={<Percent className="w-5 h-5 text-indigo-600" />}
        />
      </div>

      {/* Empty Dataset Banner */}
      {summary.totalRatings === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <Star className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-[#0F172A]">
              {t('satisfaction.noRatingsAvailable')}
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              {t('satisfaction.noRatingsDescription')}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Rating Distribution & Department Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 5-Star Distribution */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                  <span>{t('satisfaction.ratingDistribution')}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {distribution.map((row) => (
                  <div key={row.star} className="flex items-center gap-3">
                    <div className="w-16 flex items-center gap-1 text-xs font-semibold text-slate-700 shrink-0">
                      <span>{row.star}</span>
                      <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                    </div>
                    <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#2563EB] rounded-full transition-all duration-300"
                        style={{
                          width: `${row.count > 0 ? Math.max(4, (row.count / maxDistCount) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="w-20 text-right text-xs font-medium text-slate-600 shrink-0">
                      {row.count} ({row.percentage}%)
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Department Performance */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#2563EB]" />
                  <span>{t('satisfaction.departmentPerformance')}</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {departmentPerformance.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    {t('satisfaction.noRatingsAvailable')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {departmentPerformance.map((dept) => (
                      <div
                        key={dept.id ?? dept.name}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-[#0F172A] truncate">
                              {dept.name}
                            </p>
                            {dept.insufficientRatings && (
                              <Badge variant="amber">{t('satisfaction.insufficientRatings')}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {dept.totalRatings} {t('satisfaction.ratingsCount').toLowerCase()}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                          <span className="text-sm font-bold text-[#0F172A]">
                            {dept.averageRating !== null ? dept.averageRating.toFixed(2) : '—'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Agent Performance Table */}
          <Card>
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#2563EB]" />
                  <span>{t('satisfaction.agentPerformance')}</span>
                </CardTitle>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t('satisfaction.insufficientRatingsHint')}</span>
                </span>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-y border-[#E2E8F0] bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                    <th className="py-3 px-4">{t('reports.agentName', 'Agent Name')}</th>
                    <th className="py-3 px-4">{t('reports.department', 'Department')}</th>
                    <th className="py-3 px-4 text-center">{t('satisfaction.ratingsCount')}</th>
                    <th className="py-3 px-4 text-center">{t('satisfaction.avgRating')}</th>
                    <th className="py-3 px-4">{t('satisfaction.starBreakdown')}</th>
                    <th className="py-3 px-4">{t('satisfaction.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-sm">
                  {agentPerformance.map((agent) => (
                    <tr key={agent.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-semibold text-[#0F172A]">{agent.name}</td>
                      <td className="py-3 px-4 text-slate-600">{agent.departmentName}</td>
                      <td className="py-3 px-4 text-center font-medium text-slate-700">
                        {agent.totalRatings}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="inline-flex items-center gap-1 font-bold text-[#0F172A]">
                          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                          {agent.averageRating !== null ? agent.averageRating.toFixed(2) : '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          {([5, 4, 3, 2, 1] as const).map((star) => (
                            <span
                              key={star}
                              className="px-1.5 py-0.5 rounded bg-slate-100 font-medium"
                            >
                              {star}★: {agent.distribution[star]}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {agent.insufficientRatings ? (
                          <Badge variant="amber">{t('satisfaction.insufficientRatings')}</Badge>
                        ) : (agent.averageRating ?? 0) >= 4 ? (
                          <Badge variant="emerald">{t('common.active', 'Good')}</Badge>
                        ) : (
                          <Badge variant="slate">
                            {agent.averageRating !== null ? `${agent.averageRating.toFixed(1)}★` : '—'}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
