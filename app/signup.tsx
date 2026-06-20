import { useRouter } from "expo-router";

import SignUpScreen from "../src/screens/SignUpScreen";

export default function SignUpRoute() {
  const router = useRouter();

  return <SignUpScreen onNavigateLogin={() => router.back()} />;
}
