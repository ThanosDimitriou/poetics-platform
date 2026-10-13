import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchReportData } from './reports/fetchReportData';
import { computeAggregateStats } from './reports/computeAggregateStats';
import { computeEventStats } from './reports/computeEventStats';
import { useOrganizationId } from '@/hooks/useOrganization';
import type { AggregateStats } from './reports/types';

export type { ReportEvent, AggregateStats, EventComparison, ExperienceDistribution, PodUtilization, ExperienceAvgPrice } from './reports/types';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function useReportData() {
  const organizationId = useOrganizationId();
  const { data, isLoading: loading, error: queryError } = useQuery({
    queryKey: ['report-data', organizationId],
    queryFn: () => fetchReportData(organizationId!),
    enabled: !!organizationId,
    staleTime: 60_000,
    refetchOnMount: true,
  });
  const error = queryError ? getErrorMessage(queryError, 'Failed to fetch report data') : null;

  const aggregateStats = useMemo<AggregateStats>(() => {
    if (!data) return {
      totalEvents: 0, totalReservations: 0, totalAssignments: 0,
      totalRevenue: 0, totalFlatFeeRevenue: 0, totalTicketRevenue: 0,
      avgRevenuePerEvent: 0, checkInRate: 0, noShowRate: 0,
      topExperiences: [], experienceDistribution: [], podUtilization: [],
      experienceAvgPrice: [], trendData: [], timeslotPopularity: [],
      timeslotMaxCount: 0, eventComparisons: [],
    };
    return computeAggregateStats(data);
  }, [data]);

  const getEventStats = useMemo(() => {
    return (eventId: string) => {
      if (!data) return null;
      return computeEventStats(data, eventId);
    };
  }, [data]);

  return {
    events: data?.events ?? [],
    eventPods: data?.eventPods ?? [],
    pods: data?.pods ?? [],
    loading,
    error,
    aggregateStats,
    getEventStats,
  };
}
