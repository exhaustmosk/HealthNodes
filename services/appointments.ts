import type { AppointmentStatus, AppointmentType, Database } from "@/lib/database.types";
import type { Appointment } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type AppointmentRow = Database["public"]["Tables"]["appointments"]["Row"];

function mapAppointment(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name,
    specialty: row.specialty,
    hospital: row.hospital,
    date: row.apt_date,
    time: row.apt_time,
    type: row.type,
    status: row.status,
    notes: row.notes,
  };
}

export async function fetchAppointments(): Promise<Appointment[]> {
  const { data, error } = await supabase
    .from("appointments")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapAppointment);
}

export type BookAppointmentInput = {
  userId: string;
  doctorId: string;
  doctorName: string;
  specialty: string;
  hospital: string;
  date: string;
  time: string;
  type: AppointmentType;
  notes?: string;
};

export async function bookAppointment(input: BookAppointmentInput): Promise<Appointment> {
  const { data, error } = await supabase
    .from("appointments")
    .insert({
      user_id: input.userId,
      doctor_id: input.doctorId,
      doctor_name: input.doctorName,
      specialty: input.specialty,
      hospital: input.hospital,
      apt_date: input.date,
      apt_time: input.time,
      type: input.type,
      status: "upcoming",
      notes: input.notes ?? "Booked via Doctor Connect",
    })
    .select("*")
    .single();

  if (error) throw error;
  return mapAppointment(data as AppointmentRow);
}

export async function setAppointmentStatus(
  id: string,
  status: AppointmentStatus,
): Promise<void> {
  const { error } = await supabase
    .from("appointments")
    .update({ status })
    .eq("id", id);
  if (error) throw error;
}
