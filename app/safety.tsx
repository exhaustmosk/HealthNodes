import { useRouter } from "expo-router";

import ClinicalSafetyScreen from "../src/screens/ClinicalSafetyScreen";

export default function SafetyRoute() {
  const router = useRouter();
  return <ClinicalSafetyScreen onBack={() => router.back()} />;
}
