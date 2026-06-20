import { useMemo } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useAuth } from "@/context/AuthContext";
import type { AppointmentStatus, RequestStatus } from "@/lib/database.types";
import { augmentGraph } from "@/lib/graphAugment";
import type { AccessRequest } from "@/lib/models";
import {
  fetchActivity,
  fetchSnapshotStats,
} from "@/services/activity";
import {
  bookAppointment,
  fetchAppointments,
  setAppointmentStatus,
  type BookAppointmentInput,
} from "@/services/appointments";
import {
  addSecurityLog,
  fetchActiveConsents,
  fetchSecurityLogs,
  revokeConsent,
} from "@/services/consent";
import { fetchDoctors } from "@/services/doctors";
import { addGraphLeaf, fetchGraph } from "@/services/graph";
import {
  ensureSeeded,
  fetchProfile,
  updatePreferences,
  updateProfile,
} from "@/services/profile";
import {
  decideRequest,
  fetchPendingRequests,
  generateAccessRequest,
} from "@/services/requests";
import {
  createVaultRecord,
  fetchVaultCategories,
  type NewVaultRecord,
} from "@/services/vault";

/** Central registry of query keys, scoped by user id. */
export const qk = {
  profile: (u?: string) => ["profile", u] as const,
  vault: (u?: string) => ["vault", u] as const,
  doctors: (u?: string) => ["doctors", u] as const,
  appointments: (u?: string) => ["appointments", u] as const,
  requests: (u?: string) => ["requests", u] as const,
  consents: (u?: string) => ["consents", u] as const,
  securityLogs: (u?: string) => ["securityLogs", u] as const,
  activity: (u?: string) => ["activity", u] as const,
  snapshot: (u?: string) => ["snapshot", u] as const,
  graph: (u?: string) => ["graph", u] as const,
};

/** Fire-and-forget seeding so a fresh account immediately has vault structure. */
export function useEnsureSeeded() {
  const { user, isConfigured } = useAuth();
  const uid = user?.id;
  const enabled = Boolean(isConfigured && uid);
  const qc = useQueryClient();

  return useQuery({
    queryKey: ["seed", uid],
    queryFn: async () => {
      await ensureSeeded();
      qc.invalidateQueries();
      return true;
    },
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** Shared gate: only run data queries once Supabase is configured, authed, and seeded. */
function useScope() {
  const { user, isConfigured } = useAuth();
  const uid = user?.id;
  const authed = Boolean(isConfigured && uid);
  const seed = useEnsureSeeded();
  const ready = authed && seed.isSuccess;

  return {
    uid,
    enabled: ready,
    seedLoading: authed && seed.isLoading,
    seedError: seed.error,
    retrySeed: seed.refetch,
  };
}

export function useProfile() {
  const { uid, enabled } = useScope();
  return useQuery({ queryKey: qk.profile(uid), queryFn: fetchProfile, enabled });
}

export function useUpdateProfile() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updateProfile,
    onSuccess: (profile) => {
      qc.setQueryData(qk.profile(uid), profile);
      qc.invalidateQueries({ queryKey: qk.graph(uid) });
    },
  });
}

export function useUpdatePreferences() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updatePreferences,
    onSuccess: (profile) => qc.setQueryData(qk.profile(uid), profile),
  });
}

export function useAddSecurityLog() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ message, icon }: { message: string; icon?: string }) =>
      addSecurityLog(message, icon),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.securityLogs(uid) }),
  });
}

export function useVaultCategories() {
  const { uid, enabled, seedLoading, seedError } = useScope();
  const query = useQuery({
    queryKey: qk.vault(uid),
    queryFn: fetchVaultCategories,
    enabled,
  });
  return { ...query, seedLoading, seedError };
}

export function useCreateRecord() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<NewVaultRecord, "userId">) =>
      createVaultRecord({ ...input, userId: uid! }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.vault(uid) }),
  });
}

