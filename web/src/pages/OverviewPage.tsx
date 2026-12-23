import { useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../api/client";
import {
  queryKeys,
  useOverviewQuery,
  useRecentApplicationsQuery,
  useReviewOpportunitiesQuery,
  useShortlistedOpportunitiesQuery,
} from "../api/queries";
import { PageHeader } from "../components/layout/PageHeader";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../components/ui/StateViews";
import { NeedsAttentionList } from "../features/overview/NeedsAttentionList";
import { PipelineBreakdown } from "../features/overview/PipelineBreakdown";
import { RecentApplicationsTable } from "../features/overview/RecentApplicationsTable";
import { RecommendedTable } from "../features/overview/RecommendedTable";
import { SummaryMetrics } from "../features/overview/SummaryMetrics";

function getErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiClientError) {
    return error.message;
  }
  return "Something went wrong while contacting the local API.";
}

export function OverviewPage() {
  const queryClient = useQueryClient();
  const overviewQuery = useOverviewQuery();
  const shortlistedQuery = useShortlistedOpportunitiesQuery();
  const reviewQuery = useReviewOpportunitiesQuery();
  const recentAppsQuery = useRecentApplicationsQuery();

  const isRefreshing =
    overviewQuery.isFetching ||
    shortlistedQuery.isFetching ||
    reviewQuery.isFetching ||
    recentAppsQuery.isFetching;

  const updatedTimestamps = [
    overviewQuery.dataUpdatedAt,
    shortlistedQuery.dataUpdatedAt,
    reviewQuery.dataUpdatedAt,
    recentAppsQuery.dataUpdatedAt,
  ].filter((ts) => ts > 0);
  const lastUpdatedAt =
    updatedTimestamps.length > 0 ? Math.max(...updatedTimestamps) : null;

  const handleRefresh = () => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.health }),
      queryClient.invalidateQueries({ queryKey: queryKeys.overview }),
      queryClient.invalidateQueries({ queryKey: queryKeys.shortlisted }),
      queryClient.invalidateQueries({ queryKey: queryKeys.review }),
      queryClient.invalidateQueries({ queryKey: queryKeys.recentApplications }),
    ]);
  };

  const overviewError = getErrorMessage(overviewQuery.error);
  const isEmptyDatabase =
    overviewQuery.data !== undefined &&
    overviewQuery.data.totalCompanies === 0 &&
    overviewQuery.data.totalOpportunities === 0 &&
    overviewQuery.data.totalApplications === 0;

  return (
    <div>
      <PageHeader
        title="Overview"
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        lastUpdatedAt={lastUpdatedAt}
      />

      {overviewQuery.isLoading ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <LoadingState label="Loading workspace overview…" />
        </div>
      ) : overviewError ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <ErrorState
            title="Overview unavailable"
            message={overviewError}
            onRetry={() => void overviewQuery.refetch()}
          />
        </div>
      ) : overviewQuery.data ? (
        <div className="space-y-4">
          <SummaryMetrics data={overviewQuery.data} />

          {isEmptyDatabase ? (
            <div className="rounded-lg border border-[#E6E4DF] bg-white">
              <EmptyState
                title="No records in this database yet"
                description="Run the demo seed command or import opportunities into SQLite, then refresh this page."
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                <RecommendedTable
                  items={shortlistedQuery.data?.data}
                  isLoading={shortlistedQuery.isLoading}
                  errorMessage={getErrorMessage(shortlistedQuery.error)}
                  onRetry={() => void shortlistedQuery.refetch()}
                />
                <NeedsAttentionList
                  items={reviewQuery.data?.data}
                  isLoading={reviewQuery.isLoading}
                  errorMessage={getErrorMessage(reviewQuery.error)}
                  onRetry={() => void reviewQuery.refetch()}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)]">
                <PipelineBreakdown
                  applicationsByStatus={overviewQuery.data.applicationsByStatus}
                />
                <RecentApplicationsTable
                  items={recentAppsQuery.data?.data}
                  isLoading={recentAppsQuery.isLoading}
                  errorMessage={getErrorMessage(recentAppsQuery.error)}
                  onRetry={() => void recentAppsQuery.refetch()}
                />
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
