import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  LayoutAnimation,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AiChatPanel } from "@/components/AiChatPanel";
import { EmptyState, ErrorState, LoadingState } from "@/components/QueryStates";
import { getQueryErrorMessage } from "@/lib/errors";
import { SectionHeader } from "@/components/SectionHeader";
import { TIME_SLOTS } from "@/constants/doctorData";
import { colors } from "@/constants/theme";
import {
  useAppointments,
  useBookAppointment,
  useDoctors,
  useSetAppointmentStatus,
} from "@/hooks/useHealthData";
import type { Appointment, Doctor } from "@/lib/models";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Tab = "doctors" | "appointments" | "ai";
type ViewMode = "main" | "book";

function Banner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <View className="mb-4 flex-row items-center justify-between rounded-2xl border border-accent/20 bg-accent-light px-4 py-3">
      <Text className="flex-1 text-sm font-medium text-accent-deep">{message}</Text>
      <TouchableOpacity onPress={onDismiss} activeOpacity={0.7}>
        <Ionicons name="close" size={18} color={colors.accentDeep} />
      </TouchableOpacity>
    </View>
  );
}

function DoctorCard({
  doctor,
  onBook,
  onMessage,
  onCall,
}: {
  doctor: Doctor;
  onBook: () => void;
  onMessage: () => void;
  onCall: () => void;
}) {
  return (
    <View className="rounded-3xl border border-hairline bg-surface p-4">
      <View className="flex-row items-start gap-3">
        <View className="h-14 w-14 items-center justify-center rounded-2xl bg-accent-light">
          <Ionicons name="person" size={28} color={colors.accentDeep} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-text-primary">{doctor.name}</Text>
          <Text className="mt-0.5 text-sm text-accent">{doctor.specialty}</Text>
          <Text className="mt-0.5 text-xs text-text-muted">{doctor.hospital}</Text>
          <View className="mt-2 flex-row items-center gap-1">
            <Ionicons name="star" size={12} color="#F59E0B" />
            <Text className="text-xs font-semibold text-text-secondary">
              {doctor.rating}
            </Text>
            <Text className="text-xs text-text-muted"> · Next: {doctor.nextSlot}</Text>
          </View>
        </View>
      </View>

      <View className="mt-4 flex-row gap-2">
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onBook}
          className="flex-1 items-center rounded-xl bg-accent py-3"
        >
          <Text className="text-xs font-bold text-white">Book</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onMessage}
          className="flex-1 flex-row items-center justify-center gap-1 rounded-xl border border-hairline bg-surface-muted py-3"
        >
          <Ionicons name="chatbubble-outline" size={14} color={colors.textSecondary} />
          <Text className="text-xs font-semibold text-text-secondary">Message</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onCall}
          className="flex-1 flex-row items-center justify-center gap-1 rounded-xl border border-hairline bg-surface-muted py-3"
        >
          <Ionicons name="call-outline" size={14} color={colors.textSecondary} />
          <Text className="text-xs font-semibold text-text-secondary">Call</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function AppointmentCard({
  apt,
  onCancel,
  onReschedule,
}: {
  apt: Appointment;
  onCancel?: () => void;
  onReschedule?: () => void;
}) {
  const isUpcoming = apt.status === "upcoming";
  return (
    <View className="rounded-3xl border border-hairline bg-surface p-4">
      <View className="flex-row items-start justify-between">
        <View className="flex-1">
          <Text className="text-base font-bold text-text-primary">
            {apt.doctorName}
          </Text>
          <Text className="mt-0.5 text-sm text-text-secondary">{apt.specialty}</Text>
          <Text className="mt-1 text-xs text-text-muted">{apt.hospital}</Text>
        </View>
        <View
          className={`rounded-full px-2.5 py-1 ${
            isUpcoming ? "bg-accent-light" : "bg-surface-muted"
          }`}
        >
          <Text
            className={`text-[10px] font-bold uppercase ${
              isUpcoming ? "text-accent-deep" : "text-text-muted"
            }`}
          >
            {apt.status}
          </Text>
        </View>
      </View>

      <View className="mt-3 flex-row items-center gap-4">
        <View className="flex-row items-center gap-1">
          <Ionicons name="calendar-outline" size={14} color={colors.textMuted} />
          <Text className="text-sm text-text-secondary">{apt.date}</Text>
        </View>
        <View className="flex-row items-center gap-1">
          <Ionicons name="time-outline" size={14} color={colors.textMuted} />
          <Text className="text-sm text-text-secondary">{apt.time}</Text>
        </View>
        <View className="flex-row items-center gap-1">
          <Ionicons
            name={apt.type === "Video" ? "videocam-outline" : "location-outline"}
            size={14}
            color={colors.textMuted}
          />
          <Text className="text-sm text-text-secondary">{apt.type}</Text>
        </View>
      </View>

      {apt.notes ? (
        <Text className="mt-2 text-xs text-text-muted">{apt.notes}</Text>
      ) : null}

      {isUpcoming && onCancel && onReschedule ? (
        <View className="mt-4 flex-row gap-2">
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onReschedule}
            className="flex-1 items-center rounded-xl border border-hairline py-2.5"
          >
            <Text className="text-xs font-semibold text-text-secondary">
              Reschedule
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onCancel}
            className="flex-1 items-center rounded-xl border border-red-200 bg-red-50 py-2.5"
          >
            <Text className="text-xs font-semibold text-red-500">Cancel</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

function BookAppointmentView({
  doctor,
  onBack,
  onConfirm,
}: {
  doctor: Doctor;
  onBack: () => void;
  onConfirm: (slot: string, type: "In-person" | "Video") => void;
}) {
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [visitType, setVisitType] = useState<"In-person" | "Video">("In-person");

  return (
    <View>
      <View className="flex-row items-center justify-between pt-2">
        <TouchableOpacity
          onPress={onBack}
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text className="text-base font-bold text-text-primary">Book Appointment</Text>
        <View className="h-10 w-10" />
      </View>

      <View className="mt-6 rounded-3xl border border-hairline bg-surface p-5">
        <Text className="text-lg font-bold text-text-primary">{doctor.name}</Text>
        <Text className="mt-0.5 text-sm text-accent">{doctor.specialty}</Text>
        <Text className="text-xs text-text-muted">{doctor.hospital}</Text>
      </View>

      <Text className="mt-6 text-xs font-semibold uppercase tracking-wider text-text-muted">
        Visit Type
      </Text>
      <View className="mt-2 flex-row gap-2">
        {(["In-person", "Video"] as const).map((t) => (
          <TouchableOpacity
            key={t}
            activeOpacity={0.8}
            onPress={() => setVisitType(t)}
            className={`flex-1 flex-row items-center justify-center gap-2 rounded-xl border py-3 ${
              visitType === t
                ? "border-accent bg-accent-light"
                : "border-hairline bg-surface"
            }`}
          >
            <Ionicons
              name={t === "Video" ? "videocam-outline" : "location-outline"}
              size={16}
              color={visitType === t ? colors.accentDeep : colors.textMuted}
            />
            <Text
              className={`text-sm font-semibold ${
                visitType === t ? "text-accent-deep" : "text-text-muted"
              }`}
            >
              {t}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text className="mt-6 text-xs font-semibold uppercase tracking-wider text-text-muted">
        Available Slots · Jun 24–28
      </Text>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {TIME_SLOTS.map((slot) => (
          <TouchableOpacity
            key={slot}
            activeOpacity={0.8}
            onPress={() => setSelectedSlot(slot)}
            className={`rounded-xl border px-4 py-2.5 ${
              selectedSlot === slot
                ? "border-accent bg-accent-light"
                : "border-hairline bg-surface"
            }`}
          >
            <Text
              className={`text-sm font-medium ${
                selectedSlot === slot ? "text-accent-deep" : "text-text-secondary"
              }`}
            >
              {slot}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        disabled={!selectedSlot}
        onPress={() => selectedSlot && onConfirm(selectedSlot, visitType)}
        className={`mt-8 items-center rounded-2xl py-4 ${
          selectedSlot ? "bg-accent" : "bg-surface-muted"
        }`}
      >
        <Text
          className={`text-sm font-bold ${
            selectedSlot ? "text-white" : "text-text-muted"
          }`}
        >
          Confirm Appointment
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default function DoctorConnectScreen() {
  const [tab, setTab] = useState<Tab>("doctors");
  const [view, setView] = useState<ViewMode>("main");
  const [bookingDoctor, setBookingDoctor] = useState<Doctor | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);

  const doctorsQuery = useDoctors();
  const appointmentsQuery = useAppointments();
  const book = useBookAppointment();
  const setStatus = useSetAppointmentStatus();

  const doctors = doctorsQuery.data ?? [];
  const appointments = appointmentsQuery.data ?? [];

  const animate = () =>
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

  const showBanner = (msg: string) => setBanner(msg);

  const startBooking = (doctor: Doctor) => {
    animate();
    setBookingDoctor(doctor);
    setView("book");
  };

  const confirmBooking = (slot: string, type: "In-person" | "Video") => {
    if (!bookingDoctor) return;
    const doctor = bookingDoctor;
    book.mutate(
      {
        doctorId: doctor.id,
        doctorName: doctor.name,
        specialty: doctor.specialty,
        hospital: doctor.hospital,
        date: "Jun 28, 2026",
        time: slot,
        type,
      },
      {
        onSuccess: () => {
          animate();
          setView("main");
          setBookingDoctor(null);
          setTab("appointments");
          showBanner(`Appointment booked with ${doctor.name} at ${slot}`);
        },
        onError: () => showBanner("Could not book appointment. Try again."),
      },
    );
  };

  const upcoming = appointments.filter((a) => a.status === "upcoming");
  const past = appointments.filter((a) => a.status !== "upcoming");

  if (view === "book" && bookingDoctor) {
    return (
      <SafeAreaView className="flex-1 bg-canvas" edges={["left", "right"]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
        >
          {banner ? <Banner message={banner} onDismiss={() => setBanner(null)} /> : null}
          <BookAppointmentView
            doctor={bookingDoctor}
            onBack={() => {
              animate();
              setView("main");
              setBookingDoctor(null);
            }}
            onConfirm={confirmBooking}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas" edges={["left", "right"]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 100 }}
      >
        {banner ? <Banner message={banner} onDismiss={() => setBanner(null)} /> : null}

      <Text className="pt-2 text-2xl font-bold text-text-primary">Doctor Connect</Text>
      <Text className="mt-1 text-sm text-text-secondary">
        Book appointments and reach your care team securely.
      </Text>

      {/* Segmented tabs */}
      <View className="mt-5 flex-row gap-2 rounded-2xl border border-hairline bg-surface-muted p-1">
        {(
          [
            { id: "doctors" as const, label: "Doctors", icon: "people-outline" },
            { id: "appointments" as const, label: "Visits", icon: "calendar-outline" },
            { id: "ai" as const, label: "AI Assist", icon: "sparkles-outline" },
          ] as const
        ).map((t) => (
          <TouchableOpacity
            key={t.id}
            activeOpacity={0.8}
            onPress={() => setTab(t.id)}
            className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 ${
              tab === t.id ? "bg-surface" : ""
            }`}
            style={
              tab === t.id
                ? {
                    shadowColor: "#0F172A",
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.06,
                    shadowRadius: 4,
                    elevation: 2,
                  }
                : undefined
            }
          >
            <Ionicons
              name={t.icon}
              size={15}
              color={tab === t.id ? colors.accentDeep : colors.textMuted}
            />
            <Text
              className={`text-xs font-semibold ${
                tab === t.id ? "text-accent-deep" : "text-text-muted"
              }`}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === "doctors" ? (
        <View className="mt-6">
          {upcoming[0] ? (
            <View className="mb-6">
              <SectionHeader title="Next Visit" />
              <AppointmentCard apt={upcoming[0]} />
            </View>
          ) : null}

          <SectionHeader
            title="Your Doctors"
            subtitle={`${doctors.length} providers in your network`}
          />
          {doctorsQuery.isLoading ? (
            <LoadingState label="Loading your care team…" />
          ) : doctorsQuery.isError ? (
            <ErrorState
              message={getQueryErrorMessage(doctorsQuery.error)}
              onRetry={() => doctorsQuery.refetch()}
            />
          ) : doctors.length === 0 ? (
            <EmptyState message="No doctors in your network yet." />
          ) : (
            <View className="gap-3">
              {doctors.map((doc) => (
                <DoctorCard
                  key={doc.id}
                  doctor={doc}
                  onBook={() => startBooking(doc)}
                  onMessage={() =>
                    showBanner(`Secure message sent to ${doc.name}`)
                  }
                  onCall={() =>
                    showBanner(`Connecting call to ${doc.phone}…`)
                  }
                />
              ))}
            </View>
          )}
        </View>
      ) : null}

      {tab === "appointments" ? (
        <View className="mt-6">
          <SectionHeader
            title="Upcoming"
            subtitle={`${upcoming.length} scheduled`}
          />
          {upcoming.length > 0 ? (
            <View className="gap-3">
              {upcoming.map((apt) => (
                <AppointmentCard
                  key={apt.id}
                  apt={apt}
                  onCancel={() => {
                    setStatus.mutate({ id: apt.id, status: "cancelled" });
                    showBanner(`Cancelled appointment with ${apt.doctorName}`);
                  }}
                  onReschedule={() => {
                    const doc = doctors.find((d) => d.id === apt.doctorId);
                    if (doc) startBooking(doc);
                  }}
                />
              ))}
            </View>
          ) : (
            <View className="rounded-2xl border border-hairline bg-surface-muted p-6">
              <Text className="text-center text-sm text-text-muted">
                No upcoming appointments. Book one from the Doctors tab.
              </Text>
            </View>
          )}

          <View className="mt-8">
            <SectionHeader title="Past Visits" />
            <View className="gap-3">
              {past.map((apt) => (
                <AppointmentCard key={apt.id} apt={apt} />
              ))}
            </View>
          </View>
        </View>
      ) : null}

      {tab === "ai" ? (
        <View className="mt-4" style={{ minHeight: 420 }}>
          <AiChatPanel embedded onClose={() => setTab("doctors")} />
        </View>
      ) : null}
      </ScrollView>

      {tab !== "ai" ? (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => setAiOpen(true)}
          className="absolute bottom-6 right-5 h-14 w-14 items-center justify-center rounded-full bg-accent"
          style={{
            shadowColor: colors.accent,
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.35,
            shadowRadius: 8,
            elevation: 8,
          }}
        >
          <Ionicons name="sparkles" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      ) : null}

      {aiOpen ? <AiChatPanel onClose={() => setAiOpen(false)} /> : null}
    </SafeAreaView>
  );
}