export function useDoctors() {
  const { uid, enabled } = useScope();
  return useQuery({ queryKey: qk.doctors(uid), queryFn: fetchDoctors, enabled });
}

export function useAppointments() {
  const { uid, enabled } = useScope();
  return useQuery({
    queryKey: qk.appointments(uid),
    queryFn: fetchAppointments,
    enabled,
  });
}

export function useBookAppointment() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<BookAppointmentInput, "userId">) =>
      bookAppointment({ ...input, userId: uid! }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.appointments(uid) }),
  });
}

export function useSetAppointmentStatus() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) =>
      setAppointmentStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.appointments(uid) }),
  });
}

export function usePendingRequests() {
  const { uid, enabled } = useScope();
  return useQuery({
    queryKey: qk.requests(uid),
    queryFn: fetchPendingRequests,
    enabled,
  });
}

export function useDecideRequest() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      request,
      decision,
    }: {
      request: AccessRequest;
      decision: RequestStatus;
    }) => decideRequest({ userId: uid!, request, decision }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.requests(uid) });
      qc.invalidateQueries({ queryKey: qk.consents(uid) });
      qc.invalidateQueries({ queryKey: qk.activity(uid) });
      qc.invalidateQueries({ queryKey: qk.snapshot(uid) });
    },
  });
}

export function useGenerateRequest() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => generateAccessRequest(uid!),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.requests(uid) }),
  });
}

export function useActiveConsents() {
  const { uid, enabled } = useScope();
  return useQuery({
    queryKey: qk.consents(uid),
    queryFn: fetchActiveConsents,
    enabled,
  });
}

export function useRevokeConsent() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => revokeConsent(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.consents(uid) });
      qc.invalidateQueries({ queryKey: qk.snapshot(uid) });
    },
  });
}

export function useSecurityLogs() {
  const { uid, enabled } = useScope();
  return useQuery({
    queryKey: qk.securityLogs(uid),
    queryFn: fetchSecurityLogs,
    enabled,
  });
}

export function useActivity() {
  const { uid, enabled } = useScope();
  return useQuery({ queryKey: qk.activity(uid), queryFn: fetchActivity, enabled });
}

export function useSnapshotStats() {
  const { uid, enabled } = useScope();
  return useQuery({
    queryKey: qk.snapshot(uid),
    queryFn: fetchSnapshotStats,
    enabled,
  });
}

export function useGraph() {
  const { uid, enabled } = useScope();
  return useQuery({ queryKey: qk.graph(uid), queryFn: fetchGraph, enabled });
}

/**
 * The full Health Brain graph: the stored skeleton + medication/provider leaves,
 * augmented live with doctors, appointments, access requests, consents, and
 * vault records so every part of the app is reflected in one knowledge web.
 */
export function useBrainGraph() {
  const graph = useGraph();
  const doctors = useDoctors();
  const appointments = useAppointments();
  const requests = usePendingRequests();
  const consents = useActiveConsents();
  const categories = useVaultCategories();

  const data = useMemo(() => {
    if (!graph.data) return undefined;
    return augmentGraph(graph.data, {
      doctors: doctors.data ?? [],
      appointments: appointments.data ?? [],
      requests: requests.data ?? [],
      consents: consents.data ?? [],
      categories: categories.data ?? [],
    });
  }, [
    graph.data,
    doctors.data,
    appointments.data,
    requests.data,
    consents.data,
    categories.data,
  ]);

  return {
    data,
    isLoading: graph.isLoading,
    isError: graph.isError,
    error: graph.error,
    refetch: () => {
      graph.refetch();
      doctors.refetch();
      appointments.refetch();
      requests.refetch();
      consents.refetch();
      categories.refetch();
    },
  };
}

export function useAddGraphLeaf() {
  const { uid } = useScope();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ label, nodeType }: { label: string; nodeType: string }) =>
      addGraphLeaf({ userId: uid!, label, nodeType }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.graph(uid) }),
  });
}
