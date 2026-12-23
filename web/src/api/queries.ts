import {
  keepPreviousData,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createApplication,
  createApplicationEvent,
  fetchApplicationDetail,
  fetchApplications,
  fetchCompanies,
  fetchDiscoveryJobDetail,
  fetchDiscoveryJobs,
  fetchDiscoveryOverview,
  fetchHealth,
  fetchOpportunities,
  fetchOpportunityDetail,
  fetchOpportunityEvaluations,
  fetchOpportunitySnapshots,
  fetchOverview,
} from "./client";
import type {
  ApplicationQueryParams,
  CompanyQueryParams,
  CreateApplicationBody,
  CreateApplicationEventBody,
  DiscoveryJobsQueryParams,
  OpportunityQueryParams,
} from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: {
      // Never automatically retry write requests.
      retry: false,
    },
  },
});

export const queryKeys = {
  health: ["health"] as const,
  overview: ["overview"] as const,
  shortlisted: ["opportunities", "shortlisted", 5] as const,
  review: ["opportunities", "review", 5] as const,
  recentApplications: ["applications", "recent", 5] as const,
  opportunitiesAll: ["opportunities"] as const,
  opportunities: (params: OpportunityQueryParams) =>
    ["opportunities", "list", params] as const,
  opportunityDetail: (id: number) => ["opportunities", "detail", id] as const,
  opportunitySnapshots: (id: number) =>
    ["opportunities", "snapshots", id] as const,
  opportunityEvaluations: (id: number) =>
    ["opportunities", "evaluations", id] as const,
  applicationsAll: ["applications"] as const,
  applications: (params: ApplicationQueryParams) =>
    ["applications", "list", params] as const,
  applicationDetail: (id: number) => ["applications", "detail", id] as const,
  companies: (params: CompanyQueryParams) =>
    ["companies", "list", params] as const,
  discoveryAll: ["discovery"] as const,
  discoveryOverview: ["discovery", "overview"] as const,
  discoveryJobs: (params: DiscoveryJobsQueryParams) =>
    ["discovery", "jobs", params] as const,
  discoveryJobDetail: (id: number) => ["discovery", "detail", id] as const,
};

export function useHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 30_000,
  });
}

export function useOverviewQuery() {
  return useQuery({
    queryKey: queryKeys.overview,
    queryFn: ({ signal }) => fetchOverview(signal),
  });
}

export function useShortlistedOpportunitiesQuery() {
  return useQuery({
    queryKey: queryKeys.shortlisted,
    queryFn: ({ signal }) =>
      fetchOpportunities(
        { decision: "SHORTLIST", sort: "decision_asc", page: 1, pageSize: 5 },
        signal,
      ),
  });
}

export function useReviewOpportunitiesQuery() {
  return useQuery({
    queryKey: queryKeys.review,
    queryFn: ({ signal }) =>
      fetchOpportunities(
        { decision: "REVIEW", sort: "decision_asc", page: 1, pageSize: 5 },
        signal,
      ),
  });
}

export function useRecentApplicationsQuery() {
  return useQuery({
    queryKey: queryKeys.recentApplications,
    queryFn: ({ signal }) => fetchApplications({ page: 1, pageSize: 5 }, signal),
  });
}

export function useOpportunitiesQuery(params: OpportunityQueryParams) {
  return useQuery({
    queryKey: queryKeys.opportunities(params),
    queryFn: ({ signal }) => fetchOpportunities(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useOpportunityDetailQuery(id: number | null) {
  return useQuery({
    queryKey: queryKeys.opportunityDetail(id ?? 0),
    queryFn: ({ signal }) => fetchOpportunityDetail(id ?? 0, signal),
    enabled: id !== null,
  });
}

export function useOpportunitySnapshotsQuery(
  id: number | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.opportunitySnapshots(id ?? 0),
    queryFn: ({ signal }) => fetchOpportunitySnapshots(id ?? 0, signal),
    enabled: id !== null && enabled,
  });
}

export function useOpportunityEvaluationsQuery(
  id: number | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.opportunityEvaluations(id ?? 0),
    queryFn: ({ signal }) => fetchOpportunityEvaluations(id ?? 0, signal),
    enabled: id !== null && enabled,
  });
}

export function useApplicationsQuery(params: ApplicationQueryParams) {
  return useQuery({
    queryKey: queryKeys.applications(params),
    queryFn: ({ signal }) => fetchApplications(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useApplicationDetailQuery(id: number | null) {
  return useQuery({
    queryKey: queryKeys.applicationDetail(id ?? 0),
    queryFn: ({ signal }) => fetchApplicationDetail(id ?? 0, signal),
    enabled: id !== null,
  });
}

export function useCompaniesQuery(params: CompanyQueryParams) {
  return useQuery({
    queryKey: queryKeys.companies(params),
    queryFn: ({ signal }) => fetchCompanies(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useDiscoveryOverviewQuery() {
  return useQuery({
    queryKey: queryKeys.discoveryOverview,
    queryFn: ({ signal }) => fetchDiscoveryOverview(signal),
    retry: false,
  });
}

export function useDiscoveryJobsQuery(
  params: DiscoveryJobsQueryParams,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.discoveryJobs(params),
    queryFn: ({ signal }) => fetchDiscoveryJobs(params, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useDiscoveryJobDetailQuery(id: number | null) {
  return useQuery({
    queryKey: queryKeys.discoveryJobDetail(id ?? 0),
    queryFn: ({ signal }) => fetchDiscoveryJobDetail(id ?? 0, signal),
    enabled: id !== null,
  });
}

export function useCreateApplicationMutation() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (body: CreateApplicationBody) => createApplication(body),
    onSuccess: (created) => {
      void Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.overview }),
        client.invalidateQueries({ queryKey: queryKeys.opportunitiesAll }),
        client.invalidateQueries({ queryKey: queryKeys.applicationsAll }),
        client.invalidateQueries({
          queryKey: queryKeys.opportunityDetail(created.opportunityId),
        }),
      ]);
    },
  });
}

export function useCreateApplicationEventMutation(applicationId: number) {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (body: CreateApplicationEventBody) =>
      createApplicationEvent(applicationId, body),
    onSuccess: (result) => {
      void Promise.all([
        client.invalidateQueries({
          queryKey: queryKeys.applicationDetail(applicationId),
        }),
        client.invalidateQueries({ queryKey: queryKeys.applicationsAll }),
        client.invalidateQueries({ queryKey: queryKeys.overview }),
        client.invalidateQueries({ queryKey: queryKeys.opportunitiesAll }),
        client.invalidateQueries({
          queryKey: queryKeys.opportunityDetail(
            result.application.opportunityId,
          ),
        }),
      ]);
    },
  });
}
