export type Doctor = {
  id: string;
  name: string;
  specialty: string;
  hospital: string;
  rating: number;
  available: string;
  phone: string;
  email: string;
  nextSlot: string;
};

export type Appointment = {
  id: string;
  doctorId: string;
  doctorName: string;
  specialty: string;
  hospital: string;
  date: string;
  time: string;
  type: "In-person" | "Video";
  status: "upcoming" | "completed" | "cancelled";
  notes?: string;
};

export const DOCTORS: Doctor[] = [
  {
    id: "doc-001",
    name: "Dr. Amit Patel",
    specialty: "Cardiology",
    hospital: "City General Hospital",
    rating: 4.9,
    available: "Mon, Wed, Fri",
    phone: "+91 98765 43210",
    email: "amit.patel@citygeneral.in",
    nextSlot: "Jun 25 · 10:30 AM",
  },
  {
    id: "doc-002",
    name: "Dr. Priya Sharma",
    specialty: "Endocrinology",
    hospital: "Apollo Health, Chennai",
    rating: 4.8,
    available: "Tue, Thu, Sat",
    phone: "+91 98765 43211",
    email: "priya.sharma@apollo.in",
    nextSlot: "Jun 26 · 2:00 PM",
  },
  {
    id: "doc-003",
    name: "Dr. Abhishek Ranjan",
    specialty: "Internal Medicine",
    hospital: "Apollo Health, Chennai",
    rating: 4.7,
    available: "Mon–Fri",
    phone: "+91 98765 43212",
    email: "abhishek.r@apollo.in",
    nextSlot: "Jun 24 · 11:00 AM",
  },
  {
    id: "doc-004",
    name: "Dr. Kavitha Menon",
    specialty: "General Medicine",
    hospital: "City General Hospital",
    rating: 4.6,
    available: "Mon, Tue, Thu",
    phone: "+91 98765 43213",
    email: "kavitha.m@citygeneral.in",
    nextSlot: "Jun 27 · 9:00 AM",
  },
];

export const APPOINTMENTS: Appointment[] = [
  {
    id: "apt-001",
    doctorId: "doc-001",
    doctorName: "Dr. Amit Patel",
    specialty: "Cardiology",
    hospital: "City General Hospital",
    date: "Jun 25, 2026",
    time: "10:30 AM",
    type: "In-person",
    status: "upcoming",
    notes: "BP review & medication follow-up",
  },
  {
    id: "apt-002",
    doctorId: "doc-002",
    doctorName: "Dr. Priya Sharma",
    specialty: "Endocrinology",
    hospital: "Apollo Health, Chennai",
    date: "Jun 08, 2026",
    time: "3:00 PM",
    type: "Video",
    status: "completed",
    notes: "HbA1c discussion — Metformin continued",
  },
  {
    id: "apt-003",
    doctorId: "doc-004",
    doctorName: "Dr. Kavitha Menon",
    specialty: "General Medicine",
    hospital: "City General Hospital",
    date: "May 15, 2026",
    time: "11:00 AM",
    type: "In-person",
    status: "completed",
    notes: "Annual wellness check",
  },
];

export const TIME_SLOTS = [
  "9:00 AM",
  "10:30 AM",
  "12:00 PM",
  "2:00 PM",
  "3:30 PM",
  "5:00 PM",
] as const;

export const AI_SUGGESTIONS = [
  "When is my next appointment?",
  "Summarize my active medications",
  "Which doctor should I contact for chest pain?",
  "Explain my latest lab results",
] as const;

export function getDoctorById(id: string) {
  return DOCTORS.find((d) => d.id === id);
}
