import { config } from "./config";
import { PatientKeyRepository } from "./services/patientKeyRepository";

export const patientKeyRepository = new PatientKeyRepository(
  config.supabaseUrl,
  config.supabaseServiceRoleKey,
);

export { config };
