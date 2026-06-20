import { useRouter } from "expo-router";

import UploadVaultScreen from "../src/screens/UploadVaultScreen";

export default function UploadRoute() {
  const router = useRouter();
  return <UploadVaultScreen onBack={() => router.back()} />;
}
