import { useRouter } from "expo-router";

import FraudDetectionScreen from "../src/screens/FraudDetectionScreen";

export default function FraudRoute() {
  const router = useRouter();
  return <FraudDetectionScreen onBack={() => router.back()} />;
}
