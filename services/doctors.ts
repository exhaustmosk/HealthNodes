import type { Database } from "@/lib/database.types";
import type { Doctor } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type DoctorRow = Database["public"]["Tables"]["doctors"]["Row"];

function mapDoctor(row: DoctorRow): Doctor {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty,
    hospital: row.hospital,
    rating: Number(row.rating),
    available: row.available,
    phone: row.phone,
    email: row.email,
    nextSlot: row.next_slot,
  };
}

export async function fetchDoctors(): Promise<Doctor[]> {
  const { data, error } = await supabase
    .from("doctors")
    .select("*")
    .order("name", { ascending: true });

  if (error) throw error;
  return (data ?? []).map(mapDoctor);
}
