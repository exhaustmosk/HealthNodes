import { useRouter } from "expo-router";

import ConsentRegistryScreen from "../src/screens/ConsentRegistryScreen";

export default function ConsentRoute() {
  const router = useRouter();
  return <ConsentRegistryScreen onBack={() => router.back()} />;
}
