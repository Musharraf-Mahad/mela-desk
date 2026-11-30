import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Star, CheckCircle2, MessageSquareHeart } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../common/Card';
import { Textarea } from '../common/Textarea';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { ticketApi } from '../../api/tickets.api';
import type { TicketStatus } from '../../types/ticket';
import type { TicketRatingState } from '../../types/ticket';

interface TicketRatingCardProps {
  ticketId: string;
  ticketStatus: TicketStatus;
  assigneeId?: string | null;
  assigneeName?: string | null;
}

export function TicketRatingCard({
  ticketId,
  ticketStatus,
  assigneeId,
  assigneeName,
}: TicketRatingCardProps) {
  const { t, i18n } = useTranslation();

  const [ratingState, setRatingState] = useState<TicketRatingState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStars, setSelectedStars] = useState<number>(0);
  const [hoveredStars, setHoveredStars] = useState<number>(0);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);

  useEffect(() => {
    let isMounted = true;

    (async () => {
      try {
        const data = await ticketApi.getTicketRating(ticketId);
        if (isMounted) {
          setRatingState(data);
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : t('satisfaction.submitError'));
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
  }, [ticketId, ticketStatus, assigneeId, t]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (selectedStars < 1 || selectedStars > 5) {
      setError(t('satisfaction.selectRatingRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await ticketApi.submitTicketRating(ticketId, {
        rating: selectedStars,
        comment: comment.trim() || null,
      });

      setRatingState((prev) => ({
        rating: created,
        eligible: false,
        isResolvedOrClosed: prev?.isResolvedOrClosed ?? true,
        hasAssignee: prev?.hasAssignee ?? true,
        assigneeName: prev?.assigneeName ?? assigneeName ?? created.agent.name,
      }));
      setJustSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('satisfaction.submitError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const locale = i18n.language === 'am' ? 'am-ET' : 'en-US';
  const displayedStars = hoveredStars || selectedStars;
  const effectiveAgentName = ratingState?.rating?.agent.name ?? ratingState?.assigneeName ?? assigneeName;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-bold flex items-center gap-1.5">
          <MessageSquareHeart className="w-4 h-4 text-[#2563EB]" />
          <span>{t('satisfaction.rateExperience')}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
        ) : ratingState?.rating ? (
          <div className="space-y-3">
            {justSubmitted && (
              <Alert type="success">
                <div className="flex items-center gap-2 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{t('satisfaction.submittedSuccess')}</span>
                </div>
              </Alert>
            )}

            <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F172A]">
                  {t('satisfaction.yourRating')}
                </span>
                <div className="flex items-center gap-0.5" aria-label={`${ratingState.rating.rating} / 5`}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-4 h-4 ${
                        star <= ratingState.rating!.rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="text-xs text-slate-600">
                <span className="font-medium">{t('satisfaction.ratedAgent')}:</span>{' '}
                <span>{ratingState.rating.agent.name}</span>
              </div>

              {ratingState.rating.comment && (
                <p className="text-xs text-slate-700 bg-white/90 rounded-lg p-2.5 border border-slate-200/80 whitespace-pre-wrap">
                  {ratingState.rating.comment}
                </p>
              )}

              <p className="text-[11px] text-slate-400">
                {t('satisfaction.submittedOn')}{' '}
                {new Date(ratingState.rating.createdAt).toLocaleDateString(locale, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>
        ) : ratingState?.eligible ? (
          <form onSubmit={handleSubmit} className="space-y-3">
            {error && <Alert type="error">{error}</Alert>}

            <p className="text-xs text-slate-600">
              {effectiveAgentName
                ? t('satisfaction.rateAgentNamed', { name: effectiveAgentName })
                : t('satisfaction.rateAgent')}
            </p>

            <div>
              <div
                className="flex items-center gap-1.5"
                role="radiogroup"
                aria-label={t('satisfaction.selectStars')}
                onMouseLeave={() => setHoveredStars(0)}
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= displayedStars;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setSelectedStars(star)}
                      onMouseEnter={() => setHoveredStars(star)}
                      aria-label={
                        star === 1
                          ? t('satisfaction.starLabel', { count: star })
                          : t('satisfaction.starLabelPlural', { count: star })
                      }
                      aria-checked={selectedStars === star}
                      role="radio"
                      className="p-1 rounded-lg hover:bg-amber-50 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          active ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <Textarea
              id="ticket-rating-comment"
              label={t('satisfaction.commentLabel')}
              placeholder={t('satisfaction.commentPlaceholder')}
              rows={3}
              maxLength={2000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />

            <Button
              type="submit"
              size="sm"
              className="w-full justify-center"
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              {isSubmitting ? t('satisfaction.submitting') : t('satisfaction.submitRating')}
            </Button>
          </form>
        ) : (
          <div className="space-y-2">
            {error && <Alert type="error">{error}</Alert>}
            <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3">
              {!assigneeId || !ratingState?.hasAssignee
                ? t('satisfaction.notEligibleNoAgent')
                : t('satisfaction.notEligibleUnresolved')}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
