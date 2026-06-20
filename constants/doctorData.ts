/** Static UI options for Doctor Connect. Live doctor/appointment data now comes
 *  from Supabase via hooks (see hooks/useHealthData.ts). */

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
